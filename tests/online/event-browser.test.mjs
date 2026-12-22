if(process.env.GITHUB_ACTIONS)process.on('uncaughtExceptionMonitor',error=>{
  const detail=String(error.stack||error).slice(-5000).replaceAll('%','%25').replaceAll('\r','%0D').replaceAll('\n','%0A');
  console.log('::error title=Event browser tests::'+detail);
});
// Exercise the distributed UI and its scoped service worker without a live project.
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromium} from '../../online/node_modules/playwright-core/index.mjs';
import {colorGlb,visibleSwatches,pastelGlb,checkPastelPixels} from './event-color-glb.mjs';
import {buildEvent} from '../../online/event/build.mjs';
import {checkEventPanel,checkPhoneGalleryLayouts} from './event-phone-layout.mjs';
import release from '../../supabase/functions/spool-events/release.mjs';

const output=await mkdtemp(path.join(os.tmpdir(),'spool-event-browser-'));
const token='mock.access.token', seen=[], documents=new Map();
const bucket={
  get:async key=>documents.get(key),
  async reactionHistory(workId){
    if(!workId){
      const choices=await Promise.all([...documents.entries()].filter(([key])=>key.startsWith('works/')).map(([,record])=>record.json()));
      const [first,second]=choices.filter(work=>work.title && !work.deleted && !work.isDemo);
      return {startedOn:'2026-12-05',today:'2026-12-07',points:[
        {workId:first.id,day:'2026-12-05',opening:'15',received:'1',closing:'16'},
        {workId:first.id,day:'2026-12-07',opening:'16',received:'3',closing:'19'},
        {workId:second.id,day:'2026-12-06',opening:'0',received:'5',closing:'5'}
      ]};
    }
    return {startedOn:'2026-12-05',today:'2026-12-07',rows:[
      {day:'2026-12-07',today:true,baseline:false,opening:'20',received:'2',closing:'22',adjustment:'0'},
      {day:'2026-12-06',today:false,baseline:false,opening:'16',received:'4',closing:'20',adjustment:'0'},
      {day:'2026-12-05',today:false,baseline:true,opening:'15',received:'1',closing:'16',adjustment:'0'}
    ]};
  },
  async list({prefix,includeValue,projection}){
    const keys=[...documents.keys()].filter(key=>key.startsWith(prefix)).sort();
    const objects=await Promise.all(keys.map(async key=>{
      if(!projection && !includeValue)return {key};
      const value=await documents.get(key).json();
      if(projection==='reactionCounts')return {key,counts:value.counts};
      if(projection==='workVisibility'){
        const {id,visibility,deleted,isDemo,demoOriginal}=value;
        return {key,id,visibility,deleted,isDemo,demoOriginal};
      }
      return {key,value};
    }));
    return {objects,truncated:false};
  },
  async put(key,value,options){
    const record=key.endsWith('.json')?{etag:crypto.randomUUID(),json:async()=>JSON.parse(value)}:
      {body:await new Response(value).blob(),httpMetadata:options.httpMetadata};
    documents.set(key,record);return record;
  }
};
let inviteUrl;
let passwordSave, permissionSave, rejectLargeSubmission=false;
let pendingGuestReads, heldMemberSession, heldGuestWorks, heldMemberWorks;
let currentAccount="mock-user";
let resumeReactions, administrator=false, resumeSubmission, failPhoto=false;
let failViewerOnce=false, heldVisibility, heldCover;
let failMemberSessionOnce=false,failGuestWorksOnce=false;
let stalledModelRoute, stalledModelResponse;
let unavailableRoute, heldViewer, heldGallery, heldEventWorker, heldGuestSession, heldReactionRead, demosEnabled=false;
const heldSubmission=new Promise(resolve=>{resumeSubmission=resolve});
let holdReactionReply;
const slowReaction=new Promise(resolve=>{resumeReactions=resolve});
await bucket.put('settings/operations.json',JSON.stringify({open:true,closesAt:null,reactionLimited:true,limit:13,seconds:3,winners:{}}));
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.startsWith('/functions/v1/spool-events/api/')){
      const guest=req.headers.authorization?.startsWith('Bearer guest:');
      if(!guest)assert.equal(req.headers.authorization,'Bearer '+token);
      const route=url.pathname.replace('/functions/v1/spool-events','');seen.push(route);
      if(guest && pendingGuestReads && ['/api/session','/api/works','/api/reactions'].includes(route)){
        pendingGuestReads.routes.add(route);
        if(pendingGuestReads.routes.size===3)pendingGuestReads.release();
        await pendingGuestReads.ready;
      }
      if(!guest && route==='/api/works' && heldMemberWorks)await heldMemberWorks;
      if(guest && route==='/api/works' && heldGuestWorks)await heldGuestWorks;
      if(!guest && route==='/api/session' && heldMemberSession)await heldMemberSession;
      if(guest && route==='/api/session' && heldGuestSession)await heldGuestSession;
      if(req.method==='GET' && route==='/api/reactions' && heldReactionRead)await heldReactionRead;
      if(guest && route==='/api/works' && failGuestWorksOnce){
        failGuestWorksOnce=false;
        res.writeHead(503).end('Temporarily unavailable');
        return;
      }
      if(!guest && route==='/api/session' && failMemberSessionOnce){
        failMemberSessionOnce=false;
        res.writeHead(503).end('Temporarily unavailable');
        return;
      }
      if(route===stalledModelRoute){
        stalledModelResponse=res;
        res.writeHead(200,{'Content-Type':'application/octet-stream'});
        res.write(Buffer.from([0]));
        return;
      }
      if(route===unavailableRoute){res.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({error:'一時的な接続エラー'}));return;}
      if(route===heldCover?.path && req.method==='GET')await heldCover.promise;
      if(failPhoto && (route.endsWith('/image') || (failPhoto==='all' && /\/(real|thumb)$/.test(route)))){res.writeHead(503).end();return;}
      if(req.method==='PUT' && route.endsWith('/visibility') && heldVisibility)await heldVisibility;
      if(req.method==='POST' && route.endsWith('/reactions'))await slowReaction;
      if(req.method==='POST' && route==='/api/works'){
        if(rejectLargeSubmission){res.writeHead(413).end('Payload too large');return;}
        await heldSubmission;
      }
      if(permissionSave && route==='/api/admin/edit-access/accounts' && req.method==='PUT')await permissionSave;
      if(passwordSave && route==='/api/admin/edit-access/passwords' && req.method==='PUT')await passwordSave;
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const result=await release.fetch(new Request('https://example.invalid'+route+url.search,{method:req.method,
        headers:{Authorization:'Bearer '+token,...(req.headers['content-type']?{'Content-Type':req.headers['content-type']}:{})},
        body:chunks.length?Buffer.concat(chunks):undefined}),
        {BUCKET:bucket,listEditAccounts:async()=>[{email:'another-member',is_admin:false}],SPOOL_EVENT_DEMOS:String(demosEnabled),EVENT_IDENTITY:{fetch:async()=>Response.json({id:guest?req.headers.authorization.slice(7):currentAccount,guest,allowed:true,canManageEvents:!guest&&administrator})}});
      if(holdReactionReply&&req.method==='POST'&&route.endsWith('/reactions')){
        const held=holdReactionReply;holdReactionReply=null;held.saved();await held.reply;
      }
      res.writeHead(result.status,Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));return;
    }
    if(url.pathname==='/spool/'){
      res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end('<button>イベント</button><script type="module">import {eventEntryUrl} from "./entry.mjs";document.querySelector("button").onclick=()=>location.assign(eventEntryUrl("mock-user"));</script>');
      return;
    }
    if(url.pathname==='/spool/entry.mjs'){
      res.writeHead(200,{'Content-Type':'application/javascript'}).end(await readFile(new URL('../../online/event/entry.mjs',import.meta.url)));
      return;
    }
    if(!url.pathname.startsWith('/spool/event/')){res.writeHead(404).end();return}
    if(url.pathname==='/spool/event/viewer.js' && failViewerOnce){
      failViewerOnce=false;
      res.writeHead(503,{'Cache-Control':'no-store'}).end();
      return;
    }
    if(url.pathname==='/spool/event/viewer.js' && heldViewer)await heldViewer;
    if(url.pathname==='/spool/event/gallery.js' && heldGallery)await heldGallery;
    if(url.pathname==='/spool/event/event-worker.js' && heldEventWorker)await heldEventWorker;
    const file=path.join(output,url.pathname.slice('/spool/'.length));
    res.setHeader('Content-Type',({'html':'text/html; charset=utf-8',js:'application/javascript',css:'text/css',png:'image/png',webp:'image/webp',avif:'image/avif'})[file.split('.').pop()]||'application/octet-stream');
    res.end(await readFile(file));
  }catch(error){res.writeHead(500).end(String(error))}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const authLoads=page=>page.evaluate(()=>performance.getEntriesByName(new URL('auth-client.js',location.href).href).length);
const galleryReady=page=>page.waitForFunction(()=>document.querySelector('#storage-state')?.textContent.includes('サーバーに保存'));
let browser;
try{
  const {version}=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8'));
  await buildEvent([output],{url:origin,key:'mock-anon-key'},true,version);
  browser=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox', ...(process.env.GITHUB_ACTIONS ? ['--enable-unsafe-swiftshader','--use-angle=swiftshader'] : [])]});
  const page=await browser.newPage();
  await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{
    configurable:true,value:{saveData:false,effectiveType:'4g',downlink:4}
  }));
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'deviceMemory',{configurable:true,value:4});
    const create=window.createImageBitmap.bind(window);
    window.eventDetailTextureResizes=[];
    window.createImageBitmap=(...args)=>{
      if(args[1]?.resizeWidth)window.eventDetailTextureResizes.push(args[1].resizeWidth);
      return create(...args);
    };
  });
  const manifest=await (await page.request.get(origin+'/spool/event/manifest.webmanifest')).json();
  assert.equal(new URL(manifest.start_url,origin+'/spool/event/manifest.webmanifest').pathname,'/spool/event/index.html');
  assert.equal(manifest.display,'standalone');
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(()=>{
    if(sessionStorage.getItem('worker-retry-tested'))return;
    sessionStorage.setItem('worker-retry-tested','1');
    navigator.serviceWorker.register=()=>new Promise((resolve,reject)=>{
      window.failWorkerRegistration=()=>reject(Error('Registration failed'));
    });
  });
  unavailableRoute='/api/session';
  await page.goto(origin+'/spool/event/index.html');
  const appSession=await page.context().newCDPSession(page);
  assert.equal((await appSession.send('Page.getAppId')).appId,origin+'/spool/event/index.html');
  await appSession.detach();
  const install=page.getByRole('button',{name:'イベントをアプリとして追加'});
  await install.click();
  await page.locator('#event-install-guide').waitFor();
  await install.click();
  await page.evaluate(()=>{
    const event=new Event('beforeinstallprompt',{cancelable:true});
    event.prompt=async()=>{window.installRequested=true};
    event.userChoice=Promise.resolve({outcome:'dismissed'});
    dispatchEvent(event);
  });
  await install.click();
  assert.equal(await page.evaluate(()=>window.installRequested),true);
  await page.waitForFunction(()=>typeof window.failWorkerRegistration==='function');
  assert.ok(await page.locator('#eventAwardsHeading').isVisible());
  assert.ok(await page.locator('#event-loading').isVisible());
  assert.equal(await page.locator('#empty-gallery').isVisible(),false);
  await page.evaluate(()=>window.failWorkerRegistration());
  await page.getByText('最新の案内と応募作品を読み込めませんでした。',{exact:false}).waitFor();
  await page.locator('#eventOverview summary').focus();
  await page.keyboard.press('Enter');
  await page.locator('#eventCriteriaHeading').waitFor();
  assert.equal(await page.locator('#event-deadline').isVisible(),false);
  assert.ok(await page.locator('#eventAwardsHeading').isVisible());
  assert.equal(await page.locator('#work-count').isVisible(),false);
  await page.getByRole('link',{name:'再読み込み'}).click();
  await page.locator('#gallery-error').waitFor();
  assert.equal(await page.locator('[data-open-submission]:visible').count(),0);
  assert.equal(await page.locator('#empty-gallery').isVisible(),false);
  unavailableRoute=undefined;
  await page.getByRole('button',{name:'一覧を更新'}).click();
  await page.waitForFunction(()=>document.querySelector('#storage-state')?.textContent.includes('サーバーに保存'));
  assert.equal(await page.locator('[data-open-submission]:visible').count(),0);
  await page.getByRole('heading',{name:'公開中の作品はまだありません'}).waitFor();
  for(const [width,dpr] of [[320,2],[390,3],[640,1],[820,2],[1024,2],[1440,1]]){
    const touch=width<=1024;
    const device=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:dpr,hasTouch:touch});
    try{
      let release;
      const ready=new Promise(resolve=>{release=resolve});
      pendingGuestReads={routes:new Set(),ready,release};
      await device.goto(origin+'/spool/event/index.html');
      await device.waitForFunction(()=>document.querySelector('#storage-state')?.textContent.includes('サーバーに保存'));
      pendingGuestReads=undefined;
      assert.equal(await authLoads(device),0);
      assert.deepEqual(await device.evaluate(()=>performance.getEntriesByType('resource')
        .map(entry=>new URL(entry.name).pathname).filter(path=>/\/(edit-access|stl)\.js$/.test(path))),[]);
      const disclaimer=device.locator('.prototype-footer .event-disclaimer');
      const notes=device.locator('.prototype-footer .event-notes > summary');
      assert.ok(await disclaimer.isHidden() && await device.locator('#storage-state').isHidden());
      await notes.click();
      assert.ok(await disclaimer.isVisible() && await device.locator('#storage-state').isVisible());
      assert.match(await device.locator('.event-terms').innerText(),/件数は人数を表しません/);
      assert.match(await disclaimer.textContent(),/SPOOLの独自企画.*商標権/);
      await notes.click();
      const [searchBox,icon,sort,dir,refresh]=await Promise.all(
        ['#work-search','.work-search-label svg','#sort-by','#sort-direction','#gallery-refresh']
          .map(selector=>device.locator(selector).boundingBox()));
      const panel=await device.locator('.gallery-controls').boundingBox();
      assert.ok(panel.x>=0 && panel.x+panel.width<=width+1);
      const targetSize=touch?Math.max(44,Math.min(width*.12,48)):44;
      const targetWidth=Math.min(64,Math.max(targetSize,width*.04));
      for(const button of [dir,refresh]){
        assert.ok(Math.abs(button.width-targetWidth)<1 && Math.abs(button.height-targetSize)<1);
      }
      assert.equal(searchBox.height,sort.height);
      assert.ok(searchBox.height>=targetSize);
      const sectionWidth=await device.locator('#works').evaluate(section=>{
        const style=getComputedStyle(section);
        return section.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      });
      assert.ok(Math.abs(panel.width-sectionWidth)<=1,'Toolbar fills the works section at '+width);
      const middle=box=>box.y+box.height/2;
      assert.ok(icon.x>searchBox.x && icon.x+icon.width<searchBox.x+searchBox.width);
      assert.ok(Math.abs(middle(icon)-middle(searchBox))<=1);
      assert.ok(Math.abs(middle(dir)-middle(sort))<=1 && Math.abs(middle(refresh)-middle(sort))<=1);
      assert.ok(sort.x+sort.width<=dir.x && dir.x+dir.width<=refresh.x);
      if(width<=390){
        assert.ok(searchBox.y+searchBox.height<=sort.y && Math.abs(searchBox.x-sort.x)<=1);
        assert.ok(Math.abs(searchBox.x+searchBox.width-refresh.x-refresh.width)<=1);
      } else assert.ok(Math.abs(middle(searchBox)-middle(sort))<=1);

      const styles=await device.evaluate(()=>performance.getEntriesByType('resource')
        .filter(entry=>new URL(entry.name).pathname.endsWith('.css')).map(entry=>new URL(entry.name).pathname));
      assert.deepEqual(styles,['/spool/event/prototype.css'],'event navigation loads one stylesheet');
      const initialReads=await device.evaluate(()=>performance.getEntriesByType('resource')
        .filter(entry=>/^\/functions\/v1\/spool-events\/api\/(session|reactions|works)$/.test(new URL(entry.name).pathname))
        .map(({startTime,responseEnd})=>({startTime,responseEnd})));
      assert.equal(initialReads.length,3);
      assert.ok(Math.max(...initialReads.map(r=>r.startTime))<=Math.min(...initialReads.map(r=>r.responseEnd)));
      const navigation=device.getByRole('navigation',{name:'イベントページ内の移動'});
      await navigation.waitFor();
      assert.deepEqual(await navigation.getByRole('button').allTextContents(),['作品一覧']);
      const galleryButton=navigation.getByRole('button',{name:'作品一覧'});
      const bounds=await galleryButton.boundingBox(),navBounds=await navigation.boundingBox();
      assert.ok(bounds.height>=56);
      assert.ok(width<=640?Math.abs(bounds.width-navBounds.width)<=1:bounds.width>=300 && bounds.width<navBounds.width);
      assert.ok(await galleryButton.evaluate(button=>getComputedStyle(button).backgroundColor==='rgb(25, 75, 59)' && getComputedStyle(button).color==='rgb(255, 255, 255)'));
      await galleryButton.click();
      assert.ok(await device.locator('#works').evaluate(section=>section===document.activeElement));
      assert.ok(await device.locator('#eventAwardsHeading').isVisible());
      if(width>=1024){
        const labels=device.locator('#eventAwards .event-section-label, #eventOverview .event-section-label');
        assert.equal(await labels.count(),2);
        assert.equal(await labels.filter({visible:true}).count(),0);
        const headingMetrics=section=>device.locator(section+' .event-section-heading').evaluate(heading=>{
          const label=heading.querySelector('.event-section-label').getBoundingClientRect();
          const title=heading.querySelector('h3').getBoundingClientRect();
          return [title.x-label.x,title.top-label.bottom];
        });
        await labels.evaluateAll(nodes=>nodes.forEach(node=>{node.textContent='CUSTOM';}));
        const awards=await headingMetrics('#eventAwards');
        assert.ok(Math.abs(awards[0])<=1 && awards[1]>=0);
        assert.deepEqual(await headingMetrics('#eventOverview'),awards);
        await labels.evaluateAll(nodes=>nodes.forEach(node=>{node.textContent='';}));
      }
      await device.locator('#eventOverview summary').click();
      assert.ok(await device.locator('#eventCriteriaHeading').isVisible());
      assert.equal(await device.locator('#event-deadline').isVisible(),false);
      assert.equal(await device.locator('.ornament-entry').isVisible(),false);
      assert.equal(await device.locator('[data-event-banner]').isVisible(),false);
      assert.ok(await device.locator('.ornament-guest').isVisible());
      const ribbon=await device.locator('.ornament-guest').boundingBox();
      const cover=await device.locator('.ornament-poster').boundingBox();
      const center=rect=>rect.x+rect.width/2;
      assert.ok(Math.abs(center(ribbon)-center(cover))<=1);
      if(width<=640){
        const title=await device.locator('.ornament-lettering').boundingBox();
        const gap=ribbon.y-(title.y+title.height);
        const topSpace=title.y-cover.y;
        const bottomSpace=cover.y+cover.height-(ribbon.y+ribbon.height);
        assert.ok(gap>=12 && gap<=19);
        assert.ok(Math.abs(topSpace-bottomSpace)<=1);
      }
      assert.equal(await device.getByText('作品を開くと、ログインなしでリアクションできます。',{exact:true}).count(),0);
      assert.ok(await device.locator('.ornament-poster').evaluate(el=>el.scrollWidth<=el.clientWidth));
      const artwork=await device.evaluate(()=>performance.getEntriesByType('resource')
        .filter(entry=>entry.encodedBodySize>0 && entry.name.includes('/assets/ornament-'))
        .map(entry=>entry.name.split('/').pop()).sort());
      assert.deepEqual(artwork,[
        dpr>=1.5 || width>=1240?'ornament-title-hd.avif':'ornament-title.webp',
        dpr>=1.5?'ornament-tree-hd.avif':'ornament-tree.webp'
      ]);
      if(width===390){
        const dimensions=await device.evaluate(async files=>Promise.all(files.map(async file=>{
          const image=new Image();
          image.src='assets/'+file;
          await image.decode();
          return [image.naturalWidth,image.naturalHeight];
        })),artwork);
        assert.deepEqual(dimensions,[[1303,380],[1536,1024]]);
      }
    }finally{await device.close();}
  }

  const guestContext=await browser.newContext();
  try{
    const guest=await guestContext.newPage();
    const sibling=await guestContext.newPage();
    await guest.goto(origin+'/spool/event/index.html');
    await galleryReady(guest);
    await sibling.goto(origin+'/spool/event/prototype.css');
    const session=JSON.stringify({access_token:token,refresh_token:'mock',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'mock-user'}});
    await sibling.evaluate(session=>sessionStorage.setItem('spool-auth-127',session),session);
    await guest.getByRole('button',{name:'一覧を更新'}).click();
    await galleryReady(guest);
    assert.equal(await authLoads(guest),0);
    assert.equal(await guest.locator('[data-open-submission]:visible').count(),0);
    await sibling.evaluate(session=>{
      localStorage.setItem('spool-auth-127:remember','1');
      localStorage.setItem('spool-auth-127',session);
    },session);
    await guest.reload();
    await galleryReady(guest);
    assert.equal(await authLoads(guest),0);
    assert.equal(await guest.locator('[data-open-submission]:visible').count(),0);

    await sibling.goto(origin+'/spool/');
    await sibling.getByRole('button',{name:'イベント'}).click();
    await galleryReady(sibling);
    assert.equal(sibling.url(),origin+'/spool/event/index.html');
    assert.ok(await sibling.locator('[data-open-submission]:visible').count()>0);
    await sibling.reload();
    await galleryReady(sibling);
    assert.equal(await authLoads(sibling),1);
    const sharedLink=await guestContext.newPage();
    await sharedLink.goto(sibling.url()+'#works');
    await galleryReady(sharedLink);
    assert.equal(await authLoads(sharedLink),0);
    assert.equal(await sharedLink.locator('[data-open-submission]:visible').count(),0);
    await sharedLink.close();
    await Promise.all([sibling.waitForEvent('load'),guest.evaluate(()=>{
      localStorage.removeItem('spool-auth-127');
      const channel=new BroadcastChannel('spool-auth-127');
      channel.postMessage({event:'SIGNED_OUT',session:null});
      channel.close();
    })]);
    await galleryReady(sibling);
    assert.equal(await authLoads(sibling),0);
    assert.equal(await sibling.locator('[data-open-submission]:visible').count(),0);
  }finally{await guestContext.close();}
  const privateGuest=await browser.newPage();
  try{
    await privateGuest.addInitScript(()=>{
      for(const name of ['localStorage','sessionStorage'])
        Object.defineProperty(window,name,{get(){throw new DOMException('Storage unavailable','SecurityError')}});
    });
    await privateGuest.goto(origin+'/spool/event/index.html');
    await galleryReady(privateGuest);
    assert.equal(await authLoads(privateGuest),0);
    assert.equal(await privateGuest.locator('[data-open-submission]:visible').count(),0);
  }finally{await privateGuest.close();}

  assert.equal(await page.getByRole('button',{name:'管理画面',exact:true}).count(),0);
  assert.equal(await page.locator('.prototype-footer span').innerText(),'v'+version);
  assert.equal(await page.locator('#submission[open]').count(),0);
  await page.evaluate(token=>sessionStorage.setItem('spool-auth-127',JSON.stringify({access_token:token,refresh_token:'mock',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'mock-user'}})),token);
  const works=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/works');
  failMemberSessionOnce=true;
  unavailableRoute='/api/reactions';
  await page.goto(origin+'/spool/');
  await page.getByRole('button',{name:'イベント'}).click();
  await page.locator('#gallery-error').waitFor();
  assert.equal(failMemberSessionOnce,false);
  assert.ok(await page.locator('#event-loading').isHidden(), 'Signed-in visitors finish loading works even when the reaction read fails');
  assert.ok(await page.locator('[data-open-submission]:visible').count()>0, 'A reaction outage does not remove posting permission');
  unavailableRoute=undefined;
  await page.getByRole('button',{name:'作品一覧を再読み込み',exact:true}).click();
  await page.locator('#gallery-error').waitFor({state:'hidden'});
  await page.locator('body[data-reactions-loading]').waitFor({state:'detached'});
  await page.waitForFunction(()=>document.querySelector('.prototype-footer #storage-state')?.textContent.includes('サーバーに保存'));
  await works;
  assert.equal(await authLoads(page),1);
  const navigation=page.getByRole('navigation',{name:'イベントページ内の移動'});
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:900});
    assert.equal(await page.locator('.ornament-entry').isVisible(),width<=640);
    assert.equal(await page.locator('[data-event-banner]').isVisible(),width>640);
    if(width<=640){
      const ribbon=await page.locator('.ornament-entry .ornament-message').boundingBox();
      const cover=await page.locator('.ornament-poster').boundingBox();
      assert.ok(ribbon.width>=cover.width*.6 && ribbon.width>ribbon.height*5);
      assert.ok(Math.abs(ribbon.x+ribbon.width/2-cover.x-cover.width/2)<=1);
    }
    assert.deepEqual(await navigation.getByRole('button').allTextContents(),['詳細','各賞','審査','作品一覧']);
  }
  await navigation.getByRole('button',{name:'審査基準へ移動'}).click();
  assert.ok(await page.locator('#eventCriteria').evaluate(section=>section===document.activeElement));
  await page.getByRole('heading',{name:'応募作品はまだありません'}).waitFor();
  assert.ok(seen.includes('/api/session'));assert.ok(seen.includes('/api/works'));
  await page.locator('[data-open-submission]:visible').first().click();
  await page.locator('#work-title').waitFor({state:'visible'});
  assert.deepEqual(await page.locator('#entry-fields > .entry-section > h3').allTextContents(),['作品情報','3Dモデル 必須','写真・モデル画像']);
  await checkEventPanel(page,'#submission','.dialog-body','[data-close-submission]');
  assert.deepEqual(await page.locator('#entry-fields .entry-section').first().locator('input, textarea').evaluateAll(fields=>fields.map(field=>field.name)),['title','author','comment']);
  await page.locator('#post-button').click();
  const missing=page.locator('#entry-field-issues');
  assert.equal(await missing.locator("button").count(),4);
  assert.match(await missing.innerText(),/モデル本体/);
  assert.match(await missing.innerText(),/実物写真かモデル画像/);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'work-title');
  await missing.getByRole('button',{name:'作品への一言を入力してください。'}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'work-comment');
  await missing.getByRole('button',{name:/モデル本体/}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'model-files');
  await page.locator('#work-title').fill('入力案内の確認');
  assert.equal(await missing.locator("button").count(),3);
  await page.locator('#work-comment').fill('3Dモデルが未選択');
  await page.locator('#post-button').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'model-files');
  await page.locator('#work-title').fill('');
  await page.locator('#work-comment').fill('');
  const desktopSize=page.viewportSize();
  const settings=page.locator('#entry-settings');
  await settings.locator('summary').click();
  await page.locator('#background-hex').fill('xyz');
  await settings.locator('summary').click();
  await missing.getByRole('button',{name:/6桁の16進数/}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'background-hex');
  assert.ok(await settings.evaluate(el=>el.open));
  await page.locator('#background-hex').fill('#edf1e7');
  await missing.getByRole('button',{name:/6桁の16進数/}).waitFor({state:'detached'});
  for(const width of [320,390,768,desktopSize.width]){
    await page.setViewportSize({width,height:desktopSize.height});
    const uploads=await page.locator('#submission .upload-grid').evaluate(grid=>{
      const cards=[...grid.querySelectorAll('.file-drop')].map(card=>card.getBoundingClientRect());
      return {fits:grid.scrollWidth<=grid.clientWidth+1,usable:cards.every(card=>card.width>=44&&card.height>=44)};
    });
    assert.ok(uploads.fits&&uploads.usable,'Upload choices at '+width+'px');
    const layout=await settings.evaluate(panel=>{
      const bounds=id=>panel.querySelector('#'+id).getBoundingClientRect();
      const picker=bounds('background-picker'),hex=bounds('background-hex');
      const thumbnail=bounds('entry-thumbnail'),rgb=bounds('background-b');
      return {
        topDifference:Math.abs(picker.top-hex.top),bottomDifference:Math.abs(picker.bottom-hex.bottom),
        fieldsFit:panel.scrollWidth<=panel.clientWidth+1 && rgb.right<=thumbnail.right+1,
        thumbnailAligned:Math.abs(picker.left-thumbnail.left)<=1 && thumbnail.width>hex.width
      };
    });
    assert.ok(layout.topDifference<=1 && layout.bottomDifference<=1 && layout.fieldsFit && layout.thumbnailAligned,
      'Submission settings at '+width+'px: '+JSON.stringify(layout));
  }
  await settings.locator('summary').click();
  await page.setViewportSize(desktopSize);
  const phones=[[320,568],[360,640],[375,667],[390,844],[412,915],[430,932],[480,854],[568,320],[667,375],[844,390],[932,430]];
  for(const [width,height] of phones){
    await page.setViewportSize({width,height});
    await page.locator('#submission .dialog-heading #post-button').waitFor({state:'visible'});
    const checklist=page.locator('#submission .dialog-body .entry-checklist');
    await checklist.waitFor({state:'attached'});
    await checklist.evaluate(el=>{el.open=true;});
    const body=await page.locator('#submission .dialog-body').boundingBox();
    const close=await page.locator('#submission .dialog-heading [data-close-submission]').boundingBox();
    const submit=await page.locator('#post-button').boundingBox();
    assert.ok(body.width>=width-2 && body.height>height*0.65);
    assert.ok(submit.y+submit.height<=body.y+1 && close.y+close.height<=body.y+1 && submit.x+submit.width<=close.x && close.x+close.width<=width);
  }
  await page.setViewportSize(desktopSize);
  await page.locator('#submission .dialog-footer .entry-checklist').evaluate(el=>{el.open=false;});
  const triangle='solid star\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid star';
  const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  assert.equal(await page.locator('#real-photo').evaluate(input=>input.required),false);
  assert.equal(await page.locator('#model-photo').evaluate(input=>input.required),false);
  const settingsToggle=page.locator('#entry-settings > summary');
  const thumbnailSource=page.getByLabel('作品一覧のサムネイル',{exact:true});
  const shadowInput=page.getByLabel('3Dプレビューの影',{exact:true});
  const backgroundHex=page.getByLabel('16進数',{exact:true});
  assert.equal(await settingsToggle.textContent(),'詳細設定');
  assert.ok(await thumbnailSource.isHidden() && await backgroundHex.isHidden());
  await settingsToggle.click();
  assert.equal(await thumbnailSource.inputValue(),'real');
  assert.equal(await shadowInput.inputValue(),'soft');
  const finish=page.locator('#entry-finish');
  assert.equal(await finish.inputValue(),'original');
  for(const value of ['metal','gloss','original','clear'])await finish.selectOption(value);
  await shadowInput.selectOption('strong');
  await backgroundHex.fill('#ecf1e7');
  await settingsToggle.click();
  assert.ok(await backgroundHex.isHidden());
  await page.evaluate(photoSize=>{
    const decode=window.createImageBitmap.bind(window);
    window.postPhotoDecodes=0;
    window.createImageBitmap=(file,...args)=>{
      if(file.size===photoSize && file.type==='image/png'){
        window.postPhotoDecodes++;
        return Promise.reject(new Error('Bitmap decoder unavailable'));
      }
      return decode(file,...args);
    };
  },Buffer.from(png,'base64').length);
  await page.locator('#real-photo').setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('invalid photo')});
  await page.waitForFunction(()=>document.querySelector('#real-photo').validity.customError);
  await page.locator('#real-photo').setInputFiles({name:'photo.png',mimeType:'application/octet-stream',buffer:Buffer.from(png,'base64')});
  await page.locator('#work-title').fill('STL test');
  await page.locator('#work-comment').fill('triangle');
  const modelInput=page.locator('#model-files');
  const preview=page.locator('#submission-viewer canvas');
  await modelInput.setInputFiles([
    {name:'star.gltf',mimeType:'model/gltf+json',buffer:Buffer.from('{"asset":{"version":"2.0"}}')},
    {name:'empty.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(0)}
  ]);
  await page.locator('#entry-model-error').waitFor();
  assert.match(await modelInput.evaluate(input=>input.validationMessage),/empty\.bin.*空/);
  assert.equal(await page.locator('#work-title').inputValue(),'STL test');
  await modelInput.setInputFiles({name:'resource.gltf',mimeType:'model/gltf+json',buffer:Buffer.from(JSON.stringify({asset:{version:'2.0'},buffers:[{uri:'mesh.bin',byteLength:4}]}))});
  await page.locator('#entry-model-error').filter({hasText:'mesh.bin'}).waitFor();
  await page.locator('#post-button').click();
  await missing.getByRole('button',{name:/mesh.bin/}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'model-files');
  const upright=triangle.replace('vertex 0 0 0','vertex 260 380 10').replace('vertex 1 0 0','vertex 262 380 10').replace('vertex 0 1 0','vertex 260 380 20');
  await modelInput.setInputFiles({name:'first.stl',mimeType:'application/octet-stream',buffer:Buffer.from(upright)});
  await preview.waitFor({state:'visible'}).catch(async error=>{
    console.error('STL preview failed',await page.evaluate(()=>({
      status:document.querySelector('#preview-status')?.textContent,
      error:document.querySelector('#entry-model-error')?.textContent,
      webgl2:!!document.createElement('canvas').getContext('webgl2')
    })),errors.slice(-3));
    throw error;
  });
  assert.ok(await page.locator('#entry-model-name').isHidden());
  assert.equal(await page.locator('#entry-model-name').textContent(),'first.glb');
  assert.ok(await page.locator('#entry-model-error').isHidden());
  assert.equal(await page.locator('#entry-created-at').textContent(),'投稿時に記録されます');
  await preview.scrollIntoViewIfNeeded();
  // Verify the image actually captured by the submission preview. WebGL may
  // discard a stationary canvas's drawing buffer after compositing it.
  const captured=page.locator('.file-drop:has(#model-photo) img[src^="blob:"]');
  const firstPreviewUrl=await captured.getAttribute('src');
  const bounds=await captured.evaluate(async img=>{
    await img.decode();
    const image=await createImageBitmap(img);
    const canvas=document.createElement('canvas');
    canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);
    let left=image.width,right=0,top=image.height,bottom=0;
    const background=4*(Math.floor(image.height/2)*image.width+12);
    for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++){
      const i=4*(y*image.width+x);
      if(Math.max(...[0,1,2].map(c=>Math.abs(data[i+c]-data[background+c])))<22)continue;
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    const result={left,right,top,bottom,width:image.width,height:image.height};
    image.close();
    return result;
  });
  assert.ok(bounds.bottom-bounds.top>bounds.height*0.5 && bounds.bottom-bounds.top>bounds.right-bounds.left,JSON.stringify(bounds));
  assert.ok(bounds.left>0 && bounds.right<bounds.width-1 && bounds.top>0 && bounds.bottom<bounds.height-1,JSON.stringify(bounds));
  await page.locator('[data-clear="model-files"]').click();
  await preview.waitFor({state:'hidden'});
  await settingsToggle.click();
  await finish.selectOption('original');
  await settingsToggle.click();
  const glossy = await colorGlb(page);
  const broken = Buffer.from(glossy.buffer);
  const pngSignature = broken.indexOf(Buffer.from([137,80,78,71,13,10,26,10]));
  assert.ok(pngSignature >= 0);
  broken.fill(0,pngSignature,pngSignature+8);
  await modelInput.setInputFiles({...glossy,buffer:broken});
  await page.waitForFunction(() => document.querySelector('#preview-status').textContent.includes('モデルの色を指定する画像'));
  const damagedModelMessage=await page.locator('#preview-status').textContent();
  assert.equal(await modelInput.evaluate(input=>input.validationMessage),damagedModelMessage);
  await page.locator('#post-button').click();
  await missing.getByRole('button',{name:/モデルの色を指定する画像/}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'model-files');
  await modelInput.setInputFiles(glossy);
  await page.waitForFunction(previous => {
    const img=document.querySelector('.file-drop:has(#model-photo) img');
    return img?.src.startsWith('blob:') && img.src!==previous && !img.hidden;
  },firstPreviewUrl);
  const thumbnailColors = await visibleSwatches(captured);
  assert.ok(thumbnailColors.every(count => count > 100),'Preview RGB pixel counts: '+thumbnailColors);
  const changedShot=async action=>{
    const previous=await captured.getAttribute('src');
    await action();
    await page.waitForFunction(old=>{
      const image=document.querySelector('.file-drop:has(#model-photo) img');
      return image?.src.startsWith('blob:')&&image.src!==old&&image.complete;
    },previous,{timeout:8000});
  };
  await settingsToggle.click();
  await changedShot(()=>backgroundHex.fill('#365143'));
  const corner=await captured.evaluate(async img=>{
    await img.decode();
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.drawImage(img,0,0);
    return [...ctx.getImageData(0,0,1,1).data].slice(0,3);
  });
  assert.deepEqual(corner,[54,81,67]);
  await changedShot(()=>backgroundHex.fill('#ecf1e7'));
  await changedShot(()=>finish.selectOption('metal'));
  await changedShot(()=>finish.selectOption('original'));
  await settingsToggle.click();
  console.log('PASS automatic image refreshed after background and material changes');
  const finishes=new Set();
  for(const value of ['original','metal','gloss','clear']){
    await finish.selectOption(value,{force:true});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    finishes.add((await preview.screenshot()).toString('base64'));
  }
  assert.equal(finishes.size,4,'Four live finishes must render differently');
  await finish.selectOption('original',{force:true});
  const pastels=await pastelGlb(page);
  const glossyUrl=await captured.getAttribute('src');
  await modelInput.setInputFiles(pastels.file);
  await page.waitForFunction(previous=>{
    const img=document.querySelector('.file-drop:has(#model-photo) img');
    return img?.src.startsWith('blob:') && img.src!==previous && !img.hidden;
  },glossyUrl);
  const pastelPixels=await checkPastelPixels(captured,pastels.palette);
  assert.ok(pastelPixels.every(count=>count>50),'Matte material / vertex / texture colors: '+pastelPixels);
  await modelInput.setInputFiles([{name:'star.STL',mimeType:'application/octet-stream',buffer:Buffer.from(triangle)},glossy,pastels.file]);
  await preview.waitFor({state:'visible'});
  const prompts=[], choices=[false,true,false,true,true];
  page.on('dialog',async dialog=>{
    prompts.push(dialog.message());
    if(choices.shift())await dialog.accept();else await dialog.dismiss();
  });
  await page.context().setOffline(true);
  try{
    await page.locator('#post-button').click();
    assert.match(await page.locator('#submission-error').innerText(),/オフライン/);
    assert.equal(await modelInput.evaluate(input=>input.files.length),3);
    assert.equal(prompts.length,0);
  }finally{await page.context().setOffline(false)}
  for(const count of [1,3]){
    await page.locator('#post-button').click();
    assert.equal(prompts.length,count);
    assert.equal(await page.locator('#submission').isVisible(),true);
    assert.equal(await page.locator('#work-title').inputValue(),'STL test');
    assert.deepEqual([...documents.keys()],['settings/operations.json']);
  }
  const photoDecodes=await page.evaluate(()=>window.postPhotoDecodes);
  assert.ok(photoDecodes>0,'Selected photo is prepared before posting');
  // A waking tab can miss the first authorization request. Retry only that read.
  await page.evaluate(()=>{
    navigator.serviceWorker.addEventListener('message',function missFirst(event){
      if(event.data!=='event-authorization')return;
      event.stopImmediatePropagation();
      window.missedAuthorization=true;
      navigator.serviceWorker.removeEventListener('message',missFirst,true);
    },true);
  });
  const postsBefore=seen.filter(route=>route==='/api/works').length;
  const submitted=page.waitForResponse(r=>r.url().endsWith('/api/works')&&r.request().method()==='POST');
  await page.locator('#post-button').click();
  assert.ok(await page.locator('#work-title').isDisabled());
  assert.ok(await page.locator('#submission .dialog-heading [data-close-submission]').isDisabled());
  assert.ok(await page.locator('#entry-fields').evaluate(fields=>fields.inert));
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#submission').isVisible());
  resumeSubmission();
  const response=await submitted;
  assert.equal(response.status(),201);
  assert.equal(await page.evaluate(()=>window.missedAuthorization),true);
  assert.equal(seen.filter(route=>route==='/api/works').length,postsBefore+1);
  assert.equal(await page.evaluate(()=>window.postPhotoDecodes),photoDecodes,'Saving reuses the prepared photo');
  assert.equal((await response.json()).work.model.root,'star.glb');
  assert.equal((await response.json()).work.modelView.thumbnailSource,'real');
  assert.equal((await response.json()).work.modelView.surfaceFinish,'original');
  assert.equal((await response.json()).work.modelView.shadowStrength,'strong');
  assert.equal((await response.json()).work.backgroundColor.toLowerCase(),'#ecf1e7');
  assert.equal(prompts.length,5);
  assert.match(prompts[0],/glTF.*GLB/);
  const workId=(await response.json()).work.id;
  const uploaded=await page.evaluate(async()=>{
    const form=new FormData(), filename='star.gltf';
    form.set('metadata',JSON.stringify({title:'星',author:'',comment:'飾り',root:filename,files:[filename]}));
    for(const key of ['real','image']){
      const canvas=document.createElement('canvas');
      canvas.width=key==='real'?80:40;
      canvas.height=key==='real'?40:80;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle=key==='real'?'#236548':'#3c5786';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#ffffff';
      ctx.fillRect(2,2,canvas.width-4,canvas.height-4);
      form.set(key,await new Promise(resolve=>canvas.toBlob(resolve)),key+'.png');
    }
    const vertices=new Float32Array([0,0,0,1,0,0,0,1,0]);
    const uri='data:application/octet-stream;base64,'+btoa(String.fromCharCode(...new Uint8Array(vertices.buffer)));
    const triangle={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
      meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:vertices.byteLength,uri}],
      bufferViews:[{buffer:0,byteLength:vertices.byteLength}],
      accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}]};
    form.set('model-0',new Blob([JSON.stringify(triangle)]),filename);
    const response=await new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();xhr.open('POST','/api/works');xhr.responseType='json';
      xhr.onload=()=>xhr.status===201?resolve(xhr.response):reject(Error('Upload '+xhr.status));xhr.onerror=()=>reject(Error('Upload failed'));xhr.send(form);
    });
    const image=new Image();image.src='/api/files/'+response.work.id+'/image';
    await image.decode();
    const manifest=await (await fetch('/api/works/'+response.work.id+'/model')).json();
    const model=await (await fetch(manifest.files[0].url)).json();
    return {id:response.work.id,imageWidth:image.naturalWidth,modelVersion:model.asset.version};
  });
  assert.ok(uploaded.imageWidth>0);assert.equal(uploaded.modelVersion,'2.0');
  const primaryImage='/api/files/'+uploaded.id+'/image';
  unavailableRoute=primaryImage;
  await page.getByRole('button',{name:'一覧を更新'}).click();
  const starThumbnail=page.locator('.work-card').filter({hasText:'星'}).locator('img');
  await starThumbnail.waitFor();
  await page.waitForFunction(id=>{
    const image=document.querySelector('[data-work-id="'+id+'"] img');
    return image?.naturalWidth>0 && new URL(image.src).pathname.endsWith('/real');
  },uploaded.id,{timeout:5000});
  assert.equal(await starThumbnail.getAttribute('alt'),'星の実物写真');
  assert.equal(await starThumbnail.evaluate(img=>getComputedStyle(img).backgroundColor),'rgb(35, 101, 72)');
  const primaryReads=()=>seen.filter(route=>route===primaryImage).length;
  const failedReadsBeforeSort=primaryReads();
  await page.locator('#sort-direction').click();
  await starThumbnail.evaluate(image=>image.decode());
  assert.equal(primaryReads(),failedReadsBeforeSort);
  await page.locator('#sort-direction').click();

  const gallerySearch=page.getByRole('searchbox',{name:'作品検索'});
  await gallerySearch.fill('no-matching-work');
  await page.locator('#search-empty').waitFor();
  await gallerySearch.fill('');
  await starThumbnail.waitFor();
  await page.waitForFunction(id=>document.querySelector('[data-work-id="'+id+'"] img')?.naturalWidth>0,uploaded.id);
  assert.equal(primaryReads(),failedReadsBeforeSort,'clearing a search must reuse the loaded fallback thumbnail');

  // Simulate older records and unavailable files in the in-memory event store.
  const starKey='works/'+uploaded.id+'.json';
  const originalStar=await documents.get(starKey).json();
  const starCard=page.locator('.work-card').filter({hasText:'星'});
  unavailableRoute='/api/files/'+uploaded.id+'/real';
  const refresh=page.getByRole('button',{name:'一覧を更新'});
  await bucket.put(starKey,JSON.stringify({...originalStar,version:2,modelView:{thumbnailSource:'model',hasModelImage:false}}));
  await refresh.click();
  await page.waitForFunction(id=>{
    const image=document.querySelector('[data-work-id="'+id+'"] img');
    return image?.hidden && image.getAttribute('src')?.endsWith('/real?v=2');
  },uploaded.id);
  assert.ok(await starCard.isVisible());
  assert.equal(primaryReads(),failedReadsBeforeSort);
  await starCard.click();
  assert.ok(await page.locator('[data-media=image]').isHidden());
  await page.locator('#close-detail').click();

  await bucket.put(starKey,JSON.stringify({...originalStar,version:3,modelView:{thumbnailSource:'real'}}));
  await refresh.click();
  await page.waitForFunction(id=>{
    const image=document.querySelector('[data-work-id="'+id+'"] img');
    return image?.naturalWidth>0 && image.getAttribute('src')?.endsWith('/image?v=3');
  },uploaded.id);
  assert.equal(await starThumbnail.getAttribute('alt'),'星のモデル画像');
  assert.equal(await starThumbnail.evaluate(img=>getComputedStyle(img).backgroundColor),'rgb(60, 87, 134)');

  await bucket.put(starKey,JSON.stringify(originalStar));
  unavailableRoute=undefined;
  await page.getByRole('button',{name:'一覧を更新'}).click();
  await page.waitForFunction(id=>{
    const image=document.querySelector('[data-work-id="'+id+'"] img');
    return image?.naturalWidth>0 && image.getAttribute('src')?.endsWith('/image?v=1');
  },uploaded.id);
  assert.equal(await starThumbnail.getAttribute('alt'),'星のモデル画像');
  assert.equal(await starThumbnail.evaluate(img=>getComputedStyle(img).backgroundColor),'rgb(60, 87, 134)');
  const priorities=await page.locator('#gallery').evaluate(gallery=>{
    const columns=getComputedStyle(gallery).gridTemplateColumns.split(' ').length;
    return [...gallery.querySelectorAll('img')].slice(0,columns).map(img=>[img.loading,img.fetchPriority]);
  });
  assert.ok(priorities.length>=2 && priorities.every(([loading,priority])=>loading==='eager' && priority==='high'));
  let releaseCover;
  heldCover={path:primaryImage,promise:new Promise(resolve=>{releaseCover=resolve})};
  const beforePending=primaryReads();
  try{
    await bucket.put(starKey,JSON.stringify({...originalStar,version:4}));
    await refresh.click();
    await page.waitForFunction(id=>document.querySelector('[data-work-id="'+id+'"] img')?.getAttribute('src')?.endsWith('/image?v=4'),uploaded.id);
    const pendingImage=await starThumbnail.elementHandle();
    await gallerySearch.fill('no-matching-work');
    await page.locator('#search-empty').waitFor();
    await gallerySearch.fill('');
    assert.ok(await starThumbnail.evaluate((image,oldImage)=>image===oldImage,pendingImage));
    await pendingImage.dispose();
  }finally{
    releaseCover();
    heldCover=undefined;
  }
  await starThumbnail.evaluate(image=>image.decode());
  assert.equal(primaryReads(),beforePending+1,'Search should not start a second copy of a pending image request');
  const realCover=page.locator('.work-card').filter({hasText:'STL test'}).locator('img');
  assert.match(await realCover.getAttribute('src'),/\/thumb(?:\?|$)/);
  assert.equal(await realCover.getAttribute('alt'),'STL testの実物写真');
  const search=page.getByRole('searchbox',{name:'作品検索'});
  assert.equal(await search.getAttribute('placeholder'),'作品を検索');
  await search.fill('no-matching-work');
  await page.locator('#search-empty').waitFor();
  assert.equal(await page.locator('.work-card:visible').count(),0);
  await search.fill('triangle');
  assert.deepEqual(await page.locator('.work-card:visible strong').allTextContents(),['STL test']);
  await search.fill('STL test');
  assert.equal(await page.locator('.work-card:visible').count(),1);
  const clearSearch=page.getByRole('button',{name:'検索をクリア'});
  await clearSearch.click();
  assert.equal(await search.inputValue(),'');
  assert.ok(await clearSearch.isHidden());
  assert.ok(await search.evaluate(input=>document.activeElement===input));
  await search.fill('no-matching-work');
  await search.press('Escape');
  assert.equal(await search.inputValue(),'');
  assert.ok(await page.locator('#search-empty').isHidden());
  await page.locator('#sort-by').selectOption('reactions');
  await page.locator('#sort-direction').click();
  assert.match(await page.locator('#sort-direction').getAttribute('aria-label'),/^現在は昇順/);

  const retryModel=page.getByRole('button',{name:'3Dモデルを再読み込み'});
  await realCover.evaluate(image=>image.decode());
  unavailableRoute='/api/works/'+workId+'/model';
  const initialModel=page.waitForRequest(request=>
    new URL(request.url()).pathname==='/api/files/'+workId+'/model-0');
  initialModel.catch(()=>{});
  let releaseDetailPhoto;
  heldCover={path:'/api/files/'+workId+'/real',promise:new Promise(resolve=>{releaseDetailPhoto=resolve})};
  try{
    await page.locator('.work-card').filter({hasText:'STL test'}).click();
    await page.locator('#detail-poster').waitFor({state:'visible'});
    await page.locator('[data-media=real]').click();
    await page.locator('#detail-photo-poster').waitFor({state:'visible'});
    assert.equal(await page.locator('[data-media=real]').getAttribute('aria-pressed'),'true');
  }finally{releaseDetailPhoto();heldCover=undefined}
  await page.locator('#detail-photo-img').evaluate(image=>image.decode());
  assert.ok(await page.locator('#detail-photo-poster').isHidden());
  await page.locator('[data-media=model]').click();
  await retryModel.waitFor({timeout:5000});
  await initialModel; // The initial model download does not wait for a successful manifest.
  await page.locator('[data-media=real]').click();
  assert.ok(await retryModel.isHidden());
  await page.locator('[data-media=model]').click();
  unavailableRoute=undefined;
  await retryModel.click();
  await page.locator('#viewer canvas').waitFor({state:'visible'});
  const desktopHint=page.locator('#viewer .model-gesture-hint');
  assert.ok(await desktopHint.locator('.model-gesture-mouse').isVisible());
  assert.equal(await desktopHint.evaluate(node=>getComputedStyle(node).pointerEvents),'none');
  await page.locator('#viewer').dispatchEvent('pointerdown',{pointerType:'mouse'});
  assert.equal(await desktopHint.count(),0);
  assert.ok(await retryModel.isHidden());
  assert.ok(await page.locator('#work-metadata').isHidden());
  assert.deepEqual(await page.locator('#detail-model-select option').allTextContents(),['モデル 1','モデル 2','モデル 3']);
  assert.equal(await page.locator('#work-detail .local-only').isVisible(),false);
  assert.ok(await page.locator('#detail-author').isHidden());
  await checkEventPanel(page,'#work-detail','.dialog-body','#close-detail');
  for(const [width,height] of [...phones,[768,1024],[820,1180],[1024,1366],[1366,1024],[1440,900],[320,568]]){
    const viewport={width,height};
    await page.setViewportSize(viewport);
    const wideDetail=width>1100 || (width>=961 && width>height);
    // Resizing the viewport schedules a media-query change before the next paint.
    const reactionPanel=wideDetail ? '.detail-reaction-slot > #detail-reactions' : '#work-detail > #detail-reactions';
    await page.locator(reactionPanel).waitFor({state:'visible'});
    const layout=await page.locator('#work-detail .dialog-body').evaluate(body=>({
      width:body.clientWidth,contentWidth:body.scrollWidth,height:body.clientHeight,contentHeight:body.scrollHeight,
      viewer:document.querySelector('#viewer').clientHeight
    }));
    if(process.env.SPOOL_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SPOOL_SCREENSHOT_DIR,'work-detail-'+viewport.width+'.png')});
    if(width<=760 || (width<=960 && height<=500)){
      const fits=await page.locator('#detail-reactions button').evaluateAll(buttons=>buttons.length>0 && buttons.every(button=>{
        const box=button.getBoundingClientRect();
        return box.height>=54 && box.left>=0 && box.right<=innerWidth && button.scrollWidth<=button.clientWidth+1;
      }));
      assert.ok(fits,'Reaction button size and label fit at '+width+'×'+height);
    }
    if(width<=760 && height>width){
      const labelsFit=await page.locator('#detail-reactions .reaction-button > span:nth-child(2)').evaluateAll(labels=>
        labels.every(label=>label.offsetHeight<=Math.ceil(parseFloat(getComputedStyle(label).lineHeight))));
      assert.ok(labelsFit,'Default reaction names should fit on one line at '+width+'px');
    }
    if(width>=701 && width<=1100 && height>width){
      const stage=await page.locator('.media-stage').boundingBox();
      const title=await page.locator('#detail-title').boundingBox();
      assert.ok(stage.width>=layout.width*0.9 && title.y>=stage.y+stage.height);
    }
    if(wideDetail){
      const reaction=await page.locator('#detail-reactions button').first().boundingBox();
      const reactions=await page.locator('#detail-reactions').boundingBox();
      const title=await page.locator('#detail-title').boundingBox();
      const stage=await page.locator('.media-stage').boundingBox();
      assert.ok(reaction.height>=76 && reactions.x>=stage.x+stage.width && reactions.y>=title.y+title.height);
      assert.equal(await page.locator('.dialog-heading > .detail-navigation + #close-detail').count(),1);
      for(const id of ['#detail-author','#detail-comment']){
        assert.ok(await page.locator(id).evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=20));
      }
    }
    const stableReactions=await page.locator('#detail-comment').evaluate(comment=>{
      const body=comment.closest('.dialog-body'),scroll=body.scrollTop;
      const text=comment.textContent,buttons=[...document.querySelectorAll('#detail-reactions button')];
      const boxes=()=>buttons.map(button=>{const {x,y,width,height}=button.getBoundingClientRect();return [x,y,width,height]});
      comment.textContent='星です。';
      const short=boxes();
      comment.textContent='クリスマスツリーを飾る星のオーナメントです。'.repeat(120);
      const notes=comment.closest('.detail-notes');
      notes.scrollTop=notes.scrollHeight;
      body.scrollTop=body.scrollHeight;
      const long=boxes();
      const footer=document.querySelector('#detail-reactions').getBoundingClientRect();
      const bounds=comment.closest('dialog').getBoundingClientRect();
      const inSidebar=!!document.querySelector('.detail-reaction-slot #detail-reactions');
      const fixed=inSidebar
        ? footer.top>=bounds.top && footer.bottom<=bounds.bottom && notes.scrollTop>0
        : footer.top>=body.getBoundingClientRect().bottom-1 && Math.abs(footer.bottom-bounds.bottom)<=2;
      comment.textContent=text;body.scrollTop=scroll;
      return fixed && short.every((box,i)=>box.every((value,j)=>Math.abs(value-long[i][j])<1));
    });
    assert.ok(stableReactions,'Comment length shifted reactions at '+width+'×'+height);
    console.log('Work detail',viewport,layout);
    assert.ok(layout.contentWidth<=layout.width+1 && layout.viewer>=150);
    if(height>=844 && width>=390)assert.ok(layout.contentHeight<=layout.height+1);
  }
  const title=page.locator('#detail-title'),comment=page.locator('#detail-comment');
  assert.equal(await page.locator('.work-description > h2 + #detail-author').count(),1);
  assert.equal(await page.locator('.detail-layout > .detail-utilities:last-child > #viewer-help').count(),1);
  const originalTitle=await title.textContent(),originalComment=await comment.textContent();
  await title.evaluate(el=>el.textContent='冬のオーナメント'.repeat(10));
  await comment.evaluate(el=>el.textContent='雪の結晶の重なりを表現しました。'.repeat(25));
  assert.ok(await title.evaluate(el=>el.scrollHeight<=el.clientHeight+1));
  assert.ok(await page.locator('#work-detail .dialog-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await title.evaluate((el,text)=>el.textContent=text,originalTitle);
  await comment.evaluate((el,text)=>el.textContent=text,originalComment);
  await page.setViewportSize(desktopSize);
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>{
    const title=document.querySelector('#detail-title').getBoundingClientRect();
    const media=document.querySelector('#work-detail .media-stage').getBoundingClientRect();
    return title.bottom<=media.top;
  });
  await page.setViewportSize(desktopSize);
  const reads=()=>seen.filter(route=>route.startsWith('/api/files/'+workId+'/model')).length;
  // The failed manifest may cancel its speculative download before it finishes.
  // The retry then makes exactly one fresh request, without duplicating reads.
  assert.ok(reads()>=1 && reads()<=2);
  stalledModelRoute='/api/files/'+workId+'/model-1';
  await page.evaluate(()=>{
    const schedule=window.setTimeout;
    window.setTimeout=(callback,delay,...args)=>schedule(callback,delay===30000?500:delay,...args);
    window.restoreModelTimer=()=>{window.setTimeout=schedule};
  });
  try{
    await page.locator('#detail-model-select').selectOption('second.glb');
    await retryModel.waitFor({timeout:3000});
    assert.match(await page.locator('#viewer-status').textContent(),/受信が止まりました/);
  }finally{
    stalledModelRoute=undefined;
    stalledModelResponse?.end();
    stalledModelResponse=undefined;
    await page.evaluate(()=>window.restoreModelTimer());
  }
  const failedReads=reads();
  const compressedDetail=page.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.pathname==='/api/files/'+workId+'/model-1' && url.searchParams.get('transfer')==='gzip' &&
      response.headers()['content-type']==='application/gzip';
  });
  await retryModel.click();
  await compressedDetail;
  await page.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  assert.equal(await page.locator('#detail-model-select').inputValue(),'second.glb');
  const detailCanvas = page.locator('#viewer canvas');
  const detailColors = await visibleSwatches(detailCanvas,await detailCanvas.screenshot());
  assert.ok(detailColors.every(count => count > 100),'Published work RGB pixel counts: '+detailColors);
  assert.ok(await page.evaluate(()=>window.eventDetailTextureResizes.includes(2048)),
    'The device-limited detail preview uses a smaller texture and retains its colors');
  assert.equal(reads(),failedReads+1);
  const beforeRecovery=await detailCanvas.elementHandle();
  await detailCanvas.evaluate(canvas=>{
    canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
  });
  await page.waitForFunction(canvas=>{
    const current=document.querySelector('#viewer canvas');
    return current && current!==canvas && !document.querySelector('#reset-view').disabled;
  },beforeRecovery);
  await beforeRecovery.dispose();
  assert.equal(reads(),failedReads+1,'Automatic recovery should reuse the downloaded model');
  await detailCanvas.evaluate(canvas=>{
    canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
  });
  await retryModel.waitFor();
  assert.match(await page.locator('#viewer-status').textContent(),/3D表示が中断/);
  assert.ok(await page.locator('#reset-view').isDisabled());
  await retryModel.click();
  await detailCanvas.waitFor({state:'visible'});
  await page.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  assert.equal(await page.locator('#detail-model-select').inputValue(),'second.glb');
  assert.equal(reads(),failedReads+1,'Recovering the renderer should reuse the downloaded model');
  await page.locator('#detail-model-select').selectOption('star.glb');
  await page.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  assert.equal(reads(),failedReads+1);
  await page.locator('#detail-model-select').selectOption('pastels.glb');
  await page.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  const detailPastels=await checkPastelPixels(detailCanvas,pastels.palette,await detailCanvas.screenshot());
  assert.ok(detailPastels.every(count=>count>50),'Work detail pastel colors: '+detailPastels);
  await page.locator('#detail-model-select').selectOption('star.glb');
  await page.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  const retryPhoto=page.getByRole('button',{name:'画像を再読み込み'});
  stalledModelRoute='/api/files/'+workId+'/image';
  await page.evaluate(()=>{
    const schedule=window.setTimeout;
    window.setTimeout=(callback,delay,...args)=>schedule(callback,delay===45000?1000:delay,...args);
    window.restorePhotoTimer=()=>{window.setTimeout=schedule};
  });
  try{
    await page.locator('[data-media=image]').click();
    await page.locator('#detail-photo-loading').waitFor({timeout:800});
    await retryPhoto.waitFor({timeout:3000});
  }finally{
    stalledModelRoute=undefined;
    stalledModelResponse?.end();
    stalledModelResponse=undefined;
    await page.evaluate(()=>window.restorePhotoTimer());
  }
  failPhoto=true;
  await page.locator('[data-media=image]').click();
  await retryPhoto.waitFor({timeout:3000});
  await page.locator('[data-media=real]').click();
  await page.locator('#detail-photo-img').evaluate(image=>image.decode());
  assert.equal(await retryPhoto.isVisible(),false);
  await page.locator('[data-media=image]').click();
  await retryPhoto.waitFor();
  failPhoto=false;
  const attempts=seen.filter(route=>route==='/api/files/'+workId+'/image').length;
  await retryPhoto.click();
  await page.locator('#detail-photo-img').evaluate(image=>image.decode());
  assert.equal(await retryPhoto.isVisible(),false);
  for(const media of ['real','image','real']){
    await page.locator('[data-media='+media+']').click();
    await page.locator('#detail-photo-img').evaluate(image=>image.decode());
    assert.equal(await page.locator('#detail-model-select').isVisible(),false);
  }
  assert.equal(seen.filter(route=>route==='/api/files/'+workId+'/image').length,attempts+1);
  const group=page.locator('#detail-reactions');
  await group.locator('button').first().waitFor();
  const burst=await group.evaluate(node=>{
    const [like,idea]=node.querySelectorAll('button');
    for(let i=0;i<14;i++)(i%2===0?like:idea).click();
    return [like.querySelector('.reaction-count').textContent,idea.querySelector('.reaction-count').textContent,like.disabled];
  });
  assert.deepEqual(burst,['7','6',true]);
  await page.locator('#close-detail').click();
  await page.locator('.work-card').filter({hasText:'星'}).click();
  const otherReaction=group.locator('button').first();
  await otherReaction.waitFor();
  assert.ok(await otherReaction.isEnabled());
  await otherReaction.click();
  assert.equal(await otherReaction.locator('.reaction-count').textContent(),'1');
  resumeReactions();
  await page.waitForFunction(()=>!document.querySelector('#detail-reactions button').disabled);
  for(let attempt=0;attempt<100;attempt++){
    const saved=await documents.get('reactions/'+workId+'.json')?.json();
    if(saved?.counts?.idea===6 && saved.counts.like===7)break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  const record=await documents.get('reactions/'+workId+'.json').json();
  assert.deepEqual(record.counts,{like:7,idea:6});
  assert.equal(seen.filter(route=>route==='/api/works/'+workId+'/reactions').length,13);
  await page.locator('#close-detail').click();
  const manage=page.getByRole('button',{name:'管理画面',exact:true});
  assert.equal(await manage.count(),0);
  assert.ok(await page.locator('#admin-panel').evaluate(panel=>panel.inert && !panel.open));
  const prior=await documents.get('works/'+workId+'.json').json();
  const missingImageKey='files/'+workId+'/'+prior.assetRevision+'/image';
  assert.ok(documents.delete(missingImageKey));
  administrator=true;
  await page.getByRole('button',{name:'一覧を更新'}).click();
  await manage.waitFor();
  const galleryActions=page.locator('.gallery-heading-actions');
  assert.deepEqual(await galleryActions.getByRole('button').allTextContents(),['管理画面','作品を投稿 ＋']);
  for(const width of [280,320,390,820,1440]){
    await page.setViewportSize({width,height:844});
    const [admin,post]=await Promise.all([manage.boundingBox(),galleryActions.locator('[data-open-submission]').boundingBox()]);
    assert.ok(admin.x>=0 && admin.x+admin.width<=post.x && post.x+post.width<=width);
    assert.ok(Math.abs(admin.y+admin.height/2-post.y-post.height/2)<=1);
  }
  await page.setViewportSize(desktopSize);
  await manage.click();
  await page.locator('#admin-panel[open]').waitFor();
  await page.locator('[data-admin-tab="reaction-history"]').click();
  const reactionPanel=page.locator('#admin-reaction-history');
  const workHistoryRows=reactionPanel.locator('#reaction-history-work-table tbody tr');
  await workHistoryRows.first().waitFor();
  assert.ok(await workHistoryRows.count()>1);
  const chartCanvas=reactionPanel.locator('#reaction-history-canvas');
  assert.ok(await chartCanvas.isVisible());
  const firstSeries=reactionPanel.locator('#reaction-history-legend button').first();
  await firstSeries.click();
  assert.equal(await firstSeries.getAttribute('aria-pressed'),'false');
  await firstSeries.click();
  await chartCanvas.hover();
  assert.ok((await reactionPanel.locator('#reaction-history-canvas + output').textContent()).includes('2026-'));
  const download=page.waitForEvent('download');
  await reactionPanel.getByRole('button',{name:'CSVを保存'}).click();
  const report=await download;
  assert.match(report.suggestedFilename(),/\.csv$/);
  assert.ok((await readFile(await report.path(),'utf8')).includes('期間順位'));
  assert.equal(await reactionPanel.locator('#reaction-history-received').innerText(),'+9 件');
  assert.equal(await reactionPanel.locator('#reaction-history-closing').innerText(),'24 件');
  await reactionPanel.locator('#reaction-history-mode').selectOption('total');
  assert.ok(await reactionPanel.locator('#reaction-history-plot').isVisible());
  await reactionPanel.locator('#reaction-history-from').fill('2026-12-06');
  await reactionPanel.locator('#reaction-history-from').dispatchEvent('change');
  assert.equal(await reactionPanel.locator('#reaction-history-received').innerText(),'+8 件');
  await workHistoryRows.first().getByRole('button').click();
  assert.equal(await reactionPanel.locator('#reaction-history-from').inputValue(),'2026-12-06');
  await reactionPanel.locator('#reaction-history-clear').click();
  const historyRows=reactionPanel.locator('#reaction-history-table tbody tr');
  const historyGraph=reactionPanel.locator('#reaction-history-plot li');
  const historyStatus=reactionPanel.locator('#reaction-history-status');
  await historyRows.first().waitFor();
  assert.equal(await historyStatus.innerText(),'3日分を表示');
  assert.equal(await historyGraph.count(),3);
  assert.match(await historyRows.first().innerText(),/22（現在）/);
  assert.equal(await reactionPanel.locator('#reaction-history-opening').innerText(),'15 件');
  assert.equal(await reactionPanel.locator('#reaction-history-received').innerText(),'+7 件');
  assert.equal(await reactionPanel.locator('#reaction-history-closing').innerText(),'22 件');
  await reactionPanel.getByRole('button',{name:'直近7日'}).click();
  assert.equal(await reactionPanel.locator('#reaction-history-from').inputValue(),'2026-12-05');
  assert.equal(await reactionPanel.locator('#reaction-history-to').inputValue(),'2026-12-07');
  await reactionPanel.locator('#reaction-history-sort').selectOption('increase');
  assert.match(await historyRows.first().innerText(),/2026-12-06/);
  await reactionPanel.locator('#reaction-history-group').selectOption('week');
  assert.equal(await historyRows.count(),2);
  assert.match(await historyRows.first().innerText(),/2026-12-05 〜 2026-12-06/);
  await reactionPanel.locator('#reaction-history-from').fill('2026-12-07');
  await reactionPanel.locator('#reaction-history-from').dispatchEvent('change');
  assert.equal(await historyRows.count(),1);
  await reactionPanel.locator('#reaction-history-metric').selectOption('closing');
  assert.match(await historyGraph.first().getAttribute('aria-label'),/22件/);
  assert.equal(await historyGraph.first().locator('strong').innerText(),'22');
  assert.equal(await reactionPanel.locator('#reaction-history-opening').innerText(),'20 件');
  assert.equal(await reactionPanel.locator('#reaction-history-received').innerText(),'+2 件');
  await reactionPanel.locator('#reaction-history-clear').click();
  assert.equal(await historyRows.count(),2);
  for(const tab of ['access','content','reactions','trash','backups','history','works']){
    await page.locator('[data-admin-tab="'+tab+'"]').click();
    await page.locator('#admin-'+tab).waitFor();
    await checkEventPanel(page,'#admin-panel','.admin-main','#admin-close');
    if(tab==='works'){
      await page.locator('#admin-sort').selectOption('reactions');
      const counts=await page.locator('#admin-work-list .admin-work-date').allTextContents();
      const totals=counts.map(label=>Number(label.match(/リアクション (\d+)件/)[1]));
      assert.ok(totals.length>0);
      assert.deepEqual(totals,[...totals].sort((a,b)=>b-a));
      await page.locator('#admin-sort').selectOption('updated');
      await page.locator('#admin-work-kind').selectOption('demo');
      assert.equal(await page.locator('.admin-work-row').filter({hasText:'STL test'}).count(),0);
      await page.locator('#admin-work-kind').selectOption('submitted');
      await page.locator('.admin-work-row').filter({hasText:'STL test'}).waitFor();
      await page.locator('#admin-search').fill('STL test');
      await page.getByText('表示中の作品を集計',{exact:true}).click();
      const download=page.waitForEvent('download');
      await page.locator('#work-report-download').click();
      const csv=await readFile(await (await download).path(),'utf8');
      assert.ok(csv.startsWith('\uFEFF"作品名"'));
      assert.match(csv,/\r\n"STL test",/);
      assert.equal(csv.trimEnd().split('\r\n').length,2);
      await page.locator('#admin-search').fill('no-such-entry');
      assert.ok(await page.locator('#work-report-download').isDisabled());
      await page.locator('#admin-search').fill('');
      await page.getByText('表示中の作品を集計',{exact:true}).click();
      await page.locator('#admin-work-kind').selectOption('all');
    }
    if(tab==='access'){
      const permission=page.locator('#edit-account-list input');
      await permission.waitFor();
      await page.locator('#edit-account-search').fill('NO-MATCH');
      assert.ok(await permission.isHidden());
      await page.locator('#edit-account-search').fill('ANOTHER');
      await page.locator('#edit-account-filter').selectOption('denied');
      assert.ok(await permission.isHidden());
      await page.locator('#edit-account-filter').selectOption('all');
      // Return to the account list before the server has finished revoking access.
      let finishPermissionSave;
      permissionSave=new Promise(resolve=>{finishPermissionSave=resolve});
      const revoke=page.waitForResponse(r=>r.url().endsWith('/edit-access/accounts') && r.request().method()==='PUT');
      try{
        await permission.uncheck();
        await page.locator('[data-admin-tab="works"]').click();
        await page.locator('[data-admin-tab="access"]').click();
        await page.locator('#edit-account-list[aria-busy=true]').waitFor({state:'attached',timeout:3000});
        await page.locator('#edit-account-search').fill('another');
        assert.equal(await page.locator('#edit-account-count').innerText(),'読み込み中…');
        assert.equal(await permission.count(),0);
      }finally{finishPermissionSave();permissionSave=null}
      assert.equal((await revoke).status(),200);
      await permission.waitFor();
      assert.equal(await permission.isChecked(),false);
      {
        const saved=page.waitForResponse(r=>r.url().endsWith('/edit-access/accounts') && r.request().method()==='PUT');
        await permission.check();
        assert.equal((await saved).status(),200);
      }
      await page.locator('#edit-passwords-form input').first().fill('test-pass');
      let finishSave;
      passwordSave=new Promise(resolve=>{finishSave=resolve});
      const fields=page.locator('#edit-passwords-form input');
      try{
        await page.locator('#edit-passwords-form button').click();
        assert.ok(await fields.evaluateAll(inputs=>inputs.every(input=>input.readOnly)));
      }finally{finishSave();passwordSave=null}
      await page.locator('#edit-passwords-form [role=status]').filter({hasText:'変更しました'}).waitFor();
      assert.ok(await fields.first().isEditable());
    }
    if(tab==='content'){
      const rules=page.locator('#operations-form');
      await rules.locator('..').locator('summary').click();
      const mode=rules.locator('[name=reactionMode]');
      assert.equal(await mode.inputValue(),'limited');
      await mode.selectOption('free');
      assert.ok(await rules.locator('[name=limit]').isHidden());
      await rules.getByRole('button',{name:'設定を保存'}).click();
      await rules.getByRole('status').filter({hasText:'保存しました'}).waitFor();
      assert.equal((await documents.get('settings/operations.json').json()).reactionLimited,false);
      await mode.selectOption('limited');
      assert.ok(await rules.locator('[name=seconds]').isVisible());
      await rules.locator('#get-reaction-invite').click();
      await rules.locator('#reaction-invite-url:visible').waitFor();
      inviteUrl=await rules.locator('#reaction-invite-url').inputValue();
      const winner=rules.locator('.winner-fields select').first();
      await winner.selectOption(workId);
      await rules.getByRole('button',{name:'設定を保存'}).click();
      await rules.getByRole('status').filter({hasText:'保存しました'}).waitFor();
      assert.match(await page.locator('.award-winner').first().textContent(),/STL test/);
      await rules.locator('..').locator('summary').click();
      await page.setViewportSize({width:653,height:280});
      await page.locator('#start-live-edit').click();
      await page.locator('#live-editor-toggle').click();
      await checkEventPanel(page,'#live-editor','#live-editor-body','#live-editor-close');
      await page.locator('#live-editor-close').click();
      await page.setViewportSize(desktopSize);
      await manage.click();
    }
  }
  await page.locator('#repair-images-status').filter({hasText:'確認完了'}).waitFor();
  assert.match(await page.locator('#repair-images-status').innerText(),/補完 1件/);
  const repaired=await documents.get('works/'+workId+'.json').json();
  assert.equal(repaired.createdAt,prior.createdAt);
  assert.equal(repaired.modelView.thumbnailSource,prior.modelView.thumbnailSource);
  assert.ok(documents.has('files/'+workId+'/'+repaired.assetRevision+'/image'));
  await page.locator('#repair-model-images').click();
  await page.locator('#repair-images-status').filter({hasText:'補完 0件'}).waitFor();
  await page.locator('#admin-close').click();
  const card=page.locator('.work-card').filter({hasText:'STL test'});
  await card.click();
  await page.locator('[data-media=model]').click();
  const management=page.locator('#detail-actions');
  const managementToggle=management.locator('summary');
  const metadata=management.locator('#work-metadata');
  for(const viewport of [{width:320,height:568},{width:390,height:844},{width:820,height:1180},desktopSize]){
    await page.setViewportSize(viewport);
    assert.ok(await managementToggle.isVisible());
    assert.ok(await metadata.isHidden() && await page.locator('#edit-work').isHidden());
    const offset=await managementToggle.evaluate(toggle=>
      toggle.getBoundingClientRect().top-document.querySelector('.media-stage').getBoundingClientRect().bottom);
    assert.ok(offset>=-1,'Management should follow the viewer at '+viewport.width+'px (offset '+offset+')');
    await managementToggle.click();
    assert.ok(await metadata.isVisible() && await page.locator('#edit-work').isVisible());
    assert.ok(await management.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Expanded management fits at '+viewport.width);
    await managementToggle.click();
  }
  await managementToggle.click();
  const createdAt=await page.locator('#detail-date').innerText();
  assert.ok(createdAt.length>0);
  assert.equal(await page.locator('#detail-model-name').innerText(),'star.glb');
  const neighborButton=page.locator('.detail-navigation button:enabled').first();
  const reverseButton=(await neighborButton.getAttribute('id'))==='previous-work'?'#next-work':'#previous-work';
  await page.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  const modelRequests=()=>seen.filter(path=>path==='/api/works/'+workId+'/model' || path.startsWith('/api/files/'+workId+'/model-')).length;
  const readsBeforeRoundTrip=modelRequests();
  await neighborButton.click();
  assert.ok(await managementToggle.isVisible() && await metadata.isHidden());
  await page.locator(reverseButton).click();
  await page.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  assert.equal(modelRequests(),readsBeforeRoundTrip,'Returning to the previous work reuses the manifest and model files');
  assert.equal(await page.locator('#detail-title').innerText(),'STL test');
  await page.locator('#close-detail').click();
  let releaseMemberWorks;
  heldMemberWorks=new Promise(resolve=>{releaseMemberWorks=resolve});
  try{
    await page.locator('#gallery-refresh').click();
    await card.click();
  }finally{heldMemberWorks=null;releaseMemberWorks()}
  await page.locator('#gallery-refresh:enabled').waitFor();
  await managementToggle.press('Enter');
  const visibility=page.locator('#work-visibility');
  let resumeVisibility;
  heldVisibility=new Promise(resolve=>{resumeVisibility=resolve});
  const visibilitySaved=page.waitForResponse(response=>response.url().endsWith('/'+workId+'/visibility'));
  try{
    await Promise.all([page.waitForRequest(request=>request.url().endsWith('/'+workId+'/visibility')),visibility.click()]);
    await neighborButton.click();
  }finally{resumeVisibility();heldVisibility=null;}
  assert.ok((await visibilitySaved).ok());
  await page.waitForFunction(()=>!document.querySelector('#work-visibility').disabled);
  assert.equal(await visibility.textContent(),'非公開にする','Late save must not relabel another work');
  assert.notEqual(await page.locator('#detail-title').innerText(),'STL test');
  assert.ok(await managementToggle.isVisible() && await metadata.isHidden(),'Switching works collapses management');
  await page.locator('#close-detail').click();
  assert.equal(await card.count(),0,'A saved visibility change must update the refreshed list');
  await manage.click();
  await page.locator('[data-admin-tab="works"]').click();
  await page.locator('.admin-work-row').filter({hasText:'STL test'}).getByRole('button',{name:'公開する',exact:true}).click();
  await page.locator('#admin-close').click();
  await card.click();
  assert.equal(await page.locator('#detail-title').innerText(),'STL test');
  assert.ok(await metadata.isHidden());
  await managementToggle.press('Enter');
  assert.equal(await page.locator('#detail-date').innerText(),createdAt);
  // Fail this edit read even if the browser already cached the gallery photo.
  await page.evaluate(id=>{
    const originalFetch=window.fetch;
    const gate=new Promise(resolve=>{window.releaseEditPhoto=resolve});
    window.fetch=async(input, options)=>{
      if(options?.signal && new URL(input,location.href).pathname==='/api/files/'+id+'/real'){
        window.fetch=originalFetch;
        await gate;
        return new Response(null,{status:503});
      }
      return originalFetch.call(window,input,options);
    };
  },workId);
  try{
    await page.locator('#edit-work').click();
    await page.locator('#submission[open]').waitFor();
    await page.locator('#work-comment').fill('読み込み中に入力');
    assert.ok(await page.locator('#post-button').isDisabled());
  }finally{await page.evaluate(()=>window.releaseEditPhoto())}
  const retryAssets=page.locator('#edit-assets-loading button');
  await retryAssets.waitFor();
  assert.ok(await page.locator('#post-button').isDisabled());
  // A known photo must not silently turn into an automatically generated replacement.
  await page.evaluate(id=>{
    const original=window.fetch;
    window.fetch=async(url,options)=>{
      if(new URL(url,location.href).pathname==='/api/files/'+id+'/image'){
        window.fetch=original;
        return new Response(null,{status:404});
      }
      return original(url,options);
    };
  },workId);
  await retryAssets.click();
  await retryAssets.waitFor({timeout:5000});
  assert.ok(await page.locator('#post-button').isDisabled());
  await page.evaluate(id=>{
    const original=window.fetch, nativeTimer=window.setTimeout;
    window.setTimeout=(fn,delay,...args)=>nativeTimer(fn,delay===30000?250:delay,...args);
    window.fetch=async(url,options)=>{
      if(new URL(url,location.href).pathname==='/api/files/'+id+'/real'){
        window.fetch=original;
        window.setTimeout=nativeTimer;
        return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));
      }
      return original(url,options);
    };
  },workId);
  await retryAssets.click();
  await page.locator('#edit-assets-loading').filter({hasText:'受信が止まりました'}).waitFor({timeout:5000});
  assert.equal(await page.locator('#work-comment').inputValue(),'読み込み中に入力');
  await retryAssets.click();
  await page.locator('#edit-assets-loading').waitFor({state:'hidden'});
  assert.equal(await page.locator('#work-comment').inputValue(),'読み込み中に入力');
  const savedFiles=page.locator('#existing-model-files li');
  const savedNames=await savedFiles.allTextContents();
  await modelInput.setInputFiles({...glossy,name:'star.glb'});
  await page.getByRole('button',{name:'star.glbを元に戻す'}).click();
  await preview.waitFor({state:'visible'});
  assert.deepEqual(await savedFiles.allTextContents(),savedNames);
  assert.equal(await modelInput.evaluate(el=>el.files.length),0);
  assert.equal(await page.locator('#preview-model-select').inputValue(),'star.glb');
  await modelInput.setInputFiles({...glossy,name:'temporary.glb'});
  await page.locator('[data-clear="model-files"]').click();
  await preview.waitFor({state:'visible'});
  assert.equal(await page.locator('#preview-model-select').inputValue(),'star.glb');
  assert.deepEqual(await savedFiles.allTextContents(),savedNames);
  console.log('PASS replacement undo and clearing a new model restore the original files and preview');
  assert.equal(await page.locator('#entry-thumbnail').inputValue(),'real');
  assert.ok(await thumbnailSource.isHidden() && await backgroundHex.isHidden());
  await settingsToggle.click();
  assert.equal(await page.locator('#entry-created-at').innerText(),createdAt);
  assert.equal(await page.locator('#entry-model-name').innerText(),'star.glb');
  assert.equal((await backgroundHex.inputValue()).toLowerCase(),'#ecf1e7');
  assert.equal(await shadowInput.inputValue(),'strong');
  assert.equal(await finish.inputValue(),'original');
  await finish.selectOption('gloss');
  await shadowInput.selectOption('off');
  await thumbnailSource.selectOption('model');
  await backgroundHex.fill('#365143');
  await settingsToggle.click();
  await page.locator('#expand-entry-preview').click();
  await page.locator('#entry-camera-close').click();
  await page.locator('#use-model-thumbnail').click();
  await page.waitForFunction(()=>document.querySelector('#entry-camera-stage canvas')?.clientWidth>10);
  await page.locator('#entry-camera-shoot').click();
  await page.waitForFunction(()=>document.querySelector('#model-photo').files.length===1);
  const capturedPhoto=await page.locator('#model-photo').evaluate(async input=>{
    const bitmap=await createImageBitmap(input.files[0]);
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=100;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,0,0,100,100);
    const data=ctx.getImageData(0,0,100,100).data;
    let left=100,right=-1,top=100,bottom=-1;
    for(let y=0;y<100;y++)for(let x=0;x<100;x++){
      const offset=(100*y+x)*4;
      if([0,1,2].every(c=>Math.abs(data[offset+c]-data[c])<12))continue;
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    const result={width:bitmap.width,height:bitmap.height,span:Math.max(right-left+1,bottom-top+1)};
    bitmap.close();
    return result;
  });
  assert.equal(capturedPhoto.width,2048);assert.equal(capturedPhoto.height,2048);
  assert.ok(capturedPhoto.span>35,JSON.stringify(capturedPhoto));
  await page.locator('#model-photo').evaluate(input=>{window.priorModelImage=input.files[0]});
  await modelInput.setInputFiles({name:'updated.stl',mimeType:'application/octet-stream',buffer:Buffer.from(upright)});
  assert.ok(await page.locator('#model-photo').evaluate(input=>input.files[0]!==window.priorModelImage));
  await page.waitForFunction(()=>document.querySelector('#model-photo').files[0]?.name==='model-view.png');
  choices.push(true,true);
  const updated=page.waitForResponse(r=>r.url().endsWith('/api/works/'+workId) && r.request().method()==='PUT');
  await page.locator('#post-button').click();
  const edited=await updated;
  assert.equal(edited.status(),200);
  assert.equal((await edited.json()).work.model.root,'updated.glb');
  assert.equal((await edited.json()).work.modelView.thumbnailSource,'model');
  assert.equal((await edited.json()).work.modelView.surfaceFinish,'gloss');
  assert.equal((await edited.json()).work.modelView.shadowStrength,'off');
  assert.equal((await edited.json()).work.backgroundColor.toLowerCase(),'#365143');
  await page.locator('#submission').waitFor({state:'hidden'});
  const thumbnail=await card.locator('img').evaluate(async img=>{
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=48;
    const context=canvas.getContext('2d');
    context.drawImage(img,0,0,48,48);
    const pixels=context.getImageData(0,0,48,48).data;
    const visibleShape=pixels.some((value,index)=>index%4<3 && Math.abs(value-pixels[index%4])>20);
    return {width:img.naturalWidth,url:img.src,visibleShape,corner:[...pixels.slice(0,3)],center:[...pixels.slice(4704,4707)]};
  });
  assert.ok(thumbnail.width===512 && thumbnail.visibleShape,JSON.stringify(thumbnail));
  assert.match(new URL(thumbnail.url).pathname,/\/thumb$/);
  await card.click();
  await page.locator('[data-media=image]').click();
  const detailPhoto=await page.locator('#detail-photo-img').evaluate(async img=>{
    await img.decode();
    return {width:img.naturalWidth,url:img.src};
  });
  assert.equal(detailPhoto.width,2048);
  assert.match(new URL(detailPhoto.url).pathname,/\/image$/);
  await page.locator('#close-detail').click();
  currentAccount="another-member";
  administrator=false;
  await page.getByRole('button',{name:'一覧を更新'}).click();
  await page.waitForFunction(()=>document.querySelector('#admin-panel')?.inert&&!document.querySelector('#admin-panel')?.open);
  assert.equal(await manage.count(),0);
  await page.locator('.work-card').filter({hasText:'STL test'}).click();
  await page.locator('[data-media=model]').click();
  await page.locator('#viewer canvas').waitFor({state:'visible'});
  await managementToggle.click();
  assert.ok(await page.locator('#work-visibility').isHidden());
  assert.ok(await metadata.isHidden());
  await page.locator('#edit-work').click();
  await page.locator('#edit-unlock input').fill('test-pass');
  await page.locator('#edit-unlock [type=submit]').click();
  await page.locator('#submission[open]').waitFor();
  const memberSave=page.waitForResponse(r=>r.url().endsWith('/api/works/'+workId) && r.request().method()==='PUT');
  await page.locator('#entry-fields [name=comment]').fill('共同編集の確認');
  await page.locator('#post-button').click();
  assert.equal((await memberSave).status(),200);
  await page.locator('#submission').waitFor({state:'hidden'});
  const collaborativeWork=await documents.get('works/'+workId+'.json').json();
  assert.equal(collaborativeWork.ownerId,prior.ownerId);
  assert.equal(collaborativeWork.comment,'共同編集の確認');
  await card.click();
  await page.locator('[data-media=model]').click();
  await page.locator('#viewer canvas').waitFor({state:'visible'});
  assert.equal(await page.locator('#detail-model-name').textContent(),'');
  assert.equal(await page.locator('#detail-date').textContent(),'');
  await page.evaluate(()=>{
    const clock=performance.now.bind(performance);
    let offset=0;
    performance.now=()=>clock()+offset;
    window.advanceViewerTime=ms=>{offset+=ms;};
  });
  const canvas=page.locator('#viewer canvas');
  await page.evaluate(()=>{
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  assert.ok(await canvas.isVisible(),'Cached page restoration must retain the active viewer');
  await page.mouse.move(0,0);
  await page.evaluate(()=>{
    window.modelPaints = 0;
    const clear = WebGL2RenderingContext.prototype.clear;
    WebGL2RenderingContext.prototype.clear = function(mask) {
      if (this.canvas.closest('#viewer')) window.modelPaints++;
      return clear.call(this,mask);
    };
  });
  const still=await canvas.screenshot();
  const paintsBefore=await page.evaluate(()=>window.modelPaints);
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.modelPaints),paintsBefore,'Stationary model should not repaint');
  await page.evaluate(()=>window.advanceViewerTime(9000));
  await page.waitForTimeout(650);
  assert.notDeepEqual(await canvas.screenshot(),still);
  assert.ok(await page.evaluate(()=>window.modelPaints)>paintsBefore,'Idle rotation resumes painting');
  await page.evaluate(()=>{
    window.advanceViewerTime(160000);
    document.querySelector('#viewer').dispatchEvent(new Event('pointermove',{bubbles:true}));
    window.advanceViewerTime(20000);
  });
  await page.waitForTimeout(100);
  assert.ok(await canvas.isVisible());
  await Promise.all([
    page.waitForEvent('load'),
    page.evaluate(()=>window.advanceViewerTime(180000))
  ]);
  assert.equal(new URL(page.url()).hash,'#works');
  await page.locator('#works-heading').waitFor({state:'visible'});
  const visitor=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await visitor.addInitScript(()=>Object.defineProperty(navigator,'connection',{
    configurable:true,value:{saveData:false,effectiveType:'4g'}
  }));
  visitor.on('pageerror',err=>errors.push(err.message));
  let releaseGallery,releaseEventWorker,releaseGuestSession,releaseReactionRead;
  heldGuestSession=new Promise(resolve=>{releaseGuestSession=resolve});
  heldGallery=new Promise(resolve=>{releaseGallery=resolve});
  heldEventWorker=new Promise(resolve=>{releaseEventWorker=resolve});
  heldReactionRead=new Promise(resolve=>{releaseReactionRead=resolve});
  failGuestWorksOnce=true;
  const guestCard=visitor.locator('.work-card').filter({hasText:'STL test'});
  try{
    const earlyThumb=visitor.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/thumb') && response.ok());
    const worksRead=visitor.waitForResponse(r=>new URL(r.url()).pathname==='/functions/v1/spool-events/api/works' && r.ok());
    await visitor.goto(origin+'/spool/event/index.html#works',{waitUntil:'commit'});
    await worksRead;
    assert.ok(await visitor.evaluate(()=>!navigator.serviceWorker.controller), 'Guest works arrive before worker installation');
    const thumb=await earlyThumb;
    assert.equal(await visitor.evaluate(()=>navigator.serviceWorker.controller===null),true);
    releaseEventWorker();
    heldEventWorker=null;
    const thumbPath=new URL(thumb.url()).pathname.replace('/functions/v1/spool-events','');
    const earlyReads=seen.filter(route=>route===thumbPath).length;
    releaseGallery();
    heldGallery=null;
    await guestCard.waitFor();
    await visitor.waitForFunction(()=>document.querySelector('.work-card img')?.naturalWidth>0);
    assert.ok(await visitor.locator('#event-loading').isHidden());
    assert.equal(seen.filter(route=>route===thumbPath).length,earlyReads,'Reuse the early thumbnail when the gallery opens');
    assert.equal(await visitor.locator('[data-open-submission]:visible').count(),0);
    assert.ok(await visitor.evaluate(()=>{
      const top=document.querySelector('#works').getBoundingClientRect().top;
      return Math.abs(top)<=30 || scrollY+innerHeight>=document.documentElement.scrollHeight-2;
    }), 'The gallery deep link should reveal its heading as soon as the works load');
    releaseGuestSession();heldGuestSession=null;
    assert.ok(await visitor.locator('.work-reactions').first().isHidden());
    await visitor.getByRole('combobox',{name:'応募作品の並べ替え'}).selectOption('reactions');
    failViewerOnce=true;
    await guestCard.click();
    assert.ok(await visitor.locator('#detail-actions').isHidden());
    assert.ok(await visitor.locator('#work-metadata').isHidden());
    assert.equal(await visitor.locator('#detail-model-name').textContent(),'');
    assert.equal(await visitor.locator('#detail-date').textContent(),'');
    await visitor.locator('#work-detail[open]').waitFor();
    assert.ok(await visitor.locator('#detail-reactions button').first().isHidden());
    await visitor.locator('[data-media=model]').click();
    await visitor.getByRole('button',{name:'3Dモデルを再読み込み'}).click();
    await visitor.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
    await visitor.keyboard.press('Escape');
  }finally{releaseGuestSession();heldGuestSession=null;releaseGallery();heldGallery=null;releaseEventWorker();heldEventWorker=null;releaseReactionRead();heldReactionRead=null;}
  const slowMediaVisitor=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const savedEventContent=documents.get('settings/content.json');
  const savedEventOperations=documents.get('settings/operations.json');
  const winningWork=await guestCard.getAttribute('data-work-id');
  const awardId=await visitor.locator('.event-award-entry').first().getAttribute('data-award-id');
  const testPoster=await readFile(new URL('../../online/event/release/assets/event-christmas-2026-720.webp',import.meta.url));
  await bucket.put('posters/qa-slow-guest-poster',testPoster,{httpMetadata:{contentType:'image/webp'}});
  await bucket.put('settings/content.json',JSON.stringify({...await savedEventContent?.json(),poster:'qa-slow-guest-poster',posterKey:null}));
  await bucket.put('settings/operations.json',JSON.stringify({
    open:true,startsAt:null,closesAt:null,limit:13,seconds:3,...await savedEventOperations?.json(),winners:{[awardId]:winningWork}
  }));
  let releaseSlowMedia;
  heldEventWorker=new Promise(resolve=>{releaseSlowMedia=resolve});
  try{
    await slowMediaVisitor.goto(origin+'/spool/event/index.html#works',{waitUntil:'commit'});
    const cover=slowMediaVisitor.locator('.work-card img').first();
    await cover.waitFor();
    assert.equal(await slowMediaVisitor.evaluate(()=>navigator.serviceWorker.controller===null),true);
    // Original photos wait for the worker. Small public thumbnails can render first.
    assert.equal(await cover.getAttribute('src'),null);
    const earlyImage=slowMediaVisitor.locator('.work-card img[data-primary-url*="/thumb?"]').first();
    await earlyImage.waitFor();
    await slowMediaVisitor.waitForFunction(image=>image.naturalWidth>0,await earlyImage.elementHandle());
    assert.match(await earlyImage.getAttribute('src'),/^data:image\//);
    assert.equal(await slowMediaVisitor.evaluate(()=>navigator.serviceWorker.controller===null),true);
    assert.ok(await slowMediaVisitor.locator('#event-loading').isHidden());
    const winner=slowMediaVisitor.getByRole('button',{name:'受賞作品：STL test',exact:true});
    await winner.click();
    assert.equal(await winner.getAttribute('aria-busy'),'true');
    const waiting=slowMediaVisitor.locator('#work-open-wait');
    assert.equal(await waiting.locator('[role=status]').innerText(),'作品を読み込んでいます…');
    await waiting.getByRole('button',{name:'キャンセル'}).click();
    assert.ok(await waiting.isHidden());
    assert.equal(await winner.getAttribute('aria-busy'),null);
    assert.ok(await winner.evaluate(button=>document.activeElement===button));
    await winner.click();
    await slowMediaVisitor.keyboard.press('Escape');
    assert.ok(await waiting.isHidden());
    assert.equal(await slowMediaVisitor.locator('#work-detail[open]').count(),0);
    assert.ok(!(await slowMediaVisitor.locator('[data-event-banner]').getAttribute('src')).includes('/api/event/poster'));
    releaseSlowMedia();
    heldEventWorker=null;
    await slowMediaVisitor.waitForFunction(()=>document.querySelector('.work-card img')?.naturalWidth>0);
    await slowMediaVisitor.waitForFunction(()=>[...document.images].some(image=>
      image.hasAttribute('data-event-banner') && image.src.includes('qa-slow-guest-poster') && image.naturalWidth>0));
    assert.equal(await slowMediaVisitor.locator('#work-detail[open]').count(),0);
    await winner.click();
    await slowMediaVisitor.locator('#work-detail[open]').waitFor();
  }finally{
    releaseSlowMedia();
    heldEventWorker=null;
    await slowMediaVisitor.close();
    for(const [key,record] of [['settings/content.json',savedEventContent],['settings/operations.json',savedEventOperations]]){
      if(record)documents.set(key,record);
      else documents.delete(key);
    }
    documents.delete('posters/qa-slow-guest-poster');
  }
  const pagedVisitor=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const pagedWorkKeys=[];
  try{
    for(let index=1;index<=15;index++){
      const id='qa-guest-batch-'+index;
      const key='works/'+id+'.json';
      pagedWorkKeys.push(key);
      await bucket.put(key,JSON.stringify({
        id,title:'Guest batch '+index,author:'Fixture',comment:'Fixture',
        createdAt:index,visibility:'public',photoSlots:[],assets:[]
      }));
    }
    await pagedVisitor.goto(origin+'/spool/event/index.html#works');
    const more=pagedVisitor.getByRole('button',{name:/さらに表示/});
    const cards=pagedVisitor.locator('.work-card');
    const oldest=pagedVisitor.locator('[data-work-id="qa-guest-batch-1"]');
    const search=pagedVisitor.locator('#work-search');
    await more.waitFor();
    assert.equal(await cards.count(),12);
    assert.equal(await oldest.count(),0);
    await search.fill('Guest batch 1');
    await oldest.waitFor();
    assert.ok(await more.isHidden());
    await search.clear();
    await more.waitFor();
    assert.equal(await cards.count(),12);
    await more.click();
    assert.ok(await cards.count()>12);
    assert.ok(await cards.nth(12).evaluate(card=>document.activeElement===card));
    while(await more.isVisible())await more.click();
    await oldest.waitFor();
    await pagedVisitor.locator('#sort-direction').click();
    assert.equal(await cards.count(),12);
    assert.equal(await cards.first().getAttribute('data-work-id'),'qa-guest-batch-1');
  }finally{
    await pagedVisitor.close();
    for(const key of pagedWorkKeys)documents.delete(key);
  }
  await visitor.locator('.work-reactions').first().waitFor();
  assert.ok(await guestCard.evaluate(card=>document.activeElement===card),
    'The focused work must survive reaction-based reordering');
  // The final session error arrives before the successful works response.
  let releaseGuestWorks;
  heldGuestWorks=new Promise(resolve=>{releaseGuestWorks=resolve});
  unavailableRoute='/api/session';
  try{
    let errorsSeen=0;
    const sessionFailure=visitor.waitForResponse(response=>
      new URL(response.url()).pathname.endsWith('/api/session') && response.status()===503 && ++errorsSeen===2);
    await visitor.reload({waitUntil:'commit'});
    await sessionFailure;
  }finally{heldGuestWorks=null;releaseGuestWorks();unavailableRoute=undefined}
  await visitor.locator('#gallery-error').waitFor();
  await guestCard.waitFor({timeout:4000});
  assert.equal(await visitor.locator('[data-open-submission]:visible').count(),0);
  await visitor.locator('#gallery-retry').click();
  await galleryReady(visitor);
  await visitor.reload();
  await guestCard.waitFor();
  const viewerLoads=()=>visitor.evaluate(()=>performance.getEntriesByType('resource')
    .filter(entry=>new URL(entry.name).pathname==='/spool/event/viewer.js').length);
  assert.equal(await viewerLoads(),0);
  assert.equal(await visitor.locator('[data-open-submission]:visible').count(),0);
  assert.equal(await visitor.getByRole('button',{name:'管理画面',exact:true}).count(),0);
  assert.ok(await visitor.locator('#admin-panel').evaluate(el=>el.inert));
  const reactions=guestCard.locator('.work-reactions');
  await reactions.waitFor();
  const lastCounts=await reactions.innerText();
  unavailableRoute='/api/reactions';
  await visitor.getByRole('button',{name:'一覧を更新'}).click();
  await visitor.locator('#gallery-error').waitFor();
  assert.ok(await reactions.isVisible());
  assert.equal(await reactions.innerText(),lastCounts);
  assert.match(await visitor.locator('#gallery-error-message').textContent(),/最後に取得した件数/);
  unavailableRoute='/api/works';
  await visitor.getByRole('button',{name:'一覧を更新'}).click();
  await visitor.locator('#gallery-error').waitFor();
  assert.ok(await guestCard.isVisible());
  assert.equal(await visitor.locator('#empty-gallery').isVisible(),false);
  let resumeViewer,openedAt;
  const openedCard=visitor.locator('.work-card').filter({hasText:'星'});
  const modelTab=visitor.getByRole('button',{name:'3Dモデル',exact:true});
  heldViewer=new Promise(resolve=>{resumeViewer=resolve});
  try{
    const star=openedCard;
    const route='/api/works/'+await star.getAttribute('data-work-id')+'/model';
    const manifestsBefore=seen.filter(path=>path===route).length;
    const fileRoute='/api/files/'+await star.getAttribute('data-work-id')+'/model-0';
    const filesBefore=seen.filter(path=>path===fileRoute).length;
    await star.hover();
    await visitor.mouse.down();
    openedAt=await visitor.evaluate(()=>scrollY);
    assert.equal(seen.filter(path=>path===fileRoute).length,filesBefore);
    assert.ok(await visitor.locator('#work-detail').isHidden());
    const modelData=visitor.waitForResponse(response=>
      /\/api\/files\/[^/]+\/model-0$/.test(new URL(response.url()).pathname) && response.ok());
    await visitor.mouse.up();
    await visitor.locator('#work-detail[open]').waitFor();
    await modelData;
    assert.equal(seen.filter(path=>path===route).length,manifestsBefore);
    assert.equal(seen.filter(path=>path===fileRoute).length,filesBefore+1);
    assert.ok(await visitor.locator('#detail-poster').isVisible());
    const neighbor=visitor.locator('.detail-navigation button:enabled');
    assert.equal(await neighbor.count(),1);
    await neighbor.press('Enter');
    assert.equal(await visitor.locator('#detail-title').innerText(),'STL test');
    assert.ok(await modelTab.evaluate(tab=>document.activeElement===tab),
      'Keyboard navigation must resume at the active media control of the new work');
    await visitor.locator('[data-media=real]').click();
    assert.ok(await visitor.locator('#detail-photo').isVisible());
  }finally{resumeViewer();heldViewer=null}
  await visitor.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  assert.ok(await visitor.locator('#retry-detail-model').isHidden());
  assert.deepEqual(await visitor.evaluate(()=>performance.getEntriesByType('resource')
    .filter(entry=>/\/(model-package|stl)\.js$/.test(new URL(entry.name).pathname)).map(entry=>entry.name)),[]);
  assert.equal(await visitor.locator('[data-media=real]').getAttribute('aria-pressed'),'true',
    'A model finishing in the background must not interrupt viewing a photo');
  await modelTab.click();
  await visitor.locator('#viewer-status').waitFor({state:'hidden'});
  assert.equal(await modelTab.getAttribute('aria-pressed'),'true');
  await visitor.locator('[data-media=real]').click();
  await visitor.locator('#detail-photo-img').evaluate(img=>img.decode());
  await visitor.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await visitor.locator('[data-media=real]').getAttribute('aria-pressed'),'true');
  await visitor.keyboard.press('Escape');
  await visitor.locator('#work-detail').waitFor({state:'hidden'});
  assert.ok(await openedCard.evaluate(card=>document.activeElement===card));
  assert.ok(Math.abs(await visitor.evaluate(()=>scrollY)-openedAt)<=1);
  unavailableRoute=undefined;
  await visitor.getByRole('button',{name:'一覧を更新'}).click();
  await visitor.locator('#gallery-refresh:not([disabled])').waitFor();
  assert.ok(await visitor.locator('#gallery-error').isHidden());
  await guestCard.focus();
  assert.ok(await guestCard.evaluate(card=>document.activeElement===card));
  await visitor.keyboard.press('Enter');
  await visitor.locator('#work-detail[open]').waitFor();
  await visitor.keyboard.press('Escape');
  await visitor.locator('#work-detail').waitFor({state:'hidden'});
  assert.ok(await guestCard.evaluate(card=>document.activeElement===card));
  // The gesture hint is shown on a fresh view. A fast prior open may have
  // already parked a reusable renderer, so start this check in a fresh page.
  await visitor.mouse.move(1,1);
  await visitor.reload();
  await guestCard.focus();
  await visitor.keyboard.press('Enter');
  await visitor.locator('[data-media=model]').click();
  await visitor.locator('#viewer canvas').waitFor();
  await visitor.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  assert.equal(await viewerLoads(),1);
  const touchHint=visitor.locator('#viewer .model-gesture-hint .model-gesture-touch');
  assert.ok(await touchHint.isVisible());
  const hintBounds=await touchHint.boundingBox();
  await visitor.touchscreen.tap(hintBounds.x+hintBounds.width/2,hintBounds.y+hintBounds.height/2);
  assert.equal(await touchHint.count(),0);
  await visitor.locator('#viewer-status').waitFor({state:'hidden'});
  await visitor.evaluate(()=>{window.previousDetailCanvas=document.querySelector('#viewer canvas')});
  const readsBeforeReopen=seen.filter(route=>/\/model(?:-\d+)?$/.test(route)).length;
  await visitor.keyboard.press('Escape');
  await visitor.locator('#work-detail').waitFor({state:'hidden'});
  await guestCard.click();
  await visitor.locator('#viewer canvas').waitFor();
  assert.ok(await visitor.evaluate(()=>window.previousDetailCanvas===document.querySelector('#viewer canvas')),
    'Reopening a small work reuses the ready 3D view');
  assert.equal(seen.filter(route=>/\/model(?:-\d+)?$/.test(route)).length,readsBeforeReopen);
  for(const selector of ['#edit-work','#work-visibility','#share-local-work']){
    assert.equal(await visitor.locator(selector).isVisible(),false,selector);
  }
  for(const media of ['real','image']){
    await visitor.locator('[data-media='+media+']').click();
    await visitor.locator('#detail-photo-img').evaluate(img=>img.decode());
  }
  const nextPhoto=visitor.locator('.detail-navigation button:enabled').first();
  const returnPhoto=(await nextPhoto.getAttribute('id'))==='previous-work'?'#next-work':'#previous-work';
  const modelReadsWhileViewingPhotos=seen.filter(path=>/\/model(?:-\d+)?$/.test(path)).length;
  await nextPhoto.click();
  assert.equal(await visitor.locator('[data-media=image]').getAttribute('aria-pressed'),'true');
  await visitor.locator(returnPhoto).click();
  assert.equal(await visitor.locator('[data-media=image]').getAttribute('aria-pressed'),'true');
  assert.equal(seen.filter(path=>/\/model(?:-\d+)?$/.test(path)).length,modelReadsWhileViewingPhotos);
  await visitor.locator('[data-media=model]').click();
  await visitor.locator('#viewer-status').waitFor({state:'hidden'});
  const initialCanvas=await visitor.locator('#viewer canvas').elementHandle();
  await nextPhoto.click();
  await visitor.locator('#viewer-status').waitFor({state:'hidden'});
  const neighborCanvas=await visitor.locator('#viewer canvas').elementHandle();
  assert.ok(await visitor.evaluate(initial=>!initial.isConnected,initialCanvas));
  const readsBeforeBack=seen.filter(path=>/\/model(?:-\d+)?$/.test(path)).length;
  await visitor.locator(returnPhoto).click();
  assert.ok(await visitor.evaluate(initial=>document.querySelector('#viewer canvas')===initial,initialCanvas),
    'Returning to a recent work reattaches the existing 3D view');
  await nextPhoto.click();
  assert.ok(await visitor.evaluate(neighbor=>document.querySelector('#viewer canvas')===neighbor,neighborCanvas),
    'Both recent works are ready when navigating back and forth');
  await visitor.locator(returnPhoto).click();
  assert.equal(seen.filter(path=>/\/model(?:-\d+)?$/.test(path)).length,readsBeforeBack);
  await initialCanvas.dispose();
  await neighborCanvas.dispose();
  const like=visitor.locator('#detail-reactions button').first();
  const before=Number(await like.locator('.reaction-count').innerText());
  unavailableRoute='/api/works/'+workId+'/reactions';
  const recount=visitor.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/api/reactions') && response.ok());
  await like.evaluate(button=>{for(let i=0;i<5;i++)button.click()});
  await recount;
  assert.ok(await visitor.locator('#detail-reactions .reaction-status').isVisible());
  assert.match(await visitor.locator('#detail-reactions .reaction-status').innerText(),/残り4回は未送信/);
  assert.equal(Number(await like.locator('.reaction-count').innerText()),before);
  unavailableRoute=undefined;
  const visits=seen.filter(route=>route==='/api/works/'+workId+'/reactions').length;
  await like.evaluate(b=>{for(let i=0;i<14;i++)b.click()});
  await visitor.waitForFunction(value=>document.querySelector('#detail-reactions button')?.disabled && Number(document.querySelector('#detail-reactions .reaction-count')?.textContent)===value,before+13);
  for(let i=0;i<100;i++){
    if((await documents.get('reactions/'+workId+'.json').json()).counts.like===before+13)break;
    await new Promise(r=>setTimeout(r,50));
  }
  assert.equal(seen.filter(route=>route==='/api/works/'+workId+'/reactions').length-visits,13);
  assert.equal((await documents.get('reactions/'+workId+'.json').json()).counts.like,before+13);
  await visitor.locator('#close-detail').click();
  await visitor.locator('.work-card').filter({hasText:'星'}).click();
  assert.ok(await like.isEnabled());
  await visitor.reload();await guestCard.click();
  await visitor.waitForFunction(value=>Number(document.querySelector('#detail-reactions .reaction-count')?.textContent)===value,before+13);
  // Existing installations have numeric limits and no explicit opt-in.
  const settingsKey='settings/operations.json';
  const configured=documents.get(settingsKey);
  try{
    const legacy=await configured.json();
    delete legacy.reactionLimited;
    delete legacy.limitEpoch;
    await bucket.put(settingsKey,JSON.stringify(legacy));
    await visitor.reload();
    await guestCard.click();
    await like.waitFor();
    const writes=[];
    const onResponse=response=>{
      if(response.url().endsWith('/'+workId+'/reactions')&&response.request().method()==='POST')writes.push(response);
    };
    // Begin a refresh before tapping, but deliver its old totals after the last save.
    await visitor.evaluate(async()=>{
      const original=window.fetch;
      const captured=new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('No refresh read')),8000);
        window.fetch=async(url,options)=>{
          if(String(url)!=='/api/reactions')return original(url,options);
          window.fetch=original;
          const response=await original(url,options);
          await new Promise(release=>{window.releaseTotals=release;clearTimeout(timeout);resolve()});
          return response;
        };
      });
      document.querySelector('#gallery-refresh').click();
      await captured;
    });
    visitor.on('response',onResponse);
    await like.evaluate(button=>{for(let i=0;i<20;i++)button.click()});
    assert.ok(await like.isEnabled());
    const expected=before+33;
    for(let i=0;i<200&&writes.length<20;i++)await new Promise(resolve=>setTimeout(resolve,50));
    visitor.off('response',onResponse);
    assert.equal(writes.length,20);
    assert.equal((await writes[19].json()).counts.like,expected);
    await visitor.waitForFunction(()=>!document.querySelector('#detail-reactions .reaction-status').textContent);
    await visitor.evaluate(()=>window.releaseTotals());
    await visitor.waitForFunction(()=>!document.querySelector('#gallery-refresh').disabled);
    assert.equal(Number(await like.locator('.reaction-count').innerText()),expected,'Late refresh must preserve saved taps');
    assert.equal((await documents.get('reactions/'+workId+'.json').json()).counts.like,expected);
    const loaded=visitor.waitForResponse(r=>r.url().endsWith('/api/reactions')&&r.ok());
    await visitor.reload();
    await guestCard.click();
    await visitor.locator('#work-detail[open]').waitFor();
    await like.waitFor();
    assert.equal((await (await loaded).json()).counts[workId].like,expected);
    assert.equal(Number(await like.locator('.reaction-count').innerText()),expected);
    assert.ok(await like.isEnabled());
    let saved,release;
    const firstSaved=new Promise(resolve=>saved=resolve);
    holdReactionReply={saved,reply:new Promise(resolve=>release=resolve)};
    try{
      const geometry=()=>visitor.locator('#detail-reactions button').evaluateAll(buttons=>buttons.map(b=>{
        const {x,y,width,height}=b.getBoundingClientRect();
        return [x,y,width,height];
      }));
      const idleGeometry=await geometry();
      await like.evaluate(button=>{for(let i=0;i<12;i++)button.click()});
      await firstSaved;
      await visitor.locator('#detail-reactions .reaction-status').filter({hasText:'残り 12 件'}).waitFor();
      assert.deepEqual(await geometry(),idleGeometry,'Saving must not shift or resize reaction buttons');
      visitor.once('dialog',dialog=>dialog.accept());
      unavailableRoute='/api/works';
      await visitor.reload({waitUntil:'commit'});
    }finally{release();holdReactionReply=null}
    try{
      await visitor.locator('#gallery-error').waitFor();
      await visitor.waitForFunction(()=>!document.querySelector('#gallery-refresh').disabled);
      assert.equal(await visitor.evaluate(()=>JSON.parse(sessionStorage.getItem('spool-reaction-reload-v1'))?.rows[0][1].length),11);
    }finally{unavailableRoute=undefined}
    await visitor.locator('#gallery-retry').click();
    await guestCard.click();
    await like.waitFor();
    for(let i=0;i<150;i++){
      if((await documents.get('reactions/'+workId+'.json').json()).counts.like===expected+12)break;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal((await documents.get('reactions/'+workId+'.json').json()).counts.like,expected+12);
    await visitor.waitForFunction(n=>Number(document.querySelector('#detail-reactions .reaction-count')?.textContent)===n,expected+12);
    assert.equal(await visitor.evaluate(()=>sessionStorage.getItem('spool-reaction-reload-v1')),null);
    console.log('PASS forced reload with 1 pending response and 11 queued taps');
    // Drop the first response after the mock server has recorded the tap.
    await visitor.evaluate(()=>{
      const original=window.fetch;
      window.fetch=async(url,options)=>{
        if(options?.method==='POST'&&String(url).endsWith('/reactions')&&options.signal){
          window.fetch=original;
          await original(url,options);
          throw new DOMException('deadline','TimeoutError');
        }
        return original(url,options);
      };
    });
    await like.evaluate(button=>{button.click();button.click()});
    await visitor.locator('#detail-reactions .reaction-status').filter({hasText:'残り1回は未送信'}).waitFor({timeout:5000});
    await visitor.waitForFunction(n=>Number(document.querySelector('#detail-reactions .reaction-count')?.textContent)===n,expected+13);
    assert.equal((await documents.get('reactions/'+workId+'.json').json()).counts.like,expected+13);
    assert.ok(await like.isEnabled());
    console.log('PASS lost reaction response reconciled without duplicate POST');

    console.log('PASS regular guest: legacy settings, 20 more taps without cooldown and exact persisted count');
  }finally{documents.set(settingsKey,configured)}

  demosEnabled=true;
  // Keep the pointer outside the work cards so the reload exercises a visit
  // without an intentional model prefetch.
  await visitor.mouse.move(1,1);
  await visitor.reload();
  const demo=visitor.locator('.work-card[data-work-id="demo-tree"]');
  await demo.waitFor();
  assert.equal(await viewerLoads(),0);
  await demo.click();
  await modelTab.click();
  await visitor.locator('#viewer canvas').waitFor();
  assert.equal(await viewerLoads(),1);
  await visitor.setViewportSize({width:390,height:844});
  await visitor.locator('#detail-comment').evaluate(el=>el.textContent='長いコメントをスクロールして読みます。'.repeat(100));
  const detailBody=visitor.locator('#work-detail .dialog-body');
  assert.ok(await detailBody.evaluate(body=>{
    body.scrollTop=body.scrollHeight;
    return body.querySelector('.media-stage').getBoundingClientRect().bottom<=body.getBoundingClientRect().top;
  }));
  await visitor.locator('[data-media=real]').click();
  await visitor.locator('#detail-photo-img').evaluate(image=>image.decode());
  assert.ok(await detailBody.evaluate(body=>{
    const photo=body.querySelector('#detail-photo').getBoundingClientRect(),area=body.getBoundingClientRect();
    return photo.top>=area.top-1 && photo.bottom<=area.bottom+1;
  }));
  for (const connection of [{saveData:true,effectiveType:'4g'},{saveData:false,effectiveType:'3g'}]) {
    await visitor.reload();
    await guestCard.waitFor();
    await visitor.evaluate(connection => Object.defineProperty(navigator,'connection',{configurable:true,value:connection}),connection);
    const modelReads = () => seen.filter(route => route === '/api/works/'+workId+'/model' || route.startsWith('/api/files/'+workId+'/model-')).length;
    const beforeOpen = modelReads();
    assert.equal(await viewerLoads(),0);
    await guestCard.click();
    await visitor.locator('#viewer canvas').waitFor();
    await visitor.locator('#detail-poster').waitFor({state:'hidden'});
    await visitor.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
    assert.equal(await viewerLoads(),1);
    assert.ok(modelReads()>beforeOpen);
    await visitor.locator('#close-detail').click();
  }
  await visitor.close();
  const coldDetail=await browser.newPage({deviceScaleFactor:2});
  let releaseModel;
  try{
    await coldDetail.addInitScript(()=>{
      // Simulate WebKit without newer cancellation APIs on a fresh guest visit.
      Object.defineProperty(AbortSignal,'any',{value:undefined});
      Object.defineProperty(AbortSignal.prototype,'throwIfAborted',{value:undefined});
      Object.defineProperty(navigator,'hardwareConcurrency',{configurable:true,value:8});
      Object.defineProperty(navigator,'deviceMemory',{configurable:true,value:8});
      const getContext=HTMLCanvasElement.prototype.getContext;
      window.detailWebGLContexts=0;
      window.detailPixelRatios=[];
      for(const name of ['drawArrays','drawElements']){
        const draw=WebGL2RenderingContext.prototype[name];
        WebGL2RenderingContext.prototype[name]=function(...args){
          if(this.canvas.closest('#viewer') && this.canvas.clientWidth>0){
            const ratio=this.canvas.width/this.canvas.clientWidth;
            if(window.detailPixelRatios.at(-1)!==ratio)window.detailPixelRatios.push(ratio);
          }
          return draw.apply(this,args);
        };
      }
      HTMLCanvasElement.prototype.getContext=function(type,...options){
        const context=getContext.call(this,type,...options);
        if(type==="webgl2" && context)window.detailWebGLContexts++;
        return context;
      };
    });
    await coldDetail.goto(origin+'/spool/event/index.html');
    const card=coldDetail.locator(`[data-work-id="${originalStar.id}"]`);
    await card.waitFor();
    const id=await card.getAttribute('data-work-id');
    heldCover={path:'/api/files/'+id+'/model-0',promise:new Promise(resolve=>{releaseModel=resolve})};
    const path=heldCover.path;
    const readsBeforeHover=seen.filter(route=>route===path).length;
    const intendedModel=coldDetail.waitForRequest(request=>new URL(request.url()).pathname===path);
    await card.hover();
    await intendedModel;
    assert.ok(await coldDetail.locator('#work-detail').isHidden());
    await card.click();
    await coldDetail.waitForFunction(()=>window.detailWebGLContexts>0);
    assert.equal(await coldDetail.locator('#viewer canvas').count(),0,
      'The WebGL context initializes while model data is still withheld');
    releaseModel();
    await coldDetail.locator('#viewer canvas').waitFor();
    await coldDetail.locator('#viewer-status').waitFor({state:'hidden'});
    assert.equal(await coldDetail.evaluate(()=>window.detailWebGLContexts),1,
      'The first frame uses the pre-initialized WebGL context');
    await coldDetail.waitForFunction(()=>window.detailPixelRatios.some(ratio=>ratio>1.8));
    assert.ok(await coldDetail.evaluate(()=>window.detailPixelRatios[0]<1.2),
      'A high-DPI screen paints its first frame at lower cost before sharpening');
    const coldCanvas=coldDetail.locator('#viewer canvas');
    const bounds=await coldCanvas.boundingBox();
    await coldDetail.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    await coldDetail.mouse.down();
    try{
      await coldDetail.mouse.move(bounds.x+bounds.width/2+36,bounds.y+bounds.height/2+8,{steps:4});
      await coldDetail.waitForFunction(()=>window.detailPixelRatios.at(-1)<1.2);
    } finally { await coldDetail.mouse.up(); }
    await coldDetail.waitForFunction(()=>window.detailPixelRatios.at(-1)>1.8);
    assert.equal(seen.filter(route=>route===path).length,readsBeforeHover+1,
      'Opening the hovered work reuses its in-flight model download');
  }finally{
    releaseModel?.();
    heldCover=undefined;
    await coldDetail.close();
  }
  const tablet=await browser.newPage({viewport:{width:1024,height:768},hasTouch:true,deviceScaleFactor:2});
  try{
    await tablet.addInitScript(()=>{
      Object.defineProperty(AbortSignal,'timeout',{value:undefined});
      Object.defineProperty(window,'TransformStream',{value:undefined});
      const raf=window.requestAnimationFrame.bind(window);
      let running,renderer;
      window.requestAnimationFrame=fn=>raf(t=>{
        if(renderer===fn){
          if(window.drop){window.drop=false;window.dropped=true;return}
          if(window.dropped)window.restarted=true;
        }
        running=fn;try{fn(t)}finally{running=null}
      });
      Object.defineProperty(navigator,'platform',{value:'MacIntel'});
      const clear=WebGL2RenderingContext.prototype.clear;
      WebGL2RenderingContext.prototype.clear=function(...args){
        if(this.canvas.closest('#viewer') && running)renderer=running;
        if(!window.failedFirstFrame && this.canvas.closest('#viewer')){
          window.failedFirstFrame=true;
          throw Error('Simulated GPU interruption');
        }
        return clear.apply(this,args);
      };
      Object.defineProperty(navigator,'maxTouchPoints',{value:5});
      Object.defineProperty(AbortSignal,'any',{value:undefined});
      Object.defineProperty(AbortSignal.prototype,'throwIfAborted',{value:undefined});
    });
    await tablet.goto(origin+'/spool/event/index.html');
    await tablet.locator('#viewer').evaluate(el=>Object.defineProperty(el,'offsetParent',{value:null}));
    await tablet.locator('[data-work-id="'+originalStar.id+'"]').tap();
    await tablet.locator('[data-media=model]').tap();
    await tablet.locator('#viewer canvas').waitFor({timeout:12000});
    await tablet.locator('#viewer-status').waitFor({state:'hidden',timeout:12000});
    assert.equal(await tablet.evaluate(()=>window.failedFirstFrame),true);
    assert.equal(await tablet.locator('#viewer canvas').evaluate(c=>c.getContext('webgl2').getContextAttributes().antialias),false);
    await tablet.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await tablet.waitForFunction(()=>document.querySelector('#viewer canvas')?.width>0);
    for(let cycle=0;cycle<2;cycle++){
      await tablet.evaluate(()=>{
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
        document.querySelector('#viewer canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
      });
      await tablet.locator('#viewer canvas').waitFor({state:'detached',timeout:5000});
      await tablet.waitForTimeout(400);
      assert.equal(await tablet.locator('#viewer canvas').count(),0);
      await tablet.evaluate(()=>{
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await tablet.locator('#viewer canvas').waitFor({timeout:12000});
      await tablet.locator('#viewer-status').waitFor({state:'hidden',timeout:12000});
      assert.ok(await tablet.locator('#viewer canvas').evaluate(c=>c.getContext('webgl2').drawingBufferWidth>1));
    }
    await tablet.evaluate(()=>window.drop=true);
    await tablet.waitForFunction(()=>window.dropped,null,{timeout:5000});
    await tablet.waitForFunction(()=>window.restarted,null,{timeout:10000});
    const textureWidth=await tablet.evaluate(async bytes=>{
      const {parseModel}=await import('./viewer.js');
      const original=window.createImageBitmap;
      window.createImageBitmap=(image,options)=>options?.resizeWidth?original(image):original(image,options);
      try{
        const file={name:'texture.glb',blob:new Blob([new Uint8Array(bytes)])};
        const model=await parseModel({root:file.name,files:[file]},undefined,{detailPreview:true});
        let width;
        model.scene.traverse(node=>{if(node.material?.map)width=node.material.map.image.width});
        model.dispose();
        return width;
      }finally{window.createImageBitmap=original}
    },Array.from(glossy.buffer));
    assert.equal(textureWidth,2048,'Resize oversized textures even if bitmap scaling is ignored');
    console.log('PASS repeated tablet background GPU loss and foreground recovery');
    console.log('PASS touch tablet guest preview without AbortSignal.any or offset parent');
  }finally{await tablet.close()}
  const imageRecovery=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const savedContent=documents.get('settings/content.json');
  try{
    documents.set('settings/content.json',{etag:'qa-poster',json:async()=>({fields:{},poster:'qa-missing-poster'})});
    failPhoto='all';
    const missingPoster=imageRecovery.waitForResponse(response=>new URL(response.url()).pathname==='/api/event/poster'&&response.status()===404);
    await imageRecovery.goto(origin+'/spool/event/index.html#works');
    await missingPoster;
    await imageRecovery.locator('.event-poster-hero:not([data-custom-poster]) .ornament-poster').waitFor();
    await galleryReady(imageRecovery);
    const squareSize=async selector=>{
      const size=await imageRecovery.waitForFunction(selector=>{
        const element=document.querySelector('.work-card '+selector);
        if(!element)return null;
        if(element instanceof HTMLImageElement){
          const placeholder=element.parentElement.querySelector('.work-image-placeholder');
          if(!element.naturalWidth || placeholder?.getClientRects().length)return null;
        }
        const rect=element.getBoundingClientRect();
        return rect.width>0 && rect.height>0?{width:rect.width,height:rect.height}:null;
      },selector);
      return size.jsonValue();
    };
    const emptySize=await squareSize('.work-image-placeholder');
    assert.ok(Math.abs(emptySize.width-emptySize.height)<1);
    failPhoto=false;
    await imageRecovery.getByRole('button',{name:'一覧を更新'}).click();
    const realSize=await squareSize('img:not([hidden])');
    assert.ok(Math.abs(emptySize.height-realSize.height)<1);
  }finally{
    if(savedContent)documents.set('settings/content.json',savedContent);
    else documents.delete('settings/content.json');
    failPhoto=false;
    await imageRecovery.close();
  }
  await checkPhoneGalleryLayouts(browser,origin);
  console.log('PASS fresh mobile guest deep link, published work, 3D model and both photos, hidden editing controls, thirteen saved taps per work and persisted count after reload.');
  await page.goto(origin+'/spool/');
  let releaseMemberSession;
  heldMemberSession=new Promise(resolve=>{releaseMemberSession=resolve});
  let thumbnailPath,thumbnailReads;
  try{
    const thumb=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/thumb') && response.ok());
    await page.getByRole('button',{name:'イベント'}).click();
    thumbnailPath=new URL((await thumb).url()).pathname.replace('/functions/v1/spool-events','');
    thumbnailReads=seen.filter(route=>route===thumbnailPath).length;
    await page.locator('.work-card').first().waitFor({timeout:4000});
    assert.equal(await page.locator('[data-open-submission]:visible').count(),0);
    assert.equal(await page.getByRole('button',{name:'管理画面',exact:true}).count(),0);
  }finally{heldMemberSession=null;releaseMemberSession()}
  await page.locator('.work-card img').first().evaluate(image=>image.decode());
  assert.equal(seen.filter(route=>route===thumbnailPath).length,thumbnailReads,'Reuse the authenticated thumbnail');
  await page.locator('.gallery-heading-actions [data-open-submission]').click();
  await page.locator('#work-title').fill('撮影画像だけの作品');
  await page.locator('#work-comment').fill('カメラで撮影');
  await page.evaluate(()=>{
    const original=HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob=function(callback,type,...rest){
      if(this.width===2048 && this.height===2048 && type==='image/png'){
        HTMLCanvasElement.prototype.toBlob=original;
        return original.call(this,blob=>{window.finishFirstPhoto=()=>callback(blob)},type,...rest);
      }
      return original.call(this,callback,type,...rest);
    };
  });
  await modelInput.setInputFiles(glossy);
  await preview.waitFor();
  await page.waitForFunction(()=>typeof window.finishFirstPhoto==='function');
  assert.ok(await page.locator('#post-button').isDisabled());
  await page.locator('#entry-form').evaluate(form=>form.requestSubmit());
  assert.ok(await page.locator('#entry-image-error').isHidden());
  await page.evaluate(()=>window.finishFirstPhoto());
  await page.waitForFunction(()=>!document.querySelector('#post-button').disabled);
  await page.waitForFunction(()=>document.querySelector('#model-photo').files[0]?.name==='model-view.png');
  assert.equal(await page.locator('#entry-checklist summary').textContent(),'投稿前チェック 3/3');
  await page.locator('[data-clear="model-photo"]').click();
  await page.locator('#post-button').click();
  await page.locator('#entry-image-error').filter({hasText:'実物写真かモデル画像'}).waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'real-photo');
  assert.ok(await page.locator('#upload-meter').isHidden());
  await page.locator('#model-photo').setInputFiles({name:'wrong.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')});
  assert.match(await page.locator('#model-feedback').innerText(),/JPEG・PNG・WebP/);
  assert.equal(await page.locator('#model-photo').evaluate(input=>input.validity.customError),true);
  assert.ok(await page.locator('#entry-checklist').evaluate(checklist=>checklist.open));
  await page.locator('#entry-checklist button').filter({hasText:'実物写真またはモデル画像'}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'model-photo');
  await page.locator('[data-clear="model-photo"]').click();
  assert.equal(await page.locator('#model-photo').evaluate(input=>input.validity.valid),true);
  await page.getByRole('button',{name:'撮影用の全画面プレビューを開く'}).click();
  await page.locator('#entry-camera-stage canvas').waitFor();
  await page.locator('#entry-camera-shoot').click();
  await page.locator('#entry-camera').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#model-photo').files.length===1);
  assert.ok(await page.locator('#entry-image-error').isHidden());
  assert.equal(await page.locator('#entry-checklist summary').textContent(),'投稿前チェック 3/3');
  const storedImage=await page.locator('#model-photo').evaluate(input=>input.files[0].lastModified);
  choices.push(true);
  await page.locator('#submission [data-close-submission]:visible').first().click();
  await page.locator('#submission').waitFor({state:'hidden'});
  await page.locator('.gallery-heading-actions [data-open-submission]').click();
  await page.locator('#submission-viewer canvas').waitFor();
  assert.equal(await page.locator('#model-photo').evaluate(input=>input.files[0].lastModified),storedImage);
  rejectLargeSubmission=true;
  await page.locator('#post-button').click();
  await page.waitForFunction(()=>document.querySelector('#submission-error').textContent.includes('サーバーの容量上限を超えました'));
  assert.ok(await page.locator('#submission-error').isVisible());
  assert.equal(await page.locator('#model-photo').evaluate(input=>input.files[0].lastModified),storedImage);
  rejectLargeSubmission=false;
  const modelOnly=page.waitForResponse(r=>r.url().endsWith('/api/works')&&r.request().method()==='POST');
  await page.locator('#post-button').click();
  const onlyResponse=await modelOnly;
  assert.equal(onlyResponse.status(),201);
  const {work:onlyWork}=await onlyResponse.json();
  assert.deepEqual(onlyWork.photoSlots,['image','thumb']);
  assert.equal(onlyWork.model.singleFile,true);
  await page.locator('#submission').waitFor({state:'hidden'});
  await page.reload();
  await galleryReady(page);
  const manifestPath='/api/works/'+onlyWork.id+'/model';
  const binaryPath='/api/files/'+onlyWork.id+'/model-0';
  const manifestReads=seen.filter(path=>path===manifestPath).length;
  const binaryReads=seen.filter(path=>path===binaryPath).length;
  await page.locator('.work-card').filter({hasText:'撮影画像だけの作品'}).click();
  await page.getByRole('button',{name:'3Dモデル',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
  assert.equal(seen.filter(path=>path===manifestPath).length,manifestReads);
  assert.equal(seen.filter(path=>path===binaryPath).length,binaryReads+1);
  assert.ok(await page.locator('[data-media=real]').isHidden());
  assert.ok(await page.locator('[data-media=image]').isVisible());
  assert.deepEqual(errors,[]);
  const invited=await browser.newPage();
  try{
    await invited.addInitScript(()=>{
      if(!localStorage.getItem('spool-event-guest-v1'))localStorage.setItem('spool-event-guest-v1','broken');
    });
    const invalid=new URL(inviteUrl);
    invalid.hash=crypto.randomUUID();
    await invited.goto(invalid.href);
    await invited.locator('#invite-gate').filter({hasText:'URLを確認'}).waitFor();
    assert.equal(await invited.locator('#works').count(),0);
    await invited.goto(inviteUrl.split('#')[0]);
    await invited.reload();
    await invited.locator('#invite-gate').filter({hasText:'URLを確認'}).waitFor();
    await invited.goto('about:blank');
    await invited.goto(inviteUrl);
    await galleryReady(invited);
    const guestId=await invited.evaluate(()=>localStorage.getItem('spool-event-guest-v1'));
    assert.match(guestId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    await invited.locator('.skip').evaluate(link=>link.click());
    assert.equal(await invited.evaluate(()=>document.activeElement.id),'main');
    assert.ok(invited.url()===inviteUrl);
    await invited.locator('.work-card').first().click();
    const button=invited.locator('#detail-reactions button[data-reaction-work]').first();
    await button.waitFor();
    const before=Number(await button.locator('.reaction-count').innerText());
    await button.evaluate(b=>{for(let i=0;i<16;i++)b.click()});
    await invited.waitForFunction(before=>Number(document.querySelector('#detail-reactions button .reaction-count').textContent)===before+16,before);
    await invited.waitForFunction(()=>!document.querySelector('#detail-reactions button').disabled);
    const work=await button.getAttribute('data-reaction-work'),type=await button.getAttribute('data-reaction');
    await invited.waitForFunction(async({work,type,before})=>(await (await fetch('/api/reactions')).json()).counts[work]?.[type]===before+16,{work,type,before});
    await invited.waitForFunction(()=>!document.querySelector('#reset-view').disabled);
    await Promise.all([
      invited.waitForEvent('load'),
      invited.evaluate(()=>{
        const now=performance.now.bind(performance);
        performance.now=()=>now()+181000;
      })
    ]);
    assert.ok(invited.url()===inviteUrl,'Idle reload preserves the invitation');
    await galleryReady(invited);
    await invited.waitForFunction(()=>{
      const top=document.querySelector('#works').getBoundingClientRect().top;
      return Math.abs(top)<=30 || scrollY+innerHeight>=document.documentElement.scrollHeight-2;
    });
    for(const fragment of ['','#broken']){
      await invited.evaluate(hash=>{location.hash=hash},fragment);
      await invited.locator('#invite-gate').filter({hasText:'URLを確認'}).waitFor();
      assert.equal(await invited.locator('#works').count(),0);
      assert.equal(new URL(invited.url()).hash,fragment);
      await invited.goto(inviteUrl);
      await galleryReady(invited);
      assert.equal(await invited.evaluate(()=>localStorage.getItem('spool-event-guest-v1')),guestId);
    }
  }finally{await invited.close()}
  for(const touch of [false,true]){
    const logoPage=await browser.newPage({hasTouch:touch,viewport:{width:touch?390:1280,height:820}});
    try{
      const eventUrl=origin+'/spool/event/index.html?source=logo#works';
      await logoPage.goto(eventUrl);
      await galleryReady(logoPage);
      const logo=logoPage.locator('.prototype-brand');
      const navigations=[];
      logoPage.on('framenavigated',frame=>{
        if(frame===logoPage.mainFrame())navigations.push(frame.url());
      });
      await Promise.all([logoPage.waitForNavigation(),touch?logo.tap():logo.click()]);
      assert.equal(logoPage.url(),eventUrl);
      assert.equal(await logoPage.evaluate(()=>performance.getEntriesByType('navigation')[0].type),'reload');
      await galleryReady(logoPage);
      await logo.scrollIntoViewIfNeeded();
      const bounds=await logo.boundingBox();
      const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
      await Promise.all([logoPage.waitForURL(origin+'/spool/'),touch?(async()=>{
        await logoPage.touchscreen.tap(x,y);await logoPage.touchscreen.tap(x,y);
      })():logo.dblclick()]);
      assert.deepEqual(navigations,[eventUrl,origin+'/spool/']);
    }finally{await logoPage.close()}
  }
  console.log('PASS: direct guest visits, member-only entry from SPOOL, scoped API forwarding, gallery, submission dialog, multipart form, image and model reads under /spool/.');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));await rm(output,{recursive:true,force:true})}
