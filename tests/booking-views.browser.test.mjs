import assert from 'node:assert/strict';import fs from 'node:fs';import http from 'node:http';import {chromium} from '../online/node_modules/playwright-core/index.mjs';
const html=fs.readFileSync('dist/index.html'),server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html)});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const screens=[[320,568],[390,844],[768,1024],[820,1180],[834,1194],[1024,768],[1180,820],[1194,834],[1024,1366],[1366,1024],[1440,1000],[1920,1080]];
try{for(const [width,height]of screens){const page=await browser.newPage({viewport:{width,height},hasTouch:width<1400}),errors=[];page.on('pageerror',error=>errors.push(error.message));if(width===390)await page.addInitScript(()=>{delete HTMLDialogElement.prototype.closedBy});await page.goto('http://127.0.0.1:'+server.address().port);await page.evaluate(()=>{const today=todayJST();saveBookings(['one','two','three'].map((id,i)=>({id,title:'iPadで確認する予約作品 '+(i+1),creator:'作者名',registeredDate:today,deadline:i===2?'':today,weekday:'月',className:'',desiredColor:'ライトブルー',color:'#66CCEE',printStatus:'印刷予定',printMinutes:60+i*30,tags:['確認'],files:['モデルの説明'],attachments:[{id:'file-'+id,kind:'embedded',name:'model.stl',size:4,data:'data:application/octet-stream;base64,dGVzdA=='}]})));showBookingView(true)});const before=await page.evaluate(()=>JSON.stringify({items,reservations}));
 const check=async mode=>{assert.equal(await page.locator('#bookingView').getAttribute('data-booking-view'),mode);assert.equal(await page.locator('#bookingView .list-view-switch [aria-pressed=true]').count(),1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,mode+' page overflow at '+width);};
 await check('list');await page.locator('#bookingCardMode').click();await check('cards');assert.equal(await page.locator('#bookingCards').isVisible(),true);assert.equal(await page.locator('.booking-table-scroll').isVisible(),false);const cards=await page.locator('#bookingCards>.booking-card').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,height:r.height}}));if(width>=768)assert.ok(cards[1].x>cards[0].x);else assert.ok(cards[1].y>cards[0].y);const fullHeight=cards[0].height;
 await page.locator('#bookingCompactMode').click();await check('compact');const first=page.locator('#bookingCards [data-booking-id=one]');assert.ok((await first.boundingBox()).height<fullHeight);assert.equal(await first.locator('[data-edit-booking]').isVisible(),false);await first.locator('[data-booking-expand]').click();assert.equal(await first.locator('[data-edit-booking]').isVisible(),true);
 assert.equal((await first.innerText()).split('1時間').length-1,1,'expanding the card must not repeat its print time');
 await page.evaluate(()=>renderBookings());assert.equal(await first.locator('[data-booking-expand]').getAttribute('aria-expanded'),'true');await first.locator('[data-review-booking]').click();await page.locator('#bookingReviewDialog').waitFor();assert.match(await page.locator('#bookingReviewBody').innerText(),/ライトブルー/);await page.locator('#bookingReviewClose').click();await first.locator('[data-booking-expand]').click();assert.equal(await first.locator('[data-edit-booking]').isVisible(),false);
 if(process.env.SPOOL_SCREENSHOT_DIR){fs.mkdirSync(process.env.SPOOL_SCREENSHOT_DIR,{recursive:true});await page.locator('#bookingView .list-view-switch').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SPOOL_SCREENSHOT_DIR+'/compact-'+width+'x'+height+'.png'});}
 await page.reload();await page.evaluate(()=>showBookingView(true));await check('compact');assert.equal(await page.locator('#bookingCards .booking-card').count(),3);await page.locator('#bookingTableMode').click();await check('table');assert.equal(await page.locator('.booking-table-scroll').isVisible(),true);assert.equal(await page.locator('#bookingCards').isVisible(),false);if(width<1200)assert.equal(await page.locator('.booking-table-scroll').evaluate(node=>node.scrollWidth>node.clientWidth),true);await page.locator('#bookingRows [data-review-booking=one]').click();await page.locator('#bookingReviewDialog').waitFor();await page.locator('#bookingReviewClose').click();await page.reload();await page.evaluate(()=>showBookingView(true));await check('table');
 await page.locator('#bookingWeekMode').click();await check('week');assert.equal(await page.locator('#bookingWeek').isVisible(),true);assert.equal(await page.locator('#bookingCards').isVisible(),false);
 assert.deepEqual(await page.locator('#bookingWeek .week-day-name').evaluateAll(days=>days.map(day=>day.dataset.weekday)),[...'月火水木金土日']);
 await page.locator('#bookingListMode').click();await check('list');assert.equal(await page.locator('#bookingWeek').isVisible(),false);assert.equal(await page.evaluate(()=>JSON.stringify({items,reservations})),before,'display changes must not mutate inventory or reservations');
 await page.locator('#bookingWeekMode').click();
 const card=page.locator('[data-week-booking=one]'),review=page.locator('#bookingReviewDialog');
 const statusButton=review.locator('[data-quick-booking-status]'),picker=page.locator('#bookingStatusDialog');
 await card.click();
 const box=await review.boundingBox(),middle=box.y+box.height/2;
 await review.locator('#bookingReviewTitle').click();
 assert.equal(await review.isVisible(),true);
 for(const x of [box.x/2,(box.x+box.width+width)/2]){
  if(width<768)await page.touchscreen.tap(x,middle);else await page.mouse.click(x,middle);
  await review.waitFor({state:'hidden'});
  assert.equal(await card.evaluate(button=>button===document.activeElement),true);
  await card.click();
 }
 await statusButton.click();
 await page.keyboard.press('Escape');
 assert.equal(await statusButton.evaluate(node=>node===document.activeElement),true);
 await statusButton.click();
 await picker.getByRole('button',{name:'印刷途中',exact:true}).click();
 assert.match(await statusButton.innerText(),/印刷途中/);
 await review.getByRole('button',{name:'確認して閉じる'}).click();
 assert.match(await card.innerText(),/印刷途中/);
 assert.match(await page.locator('[data-week-booking=two]').innerText(),/印刷予定/);
 await page.reload();await page.evaluate(()=>showBookingView(true));
 assert.match(await card.innerText(),/印刷途中/);
 await page.locator('.week-undated summary').click();
 await page.locator('[data-week-booking=three]').click();
 await statusButton.click();
 await picker.getByRole('button',{name:'印刷済み',exact:true}).click();
 assert.match(await statusButton.innerText(),/印刷済み/);
 await page.locator('#bookingReviewClose').click();
 assert.equal(await page.locator('[data-week-booking=three]').count(),0);
 await page.evaluate(()=>{window.spoolCan=()=>false;renderBookings()});
 await card.click();
 assert.equal(await statusButton.count(),0);
 assert.match(await review.locator('[data-readonly-booking-status]').innerText(),/印刷途中/);
 await page.locator('#bookingReviewClose').click();
 await page.evaluate(()=>{delete window.spoolCan;renderBookings()});
 // Preferences remain independent for each account, even with the same library data.
 await page.evaluate(()=>restoreDisplayPreferences('account-a'));await page.locator('#bookingCardMode').click();await page.evaluate(()=>restoreDisplayPreferences('account-b'));await check('list');await page.locator('#bookingTableMode').click();await page.evaluate(()=>restoreDisplayPreferences('account-a'));await check('cards');
 assert.deepEqual(errors,[]);await page.close();console.log('PASS '+width+'x'+height+': five modes, card columns, compact disclosure/actions, table scrolling, calendar, persistence/account isolation and unchanged booking data.');}}
finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
