import {eventMember,forgetEventMember} from './entry.mjs';
import {eventTimeout,startGalleryReads,startDirectGalleryReads,workFileURL} from './release/gallery-requests.js';
import {createRememberedAuthStorage} from '../auth-storage.mjs';
import {authStorageKey} from '../security.mjs';

const parsed=document.readyState==='loading'
  ? new Promise(resolve=>document.addEventListener('readystatechange',resolve,{once:true}))
  : Promise.resolve();
const config=__EVENT_CONFIG__;
// Only the first public covers use this short-lived path while the worker starts.
async function earlyCover(path,token){
  try{
    const response=await fetch(new URL('/functions/v1/spool-events'+path,config.url),{
      headers:{apikey:config.key,Authorization:'Bearer '+token},
      credentials:'omit',redirect:'error',cache:'no-store',signal:eventTimeout(4500)
    });
    if(!response.ok)return null;
    const blob=await response.blob();
    if(!/^image\/(webp|jpeg|png|avif)$/i.test(blob.type)||blob.size>512*1024)return null;
    return await new Promise(resolve=>{
      const reader=new FileReader();
      reader.onloadend=()=>resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  }catch{return null}
}
const key=authStorageKey(config.url);
function guestToken(){
  let id=crypto.randomUUID();
  try{
    const saved=localStorage.getItem('spool-event-guest-v1');
    if(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved))return 'guest:'+saved;
    localStorage.setItem('spool-event-guest-v1',id);
  }catch{/* Storage can be unavailable in private browsing. */}
  return 'guest:'+id;
}

async function prepareAuthorization(member, directGuestToken){
  const guest=()=>{const token=guestToken();return ()=>token};
  if(!member)return ()=>directGuestToken;

  const {storage}=createRememberedAuthStorage({key});
  const storedMember=()=>{
    try{return JSON.parse(storage.getItem(key))?.user?.id}catch{return null}
  };
  if(storedMember()!==member){forgetEventMember();return guest()}
  const {createEventAuth}=await import('./auth-client.js');
  const auth=createEventAuth(config,key,storage);
  const {data}=await auth.getSession();
  if(data.session?.user.id!==member){forgetEventMember();return guest()}
  await parsed;
  document.body.removeAttribute('data-guest-navigation');
  let ended=false;
  function endVisit(){
    if(ended)return;
    ended=true;
    forgetEventMember();
    location.reload();
  }
  auth.onAuthStateChange((_event,session)=>{if(session?.user.id!==member)endVisit()});
  window.addEventListener('pageshow',()=>{if(storedMember()!==member)endVisit()});
  return async()=>{
    const {data,error}=await auth.getSession();
    if(data.session?.user.id!==member){endVisit();return null}
    return ended||error?null:data.session.access_token;
  };
}

const workerBlocked='イベントの読み込みに必要な機能がブロックされています。ブラウザーのサイト設定を確認して再読み込みしてください。';
async function controlWorker(workerURL){
  if(navigator.serviceWorker.controller?.scriptURL!==workerURL){
    const registration=await navigator.serviceWorker.register(workerURL,{scope:'./'});
    if(!registration)throw Error(workerBlocked);
    registration.active?.postMessage('event-claim');
    await new Promise((resolve,reject)=>{
      const finish=()=>{
        if(navigator.serviceWorker.controller?.scriptURL!==workerURL)return;
        clearTimeout(timer);navigator.serviceWorker.removeEventListener('controllerchange',finish);resolve();
      };
      const timer=setTimeout(()=>{navigator.serviceWorker.removeEventListener('controllerchange',finish);reject(Error('イベントの読み込みに時間がかかっています。ページを再読み込みしてください。'))},20000);
      navigator.serviceWorker.addEventListener('controllerchange',finish);finish();
    });
  }
}

async function start(){
  if(!('serviceWorker' in navigator))throw Error('このブラウザーでは作品ページを開けません。');
  const workerURL=new URL('./event-worker.js',location.href).href;
  const privateVisit=location.pathname.endsWith('/reaction-invite.html');
  const invite=privateVisit ? location.hash.slice(1) : null;
  if(privateVisit){
    window.addEventListener('hashchange',()=>{
      if(location.hash.slice(1)===invite)return;
      document.body?.replaceChildren();
      location.reload();
    });
    if(!/^[a-f0-9-]{36}$/.test(invite))throw Error('限定ページのURLを確認してください。');
  }
  const venuePage=location.pathname.endsWith('/wheel.html')||location.pathname.endsWith('/venue-test-wheel.html');
  const venueGallery=location.pathname.endsWith('/venue.html');
  if(venueGallery){
    const key=location.hash.slice(1);
    // A new venue link may be a fragment-only navigation in the same tab.
    window.addEventListener('hashchange',()=>{
      const fragment=location.hash.slice(1);
      if(fragment&&!['venue-info','works','main'].includes(fragment))location.reload();
    });
    if(key && key!=='venue-info' && key!=='works' && key!=='main'){
      try{
        if(/^[a-f0-9-]{36}$/.test(key))sessionStorage.setItem('spool-venue',key);
        else sessionStorage.removeItem('spool-venue');
      }catch{document.documentElement.dataset.venueStorage='blocked'}
      history.replaceState(null,'',location.pathname+'#venue-info');
    }
  }
  const member=privateVisit||venuePage||venueGallery||location.pathname.endsWith('/venue-test.html') ? null : eventMember();
  // Start only the poster variants selected by the guest stylesheet.
  if(!member&&!privateVisit&&!venuePage&&!location.hash&&!navigator.connection?.saveData &&
     CSS.supports('background-image','image-set(url("a.avif") type("image/avif"))')){
    const hd=matchMedia('(min-resolution: 1.5dppx)').matches;
    for(const part of ['title','tree']){
      if(!hd&&(part==='tree'||!matchMedia('(min-width: 1240px)').matches))continue;
      const hint=document.createElement('link');
      hint.rel='preload';hint.as='image';hint.type='image/avif';
      hint.href='./assets/ornament-'+part+'-hd.avif';
      document.head.append(hint);
    }
  }
  const directGuestToken=member?null:guestToken();
  const authorization=prepareAuthorization(member,directGuestToken);
  navigator.serviceWorker.addEventListener('message',async event=>{
    if(event.source?.scriptURL!==workerURL || event.data!=='event-authorization' || !event.ports[0])return;
    try{
      const authorize=await authorization;
      event.ports[0].postMessage(await authorize());
    }catch{event.ports[0].postMessage(null)}
  });
  // Metadata can travel while the first visit installs the media worker.
  const workerReady=Promise.all([authorization,controlWorker(workerURL)]);
  // Observe early rejection while gallery imports load. Awaiters still receive the failure.
  workerReady.catch(()=>{});
  if(venuePage){
    await Promise.all([workerReady,parsed]);
    return import('./release/venue.js');
  }
  if(privateVisit){
    await workerReady;
    const response=await fetch('/api/reaction-invite',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:invite})});
    if(!response.ok || (await response.json()).valid!==true)throw Error(response.status===403?'限定ページのURLを確認してください。':'限定リンクを確認できませんでした。もう一度お試しください。');
    await parsed;
    if(location.hash.slice(1)!==invite)return;
    document.body.replaceChildren(document.querySelector('#invite-content').content);
    // Keep the credential in place for in-page navigation and retries.
    document.querySelector('.skip').addEventListener('click',event=>{
      event.preventDefault();
      const main=document.querySelector('#main');
      main.tabIndex=-1;
      main.focus({preventScroll:true});
      main.scrollIntoView();
    });
    document.querySelector('#event-loading a').addEventListener('click',event=>{
      event.preventDefault();
      location.reload();
    });
    await import('./install.js');
  }
  const directReads=directGuestToken ? startDirectGalleryReads(config,directGuestToken,workerReady) : authorization.then(async authorize=>{
    const token=await authorize();
    return token ? startDirectGalleryReads(config,token,workerReady) : null;
  });
  const gallery=parsed.then(()=>import(__EVENT_GALLERY_URL__));
  const reads=Promise.resolve(directReads).then(result=>result||workerReady.then(()=>startGalleryReads()));
  if(!privateVisit){
    const images=new Map();
    reads.then(initial=>{
      initial.initialThumbnails=images;
      // Register before the gallery consumes the works promise, even on a warm JS cache.
      if(directGuestToken)return initial.works.then(result=>preload(result,true));
      return Promise.all([parsed,workerReady,initial.works]).then(([,,result])=>preload(result,false));
    }).catch(()=>{/* The gallery handles startup and request errors. */});
    function preload(result,guest){
      if(document.readyState==='loading')return parsed.then(()=>preload(result,guest));
      const grid=document.querySelector('#gallery');
      if(result.status!=='fulfilled' || !grid || grid.childElementCount)return;
      const nearby=location.hash==='#works' || grid.getBoundingClientRect().top<=innerHeight;
      const connection=navigator.connection;
      if(!nearby && (!member || connection?.saveData || ['slow-2g','2g','3g'].includes(connection?.effectiveType)))return;
      const works=result.value.works.filter(work=>work.visibility!=='hidden' && !work.isDemo)
        .sort((a,b)=>b.createdAt-a.createdAt || a.id.localeCompare(b.id));
      for(const work of works.slice(0,2)){
        if(!work.photoSlots?.includes('thumb'))continue;
        const url=workFileURL(work,'thumb'),image=new Image();
        image.decoding='async';
        image.fetchPriority='high';
        images.set(url,image);
        if(guest&&!navigator.serviceWorker.controller){
          image.earlyCover=earlyCover(url,directGuestToken);
        }else image.src=url;
      }
    }
  }
  const [{startGallery},initialReads]=await Promise.all([gallery,reads]);
  if(!directGuestToken || privateVisit){
    await workerReady;
    await startGallery(initialReads,invite);
    return;
  }
  // A guest's public metadata can render while the first-visit media worker installs.
  await startGallery(initialReads,null,workerReady);
}
start().catch(async error=>{
  await parsed;
  if(document.body.hasAttribute('data-venue')){
    document.querySelector('#event-loading span').textContent=error.message||'読み込みに失敗しました。';
    document.querySelector('#refresh').onclick=()=>location.reload();
    return;
  }
  const gate=document.querySelector('#invite-gate');
  if(gate){gate.textContent=error.message;return}
  const unsupported=error.message===workerBlocked||!('serviceWorker' in navigator);
  document.querySelector('#event-loading span').textContent=unsupported
    ? error.message
    : '最新の案内と応募作品を読み込めませんでした。通信状態を確認して再読み込みしてください。';
});
