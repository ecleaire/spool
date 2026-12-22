import {demo,demoRequest} from './venue-test.js';
export function eventTimeout(ms){
  if(typeof AbortSignal.timeout==='function')return AbortSignal.timeout(ms);
  const controller=new AbortController();
  setTimeout(()=>controller.abort(new DOMException('Request timed out','TimeoutError')),ms);
  return controller.signal;
}
export function workFileURL(work, slot) {
  return `/api/files/${encodeURIComponent(work.id)}/${slot}?v=${encodeURIComponent(work.version || 1)}`;
}

export async function eventRequest(path, options = {}) {
  if(demo&&(path==='/reactions'||path==='/lottery'||(options.method||'GET')!=='GET'))return demoRequest(path,options);
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type'))
    headers.set('Content-Type', 'application/json');
  const response = await fetch('/api' + path, {credentials:'same-origin', ...options, headers});
  const data = await response.json().catch(error => {
    if (options.signal?.aborted || response.ok) throw error;
    return {error:'サーバーの応答を確認できませんでした。'};
  });
  if (!response.ok) {
    throw Object.assign(Error(data.error || '処理できませんでした。'), {status:response.status, data});
  }
  return data;
}

export async function eventSession(production, signal) {
  const response = await fetch('/api/session', {credentials:'same-origin', signal});
  if (response.status === 404) {
    if (production) throw Error('共有APIに接続できません。管理者に連絡してください。');
    return null;
  }
  if(!response.ok){
    const data=await response.json().catch(()=>({}));
    throw Object.assign(Error(data.error || '共有保存に接続できません。'),{status:response.status});
  }
  const data = await response.json();
  return data;
}

// Each read may finish before the gallery module is ready to consume it.
function settled(read) {
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  return read(controller.signal).then(
    value => ({status:'fulfilled', value}),
    reason => ({status:'rejected', reason:controller.signal.aborted
      ? Object.assign(Error('読み込みに時間がかかっています。もう一度お試しください。'),{name:'TimeoutError'}) : reason})
  ).finally(()=>clearTimeout(timeout));
}

async function retryTransientRead(read){
  const first=await read();
  if(first.status==='fulfilled')return first;
  const error=first.reason;
  if(!(error instanceof TypeError || error.name==='TimeoutError' || [408,500,502,503,504].includes(error.status)))return first;
  await new Promise(resolve=>setTimeout(resolve,250));
  return read();
}

export function startGalleryReads() {
  return {
    works:retryTransientRead(()=>settled(signal=>eventRequest('/works',{signal}))),
    session:retryTransientRead(()=>settled(signal=>eventSession(true,signal))),
    reactions:retryTransientRead(()=>settled(signal=>eventRequest('/reactions',{signal})))
  };
}

// These reads use the same identity as later media and reaction requests.
export function startDirectGalleryReads(config, token, workerReady) {
  const base=new URL('/functions/v1/spool-events/api/',config.url);
  const headers={apikey:config.key,Authorization:'Bearer '+token};
  const get=path=>retryTransientRead(()=>settled(async signal=>{
    if(demo&&path==='reactions')return demoRequest('/reactions');
    let response;
    try {
      response=await fetch(new URL(path,base),{
        headers,signal,credentials:'omit',redirect:'error',cache:'no-store'
      });
    } catch(error) {
      if (!(error instanceof TypeError)) throw error;
      // A failed direct connection can still use the already authenticated worker.
      await workerReady;
      signal.throwIfAborted();
      return path==='session' ? eventSession(true,signal) : eventRequest('/'+path,{signal});
    }
    if (response.status===401 && !token.startsWith('guest:')) {
      // The direct read captured a token before the service worker became ready.
      // Let the worker ask this page for its current session once.
      await workerReady;
      signal.throwIfAborted();
      return path==='session' ? eventSession(true,signal) : eventRequest('/'+path,{signal});
    }
    if(!response.ok){
      const data=await response.json().catch(()=>null);
      throw Object.assign(Error(data?.error||'イベントに接続できませんでした。'),{status:response.status});
    }
    return response.json();
  }));
  return {works:get('works'),session:get('session'),reactions:get('reactions')};
}
