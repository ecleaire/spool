import assert from 'node:assert/strict';
import {chromium} from '../../online/node_modules/playwright-core/index.mjs';
const browser=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium'});
try{
 for(const width of [375,1366]){
  const page=await browser.newPage({viewport:{width,height:840}});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(new URL('../../dist/index.html',import.meta.url).href);
  await page.evaluate(()=>{
   items=[{id:'stock',brand:'Test',material:'PLA',name:'PLA',colorName:'White',color:'#FFFFFF',diameter:'1.75',capacity:1000,remaining:100,image:''}];
   reservations=['A','B','C'].map((title,i)=>({
    id:title,title,registeredDate:'2020-01-01',deadline:i===1?'2020-01-02':'2020-01-03',printMinutes:10,printStatus:'印刷予定',
    desiredColor:'White',color:'#FFFFFF',filamentUsage:{grams:60,millimeters:null,filaments:[{color:i===2?'#000000':'#FFFFFF',type:'PLA',grams:60,millimeters:null}]}
   }));
   render();renderBookings();
  });
  await page.locator('.planning-panel:visible > summary').click();
  await page.getByText('不足 20 g').waitFor();
  await page.getByText('未集計の予約を確認').click();
  await page.getByText(/一致する在庫なし/).waitFor();
  await page.locator('[data-check-usage]').click();
  await page.locator('#duplicateBooking').click();
  assert.equal(await page.locator('#bookingForm [name=title]').inputValue(),'C（コピー）');
  assert.equal(await page.locator('#bookingFilamentGrams').inputValue(),'60');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>showBookingView(true));
  await page.locator('.planning-panel:visible > summary').click();
  await page.getByText('期限が近い順に並べる').click();
  const first=page.locator('.plan-row:visible').first();
  assert.match(await first.innerText(),/B/);
  assert.match(await first.innerText(),/期限超過の見込み/);
  await page.locator('[data-plan-start]').fill('2020-01-02T23:30');
  await page.locator('[data-plan-gap]').fill('10');
  const summary=page.locator('.planning-panel:visible [role=status]');
  assert.match(await summary.innerText(),/0:20/);
  assert.doesNotMatch(await first.innerText(),/期限超過/);
  await page.getByText('並べ替えを戻す').click();
  assert.match(await first.innerText(),/A/);
  assert.equal(await page.locator('[data-plan-gap]').inputValue(),'10');
  await page.locator('[data-plan-now]').click();
  assert.equal(await page.locator('[data-plan-start]').inputValue(),'');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS planning at '+width);
 }
}finally{await browser.close()}
