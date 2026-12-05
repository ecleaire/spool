import {addBookingReference} from './booking-test-helpers.mjs';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import http from 'node:http';
import {chromium} from '../online/node_modules/playwright-core/index.mjs';
const html=readFileSync(new URL('../dist/index.html',import.meta.url));
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html)});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const booking={id:'quick-status',title:'キーホルダー',creator:'作者',tags:['急ぎ'],registeredDate:'2026-11-06',registeredTime:'14:35',weekday:'金',className:'',desiredColor:'希望なし',color:'#808080',colorPreference:'none',printMinutes:90,deadline:'',printStatus:'印刷予定',quality:'fine',files:['C:\\Models\\作品.3mf'],attachments:[]};
try{
 for(const width of [1920,1440,1024,390,320]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(value=>{if(!localStorage.getItem('spool-inventory-v1-reservations'))localStorage.setItem('spool-inventory-v1-reservations',JSON.stringify([value]))},booking);
  await page.goto('http://127.0.0.1:'+server.address().port);
  const navigate=()=>page.locator(width>760?'#navBookings':'#showBookings').click();
  const trigger=()=>page.locator('[data-quick-booking-status]:visible');
  await navigate();assert.equal(await page.locator('#bookingStatusFilter').inputValue(),'unfinished');await page.locator('[data-booking-status=""]').click();const registered=page.locator(width>=1200?'#bookingRows .booking-registered':'#bookingCards .booking-card-registration');assert.equal(await registered.isVisible(),true);assert.ok((await registered.innerText()).includes('2026/11/06'));assert.ok(!(await registered.innerText()).includes('14:35'));
  assert.ok(Number(await registered.locator('time').evaluate(x=>parseFloat(getComputedStyle(x).fontSize)))>=17);
  const positions=await page.locator('.booking-color-samples:visible').first().evaluate(samples=>{
    const copies=Array.from({length:5},()=>samples.firstElementChild.cloneNode(true));
    samples.append(...copies);
    const positions=Array.from(samples.children,pill=>{
      const {x,y,right}=pill.getBoundingClientRect();
      return {x,y,right};
    });
    copies.forEach(pill=>pill.remove());
    return positions;
  });
  assert.equal(positions[0].y,positions[3].y);
  assert.equal(positions[1].y,positions[4].y);
  assert.ok(positions[3].x>positions[0].x && positions.every(pill=>pill.right<=width));
  if(process.env.SPOOL_SCREENSHOT_DIR){mkdirSync(process.env.SPOOL_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:process.env.SPOOL_SCREENSHOT_DIR+'/booking-list-'+width+'.png',fullPage:true});}
  await trigger().click();
  const dialog=page.locator('#bookingStatusDialog');await dialog.waitFor({state:'visible'});
  const rect=await dialog.boundingBox();assert.ok(rect.x>=15&&rect.x+rect.width<=width-15&&rect.y>=15&&rect.y+rect.height<=885);
  assert.equal(await dialog.getByRole('button',{name:'印刷予定',exact:true}).getAttribute('aria-pressed'),'true');
  if(process.env.SPOOL_SCREENSHOT_DIR){mkdirSync(process.env.SPOOL_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:process.env.SPOOL_SCREENSHOT_DIR+'/booking-status-'+width+'.png'});}
  await page.keyboard.press('Escape');assert.equal(await dialog.isVisible(),false);assert.equal(await trigger().evaluate(x=>x===document.activeElement),true);
  await trigger().click();await page.mouse.click(2,2);assert.equal(await dialog.isVisible(),false);
  await trigger().click();await dialog.getByRole('button',{name:'印刷途中',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>reservations[0]),{...booking,printStatus:'印刷途中'});
  assert.equal(await page.locator('#bookingTabPrinting').innerText(),'1');
  await page.locator('[data-booking-status="印刷途中"]').click();assert.ok((await trigger().innerText()).includes('印刷途中'));
  await page.reload();await navigate();await page.locator('[data-booking-status="印刷途中"]').click();assert.ok((await trigger().innerText()).includes('印刷途中'));
  await page.locator('[data-edit-booking]:visible').click();await page.locator('#bookingExtraDetails').evaluate(el=>el.open=true);assert.equal(await page.locator('#bookingForm [name=printStatus]').inputValue(),'印刷途中');await page.keyboard.press('Escape');
  await trigger().click();await dialog.getByRole('button',{name:'未定',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>reservations[0]),{...booking,printStatus:'未定'});
  await page.reload();await navigate();assert.equal(await page.locator('#bookingStatusFilter').inputValue(),'unfinished');assert.ok((await trigger().innerText()).includes('未定'));
  await page.locator('[data-booking-status="未定"]').click();
  await page.locator('#bookingWeekMode').click();
  await page.locator('.week-undated summary').click();
  await page.locator('[data-week-booking="quick-status"]').click();
  await page.locator('#bookingReviewStatus button').click();await dialog.getByRole('button',{name:'印刷済み',exact:true}).click();await page.locator('#consumptionStatusOnly').click();await page.locator('#printConsumptionDialog').waitFor({state:'hidden'});
  assert.match(await page.locator('#bookingReviewStatus').innerText(),/印刷済み/);
  await page.locator('#bookingReviewClose').click();
  assert.equal(await page.locator('[data-week-booking="quick-status"]').count(),0);
  await page.locator('#bookingListMode').click();
  assert.equal(await dialog.isVisible(),false);assert.equal(await trigger().count(),0);assert.equal(await page.locator('#bookingTabCompleted').innerText(),'1');
  await page.locator('[data-booking-status=""]').click();await trigger().click();
  await page.evaluate(()=>{window.spoolAuthorizeChange=()=>false});await dialog.getByRole('button',{name:'印刷予定',exact:true}).click();assert.equal(await dialog.isVisible(),true);assert.ok((await page.locator('#bookingStatusError').innerText()).includes('保存できません'));assert.equal(await page.evaluate(()=>reservations[0].printStatus),'印刷済み');
  await page.keyboard.press('Escape');await page.evaluate(()=>{delete window.spoolAuthorizeChange;window.spoolCan=()=>false;renderBookings()});assert.equal(await trigger().count(),0);assert.ok((await page.locator('[data-readonly-booking-status]:visible').innerText()).includes('印刷済み'));
  await page.evaluate(()=>{delete window.spoolCan;const {registeredTime,...legacy}=reservations[0];saveBookings([legacy])});assert.equal(await registered.locator('.booking-registered-time').count(),0);assert.ok((await registered.innerText()).includes('2026/11/06'));
  await page.locator('#addBooking').click();await page.locator('#bookingForm [name=title]').fill('新しい予約');await page.locator('#bookingNoPreference').click();await addBookingReference(page);await page.locator('#saveBookingButton').click();await page.locator('#bookingDialog').waitFor({state:'hidden'});assert.match(await page.evaluate(()=>reservations.find(x=>x.title==='新しい予約').registeredTime),/^([01]\d|2[0-3]):[0-5]\d$/);
  if(width===320||width===1440)await checkColorProgress(page,booking,navigate);
  assert.deepEqual(errors,[]);await page.close();console.log('PASS '+width+'px: anchored status editor, all states, light dismiss, focus, filtered rows, persistence, unrelated fields, denied writes, date-only registration display and legacy dates.');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}

async function checkColorProgress(page,base,navigate){
 const files=['https://example.org/one.stl','https://example.org/two.stl'];
 const colors=[{name:'赤',color:'#FF0000',type:'PLA'},{name:'白',color:'#FFFFFF',type:'PLA'}];
 const modelColors=[{kind:'reference',id:files[0],desiredColor:'赤',color:'#ff0000'},{kind:'reference',id:files[1],desiredColor:'青',color:'#0011FF'}];
 const usage={grams:7,millimeters:null,filaments:[],fileQuantities:[{kind:'reference',id:files[0],quantity:3}]};
 await page.evaluate(b=>{saveBookings([b]);resetBookingFilters()}, {...base,files,tags:['試作'],desiredColor:'赤・白',color:'#FF0000',colorPreference:'specified',requestedFilaments:colors,modelColors,filamentUsage:usage});
 await page.locator('[data-quick-booking-status]:visible').click();
 await page.locator('#bookingStatusColors').click();
 const section=page.locator('#bookingReviewColors');
 const red=section.getByRole('combobox',{name:'赤の印刷状況'}),white=section.getByRole('combobox',{name:'白の印刷状況'});
 assert.equal(await section.locator('select').count(),3);
 await red.selectOption('印刷済み');
 await white.selectOption('印刷途中');
 assert.equal(await page.evaluate(()=>reservations[0].printStatus),'印刷予定');
 await page.reload();await navigate();
 const listColors=page.locator('.booking-color-samples:visible .booking-color-pill');
 assert.deepEqual(await listColors.evaluateAll(pills=>pills.map(p=>[
  p.querySelector('strong').textContent,p.querySelector('.booking-color-status').textContent
 ])),[['青','印刷予定'],['赤','印刷済み'],['白','印刷途中']]);
 assert.equal(await page.locator('.booking-work-meta:visible .booking-color-label + .tag-list').first().getByText('#試作',{exact:true}).count(),1);
 assert.equal(await listColors.evaluateAll(pills=>new Set(pills.map(p=>getComputedStyle(p.querySelector('.booking-color-status')).backgroundColor)).size),3);
 await page.locator('#bookingWeekMode').click();
 await page.locator('.week-undated summary').click();await page.locator('[data-week-booking]').click();
 await section.locator('summary').click();
 assert.equal(await red.inputValue(),'印刷済み');assert.equal(await white.inputValue(),'印刷途中');
 await page.evaluate(()=>{window.spoolFlushBookingSave=async()=>{throw Error('通信エラー')}});
 await white.selectOption('未定');
 await section.getByText('通信エラー').waitFor();
 await page.evaluate(()=>{window.spoolFlushBookingSave=async()=>{}});
 await section.getByRole('button',{name:'保存を再試行'}).click();
 await section.getByText('保存しました。').waitFor();
 await white.selectOption('');
 await page.locator('#bookingReviewEdit').click();
 await page.locator('#bookingForm [name=title]').fill('色を確認した予約');
 await page.locator('#saveBookingButton').click();await page.locator('#bookingDialog').waitFor({state:'hidden'});
 const result=await page.evaluate(()=>reservations[0].filamentUsage);
 assert.equal(result.colorProgress.length,1);assert.equal(result.colorProgress[0].status,'印刷済み');
 assert.equal(result.grams,7);assert.deepEqual(result.fileQuantities,usage.fileQuantities);
 await page.evaluate(()=>{window.spoolCan=()=>false;openBookingReview(reservations[0].id)});
 await section.locator('summary').click();assert.equal(await section.locator('select').count(),0);
 assert.match(await section.locator('summary').innerText(),/1 \/ 3色完了/);
 await page.locator('#bookingReviewClose').click();
 await page.evaluate(()=>{delete window.spoolCan;openBooking(reservations[0].id);setBookingColorChoice({name:'希望なし',color:'#808080'},'none');bookingModelColors=[]});
 await page.locator('#saveBookingButton').click();await page.locator('#bookingDialog').waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>reservations[0].filamentUsage?.colorProgress),undefined);
 await page.evaluate(()=>openBookingReview(reservations[0].id));
 assert.equal(await section.isVisible(),false);
 await page.locator('#bookingReviewClose').click();
 const oldKey=JSON.stringify(['#000000','PLA #000000']);
 await page.evaluate(({base,oldKey})=>{
  saveBookings([{...base,desiredColor:'PLA #000000',color:'#000000',colorPreference:'specified',
   requestedFilaments:[{color:'#000000',type:'PLA'},{color:'#FFFFFF',name:'白',type:'PLA'}],
   filamentUsage:{grams:null,millimeters:null,filaments:[],colorProgress:[{key:oldKey,status:'印刷途中'}]}
  }]);resetBookingFilters();
 },{base,oldKey});
 await page.locator('#bookingListMode').click();
 assert.equal(await listColors.first().locator('strong').innerText(),'黒');
 assert.equal(await listColors.first().locator('.booking-color-status').innerText(),'印刷途中');
 assert.equal(await page.evaluate(()=>printMetadataColorChoice({filaments:[{color:'#000000',type:'PLA'}]}).name),'黒');
 await page.locator('[data-quick-booking-status]:visible').click();
 await page.locator('[data-set-booking-status="印刷済み"]').click();
 if(await page.locator('#printConsumptionDialog').isVisible())await page.locator('#consumptionStatusOnly').click();
 await page.reload();await navigate();
 await page.locator('[data-booking-status="印刷済み"]').click();
 assert.deepEqual(await listColors.locator('.booking-color-status').allTextContents(),['印刷済み','印刷済み']);
 await page.evaluate(()=>openBookingReview(reservations[0].id));
 await section.locator('summary').click();
 assert.match(await section.locator('summary').innerText(),/2 \/ 2色完了/);
 assert.equal(await section.locator('select').count(),0);

}
