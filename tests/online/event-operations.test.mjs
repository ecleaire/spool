import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import release from '../../supabase/functions/spool-events/release.mjs';
import {prepareEventModelCache,dropEventModelCache,readEventModelFile} from '../../supabase/functions/spool-events/model-transfer.mjs';
const records=new Map();
const bucket={
 async get(key){return records.get(key)},
 async delete(key){records.delete(key)},
 async list({prefix,includeValue}){
   const keys=[...records.keys()].filter(key=>key.startsWith(prefix)).sort();
   return {objects:await Promise.all(keys.map(async key=>includeValue?{key,value:await records.get(key).json()}:{key})),truncated:false};
 },
 async put(key,value,{onlyIf,httpMetadata}={}){
   const old=records.get(key);
   if(onlyIf?.etagMatches && onlyIf.etagMatches!==old?.etag || onlyIf?.etagDoesNotMatch && old)return null;
   const record=key.endsWith('.json')?{etag:crypto.randomUUID(),json:async()=>JSON.parse(value)}:{body:await new Response(value).blob(),httpMetadata};
   records.set(key,record);return record;
 }
};
let promoted='';
let waitUntil;
const request=(path,method='GET',body,admin=true)=>release.fetch(new Request('https://site.test/api'+path,{
 method,headers:{Authorization:'Bearer token','Content-Type':'application/json'},body:body&&JSON.stringify(body)
}),{BUCKET:bucket,waitUntil,listEditAccounts:async()=>[{email:'member@test.example',is_admin:false}],grantAdmin:async email=>{promoted=email},
 EVENT_IDENTITY:{fetch:async()=>Response.json({allowed:true,id:'member',email:'member@test.example',canManageEvents:admin})}});
const session=async()=>await (await request('/session','GET',undefined,false)).json();
const {operations}=await session();
assert.equal(operations.reactionLimited,false);
assert.equal(operations.limit,13);
for(const changes of [{open:false},{open:true,startsAt:Date.now()+60000},{startsAt:null,closesAt:Date.now()-1000},{closesAt:null,open:true,reactionLimited:true,limit:2,seconds:19}]){
 const latest=(await session()).operations;
 assert.equal((await request('/admin/operations','PUT',{...latest,...changes})).status,200);
 assert.equal((await session()).canSubmit,changes.limit===2);
 if(!changes.limit)assert.equal((await request('/works','POST',{},false)).status,403);
}
assert.equal((await request('/admin/operations','PUT',operations)).status,409);
assert.equal((await request('/admin/operations','PUT',operations,false)).status,403);
for(const slots of [[],['thumb'],['real'],['image'],['real','image'],['image','thumb']]){
 const form=new FormData();
 form.set('metadata',JSON.stringify({title:'写真の確認',comment:'作品',author:'',root:'model.glb',files:['model.glb']}));
 form.set('model-0',new Blob(['model']),'model.glb');
 for(const slot of slots)form.set(slot,new Blob(['photo'],{type:'image/png'}),slot+'.png');
 const response=await release.fetch(new Request('https://site.test/api/works',{method:'POST',headers:{Authorization:'Bearer token'},body:form}),
   {BUCKET:bucket,EVENT_IDENTITY:{fetch:async()=>Response.json({allowed:true,id:'member',email:'member@test.example'})}});
 const hasPhoto=slots.includes('real')||slots.includes('image');
 assert.equal(response.status,hasPhoto?201:400);
 if(hasPhoto){
   const {work}=await response.json();
   assert.deepEqual(work.photoSlots,slots);
   for(const slot of ['real','image','thumb'])assert.equal(records.has('files/'+work.id+'/'+work.assetRevision+'/'+slot),slots.includes(slot));
   if(slots.includes('thumb'))assert.equal((await request('/files/'+work.id+'/thumb','GET',undefined,false)).status,200);
 }
}
const key='works/entry.json';
await bucket.put(key,JSON.stringify({id:'entry',title:'作品',visibility:'public',assets:['model.glb']}));
const testModel=new Uint8Array(512*1024).fill(65);
await bucket.put('files/entry/model-0',testModel,{httpMetadata:{contentType:'model/gltf-binary'}});
const rawModel=await request('/files/entry/model-0');
assert.deepEqual(new Uint8Array(await rawModel.arrayBuffer()),testModel);
const compressedModel=await request('/files/entry/model-0?v=1&transfer=gzip','GET',undefined,false);
assert.equal(compressedModel.headers.get('Content-Type'),'application/gzip');
assert.match(compressedModel.headers.get('Cache-Control'),/no-store/);
const compressedBytes=await compressedModel.blob();
assert.ok(compressedBytes.size<testModel.byteLength/10);
const expanded=new Response(compressedBytes.stream().pipeThrough(new DecompressionStream('gzip')));
assert.deepEqual(new Uint8Array(await expanded.arrayBuffer()),testModel);
const revision=crypto.randomUUID();
const previewKey='files/preview/'+revision+'/model-0';
await bucket.put('works/preview.json',JSON.stringify({id:'preview',title:'Preview work',visibility:'public',
  root:'model.glb',assets:['model.glb'],assetRevision:revision}));
await bucket.put(previewKey,testModel,{httpMetadata:{contentType:'model/gltf-binary'}});
const pending=[];
waitUntil=task=>pending.push(task);
const uncached=await request('/files/preview/model-0?transfer=auto','GET',undefined,false);
assert.equal(uncached.headers.get('Content-Type'),'model/gltf-binary');
assert.deepEqual(new Uint8Array(await uncached.arrayBuffer()),testModel);
await Promise.all(pending);
let originalRequests=0;
const realGet=bucket.get;
bucket.get=async key=>{if(key===previewKey)originalRequests++;return realGet(key)};
const prepared=await request('/files/preview/model-0?transfer=auto','GET',undefined,false);
assert.equal(prepared.headers.get('X-Event-Model-Transfer'),'prepared');
assert.equal(prepared.headers.get('Content-Type'),'application/gzip');
assert.equal(originalRequests,0);
const unzipped=new Response(prepared.body.pipeThrough(new DecompressionStream('gzip')));
assert.deepEqual(new Uint8Array(await unzipped.arrayBuffer()),testModel);
bucket.get=realGet;
waitUntil=undefined;
await bucket.put('works/preview.json',JSON.stringify({id:'preview',visibility:'hidden',assets:['model.glb'],assetRevision:revision}));
assert.equal((await request('/files/preview/model-0?transfer=auto','GET',undefined,false)).status,404);
waitUntil=task=>pending.push(task);
assert.equal((await request('/works/preview','DELETE')).status,200);
await Promise.all(pending);
assert.equal(records.has(previewKey+'.preview-v1.gz'),false);
assert.equal(records.has(previewKey),true);
waitUntil=undefined;
// Exercise the production list projection across page boundaries.
await bucket.put('works/hidden.json',JSON.stringify({id:'hidden',visibility:'hidden',assets:[]}));
assert.equal((await request('/files/hidden/model-0?transfer=gzip','GET',undefined,false)).status,404);
const listWorks=async admin=>(await (await request('/works','GET',undefined,admin)).json());
const expectedPublic=await listWorks(false),expectedAdmin=await listWorks(true);
assert.ok(expectedPublic.works.some(work=>work.id==='entry'));
assert.ok(!expectedPublic.works.some(work=>work.id==='hidden'));
assert.ok(expectedAdmin.works.some(work=>work.id==='hidden'));
const originalList=bucket.list,originalGet=bucket.get;
let pages=0,individualReads=0;
bucket.list=async options=>{
 if(options.prefix!=='works/')return originalList(options);
 assert.equal(options.includeValue,true);
 const keys=[...records.keys()].filter(key=>key.startsWith('works/') && (!options.cursor || key>options.cursor)).sort();
 const batch=keys.slice(0,2);
 pages++;
 return {objects:await Promise.all(batch.map(async key=>({key,value:await records.get(key).json()}))),
   truncated:keys.length>batch.length,cursor:batch.at(-1)};
};
bucket.get=key=>{if(key.startsWith('works/'))individualReads++;return originalGet(key)};
assert.deepEqual(await listWorks(false),expectedPublic);
assert.deepEqual(await listWorks(true),expectedAdmin);
assert.ok(pages>2);
assert.equal(individualReads,0);
bucket.get=originalGet;
bucket.list=originalList;
await bucket.put('works/removed.json',JSON.stringify({id:'removed',deleted:true}));
for(const id of ['entry','hidden','removed','missing','demo-tree']){
 await bucket.put('reactions/'+id+'.json',JSON.stringify({counts:{like:4},actors:{}}));
}
bucket.get=key=>{
 if(key.startsWith('works/') || key.startsWith('reactions/'))throw new Error('Guest counts should use the bulk query');
 return originalGet(key);
};
const requestedProjections=[];
bucket.list=async options=>{
 const {prefix,projection}=options;
 if(!projection)return originalList(options);
 requestedProjections.push(projection);
 const {objects,truncated}=await originalList({prefix,includeValue:true});
 return {truncated,objects:objects.map(({key,value})=>{
   if(projection==='reactionCounts')return {key,counts:value.counts};
   const {id,visibility,deleted,isDemo,demoOriginal}=value;
   return {key,id,visibility,deleted,isDemo,demoOriginal};
 })};
};
const guestCounts=await release.fetch(new Request('https://site.test/api/reactions',{headers:{Authorization:'Bearer token'}}),
 {BUCKET:bucket,SPOOL_EVENT_ENV:'production',EVENT_IDENTITY:{fetch:async()=>Response.json({allowed:true,id:'guest',guest:true})}});
assert.equal(guestCounts.status,200);
assert.deepEqual(await guestCounts.json(),{counts:{}});
assert.deepEqual(requestedProjections,[]);
bucket.get=originalGet;
bucket.list=originalList;
for(const id of ['entry','hidden','removed','missing','demo-tree'])await bucket.delete('reactions/'+id+'.json');
bucket.reactionHistory=async id=>id?{workId:id,rows:[]}:{points:[]};
assert.equal((await request('/admin/reaction-overview','GET',undefined,false)).status,403);
assert.deepEqual(await (await request('/admin/reaction-overview')).json(),{points:[]});
assert.equal((await request('/admin/reaction-history/entry','GET',undefined,false)).status,403);
assert.equal((await request('/admin/reaction-history/no-such-work')).status,404);
assert.deepEqual(await (await request('/admin/reaction-history/entry')).json(),{workId:'entry',rows:[]});
const rules=(await session()).operations;
assert.equal((await request('/admin/operations','PUT',{...rules,winners:{award:'entry'}})).status,200);
for(let batch=1;batch<=2;batch++){
 const response=await request('/works/entry/reactions','POST',{type:'like'},false);
 assert.equal(response.status,200);
 const data=await response.json();assert.equal(data.batch,batch);
 if(batch===2)assert.ok(data.until>Date.now()+18000);
}
assert.equal((await request('/works/entry/reactions','POST',{type:'like'},false)).status,429);
assert.equal((await request('/admin/reaction-invite','POST',{},false)).status,403);
const {token}=await (await request('/admin/reaction-invite','POST',{})).json();
assert.equal((await (await request('/admin/reaction-invite','POST',{})).json()).token,token);
for(const invalid of [null,'',crypto.randomUUID()]){
  assert.equal((await request('/reaction-invite','POST',{token:invalid},false)).status,403);
  assert.equal((await request('/works/entry/reactions','POST',{type:'like',invite:invalid},false)).status,403);
}
assert.equal((await request('/reaction-invite','POST',{token},false)).status,200);
for(let i=0;i<16;i++){
  const result=await request('/works/entry/reactions','POST',{type:'like',invite:token},false);
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{counts:{},batch:0,until:0});
}
assert.equal((await request('/works/entry/reactions','POST',{type:'like'},false)).status,429);
const changeLimit=async reactionLimited=>request('/admin/operations','PUT',{...(await session()).operations,reactionLimited});
assert.equal((await changeLimit('false')).status,400);
for(const invalid of [{limit:0},{limit:101},{seconds:0},{seconds:3601},{limit:2.5},{seconds:1.1}]){
 const current=(await session()).operations;
 assert.equal((await request('/admin/operations','PUT',{...current,...invalid})).status,400);
 assert.equal((await session()).operations.revision,current.revision);
}
assert.equal((await request('/admin/operations','PUT',{...(await session()).operations,reactionLimited:false},false)).status,403);
assert.equal((await session()).operations.reactionLimited,true);
assert.equal((await changeLimit(false)).status,200);
for(let tap=1;tap<=20;tap++){
 const response=await request('/works/entry/reactions','POST',{type:'like'},false);
 assert.deepEqual(await response.json(),{counts:{},batch:0,until:0});
}
assert.deepEqual((await (await request('/reactions','GET',undefined,false)).json()).counts,{});
assert.equal((await (await request('/reactions')).json()).counts.entry.like,38);
assert.equal((await changeLimit(true)).status,200);
assert.equal((await (await request('/works/entry/reactions','POST',{type:'like'},false)).json()).batch,1);
const account={email:'member@test.example',action:'post',allowed:false};
assert.equal((await request('/admin/edit-access/accounts','PUT',account)).status,200);
assert.equal((await session()).canSubmit,false);
assert.equal((await request('/admin/edit-access/accounts','PUT',{...account,action:'admin',allowed:true})).status,200);
assert.equal(promoted,account.email);
for(let i=0;i<105;i++)await bucket.put('audit/'+String(i).padStart(16,'0')+'.json',JSON.stringify({id:String(i)}));
const page=await (await request('/admin/audit')).json();
assert.equal(page.events.length,100);
const older=await (await request('/admin/audit?before='+encodeURIComponent(page.next))).json();
assert.ok(older.events.length>0 && older.events.length<100);
assert.equal(older.next,null);
const backup={scope:'same-site',records:{'settings/reactions.json':{types:[{id:'like',label:'好き',icon:'♥',enabled:true}]}}};
assert.equal((await request('/admin/restore-json','POST',{backup,expected:{}})).status,200);
assert.equal((await request('/admin/restore-json','POST',{backup,expected:{}})).status,409);
console.log('PASS event受付、投稿許可、管理者任命、連打制限、受賞、履歴ページ、JSON復元');
{
const large=randomBytes(13*1024*1024);
const largeKey='files/test-large/model-0';
const largeArchive=largeKey+'.preview-v1.gz';
const prepared=new Map();
const largeJobs=[];
let multipartUploads=0;
let completedParts=0;
const largeBucket={
 head:async key=>key===largeKey?{size:large.length}:prepared.has(key)?{size:prepared.get(key).length,httpMetadata:{contentType:'application/gzip'}}:undefined,
 get:async key=>key===largeKey?{body:new Blob([large]),size:large.length}:prepared.has(key)?{body:new Blob([prepared.get(key)]),size:prepared.get(key).length,httpMetadata:{contentType:'application/gzip'}}:undefined,
 createMultipartUpload:async()=>{multipartUploads++;return {uploadId:'example'}},
 resumeMultipartUpload:key=>{
  const pieces=[];
  return {uploadPart:async(number,bytes)=>{pieces.push(Buffer.from(bytes));return {etag:String(number)}},
   complete:async parts=>{completedParts=parts.length;prepared.set(key,Buffer.concat(pieces))},abort:async()=>{}}
 },
 delete:async key=>prepared.delete(key)
};
const largeRequest=new Request('https://example.test/model.glb?transfer=gzip');
const largeOptions={immutable:true,waitUntil:task=>largeJobs.push(task),isCurrent:async()=>true};
const cold=await readEventModelFile(largeRequest,'large.glb',largeKey,largeBucket,largeOptions);
assert.equal(cold.prepared,false);
assert.deepEqual(Buffer.from(await cold.file.body.arrayBuffer()),large);
await Promise.all(largeJobs.splice(0));
assert.equal(multipartUploads,1);
assert.equal(completedParts,3);
const warm=await readEventModelFile(largeRequest,'large.glb',largeKey,largeBucket,largeOptions);
assert.equal(warm.prepared,true);
const originalLarge=await new Response(new Blob([prepared.get(largeArchive)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
assert.deepEqual(Buffer.from(originalLarge),large);
prepared.set(largeKey,large);
dropEventModelCache(largeBucket,'files/test-large/',['large.glb'],task=>largeJobs.push(task));
await Promise.all(largeJobs.splice(0));
assert.equal(prepared.has(largeArchive),false);
assert.equal(prepared.get(largeKey),large);
prepareEventModelCache(largeBucket,largeKey,'large.glb',task=>largeJobs.push(task),async()=>false);
await Promise.all(largeJobs.splice(0));
assert.equal(prepared.has(largeArchive),false);
assert.equal(prepared.get(largeKey),large);
console.log('PASS background compression above 12 MiB and cleanup of derived model files only');

}
