import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '../../online/node_modules/@electric-sql/pglite/dist/index.js';
import release from '../../supabase/functions/spool-events/release.mjs';

const {resolveModelFile}=await import('../../online/event/release/model-package.js');
const files=[{name:'surface.png'},{name:'models/surface.png'}];
for(const order of [files,[...files].reverse()]){
  assert.equal(resolveModelFile({root:'models/star.gltf',files:order},'./surface.png'),files[1]);
}
const sql=await readFile(new URL('../../supabase/event-submissions.sql',import.meta.url),'utf8');
const db=new PGlite();
try{
  await db.exec('create role anon; create role authenticated; create role service_role; create schema storage; create table storage.buckets(id text primary key,name text,public boolean);');
  await db.exec(sql);await db.exec(sql);
  assert.deepEqual((await db.query('select public from storage.buckets')).rows,[{public:false}]);
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(db.query('select * from public.spool_event_records'),/permission denied/);
    await db.exec('reset role');
  }
  const historySql=await readFile(new URL('../../supabase/event-reaction-history.sql',import.meta.url),'utf8');
  await db.exec(`insert into public.spool_event_records(key,value) values
    ('reactions/older-work.json','{"counts":{"like":14}}'),
    ('reactions/other-work.json','{"counts":{"like":7}}')`);
  await db.exec(historySql);
  await db.exec(historySql);
  await db.exec(`update public.spool_event_records set value='{"counts":{"like":15},"reactionReceipt":"receipt-1"}' where key='reactions/older-work.json';
    update public.spool_event_records set value='{"counts":{"like":16},"reactionReceipt":"receipt-2"}' where key='reactions/older-work.json';
    update public.spool_event_records set value='{"counts":{"like":17}}' where key='reactions/older-work.json';
    insert into public.spool_event_records(key,value) values('reactions/new-work.json','{"counts":{"like":1},"reactionReceipt":"receipt-3"}');`);
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(db.query("select public.spool_event_reaction_history('older-work')"),/permission denied/);
    await assert.rejects(db.query('select * from public.spool_event_reaction_days'),/permission denied/);
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  const getHistory=async id=>(await db.query('select public.spool_event_reaction_history($1) as history',[id])).rows[0].history;
  for(const [id,opening,received,closing,adjustment] of [
    ['older-work','14','2','17','1'],['other-work','7','0','7','0'],['new-work','0','1','1','0']
  ]){
    const history=await getHistory(id);
    assert.deepEqual(history.rows,[{day:history.today,today:true,baseline:true,opening,received,closing,adjustment}]);
  }
  await db.exec('reset role');
  await db.exec(`update public.spool_event_reaction_log set started_at=started_at-interval '2 days';
    insert into public.spool_event_reaction_days(work_id,day,opening,received,closing)
      values ('older-work',(statement_timestamp() at time zone 'Asia/Tokyo')::date-2,10,4,14)`);
  const overviewSql=await readFile(new URL('../../supabase/event-reaction-overview.sql',import.meta.url),'utf8');
  await db.exec(overviewSql);
  await db.exec(overviewSql);
  await db.exec('set role authenticated');
  await assert.rejects(db.query('select public.spool_event_reaction_overview()'),/permission denied/);
  await db.exec('reset role; set role service_role;');
  const {overview}=(await db.query('select public.spool_event_reaction_overview() as overview')).rows[0];
  assert.equal(overview.points.length,4);
  assert.deepEqual(overview.points.filter(point=>point.workId==='older-work').map(point=>[point.opening,point.received,point.closing]),
    [['10','4','14'],['14','2','17']]);
  await db.exec('reset role');
  const daily=await getHistory('older-work');
  assert.deepEqual(daily.rows.map(row=>[row.opening,row.received,row.closing]),[
    ['14','2','17'],['14','0','14'],['10','4','14']
  ]);
  const stored=new Map();
  const bucket={
    async get(key){
      if(key.endsWith('.json')){
        const row=(await db.query('select value, revision from public.spool_event_records where key=$1',[key])).rows[0];
        return row && {etag:row.revision,json:async()=>row.value};
      }
      const blob=stored.get(key);return blob && {body:blob.stream(),size:blob.size,httpMetadata:{contentType:blob.type}};
    },
    async put(key,value,{httpMetadata,onlyIf}={}){
      if(!key.endsWith('.json')){stored.set(key,new Blob([await new Response(value).arrayBuffer()],{type:httpMetadata.contentType}));return {}}
      const old=await this.get(key);
      if((old && onlyIf?.etagDoesNotMatch==='*') || (onlyIf?.etagMatches && old?.etag!==onlyIf.etagMatches))return null;
      await db.query('insert into public.spool_event_records(key,value) values($1,$2) on conflict(key) do update set value=excluded.value, revision=gen_random_uuid()',[key,value]);
      return this.get(key);
    },
    async list({prefix}){return {objects:(await db.query('select key from public.spool_event_records where key like $1',[prefix+'%'])).rows,truncated:false}}
  };
  function call(path,role,init){
    return release.fetch(new Request('https://example.invalid/api/'+path,init),{BUCKET:bucket,listEditAccounts:async()=>[{email:'member',is_admin:false}],EVENT_IDENTITY:{
      fetch:async()=>role==='denied'?new Response(null,{status:403}):Response.json({id:role,allowed:true,canManageEvents:role==='admin'})
    }});
  }
  const form=new FormData();
  form.set('metadata',JSON.stringify({title:'星',comment:'ツリー用',author:'',root:'star.gltf',files:['star.gltf']}));
  for(const key of ['real','image'])form.set(key,new Blob(['mock photo'],{type:'image/png'}),key+'.png');
  form.set('model-0',new Blob(['{"asset":{"version":"2.0"}}']),'star.gltf');
  const result=await call('works','member',{method:'POST',body:form});
  assert.equal(result.status,201);
  const {work}=await result.json();
  assert.equal((await (await call('works','member')).json()).works[0].title,'星');
  const unlock=password=>call('works/'+work.id+'/unlock','member',{method:'POST',body:JSON.stringify({password})});
  const settings=(key,value,role='admin')=>call('admin/edit-access/'+key,role,{method:'PUT',body:JSON.stringify(value)});
  for(const password of ['2016','0000','1111'])assert.equal((await unlock(password)).status,200);
  assert.equal((await settings('accounts',{email:'member',allowed:false},'member')).status,403);
  assert.equal((await settings('accounts',{email:'member',allowed:false})).status,200);
  assert.equal((await unlock('2016')).status,403);
  assert.equal((await (await call('works','member')).json()).works[0].canEdit,false);
  assert.equal((await settings('accounts',{email:'member',allowed:true})).status,200);
  assert.equal((await settings('passwords',{passwords:['new-edit-code']})).status,200);
  assert.equal((await unlock('2016')).status,403);
  assert.equal((await unlock('new-edit-code')).status,200);
  const meta=JSON.parse(form.get('metadata'));meta.version=1;
  form.set('metadata',JSON.stringify(meta));
  assert.equal((await call('works/'+work.id,'member',{method:'PUT',body:form})).status,403);
  for(let i=0;i<5;i++)assert.equal((await unlock('wrong')).status,403);
  assert.equal((await unlock('new-edit-code')).status,429);
  await bucket.put('settings/operations.json',JSON.stringify({open:true,closesAt:null,reactionLimited:true,limit:13,seconds:3,winners:{}}));
  const react=()=>call('works/'+work.id+'/reactions','member',{method:'POST',body:JSON.stringify({type:'like'})});
  const realNow=Date.now;
  let now=realNow();
  try{
    Date.now=()=>now;
    for(let tap=1;tap<=13;tap++){
      const response=await react();
      assert.equal(response.status,200);
      const state=await response.json();
      assert.deepEqual(state.counts,{});
      assert.equal(state.until,tap===13?now+3000:0);
    }
    assert.equal((await react()).status,429);
    now+=3000;
    const resumed=await (await react()).json();
    assert.deepEqual(resumed.counts,{});assert.equal((await (await call('reactions','admin')).json()).counts[work.id].like,14);
    assert.equal(resumed.batch,1);
  }finally{Date.now=realNow}
  const model='files/'+work.id+'/model-0';
  assert.equal((await (await call(model,'member')).json()).asset.version,'2.0');
  const visibility={method:'PUT',body:JSON.stringify({visibility:'hidden'})};
  assert.equal((await call('works/'+work.id+'/visibility','member',visibility)).status,403);
  assert.equal((await call('works/'+work.id+'/visibility','admin',visibility)).status,200);
  assert.equal((await (await call('works','member')).json()).works.length,0);
  for(const asset of ['real','image','model-0'])assert.equal((await call('files/'+work.id+'/'+asset,'member')).status,404);
  assert.equal((await call(model,'admin')).status,200);
  assert.equal((await call(model,'denied')).status,403);
  console.log('PASS: repeatable private schema, role isolation, work submission, model retrieval and hidden assets.');
}finally{await db.close()}
