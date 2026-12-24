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
bucket.list=async({prefix,projection})=>({objects:await Promise.all([...records.keys()].filter(k=>k.startsWith(prefix)).map(async key=>{const value=await records.get(key).json();return projection?{key,...value}:{key,value}}) )});
import {chromium} from '../../online/node_modules/playwright-core/index.mjs';
import {buildEvent} from '../../online/event/build.mjs';
import http from 'node:http';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const output=fs.mkdtempSync(join(tmpdir(),'spool-lottery-'));
let admin=true,failStatus=false,dropDraw=false,drawCalls=0;
const server=http.createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path.startsWith('/functions/')){
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   if(failStatus&&path.endsWith('/api/lottery')){
     failStatus=false;
     res.writeHead(503,{'Content-Type':'application/json'}).end('{}');return;
   }
   const id=admin?'admin':req.headers.authorization.slice(7);
   const r=await release.fetch(new Request('https://site.test'+path.slice(path.indexOf('/api/')),{method:req.method,headers:{Authorization:'Bearer token','Content-Type':'application/json'},body:chunks.length?Buffer.concat(chunks):undefined}),{BUCKET:bucket,EVENT_IDENTITY:{fetch:async()=>Response.json({id,guest:!admin,allowed:true,canManageEvents:admin})}});
   if(path.endsWith('/api/lottery')&&chunks.length&&JSON.parse(Buffer.concat(chunks).toString()).action==='draw'){
     drawCalls++;
     if(dropDraw){dropDraw=false;res.writeHead(503).end();return}
   }
   res.writeHead(r.status,Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));return;
 }
 const file=output+(path==='/event/'?'/event/index.html':path);
 if(!path.startsWith('/event/')||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return}
 res.setHeader('content-type',file.endsWith('.html')?'text/html':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'image/webp');res.end(fs.readFileSync(file));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
let b;
try{
await buildEvent([output],{url,key:'test'},true,'test');
b=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium'});
const context=await b.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});const p=await context.newPage();
p.setDefaultTimeout(15000);
p.on('pageerror',e=>console.log(e.message));
 await p.goto(url+'/event/');
 await p.locator('.gallery-heading-actions').getByText('管理画面',{exact:true}).click();
 await p.click('#admin-operations-open');
 await p.locator('#operations-form').waitFor();
 await p.click('#admin-venue-open');
 for(const [name,value] of [['total',10],['hourly',2],['percent',100]])await p.fill('[name='+name+']',String(value));
 await p.check('#lottery-admin input[name=open]');
 await p.getByText('設定を保存',{exact:true}).last().click();
 await p.waitForFunction(()=>document.querySelector('[name=link]').value);
 const link=await p.inputValue('[name=link]');
 await p.locator('#venue-code canvas').waitFor();
 assert.ok(await p.locator('#venue-code canvas').evaluate(el=>el.width>300));
 await p.locator('#stopVenue').waitFor();
 await bucket.put('works/aurora.json',JSON.stringify({id:'aurora',title:'星のオーナメント',visibility:'public',author:'テスト',comment:'',assets:['star.glb'],root:'star.glb',createdAt:Date.now(),backgroundColor:'#eeeeee',photoSlots:[],version:1}));
 await bucket.put('works/snow.json',JSON.stringify({id:'snow',title:'雪の結晶作品',visibility:'public',author:'テスト',comment:'',assets:['star.glb'],root:'star.glb',createdAt:Date.now(),backgroundColor:'#eeeeee',photoSlots:[],version:1}));
 admin=false;
 const blocked=await b.newPage();
 await blocked.addInitScript(()=>Object.defineProperty(window,'sessionStorage',{get(){throw Error('blocked')}}));
 await blocked.goto(link);
 await blocked.getByText(/抽選にはブラウザーの保存許可/).waitFor({timeout:8000});
 await blocked.locator('.work-card').first().waitFor({timeout:8000});
 assert.equal(await blocked.locator('#lottery-entry').count(),0);
 await blocked.close();
 await p.goto(link);
 await p.waitForURL('**/venue.html#venue-info');
 await p.waitForSelector('#lottery-entry');

 assert.equal(await p.locator('[data-open-submission]:visible').count(),0);
 assert.equal(await p.locator('.venue-intro').count(),1);
 await p.locator('.work-card').filter({hasText:'星のオーナメント'}).first().click();
 const like=p.locator('#detail-reactions button[data-reaction-work]').first();
 await like.waitFor();
 for(let n=1;n<=10;n++){
   const saved=p.waitForResponse(r=>r.url().endsWith('/works/aurora/reactions')&&r.status()===200);
   await like.click();await saved;
 }
 await p.waitForFunction(()=>document.querySelector('#lottery-entry').textContent.includes('1/2作品'));
 await p.getByText('あと1作品にリアクションで抽選！',{exact:true}).waitFor();
 assert.equal(await p.locator('#venue-wheel').isVisible(),false);
 await p.click('#close-detail');
 await p.locator('.work-card').filter({hasText:'雪の結晶作品'}).first().click();
 const initial=p.url();
 await like.click();
 const wheel=p.frameLocator('#venue-wheel iframe');
 await wheel.locator('#spin:enabled').waitFor();
 assert.equal(p.url(),initial);
 assert.equal(await wheel.locator('#count').innerText(),'10 / 10 回');
 await p.click('#venue-wheel > button');
 await p.locator('#work-detail[open]').waitFor();
 assert.equal(await p.innerText('#detail-title'),'雪の結晶作品');
 await p.click('#close-detail');
 await p.click('#lottery-entry');
 dropDraw=true;
 await wheel.locator('#spin:enabled').click();
 await wheel.locator('#teacher').waitFor();
 assert.equal(drawCalls,1,'Recover the saved result without a second draw');
 await p.click('#venue-wheel > button');
 await p.reload();
 await p.click('#lottery-entry');
 await wheel.locator('#result').waitFor();
 await wheel.locator('#teacher').waitFor();
 const other=await p.context().newPage();
 other.setDefaultTimeout(8000);
 await other.goto(link);await other.click('#lottery-entry');
 const otherWheel=other.frameLocator('#venue-wheel iframe');
 await otherWheel.locator('#teacher').waitFor();
 await p.bringToFront();
 if(!await wheel.locator('dialog[open]').count())await wheel.getByText('当たり画面を表示').click();
 await wheel.locator('#close').click();
 await wheel.locator('#back').click();
 await wheel.locator('#teacher').waitFor();
 await wheel.locator('#close').click();
 await wheel.getByRole('button',{name:'受け取りを確定する'}).click();
 await p.locator('#venue-wheel').waitFor({state:'hidden'});
 assert.equal(p.url(),initial);
 await other.bringToFront();await otherWheel.getByText('景品は受け取り済みです。').waitFor();
 const pc=await b.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 pc.setDefaultTimeout(12000);
 await pc.goto(link);
 await pc.waitForSelector('#lottery-entry');
 await pc.locator('.work-card').filter({hasText:'星のオーナメント'}).first().click();
 await pc.locator('#detail-reactions button').first().evaluate(btn=>{for(let n=0;n<9;n++)btn.click()});
 await pc.waitForFunction(()=>document.querySelector('#lottery-entry').textContent.includes('9/10回'));
 await pc.click('#close-detail');
 await pc.locator('.work-card').filter({hasText:'雪の結晶作品'}).first().click();
 await pc.locator('#detail-reactions button').first().click();
 const pop=pc.frameLocator('#venue-wheel iframe');
 await pop.locator('#spin:enabled').waitFor();
 await pop.locator('#spin').click();
 await pop.locator('#teacher').waitFor();
 await pc.click('#venue-wheel > button');
 assert.equal(await pc.innerText('#detail-title'),'雪の結晶作品');
 const readCounts=()=>pc.waitForResponse(r=>r.url().endsWith('/api/reactions')&&r.status()===200).then(r=>r.json()).then(r=>r.counts);
 const specialCounts=readCounts();
 await pc.reload();
 assert.deepEqual(await specialCounts,{});
 const readStored=()=>Promise.all(['aurora','snow'].map(async id=>[id,(await records.get('reactions/'+id+'.json').json()).counts])).then(Object.fromEntries);
 const totals=await readStored();
 assert.equal(Object.values(totals.aurora).reduce((a,b)=>a+b,0),19);
 assert.equal(Object.values(totals.snow).reduce((a,b)=>a+b,0),2);
 const regularCounts=readCounts();
 await pc.goto(url+'/event/?venue=1#works');
 assert.deepEqual(await regularCounts,{});
 assert.equal(await pc.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('venue-guest.js'))),false);
 await pc.locator('.work-card').first().waitFor();
 assert.equal(await pc.locator('#venue-wheel,#lottery-entry').count(),0);
 assert.equal(await pc.locator('#admin-venue-open').isVisible(),false);
 console.log('PASS 9 + 1 on desktop, modal return and normal gallery isolation');
 console.log('PASS real taps, guest handoff, reload and multi-tab claim');
 if(process.env.SPOOL_VENUE_MATRIX)await (await import('./venue-layout.mjs')).checkVenue(b,url);
 const demo=await b.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
 demo.setDefaultTimeout(12000);
 const writes=[];
 demo.on('request',req=>{if(req.method()==='POST')writes.push(req.url())});
 await demo.goto(url+'/event/venue-test.html');
 await demo.locator('#lottery-entry').waitFor();
 for(const title of ['星のオーナメント','雪の結晶作品']){
   await demo.locator('.work-card').filter({hasText:title}).first().click();
   await demo.locator('#detail-reactions button[data-reaction-work]').first().evaluate(el=>{for(let i=0;i<5;i++)el.click()});
   if(title==='星のオーナメント'){
     await demo.waitForFunction(()=>document.querySelector('#lottery-entry').textContent.includes('5/10回'));
     assert.equal(await demo.locator('.venue-intro progress').evaluate(el=>el.value),5);
     assert.equal(await demo.locator('.venue-reacted').count(),1);
     assert.match(await demo.innerText('#venue-progress'),/あと5回/);
     await demo.click('#close-detail');
   }
 }
 const testWheel=demo.frameLocator('#venue-wheel iframe');
 await testWheel.locator('#spin:enabled').click();
 await testWheel.getByText('テスト当選',{exact:true}).waitFor();
 await testWheel.locator('#close').click();
 await testWheel.getByRole('button',{name:'受け取りを確定する'}).click();
 await demo.locator('#venue-wheel').waitFor({state:'hidden'});
 await demo.click('#close-detail');
 await demo.getByText('もう一度テストする',{exact:true}).click();
 await demo.waitForFunction(()=>document.querySelector('#lottery-entry')?.textContent.includes('0/10回'));
 assert.deepEqual(writes,[]);
 const after=readCounts();
 await pc.reload();
 assert.deepEqual(await after,{});
 assert.deepEqual(await readStored(),totals);
 failStatus=true;
 await pc.goto(link);
 await pc.getByRole('button',{name:'抽選状況を再確認'}).click();
 await pc.getByRole('button',{name:'当たり画面を表示'}).waitFor();
 assert.equal(await pc.locator('#venue-wheel').isVisible(),false);
 console.log('PASS retry without opening wheel');
 await pc.goto(link.split('#')[0]+'#00000000-0000-0000-0000-000000000000');
 await pc.getByText('リンクが無効です。',{exact:false}).first().waitFor({timeout:6000});
 assert.equal(await pc.locator('.venue-unclaimed').count(),0);
 await pc.goto(link);
 await pc.getByRole('button',{name:'当たり画面を表示'}).waitFor({timeout:6000});
 console.log('PASS venue link replacement in the same tab');
 admin=true;
 await pc.goto(url+'/event/');
 await pc.locator('.gallery-heading-actions').getByText('管理画面',{exact:true}).click();
 await pc.click('#admin-operations-open');
 await pc.locator('#operations-form').waitFor();
 const submissionsOpen=await pc.isChecked('#operations-form [name=open]');
 await pc.click('#admin-venue-open');
 await pc.locator('#draw-report summary').click();
 await pc.getByText('当選・受取履歴',{exact:true}).click();
 assert.equal(await pc.locator('#draw-log div').count(),2);
 assert.match(await pc.innerText('#draw-log'),/受取済み/);
 assert.match(await pc.innerText('#draw-log'),/未受取/);
 assert.equal(await pc.locator('#hour-bars i').count(),2);
 await pc.fill('[name=total]','15');
 await pc.click('[name=refreshCounts]');
 await pc.locator('[name=refreshCounts]:enabled').waitFor();
 assert.equal(await pc.inputValue('[name=total]'),'15');
 pc.once('dialog',d=>d.accept());
 await pc.click('#stopVenue');
 await pc.locator('#stopVenue').waitFor({state:'hidden'});
 assert.equal(await pc.isChecked('#lottery-admin [name=open]'),false);
 assert.equal(await pc.isChecked('#operations-form [name=open]'),submissionsOpen);
 assert.equal(await pc.inputValue('[name=total]'),'15');
 assert.equal(await pc.inputValue('[name=link]'),link);
 console.log('PASS admin chart, history and emergency stop with unsaved draft');
 console.log('PASS public test, receipt, reset and unchanged live totals');
}finally{
 await b?.close();server.closeAllConnections();await new Promise(r=>server.close(r));
 fs.rmSync(output,{recursive:true,force:true});
}
