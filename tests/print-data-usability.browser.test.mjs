import assert from 'node:assert/strict';import http from 'node:http';import fs from 'node:fs';import {zip} from './print-zip-fixture.mjs';import {chromium} from '../online/node_modules/playwright-core/index.mjs';

const fixture=(times,grams)=>zip({'Metadata/slice_info.config':'<config>'+times.map((time,i)=>'<plate><metadata key="index" value="'+(i+1)+'"/><metadata key="prediction" value="'+time+'"/><object identify_id="'+(i+1)+'a" name="モデルA"/>'+(i===0?'<object identify_id="1b" name="モデルB"/>':'')+'<filament id="1" type="PLA" color="#000000" used_g="'+grams[i]+'"/></plate>').join('')+'</config>'});
const first=fixture([600,1200],[2,3]),extra=fixture([300],[1]);
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(fs.readFileSync('dist/index.html'))});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{for(const width of [1440,390,320]){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);const names=await page.evaluate(()=>bookingPrintGroups({files:['再印刷は part.stl','https://example.test/作品.3mf?src=/cache/other.gcode']}).map(group=>group.name));
 assert.deepEqual(names,['作品.3mf']);
 await page.evaluate(()=>{showBookingView(true);openBooking()});await page.locator('[name=title]').fill('読込と差分の確認');
 if(process.env.SPOOL_SCREENSHOT_DIR){fs.mkdirSync(process.env.SPOOL_SCREENSHOT_DIR,{recursive:true});await page.locator('#bookingImportPick').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SPOOL_SCREENSHOT_DIR+'/drop-target-'+width+'.png'});}const area=await page.locator('#bookingImportPick').boundingBox();assert.ok(area.height>=(width>760?210:180));
 const upload=async files=>{await page.locator('#bookingFileInput').setInputFiles(files);await page.waitForFunction(()=>!bookingReading)};
 const file=(name,buffer)=>({name,mimeType:'application/octet-stream',buffer});
 if(width===390){
  await page.evaluate(()=>{const original=printFileFingerprint;let release;const wait=new Promise(resolve=>release=resolve);window.finishRead=release;printFileFingerprint=async file=>{await wait;return original(file)}});
  await page.locator('#bookingFileInput').setInputFiles([file('one.gcode',Buffer.from(';TIME:60')),file('two.gcode',Buffer.from(';TIME:120')),file('bad.3mf',Buffer.from('broken'))]);
  await page.waitForFunction(()=>bookingReading);
  assert.match(await page.locator('#bookingReadProgress').innerText(),/1\/3件目.*one.gcode/);
  await page.evaluate(()=>window.finishRead());await page.waitForFunction(()=>!bookingReading);
  assert.match(await page.locator('#bookingImportFeedback').innerText(),/3件中2件/);
  assert.match(await page.locator('#bookingImportSummary').innerText(),/3ファイル中2ファイル/);
  await page.locator('#bookingImportPlates').evaluate(node=>node.open=true);
  const beforePartial=await page.locator('[name=printDuration]').inputValue();
  await page.locator('[data-import-plate="0"]').uncheck();
  assert.equal(await page.locator('[name=printDuration]').inputValue(),beforePartial);
  await page.locator('#bookingImportClear').click();
  assert.equal(await page.locator('#bookingImportApply').isDisabled(),true);
  assert.equal(await page.locator('[name=printDuration]').inputValue(),beforePartial);
  await page.locator('#bookingImportAll').click();
  assert.equal(await page.locator('[name=printDuration]').inputValue(),beforePartial);
  await page.getByRole('button',{name:'読み取り済みの2ファイルを反映'}).click();
  assert.equal(await page.locator('[name=printDuration]').inputValue(),'0:03');
  for(const i of [2,1,0]){await page.locator('[data-remove-booking-file="'+i+'"]').click();await page.waitForFunction(()=>!bookingReading)}
 }
 await page.evaluate(()=>{
  const parse=extractPrintMetadata;
  window.importReads=[];
  extractPrintMetadata=file=>{window.importReads.push(file.name);return parse(file)};
 });
 await upload([file('original.gcode.3mf',first),file('renamed.gcode.3mf',first)]);assert.equal(await page.locator('#bookingImportDuplicates').isVisible(),true);assert.equal(await page.locator('[data-import-plate]:checked').count(),2);assert.equal(await page.locator('[name=printDuration]').inputValue(),'0:30');assert.equal(await page.locator('#bookingFilamentGrams').inputValue(),'5');assert.match(await page.locator('#bookingImportSummary').innerText(),/1ファイル/);
 await page.locator('#saveBookingButton').click();assert.equal(await page.locator('#bookingDialog').evaluate(x=>x.open),true);assert.match(await page.locator('#bookingError').innerText(),/重複/);
 await page.locator('#bookingImportPlates').evaluate(x=>x.open=true);await page.locator('#bookingImportAll').click();assert.equal(await page.locator('#bookingImportApply').isEnabled(),true);assert.equal(await page.locator('[data-import-plate]:disabled').count(),2);assert.equal(await page.locator('[data-import-plate]:checked').count(),2);assert.equal(await page.locator('[name=printDuration]').inputValue(),'0:30');
 await page.getByRole('button',{name:'重複した添付を外す'}).click();await page.waitForFunction(()=>!bookingReading);assert.equal(await page.locator('#bookingImportDuplicates').isVisible(),false);assert.equal(await page.locator('#bookingError').innerText(),'');
 await upload(file('extra.gcode.3mf',extra));assert.equal(await page.locator('[name=printDuration]').inputValue(),'0:35');assert.equal(await page.locator('#bookingFilamentGrams').inputValue(),'6');assert.match(await page.locator('#bookingImportChanges').innerText(),/30分 → 35分/);assert.match(await page.locator('#bookingImportChanges').innerText(),/5g → 6g/);
 assert.deepEqual(await page.evaluate(()=>window.importReads),['original.gcode.3mf','renamed.gcode.3mf','extra.gcode.3mf']);
 if(process.env.SPOOL_SCREENSHOT_DIR){fs.mkdirSync(process.env.SPOOL_SCREENSHOT_DIR,{recursive:true});await page.locator('#bookingImportChanges').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SPOOL_SCREENSHOT_DIR+'/import-'+width+'.png'});}
 await page.locator('#saveBookingButton').click();await page.locator('#bookingDialog').waitFor({state:'hidden'});const id=await page.evaluate(()=>reservations[0].id);assert.equal(await page.evaluate(()=>validBookings(reservations)),true);assert.match(await page.evaluate(()=>reservations[0].filamentUsage.plates[0].fingerprint),/^sha256:[a-f0-9]{64}$/);
 await page.evaluate(async id=>{await updateModelProgress(id,0,null,'印刷途中')},id);assert.equal(await page.evaluate(()=>reservations[0].printStatus),'印刷途中');assert.equal(await page.evaluate(()=>printProgressSummary(reservations[0]).status),'印刷途中');
 await page.evaluate(async id=>{for(const i of [0,1,2])await updateModelProgress(id,i,null,'印刷済み')},id);assert.equal(await page.evaluate(()=>printProgressSummary(reservations[0]).status),'完了');assert.equal(await page.evaluate(()=>reservations[0].printStatus),'印刷途中','whole completion must still confirm consumption');
 const root=page.locator(width>760?'#bookingRows':'#bookingCards');await root.locator('[data-booking-details="'+id+'"]').evaluate(x=>x.open=true);assert.equal(await root.locator('[data-progress-finish]').isVisible(),true);assert.match(await root.locator('.booking-metadata-state').innerText(),/更新済み/);
 // Failed manual re-reading keeps prior values and can be retried in place.
 await page.evaluate(()=>{const b=structuredClone(reservations[0]);b.id='broken';b.title='読み取り失敗';b.filamentUsage=null;b.printMinutes=123;b.attachments=[{...b.attachments[0],id:'broken-file',data:'data:application/octet-stream;base64,YmFk',size:3}];saveBookings([...reservations,b])});
 const brokenDetails=root.locator('[data-booking-details="broken"]');
 await brokenDetails.locator(':scope > summary').click();
 await brokenDetails.locator('[data-progress-read="broken"]').click();
 await page.waitForFunction(()=>bookingMetadataStates.get('broken')?.state==='error');assert.equal(await page.evaluate(()=>reservations.find(b=>b.id==='broken').printMinutes),123);
 await page.evaluate(data=>{const b=reservations.find(b=>b.id==='broken');b.attachments[0].data='data:application/octet-stream;base64,'+data;b.attachments[0].size=atob(data).length},first.toString('base64'));
 await page.evaluate(()=>readSavedPrintData('broken'));await page.waitForFunction(()=>['updated','error'].includes(bookingMetadataStates.get('broken')?.state)&&!bookingProgressBusy.has('broken'));assert.equal(await page.evaluate(()=>bookingMetadataStates.get('broken').state),'updated',await page.evaluate(()=>bookingMetadataStates.get('broken').message));assert.equal(await page.evaluate(()=>reservations.find(b=>b.id==='broken').printMinutes),30);assert.match(await page.evaluate(()=>bookingMetadataStates.get('broken').changes.join(' ')),/2時間3分 → 30分/);
 // Re-reading honours deliberate plate selection and ignores unsliced project previews.
 await page.evaluate(async()=>{const b=reservations.find(b=>b.id==='broken');b.filamentUsage.plates=b.filamentUsage.plates.slice(0,1);b.filamentUsage.grams=2;b.printMinutes=10;await readSavedPrintData('broken')});assert.equal(await page.evaluate(()=>reservations.find(b=>b.id==='broken').filamentUsage.plates.length),1);assert.equal(await page.evaluate(()=>reservations.find(b=>b.id==='broken').printMinutes),10);
 await page.evaluate(id=>openBooking(id),id);const accept=dialog=>dialog.accept();page.on('dialog',accept);while(await page.locator('[data-remove-saved-booking-file]').count()){await page.locator('[data-remove-saved-booking-file]').first().click();await page.waitForFunction(()=>!bookingSaving&&!bookingReading);}page.off('dialog',accept);assert.equal(await page.locator('#bookingImportChanges').isVisible(),true);assert.match(await page.locator('#bookingImportChanges').innerText(),/→ 未取得/);await page.locator('#cancelBooking').click();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.close();console.log('PASS '+width+'px: content duplicate exclusion/save guard, totals and changes, aggregate progress/confirmation, legacy retry and enlarged file target.');
}}finally{await browser.close();await new Promise(r=>server.close(r))}
