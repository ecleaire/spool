// Keep the release's file, image, XHR progress and streaming APIs on the same origin.
const config=__EVENT_CONFIG__;
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
  if(event.data==='event-claim' && event.source?.url?.startsWith(self.registration.scope))
    event.waitUntil(self.clients.claim());
});
const pendingAuthorization=new Map();
async function readPageToken(page){
  // Ask again if a waking tab misses the first token request, before forwarding the body.
  async function readToken(){
    const channel=new MessageChannel();
    try{
      return await new Promise(resolve=>{
        const timer=setTimeout(()=>resolve(undefined),10000);
        channel.port1.onmessage=message=>{clearTimeout(timer);resolve(message.data ?? null)};
        page.postMessage('event-authorization',[channel.port2]);
      });
    }finally{channel.port1.close()}
  }
  let token=await readToken();
  if(token===undefined)token=await readToken();
  return token;
}
async function forward(event,url){
  const page=await self.clients.get(event.clientId);
  if(!page?.url.startsWith(self.registration.scope))return new Response(null,{status:403});
  // Requests for one page's thumbnails or model files share only the in-flight check.
  let authorization=pendingAuthorization.get(page.id);
  if(!authorization){
    authorization=readPageToken(page).finally(()=>pendingAuthorization.delete(page.id));
    pendingAuthorization.set(page.id,authorization);
  }
  const token=await authorization.catch(()=>undefined);
  const failure=(error,status)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}});
  if(token===undefined)return failure('ログイン確認に時間がかかっています。この画面でもう一度お試しください。',503);
  if(!token)return failure('SPOOLにログインし直してください。',401);
  const request=event.request;
  const headers=new Headers({apikey:config.key,Authorization:'Bearer '+token});
  if(request.headers.has('Content-Type'))headers.set('Content-Type',request.headers.get('Content-Type'));
  try{
    const result=await fetch(config.url+'/functions/v1/spool-events'+url.pathname+url.search,{
      method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:await request.blob(),
      credentials:'omit',redirect:'error',cache:'no-store',signal:request.keepalive?undefined:request.signal
    });
    return new Response(result.body,{status:result.status,headers:{'Content-Type':result.headers.get('Content-Type')||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',"Content-Security-Policy":"default-src 'none'",
      ...(result.headers.has('Content-Disposition')?{'Content-Disposition':result.headers.get('Content-Disposition')}:{})}});
  }catch{return failure('イベントに接続できませんでした。通信状態を確認してください。',503)}
}
// Serve a small built-in screen if the installed app is launched without a connection.
function offlineEventPage(){
  return new Response(`<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#173f32">
<title>SPOOL イベント</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f7ef;color:#173f32;font:1rem/1.6 system-ui}main{padding:1.5rem;max-width:30rem}h1{font-size:1.5rem}a{display:inline-block;padding:.65rem 1.1rem;background:#173f32;color:white;border-radius:.5rem}</style>
<main><h1>SPOOL イベント</h1><p>イベントに接続できません。通信状態を確認して、もう一度開いてください。</p><a href="">再読み込み</a></main></html>`,
    {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"}});
}
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method==='GET' && event.request.mode==='navigate' && url.href.startsWith(self.registration.scope)){
    event.respondWith(fetch(event.request,{cache:'no-store'}).catch(offlineEventPage));
    return;
  }
  if(url.origin===self.location.origin && url.pathname.startsWith('/api/'))event.respondWith(forward(event,url));
});
