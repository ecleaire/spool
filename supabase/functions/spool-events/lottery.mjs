const key='christmas-2026/lottery.json';
const initial={open:false,percent:10,total:0,hourly:0,won:0,hours:{},entries:{},version:0};
export const jst=ms=>new Date(ms+32400000).toISOString().slice(0,13);
export function dailyReaction(actor,now){
 const day=jst(now).slice(0,10);
 const recent=actor.day===day?actor.recent||[]:[];
 return {day,taps:Math.min(10,(actor.day===day?actor.taps||0:0)+1),recent:[...recent.slice(-9),now]};
}
// Keep the existing cooldown independent of the venue counter.
export function recordTap(previous,id,now){
 const actors={...previous};
 for(const [key,actor] of Object.entries(actors))if(actor.updatedAt<now-86400000)delete actors[key];
 const prior=actors[id]||{};
 actors[id]={...prior,...dailyReaction(prior,now),updatedAt:now};
 return actors;
}
function report(s){
 const history=[],hours=new Map();
 for(const e of Object.values(s.entries)){
   const hour=jst(e.at);
   for(const k of new Set([jst(e.firstAt??e.at),hour])){
     const row=hours.get(k)||{hour:k,people:0,wins:0};
     row.people++;
     if(k===hour&&e.win)row.wins++;
     hours.set(k,row);
   }
   if(e.win)history.push({number:e.number,at:e.at,claimed:!!e.claimed,claimedAt:e.claimedAt??null});
 }
 return {history:history.sort((a,b)=>b.number-a.number),hours:[...hours.values()].sort((a,b)=>b.hour.localeCompare(a.hour))};
}
export async function lottery(req,store,user,{read,update,list,body,fail}){
 const admin=new URL(req.url).pathname==='/api/admin/lottery';
 if(admin&&!user.canManage)fail(403,'管理者のみ設定できます。');
 if(!admin&&user.role!=='guest')fail(403,'会場ページから参加してください。');
 const input=req.method==='GET'?{}:await body(req,20000);
 if(!input||Array.isArray(input)||typeof input!=='object')fail(400,'入力内容を確認してください。');
 const now=()=>jst(Date.now());
 const summary=(s,h)=>({...report(s),serverTime:Date.now(),next:availability(s,Date.now()).next,
   claimed:Object.values(s.entries).filter(e=>e.win&&e.claimed).length,open:s.open,percent:s.percent,total:s.total,hourly:s.hourly,won:s.won,
   slots:(s.slots||[]).map(slot=>({...slot,won:slotWins(s,slot)})),current:s.hours[h]||0,version:s.version,venue:s.venue});
 if(admin){
   if(req.method==='GET')return Response.json(summary((await read(store,key,initial)).value,now()));
   if(req.method!=='PUT')fail(405,'操作を確認してください。');
   if(input.action==='stop'){
     const stopped=await update(store,key,initial,s=>({...s,open:false,version:s.version+1}));
     return Response.json(summary(stopped,now()));
   }
   const {open,percent,total,hourly,version,rotate}=input;
   if((rotate!==undefined&&typeof rotate!=='boolean')||typeof open!=='boolean'||!Number.isFinite(percent)||percent<0||percent>100||
      ![total,hourly].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000)||
      (open&&(!total||!hourly)))fail(400,'確率と景品数を確認してください。');
   const slots=validateSlots(input.slots??[],fail);
   const saved=await update(store,key,initial,s=>{
     if(s.version!==version)fail(409,'設定が変更されました。開き直してください。');
     if(total<s.won||hourly<(s.hours[now()]||0))fail(400,'当選済みの数より小さくできません。');
     if(slots.some(slot=>slotWins(s,slot)>slot.limit))fail(400,'時間枠の上限を当選済みの数より小さくできません。');
     return {...s,slots,open,percent,total,hourly,version:version+1,venue:rotate||!s.venue?crypto.randomUUID():s.venue};
   });
   return Response.json(summary(saved,now()));
 }
 if(req.method!=='POST'||!['status','draw','claim'].includes(input.action))fail(400,'操作を確認してください。');
 const validate=s=>{if(!s.venue||s.venue!==input.venue)fail(403,'会場の専用リンクから開いてください。')};
 const state=(await read(store,key,initial)).value;
 validate(state);
 const day=now().slice(0,10);
 if(input.action!=='status'&&input.day!==undefined&&input.day!==day)fail(409,'日付が変わりました。画面を更新してください。');
 const id=day+'/'+user.id;
 const attempts=e=>e?.attempt??(e?1:0);
 const finished=e=>e?.win||attempts(e)>=2;
 const actors=[];
 if(input.action!=='claim'){
   const rows=await list(store,'reactions/',true);
   for(const row of rows){
     const actor=row.value?.actors?.[user.id];
     if(actor?.day===day)actors.push({...actor,work:row.key.slice(10,-5)});
   }
 }
 function status(s,at){
   const {next}=availability(s,at);
   const entry=s.entries[id];
   // Only reactions after the first loss can qualify for a second draw.
   const taps=actors.map(a=>entry&&!finished(entry)?(a.recent||[]).filter(t=>t>entry.at).length:a.taps||0);
   const works=taps.filter(n=>n>0).length;
   const count=finished(entry)?10:Math.min(10,taps.reduce((sum,n)=>sum+n,0));
   const reason=finished(entry)?'done':!s.open?'closed':s.won>=s.total?'sold':next===null?'ended':next>at?'wait':count<10||works<2?'more':'ready';
   const reacted=actors.filter((_,i)=>taps[i]>0).map(a=>a.work);
   return {day,serverTime:at,count,works,reacted,reason,entry,next,attempts:attempts(entry)};
 }
 let result;
 // A single revision check covers the daily ticket, both caps and settings.
 await update(store,key,initial,s=>{
   validate(s);
   const at=Date.now(),h=jst(at);
   if(!h.startsWith(day))fail(409,'日付が変わりました。再読み込みしてください。');
   result=status(s,at);
   if(input.action==='claim'&&(!result.entry?.win||input.day!==day||input.number!==result.entry.number))fail(409,'当選番号が一致しません。更新してください。');
   if(input.action==='claim'&&!result.entry.claimed){
     const entry={...result.entry,claimed:true,claimedAt:at};
     result.entry=entry;
     return {...s,entries:{...s.entries,[id]:entry}};
   }
   if(input.action!=='draw'||result.reason!=='ready'||(input.attempt??1)!==result.attempts+1)return null;

   const win=crypto.getRandomValues(new Uint32Array(1))[0]/2**32 < availability(s,at).percent/100;
   const entry={win,claimed:false,at,firstAt:result.entry?.at??at,number:win?s.won+1:null,attempt:result.attempts+1};
   const next={...s,won:s.won+Number(win),hours:{...s.hours,[h]:(s.hours[h]||0)+Number(win)},entries:{...s.entries,[id]:entry}};
   result=status(next,at);
   return next;
 });
 return Response.json(result);
}
function slotWins(s,slot){
 return Object.values(s.entries).filter(e=>e.win&&e.at>=slot.start&&e.at<slot.end).length;
}
function validateSlots(raw,fail){
 const invalid=()=>fail(400,'時間枠の日時・確率・個数を確認してください。時間枠は重ねずに設定します。');
 if(!Array.isArray(raw)||raw.length>100)invalid();
 const slots=raw.map(row=>{
   const {start,end,percent,limit}=row||{};
   if(![start,end].every(n=>Number.isSafeInteger(n)&&n>0&&n<4102444800000&&n%60000===0)||
     start>=end||!Number.isFinite(percent)||percent<0||percent>100||
     !Number.isSafeInteger(limit)||limit<1||limit>1000000)invalid();
   return {start,end,percent,limit};
 }).sort((a,b)=>a.start-b.start);
 if(slots.some((v,i)=>i&&v.start<slots[i-1].end))invalid();
 return slots;
}
function availability(s,at){
 const h=jst(at),slots=s.slots||[];
 const hourEnd=at-at%3600000+3600000;
 const earliest=(s.hours[h]||0)>=s.hourly?hourEnd:at;
 if(!slots.length)return {next:earliest,percent:s.percent};
 for(const slot of slots){
   if(slot.end<=earliest||slotWins(s,slot)>=slot.limit)continue;
   return {next:Math.max(earliest,slot.start),percent:slot.percent};
 }
 return {next:null};
}
