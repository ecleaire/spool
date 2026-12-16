export const demo=typeof location!=='undefined' && /\/venue-test(?:-wheel)?\.html$/.test(location.pathname);
const key='spool-venue-test-v1';
export function demoRequest(path,options={}){
  const state=JSON.parse(sessionStorage.getItem(key)||'{"counts":{}}');
  const input=options.body?JSON.parse(options.body):{};
  if(path==='/reactions')return {counts:state.counts};
  const work=path.match(/^\/works\/([\w-]+)\/reactions$/)?.[1];
  if(work){
    const counts=state.counts[work]??={};
    counts[input.type]=(counts[input.type]||0)+1;
    sessionStorage.setItem(key,JSON.stringify(state));
    return {counts,batch:0,until:0};
  }
  if(path!=='/lottery')throw Error('テスト会場では利用できません。');
  const works=Object.keys(state.counts).length;
  const count=Math.min(10,Object.values(state.counts).flatMap(Object.values).reduce((a,b)=>a+b,0));
  const ready=works>=2&&count===10;
  if(input.action==='draw'&&ready&&!state.entry)state.entry={win:true,number:'TEST',claimed:false};
  if(input.action==='claim'&&state.entry)state.entry.claimed=true;
  sessionStorage.setItem(key,JSON.stringify(state));
  const serverTime=Date.now();
  return {works,reacted:Object.keys(state.counts),count,serverTime,day:new Date(serverTime+32400000).toISOString().slice(0,10),
    reason:state.entry?'done':ready?'ready':'more',entry:state.entry,attempts:state.entry?1:0};
}
export function resetDemo(){sessionStorage.removeItem(key);location.reload()}
