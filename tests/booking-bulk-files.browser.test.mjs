import assert from 'node:assert/strict';import http from 'node:http';import {readFileSync,mkdirSync} from 'node:fs';import {chromium} from '../online/node_modules/playwright-core/index.mjs';
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(readFileSync('dist/index.html'))});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const confirm=async(page,answers)=>{let n=0;const handler=d=>answers[n++]?d.accept():d.dismiss();page.on('dialog',handler);try{await page.locator('#bookingFilesDelete').click();await page.waitForFunction(()=>!bookingSaving);assert.equal(n,answers.length)}finally{page.off('dialog',handler)}};
try{for(const width of [1440,820,390,320]){const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>{if(localStorage.getItem('spool-inventory-v1-reservations'))return;const attachments=['a','b','c'].map(id=>({id,name:id+'.stl',size:1,kind:'embedded',data:'data:application/octet-stream;base64,YQ=='}));localStorage.setItem('spool-inventory-v1-reservations',JSON.stringify([{id:'booking',title:'選択削除の確認',registeredDate:'2026-11-09',deadline:'',weekday:'月',className:'',desiredColor:'希望なし',color:'#808080',colorPreference:'none',printMinutes:60,printStatus:'印刷予定',attachments,modelColors:attachments.map(a=>({kind:'attachment',id:a.id,desiredColor:'白',color:'#FFFFFF'})),customMetadata:{keep:true}}]))});await page.goto('http://127.0.0.1:'+server.address().port);await page.evaluate(()=>{showBookingView(true);openBooking('booking')});assert.equal(await page.locator('#bookingFileBatchTools').isVisible(),false);await page.locator('[data-booking-file-select="s:a"]').check();await page.locator('[data-booking-file-select="s:b"]').check();if(process.env.SPOOL_SCREENSHOT_DIR){mkdirSync(process.env.SPOOL_SCREENSHOT_DIR,{recursive:true});await page.locator('#bookingFileBatchTools').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SPOOL_SCREENSHOT_DIR+'/selected-'+width+'.png'});}await confirm(page,[false]);assert.equal(await page.evaluate(()=>reservations[0].attachments.length),3);await confirm(page,[true,false]);assert.equal(await page.evaluate(()=>reservations[0].attachments.length),3);await page.locator('[name=title]').fill('未保存の作品名');await confirm(page,[true,true]);assert.deepEqual(await page.evaluate(()=>reservations[0].attachments.map(a=>a.id)),['c']);assert.deepEqual(await page.evaluate(()=>reservations[0].modelColors.map(a=>a.id)),['c']);assert.deepEqual(await page.evaluate(()=>reservations[0].customMetadata),{keep:true});assert.equal(await page.locator('[name=title]').inputValue(),'未保存の作品名');assert.equal(await page.locator('#bookingFileBatchTools').isVisible(),false);
 assert.match(await page.locator('#bookingPickHint').innerText(),/^保存済み/);
 const file=name=>({name,mimeType:'application/octet-stream',buffer:Buffer.from('solid model\nendsolid model')});await page.locator('#bookingFileInput').setInputFiles([file('d.stl'),file('e.stl')]);
 assert.match(await page.locator('#bookingPickTitle').innerText(),/e\.stl.*ほか1件/);
 assert.match(await page.locator('#bookingPickHint').innerText(),/「予約を保存」で添付/);
 const geometry=await page.locator('#bookingPendingFiles').evaluate(list=>{
  const bounds=element=>element.getBoundingClientRect(),box=bounds(list);
  const cards=Array.from(list.children);
  return {
   summaryAbove:bounds(document.querySelector('#bookingFileListHeading')).bottom<=box.top,
   feedbackHidden:!document.querySelector('#bookingFileFeedback').getClientRects().length,
   gaps:cards.slice(1).map((card,i)=>bounds(card).top-bounds(cards[i]).bottom),
   overflow:list.scrollWidth-list.clientWidth,
   controlsInside:cards.every(card=>Array.from(card.querySelectorAll('input,button,a')).every(control=>{
    const r=bounds(control),c=bounds(card);
    return r.left>=c.left&&r.right<=c.right&&r.top>=c.top&&r.bottom<=c.bottom;
   }))
  };
 });
 assert.ok(geometry.summaryAbove&&geometry.feedbackHidden,'添付件数はファイル一覧の見出しだけに表示される');
 assert.ok(geometry.gaps.every(gap=>gap>=6),'ファイル間に区切りがある');
 assert.ok(geometry.overflow<=1&&geometry.controlsInside,'すべてのファイル操作が枠に収まる '+JSON.stringify(geometry));
 await page.locator('[data-booking-file-select="s:c"]').check();await page.getByRole('checkbox',{name:'d.stlを選択',exact:true}).check();await confirm(page,[true,true]);assert.equal(await page.evaluate(()=>reservations[0].attachments.length),0);assert.deepEqual(await page.evaluate(()=>bookingPendingFiles.map(f=>f.name)),['e.stl']);await page.locator('#bookingFileInput').setInputFiles([file('f.stl')]);await page.getByRole('checkbox',{name:'e.stlを選択',exact:true}).check();await page.locator('#bookingFilesSelectAll').click();assert.match(await page.locator('#bookingFileSelectedCount').innerText(),/2件/);await page.locator('#bookingFilesClear').click();assert.equal(await page.locator('#bookingFileBatchTools').isVisible(),false);await page.getByRole('checkbox',{name:'f.stlを選択',exact:true}).check();await page.locator('#bookingFilesSelectAll').click();await confirm(page,[true,true]);assert.equal(await page.evaluate(()=>bookingPendingFiles.length),0);assert.equal(await page.locator('#bookingFileFeedback').textContent(),'');assert.equal(await page.locator('#bookingPickTitle').innerText(),'ファイルを選択、またはここにドロップ');await page.locator('#bookingImportPick').evaluate(pick=>{
  const transfer=new DataTransfer();
  transfer.items.add(new File(['solid test'],'drop.stl'));
  pick.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer}));
 });
 assert.equal(await page.locator('#bookingPickTitle').innerText(),'drop.stl');
 await page.locator('[data-remove-booking-file]').click();
 assert.equal(await page.locator('#bookingPickTitle').innerText(),'ファイルを選択、またはここにドロップ');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.locator('#cancelBooking').click();await page.evaluate(()=>openBooking('booking'));assert.equal(await page.locator('#bookingFileBatchTools').isVisible(),false);if(width===1440){
  const models=Array.from({length:11},(_,i)=>file(i+'.STL'));
  const printFiles=Array.from({length:11},(_,i)=>file(i+'.3MF'));
  await page.locator('#bookingFileInput').setInputFiles([...models,...printFiles]);
  await page.locator('#saveBookingButton').click();
  await page.waitForFunction(()=>reservations[0].attachments.length===22 && !bookingSaving);
  await page.reload();
  await page.evaluate(()=>{showBookingView(true);openBooking('booking')});
  assert.equal(await page.evaluate(()=>bookingAttachments.length),22);
  await page.locator('#bookingFileInput').setInputFiles([file('extra.stl')]);
  assert.match(await page.locator('#bookingFileFeedback').innerText(),/STLは予約ごとに11件/);
  assert.equal(await page.evaluate(()=>bookingPendingFiles.length),0);
  await page.locator('#bookingFileInput').setInputFiles([file('extra.GCODE'),file('part.gcode.3mf')]);
  await page.locator('#saveBookingButton').click();
  await page.waitForFunction(()=>reservations[0].attachments.length===24 && !bookingSaving);
 }
 assert.deepEqual(errors,[]);await page.close();console.log('PASS '+width+'px: two-stage cancellation, selective saved/pending removal, all/clear, preserved form/metadata, updated counts and selection reset.');}}
finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r))}
