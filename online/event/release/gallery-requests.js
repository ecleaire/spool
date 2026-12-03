export async function eventRequest(path, options = {}) {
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
  const data = await response.json();
  if (!response.ok) throw Error(data.error || '共有保存に接続できません。');
  return data;
}

// Each read may finish before the gallery module is ready to consume it.
function settled(read) {
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  return read(controller.signal).then(
    value => ({status:'fulfilled', value}),
    reason => ({status:'rejected', reason:controller.signal.aborted
      ? Error('読み込みに時間がかかっています。もう一度お試しください。') : reason})
  ).finally(()=>clearTimeout(timeout));
}

export function startGalleryReads() {
  return {
    works:settled(signal=>eventRequest('/works',{signal})),
    session:settled(signal=>eventSession(true,signal)),
    reactions:settled(signal=>eventRequest('/reactions',{signal}))
  };
}

// These reads use the same guest identity as later media and reaction requests.
export function startGuestGalleryReads(config, token) {
  const base=new URL('/functions/v1/spool-events/api/',config.url);
  const headers={apikey:config.key,Authorization:'Bearer '+token};
  const get=path=>settled(async signal=>{
    const response=await fetch(new URL(path,base),{
      headers,signal,credentials:'omit',redirect:'error',cache:'no-store'
    });
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'イベントに接続できませんでした。');
    return data;
  });
  return {works:get('works'),session:get('session'),reactions:get('reactions')};
}
