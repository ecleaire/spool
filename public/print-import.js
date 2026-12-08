let bookingImportRows=[],bookingImportEpoch=0,bookingReading=false,bookingImportSelection=new Set(),bookingImportIssues=[];
// A File is immutable. Share pending and successful parses, but allow retries after a failure.
const pendingPrintMetadata=new WeakMap();
function readPendingPrintMetadata(file){
 let read=pendingPrintMetadata.get(file);
 if(!read){
  read=extractPrintMetadata(file).catch(error=>{pendingPrintMetadata.delete(file);throw error});
  pendingPrintMetadata.set(file,read);
 }
 return read;
}
function bookingImportValues(){const f=$('#bookingForm').elements;return {duration:f.namedItem('printDuration').value,color:$('#bookingColor').value,quality:f.namedItem('quality').value,usage:JSON.stringify(bookingFilamentUsageSnapshot())}}
function bookingImportChangeSnapshot(){const usage=bookingFilamentUsageSnapshot();return {minutes:parsePrintDuration($('#bookingForm').elements.namedItem('printDuration').value)||null,grams:usage?.grams??null,plates:usage?.plates?.length||0};}
function printDataChangeText(before,after){const fmt=(value,unit)=>value===null?'未取得':value.toLocaleString('ja-JP',{maximumFractionDigits:3})+unit;const changes=[];if(before.minutes!==after.minutes)changes.push('印刷時間 '+(before.minutes?durationLabel(before.minutes):'未取得')+' → '+(after.minutes?durationLabel(after.minutes):'未取得'));if(before.grams!==after.grams)changes.push('推定使用量 '+fmt(before.grams,'g')+' → '+fmt(after.grams,'g'));if(before.plates!==after.plates)changes.push('印刷回数 '+before.plates+'回 → '+after.plates+'回');return changes;}
function showBookingImportChanges(before,held=[]){const changes=printDataChangeText(before,bookingImportChangeSnapshot()),root=$('#bookingImportChanges');root.hidden=!changes.length&&!held.length;root.innerHTML='<strong>今回の反映</strong><ul>'+changes.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ul>'+(held.length?'<p>保持した項目：'+esc([...new Set(held)].join('・'))+'</p>':'');}
function resetBookingImport(preserveChanges=false){bookingImportIssues=[];$('#bookingReadProgress').hidden=true;$('#bookingImportDuplicates').hidden=true;if(!preserveChanges)$('#bookingImportChanges').hidden=true;bookingImportEpoch++;bookingReading=false;bookingImportRows=[];bookingImportSelection.clear();$('#bookingImportPlates').open=false;$('#bookingImportPanel').hidden=true;$('#bookingImportFeedback').hidden=true;$('#bookingImportFeedback').textContent='';}
function bookingImportRowKey(row){return row.attachmentId+':'+String(row.plate||'')}
function selectedPrintMetadata(){const rows=bookingImportRows.filter(row=>bookingImportSelection.has(bookingImportRowKey(row)));return rows.length?aggregatePrintMetadata(rows):null}
function renderImportPlateChoices(){
 const duplicates=duplicatePrintFiles(bookingImportRows);
 $('#bookingImportPlateChoices').innerHTML=bookingImportRows.map((row,i)=>'<label><input type="checkbox" data-import-plate="'+i+'"'+(duplicates.has(row.attachmentId)?' disabled':'')+(bookingImportSelection.has(bookingImportRowKey(row))?' checked':'')+'><span><strong>'+esc(row.file.name+(row.plate?' / プレート '+row.plate:''))+'</strong>'+(duplicates.has(row.attachmentId)?'<small class="import-duplicate-warning">集計から除外：'+esc(duplicates.get(row.attachmentId).name)+'と同じ内容'+'</small>':'')+'<small>'+esc(row.seconds?durationLabel(Math.ceil(row.seconds/60)):'時間未取得')+' · '+esc(row.filamentUsage?filamentUsageLabel(row.filamentUsage)||'消費量未取得':'消費量未取得')+'</small></span></label>').join('');
 $$('[data-import-plate]').forEach(input=>input.onchange=()=>{const key=bookingImportRowKey(bookingImportRows[Number(input.dataset.importPlate)]);input.checked?bookingImportSelection.add(key):bookingImportSelection.delete(key);renderBookingImport();if(!bookingImportIssues.length)applyImportSelection()});
}

function printMetadataColorChoice(row){
 if(!row.filaments.length)return null;
 const available=bookingColors(null).flatMap(x=>x[1]),filaments=row.filaments.map(f=>{const matches=available.filter(x=>x.color===f.color&&(!f.type||x.type?.toUpperCase()===f.type.toUpperCase()));return {...f,...(matches.length===1?{name:matches[0].name,translucent:matches[0].translucent}:{})}}),first=filaments[0];
 const name=bookingColorSummary(first.name,first.color,filaments);
 return {name:name.slice(0,200),color:first.color,filaments,translucent:!!first.translucent};
}
function applyBookingImport(expected){
 let row;try{row=selectedPrintMetadata()}catch(error){$('#bookingImportStatus').textContent=error.message;return}if(!row||!row.rows.every(r=>bookingPendingFiles.includes(r.file)||bookingAttachments.some(f=>f.id===r.attachmentId)))return;
 const before=bookingImportChangeSnapshot(),f=$('#bookingForm').elements,applied=[],held=[];
 if(!row.seconds)clearImportedDuration();
 if(row.seconds){if(!expected||(bookingDurationSource!=='manual'&&f.namedItem('printDuration').value===expected.duration)){setPrintDuration(Math.ceil(row.seconds/60),'file');applied.push('印刷時間')}else held.push('印刷時間');}
 const choice=printMetadataColorChoice(row);if(choice){if(!expected||$('#bookingColor').value===expected.color){setBookingColorChoice(choice);applied.push('希望色')}else held.push('希望色');}
 if(row.filamentUsage){if(!expected||JSON.stringify(bookingFilamentUsageSnapshot())===expected.usage){const known=filamentUsageLabel(row.filamentUsage)||row.filamentUsage.filaments.some(f=>f.grams!==null||f.millimeters!==null),usage=expected&&!known?{...(bookingFilamentUsageSnapshot()||{grams:null,millimeters:null,filaments:[]}),plates:row.filamentUsage.plates}:row.filamentUsage;if(expected?.keepGrams){usage.grams=expected.previous.grams;usage.filaments=[];held.push('手入力の使用量（g）')}if(expected?.keepMeters){usage.millimeters=expected.previous.millimeters;held.push('手入力の使用量（m）')}setBookingFilamentUsage(prunePrintProgress({...usage,...(bookingUsageMetadata?.progress?{progress:bookingUsageMetadata.progress}:{})},{attachments:bookingAttachments.concat(bookingPendingFiles.map(file=>({id:bookingPendingId(file),name:file.name}))),files:String(f.namedItem('files').value||'').split(/\r?\n/)}),{files:row.files,plate:row.plate});applied.push('消費量')}else held.push('消費量');}else if(!expected&&bookingUsageMetadata){setBookingFilamentUsage(null);applied.push('消費量は未取得');}
 if(row.layerHeight){if(!expected||f.namedItem('quality').value===expected.quality){f.namedItem('quality').value=row.layerHeight>=0.24?'speed':row.layerHeight<=0.16?'fine':'standard';applied.push('仕上がり')}else held.push('仕上がり');}
 showBookingImportChanges(before,held);$('#bookingImportStatus').textContent=(applied.length?applied.join('・')+'を反映しました。変更もできます。':'反映できる項目がありません。')+(held.length?' 入力済みの'+held.join('・')+'は保持しました。':'');$('#bookingForm').dispatchEvent(new Event('input',{bubbles:true}));
}
function renderBookingImport(){
 const fileCount=new Set(bookingImportRows.map(row=>row.attachmentId)).size+bookingImportIssues.length;
 const selectedCount=new Set(bookingImportRows.filter(row=>bookingImportSelection.has(bookingImportRowKey(row))).map(row=>row.attachmentId)).size;
 const countLabel='添付'+(bookingPendingFiles.length+bookingAttachments.length)+'件 · 印刷データ '+fileCount+'ファイル中'+selectedCount+'ファイルを集計';
 $('#bookingImportApply').textContent=bookingImportIssues.length?'読み取り済みの'+selectedCount+'ファイルを反映':'選択した印刷データで再入力';
 $('#bookingImportPanel').hidden=!bookingImportRows.length;$('#bookingImportSingle').hidden=bookingImportRows.length!==1;$('#bookingImportPlates').hidden=bookingImportRows.length<2;$('#bookingImportPlateCount').textContent=bookingImportSelection.size+' / '+bookingImportRows.length+'件';
 let row;try{row=selectedPrintMetadata()}catch(error){$('#bookingImportStatus').textContent=error.message;$('#bookingImportSummary').textContent='合計を反映できません。対象プレートを確認してください。';$('#bookingImportApply').disabled=true;return}
 if(!row){$('#bookingImportStatus').textContent='';$('#bookingImportSummary').innerHTML='<p>'+countLabel+'。対象のプレートを選択してください。</p>';$('#bookingImportApply').disabled=true;return}
 const seconds=row.seconds,exact=seconds?durationLabel(Math.floor(seconds/60))+(seconds%60?Math.round(seconds%60)+'秒':''):'';
 $('#bookingImportSummary').innerHTML='<p class="import-print-count">'+countLabel+' · 必要印刷回数 <strong>'+row.rows.length+'回</strong>（選択したプレートを各1回）</p><div class="import-metrics"><span>合計印刷時間<strong>'+esc(seconds?exact:'合計未確定')+'</strong><small>'+(seconds?(seconds%60?'予約は'+durationLabel(Math.ceil(seconds/60))+'（1分未満は切り上げ）':''):'時間未保存のプレートを含みます。印刷時間を手入力してください。')+'</small></span><span>推定消費量<strong>'+esc(filamentUsageLabel(row.filamentUsage)||'未取得')+'</strong><small>'+esc(row.missingUsage?'消費量未取得のプレートを含みます。一部の量は合計にしません。':'印刷完了時に実際の使用量を確認できます。')+'</small></span></div><details class="import-color-details"><summary>色・積層ピッチの詳細</summary><p>積層ピッチ：'+esc(row.layerHeight?row.layerHeight+' mm':'未取得・プレート間で異なります')+'</p><div class="import-colors">'+(row.filaments.length?row.filaments.map(f=>'<span><i style="background:'+f.color+'"></i>'+esc([f.type,f.color].filter(Boolean).join(' '))+'</span>').join(''):'カラー情報は取得できませんでした。')+'</div></details>';
 $('#bookingImportApply').disabled=false;$('#bookingImportStatus').textContent=bookingImportIssues.length?'読み取れないファイル '+bookingImportIssues.length+'件。合計は取得できた対象のみです。':'';
}
async function inspectBookingFiles(auto=true,includeSaved=false){
 if((auto||bookingPendingFiles.length)&&bookingAttachments.some(f=>/\.(3mf|gcode)$/i.test(f.name)))includeSaved=true;
 const liveIds=new Set([...bookingAttachments.map(f=>f.id),...bookingPendingFiles.map(bookingPendingId),...(window.spoolBookingAwaitingFiles?.()||[])]);if(bookingUsageMetadata?.plates?.some(p=>!liveIds.has(p.attachmentId))){if(bookingUsageSource)setBookingFilamentUsage(null);else{delete bookingUsageMetadata.plates;renderBookingUsage()}}

 const files=bookingPendingFiles.filter(file=>/\.(3mf|gcode)$/i.test(file.name));if(!files.length&&!includeSaved){resetBookingImport(true);if(auto&&bookingPendingFiles.length){$('#bookingImportFeedback').hidden=false;$('#bookingImportFeedback').textContent='この形式では印刷情報を自動入力できません。印刷時間は「追加設定」の「印刷条件」で指定できます。'}return}
 const epoch=++bookingImportEpoch,expected=bookingImportValues(),previous=bookingFilamentUsageSnapshot(),guard=window.spoolBookingDownloadContext?.();
 if(previous?.plates?.length){const total=key=>previous.plates.every(p=>p[key]!==null)?previous.plates.reduce((n,p)=>n+p[key],0):null,seconds=total('seconds'),grams=total('grams'),mm=total('millimeters');if(expected.duration&&seconds!==null&&parsePrintDuration(expected.duration)!==Math.max(1,Math.ceil(seconds/60)))expected.duration='__manual__';expected.keepGrams=grams===null?previous.grams!==null:previous.grams===null||Math.abs(previous.grams-grams)>0.0005;expected.keepMeters=mm===null?previous.millimeters!==null:previous.millimeters===null||Math.abs(previous.millimeters-mm)>0.0005;expected.previous=previous;expected.color='__existing__';expected.quality='__existing__';}
 bookingReading=true;$('#bookingImportFeedback').hidden=false;$('#bookingImportFeedback').textContent='印刷情報を読み取っています…';
 const savedFiles=includeSaved?bookingAttachments.filter(f=>/\.(3mf|gcode)$/i.test(f.name)):[];
 const totalFiles=files.length+savedFiles.length;
 let readingIndex=0;
 function reportFile(name){
  const progress=$('#bookingReadProgress');
  progress.hidden=false;
  progress.textContent=(++readingIndex)+'/'+totalFiles+'件目を読み取り中：'+name;
  $('#bookingImportFeedback').textContent=progress.textContent;
 }
 const rows=[],issues=[];
 for(const file of files){if(epoch!==bookingImportEpoch)return;reportFile(file.name);try{const fingerprint=await printFileFingerprint(file);for(const row of await readPendingPrintMetadata(file))rows.push({...row,file,fingerprint,attachmentId:bookingPendingId(file)})}catch(error){issues.push(file.name+'：'+(error.message||'読み取りに失敗しました。'))}}
 for(const attachment of savedFiles){if(epoch!==bookingImportEpoch)return;reportFile(attachment.name);try{guard?.();let blob;if(attachment.kind==='embedded')blob=new Blob([Uint8Array.from(atob(attachment.data.split(',')[1]),c=>c.charCodeAt(0))]);else{if(!window.spoolReadBookingAttachment)throw Error('オンライン版でログインしてください。');blob=(await window.spoolReadBookingAttachment(attachment.id)).blob;}guard?.();if(epoch!==bookingImportEpoch)return;const file=new File([blob],attachment.name),fingerprint=await printFileFingerprint(file);for(const row of await extractPrintMetadata(file))rows.push({...row,file,fingerprint,attachmentId:attachment.id});}catch(error){issues.push(attachment.name+'：'+error.message)}}
 if(epoch!==bookingImportEpoch)return;bookingReading=false;$('#bookingReadProgress').hidden=true;
 if(!$('#bookingDialog').open||document.body.classList.contains('cloud-locked'))return;
 const previousIds=new Set(bookingImportRows.map(row=>row.attachmentId));
 bookingImportIssues=issues;bookingImportRows=rows.sort((a,b)=>Number(files.includes(a.file))-Number(files.includes(b.file))).filter(row=>bookingPendingFiles.includes(row.file)||bookingAttachments.some(f=>f.id===row.attachmentId));
 $('#bookingImportSource').innerHTML=bookingImportRows.map((row,i)=>'<option value="'+i+'">'+esc(row.file.name+(row.plate?' / プレート '+row.plate:''))+'</option>').join('');
 // Prefer a sliced plate with a saved time over unsliced project previews.
 const index=Math.max(0,bookingImportRows.findIndex(row=>row.seconds));
 $('#bookingImportSource').value=String(index);
 const remembered=bookingFilamentUsageSnapshot()?.plates||[];
 const rememberedKeys=new Set(remembered.map(row=>row.attachmentId+':'+String(row.plate||'')));
 const previousSelection=bookingImportSelection;
 bookingImportSelection=new Set(bookingImportRows.map(bookingImportRowKey).filter(key=>previousSelection.has(key)||rememberedKeys.has(key)));
 const sliced=bookingImportRows.filter(row=>/\.(gcode|gcode\.3mf)$/i.test(row.file.name));
 const added=auto&&(remembered.length||previousIds.size)?sliced.filter(row=>!previousIds.has(row.attachmentId)&&!remembered.some(p=>p.attachmentId===row.attachmentId)):[];
 if(!bookingImportSelection.size&&bookingImportRows.length){
  for(const row of sliced.length?sliced:[bookingImportRows[index]])bookingImportSelection.add(bookingImportRowKey(row));
 }
 for(const row of added)bookingImportSelection.add(bookingImportRowKey(row));
 const duplicates=duplicatePrintFiles(bookingImportRows);
 for(const row of bookingImportRows)if(duplicates.has(row.attachmentId)){
  if(bookingImportSelection.delete(bookingImportRowKey(row))){
   const kept=bookingImportRows.find(other=>other.attachmentId===duplicates.get(row.attachmentId).id&&other.plate===row.plate);
   if(kept)bookingImportSelection.add(bookingImportRowKey(kept));
  }
 }
 renderDuplicateWarning(duplicates);
 renderImportPlateChoices();renderBookingImport();
 if(auto&&(!remembered.length||added.length)&&!issues.length)applyBookingImport(expected);if(auto&&issues.length)$('#bookingImportStatus').textContent='読み取れないファイルがあるため、自動入力せず現在の値を保持しています。';
 $('#bookingImportFeedback').textContent=(issues.length?totalFiles+'件中'+(totalFiles-issues.length)+'件を読み取りました。 '+issues.join(' / '):'印刷情報を読み込みました。')+(bookingImportRows.some(row=>!row.fingerprint)?' この端末では内容の重複照合ができません。添付の重複を確認してください。':'');
}
function renderDuplicateWarning(duplicates){
 const warning=$('#bookingImportDuplicates');
 warning.replaceChildren();warning.hidden=!duplicates.size;
 if(!duplicates.size){
  if($('#bookingError').textContent.startsWith('同じ内容の印刷ファイル'))$('#bookingError').textContent='';
  return;
 }
 const names=new Map(bookingImportRows.map(row=>[row.attachmentId,row.file.name]));
 const removable=selectableBookingFiles().filter(file=>duplicates.has(file.id));
 for(const [id,kept] of duplicates){
  const line=document.createElement('span');line.style.display='block';
  line.textContent='重複：'+names.get(id)+' ／ 残す：'+kept.name;warning.append(line);
 }
 if(!removable.length)return;
 const button=document.createElement('button');button.type='button';button.textContent='重複した添付を外す';
 button.onclick=()=>{
  if(bookingReading||bookingSaving)return;
  if(removable.some(file=>file.saved)){
   bookingFileSelection.clear();for(const file of removable)bookingFileSelection.add(file.key);
   updateBookingFileSelection();void deleteSelectedBookingFiles();return;
  }
  const ids=new Set(removable.map(file=>file.id));
  bookingPendingFiles=bookingPendingFiles.filter(file=>!ids.has(bookingPendingId(file)));
  refreshBookingUsageAfterRemoval([...ids]);renderBookingPendingFiles();
  void inspectBookingFiles(true,bookingAttachments.length>0);
 };
 warning.append(button);
}
// The native input receives the trusted click directly (including mobile browsers).
$('#bookingImportSource').onchange=()=>{const row=bookingImportRows[Number($('#bookingImportSource').value)];bookingImportSelection=new Set(row?[bookingImportRowKey(row)]:[]);renderImportPlateChoices();renderBookingImport();if(!bookingImportIssues.length)applyImportSelection()};
$('#bookingImportApply').onclick=()=>applyBookingImport();
const importOriginalOpenBooking=openBooking;openBooking=function(id){resetBookingImport();importOriginalOpenBooking(id);$('#bookingImportReadSaved').hidden=!bookingAttachments.some(f=>/\.(3mf|gcode)$/i.test(f.name));if(bookingAttachments.some(f=>/\.gcode\.3mf$/i.test(f.name)&&!bookingUsageMetadata?.plates?.some(p=>p.attachmentId===f.id&&p.fingerprint)))void inspectBookingFiles(false,true)};
$('#bookingDialog').addEventListener('close',()=>{if(!$('#bookingDialog').open)resetBookingImport()});
$('#bookingPendingFiles').addEventListener('click',event=>{if(event.target.closest?.('[data-remove-booking-file]'))inspectBookingFiles(false)});
const importOriginalBookingSubmit=$('#bookingForm').onsubmit;$('#bookingForm').onsubmit=event=>{if(bookingReading){event.preventDefault();$('#bookingError').textContent='印刷情報の読み取りが終わるまでお待ちください。';return}try{if(duplicatePrintFiles(bookingImportRows).size)throw Error('同じ内容の印刷ファイルがあります。重複した添付を削除してから保存してください。');if(bookingImportRows.length&&bookingImportSelection.size)selectedPrintMetadata();const liveIds=new Set([...bookingAttachments.map(f=>f.id),...bookingPendingFiles.map(bookingPendingId)]);if(!(window.spoolBookingAwaitingFiles?.()||[]).length&&bookingFilamentUsageSnapshot()?.plates?.some(p=>!liveIds.has(p.attachmentId)))throw Error('選択したプレートの添付がありません。印刷データを読み込み直すか、「プレートの選択を解除」してください。')}catch(error){event.preventDefault();$('#bookingError').textContent=error.message;return}return importOriginalBookingSubmit(event)};

$('#bookingImportPick').ondragover=event=>{event.preventDefault();$('#bookingImportPick').classList.add('is-drag-over')};$('#bookingImportPick').ondragleave=()=>$('#bookingImportPick').classList.remove('is-drag-over');$('#bookingImportPick').ondrop=event=>{event.preventDefault();$('#bookingImportPick').classList.remove('is-drag-over');stageBookingFiles(event.dataTransfer.files)};

$('#bookingImportAll').onclick=()=>{const duplicates=duplicatePrintFiles(bookingImportRows);bookingImportSelection=new Set(bookingImportRows.filter(row=>!duplicates.has(row.attachmentId)).map(bookingImportRowKey));renderImportPlateChoices();renderBookingImport();if(!bookingImportIssues.length)applyImportSelection()};
$('#bookingImportClear').onclick=()=>{bookingImportSelection.clear();renderImportPlateChoices();renderBookingImport();if(!bookingImportIssues.length)applyImportSelection()};
$('#bookingImportReadSaved').onclick=()=>inspectBookingFiles(false,true);

function applyImportSelection(){if(bookingImportSelection.size)applyBookingImport();else{setBookingFilamentUsage(null);clearImportedDuration();$('#bookingImportStatus').textContent='自動入力の対象を解除しました。時間・希望色は手動で変更できます。';$('#bookingForm').dispatchEvent(new Event('input',{bubbles:true}))}}

window.spoolClearImportPlates=()=>{bookingImportSelection.clear();renderImportPlateChoices();renderBookingImport();applyImportSelection()};
