import assert from 'node:assert/strict';
import release from '../../supabase/functions/spool-events/release.mjs';
const records=new Map();
const bucket={
 async get(key){return records.get(key)},
 async list({prefix}){return {objects:[...records.keys()].filter(key=>key.startsWith(prefix)).sort().map(key=>({key})),truncated:false}},
 async put(key,value,{onlyIf}={}){
   const old=records.get(key);
   if(onlyIf?.etagMatches && onlyIf.etagMatches!==old?.etag || onlyIf?.etagDoesNotMatch && old)return null;
   const record=key.endsWith('.json')?{etag:crypto.randomUUID(),json:async()=>JSON.parse(value)}:{body:await new Response(value).blob()};
   records.set(key,record);return record;
 }
};
bucket.list=async({prefix})=>({objects:await Promise.all([...records.keys()].filter(k=>k.startsWith(prefix)).map(async key=>({key,value:await records.get(key).json()})) )});
let now=Date.parse('2026-12-23T20:55:00+09:00');
Date.now=()=>now;
async function api(name,path,data,method='POST',expected=200){
 const admin=name==='admin';
 const response=await release.fetch(new Request('https://site.test/api/'+path,{
  method,headers:{Authorization:'Bearer token','Content-Type':'application/json'},body:JSON.stringify(data)
 }),{BUCKET:bucket,EVENT_IDENTITY:{fetch:async()=>Response.json({id:name,allowed:true,guest:!admin,canManageEvents:admin})}});
 const out=await response.json();
 assert.equal(response.status,expected,JSON.stringify(out));
 return out;
}
for(const id of ['a','b'])await bucket.put('works/'+id+'.json',JSON.stringify({id,title:'作品',visibility:'public',assets:['model.glb']}));
const config={open:true,version:0,total:2,hourly:1,percent:100};
await api('visitor','admin/lottery',config,'PUT',403);
const {venue}=await api('admin','admin/lottery',config,'PUT');
const draw=(name,action='draw')=>api(name,'lottery',{venue,action});
const tap=(name,id)=>api(name,'works/'+id+'/reactions',{type:'like'});
async function qualify(name){
 for(let i=0;i<9;i++)await tap(name,i%2?'a':'b');
 assert.equal((await draw(name)).reason,'more');
 await tap(name,'a');
}
await api('visitor','lottery',{venue:'wrong',action:'draw'},'POST',403);
await Promise.all(['one','two','three','four'].map(qualify));
const results=await Promise.all(['one','two','three','four'].map(n=>draw(n)));
assert.deepEqual(results.map(r=>r.reason).sort(),['done','wait','wait','wait']);
const winner=['one','two','three','four'][results.findIndex(r=>r.entry)];
const initialWin=results.find(r=>r.entry);
await api(winner,'lottery',{venue,action:'claim'},'POST',409);
assert.equal((await api(winner,'lottery',{venue,action:'claim',day:initialWin.day,number:initialWin.entry.number})).entry.claimed,true);
assert.equal((await draw(winner)).entry.claimed,true);
now+=3600000;
await Promise.all(['one','two','three','four'].map(n=>draw(n)));
const stats=()=>api('admin','admin/lottery',undefined,'GET');
assert.equal((await stats()).won,2);
assert.equal((await stats()).current,1);
assert.equal((await draw('new')).reason,'sold');
now+=3*3600000;
await api('admin','admin/lottery',{...config,total:3,version:1,percent:0},'PUT');
assert.equal((await draw(winner)).count,0);
await qualify(winner);
const repeated=await Promise.all([draw(winner),draw(winner)]);
assert.equal(repeated[0].entry.win,false);
assert.deepEqual(repeated[0],repeated[1]);
assert.equal((await stats()).won,2);
await api('admin','admin/lottery',{...config,version:2,rotate:true},'PUT');
await api(winner,'lottery',{venue,action:'draw'},'POST',403);
console.log('PASS lottery');
const slot={start:now+60000,end:now+120000,limit:1,percent:100};
const setup={...config,version:3,total:6,hourly:5,slots:[slot,{...slot,start:slot.end,end:slot.end+60000,percent:0}]};
await api('admin','admin/lottery',{...setup,slots:[slot,slot]},'PUT',400);
const saved=await api('admin','admin/lottery',setup,'PUT');
const roll=name=>api(name,'lottery',{venue:saved.venue,action:'draw'});
for(const name of ['aa','bb'])for(let i=0;i<10;i++)await tap(name,i?'a':'b');
assert.equal((await roll('aa')).next,slot.start);
now=slot.start;
assert.equal((await roll('aa')).entry.win,true);
assert.equal((await roll('bb')).next,slot.end);
assert.equal((await stats()).slots[0].won,1);
now=slot.end;
assert.equal((await roll('bb')).entry.win,false);
now+=60000;
assert.equal((await roll('cc')).reason,'ended');
console.log('PASS schedule');
const newConfig={...config,total:20,hourly:20,version:4,percent:0};
await api('admin','admin/lottery',newConfig,'PUT');
const play=(name,attempt)=>api(name,'lottery',{action:'draw',venue:saved.venue,attempt});
async function reactTen(name){
 for(let i=0;i<10;i++)await tap(name,i%2?'a':'b');
}
for(const name of ['lose','retryWin']){
 await reactTen(name);
 await reactTen(name);
 const miss=await play(name,1);
 assert.equal(miss.attempts,1);
 assert.equal(miss.count,0);
 assert.equal(miss.reason,'more');
 now+=60000;
 for(let i=0;i<9;i++){now+=5000;await tap(name,i%2?'a':'b')}
 const partial=await play(name,2);
 assert.equal(partial.count,9);
 assert.equal(partial.attempts,1);now+=5000;
 await tap(name,'a');
 const stale=await play(name,1);
 assert.equal(stale.reason,'ready');
 assert.equal(stale.attempts,1);
}
const twice=await Promise.all([play('lose',2),play('lose',2)]);
assert.deepEqual(twice[0],twice[1]);
assert.equal(twice[0].reason,'done');
assert.equal(twice[0].attempts,2);
assert.equal(twice[0].entry.win,false);
await api('admin','admin/lottery',{...newConfig,version:5,percent:100},'PUT');
now+=60000;
await reactTen('lose');
assert.deepEqual((await play('lose',3)).entry,twice[0].entry);
const before=(await stats()).won;
const retryWin=await play('retryWin',2);
assert.equal(retryWin.entry.win,true);
assert.equal(retryWin.attempts,2);
assert.equal((await stats()).won,before+1);
await reactTen('winOnce');
const firstWin=await play('winOnce',1);
now+=60000;
await reactTen('winOnce');
assert.deepEqual((await play('winOnce',2)).entry,firstWin.entry);
now+=86400000;
assert.equal((await play('lose',1)).attempts,0);
console.log('PASS retry eligibility, caps, concurrency and daily reset');
// Switching the gallery rate limit must not reset progress or bypass the draw caps.
const op=(await api('admin','session',undefined,'GET')).operations;
for(let i=0;i<6;i++)await tap('switch','a');
await api('admin','admin/operations',{...op,reactionLimited:true,limit:13,seconds:3},'PUT');
for(let i=0;i<4;i++)await tap('switch','a');
const status=()=>api('switch','lottery',{venue:saved.venue,action:'status'});
assert.equal((await status()).count,10);
assert.equal((await play('switch',1)).reason,'more');
assert.equal((await status()).works,1);
await tap('switch','b');
assert.equal((await status()).works,2);
const snapshot=await stats();
await api('admin','admin/lottery',{...newConfig,version:snapshot.version,open:false},'PUT');
await api('admin','admin/lottery',{...newConfig,version:snapshot.version},'PUT',409);
assert.equal((await play('switch',1)).reason,'closed');
assert.equal((await status()).attempts,0);
await api('admin','admin/lottery',{...newConfig,version:snapshot.version+1,percent:100},'PUT');
const win=await play('switch',1);
assert.equal(win.entry.win,true);
const claim={action:'claim',venue:saved.venue,number:win.entry.number,day:win.day};
await api('switch','lottery',{...claim,number:claim.number+1},'POST',409);
const beforeClaim=(await stats()).claimed;
const duplicates=await Promise.all([api('switch','lottery',claim),api('switch','lottery',claim)]);
assert.deepEqual(duplicates[0].entry,duplicates[1].entry);
assert.equal((await stats()).claimed,beforeClaim+1);
now+=86400000;
await api('switch','lottery',claim,'POST',409);
assert.equal((await status()).count,0);
assert.equal((await status()).attempts,0);
console.log('PASS cooldown changes, settings conflict, claim replay and midnight');

const report=await stats();
assert.equal(report.history.length,report.won);
assert.equal(report.hours.reduce((a,r)=>a+r.wins,0),report.won);
assert.equal(report.history.filter(r=>r.claimed).length,report.claimed);
assert.ok(report.history.every(r=>!('id' in r)));
await api('visitor','admin/lottery',{action:'stop'},'PUT',403);
const stopped=await api('admin','admin/lottery',{action:'stop'},'PUT');
assert.equal(stopped.open,false);
assert.equal(stopped.total,report.total);
assert.equal(stopped.venue,report.venue);
assert.deepEqual(stopped.history,report.history);
console.log('PASS anonymous hourly totals, claim validation and emergency stop');
