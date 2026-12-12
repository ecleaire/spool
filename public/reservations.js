const BOOKING_KEY=KEY+'-reservations';
let searchBookingResults=[],bookingDurationSource='';
let reservations=[],bookingEditId=null,bookingsShowing=false,bookingAutoDeadline=null;
function validBookingDate(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;try{return new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value}catch{return false}}
function bookingAttachmentLimitIssue(files){
 const count=pattern=>files.filter(file=>pattern.test(file?.name||'')).length;
 if(count(/\.stl$/i)>11)return 'STLは予約ごとに11件までです。3MF・G-codeは件数に含まれません。';
 if(count(/\.(obj|amf|step|stp)$/i)>10)return 'OBJ・AMF・STEP・STPは合わせて10件までです。';
 return '';
}
function validBookings(data){return Array.isArray(data)&&data.length<=2000&&new Set(data.map(x=>x?.id)).size===data.length&&data.every(x=>x&&(x.filamentUsage===undefined||validFilamentUsage(x.filamentUsage))&&validTags(x.tags)&&(x.modelColors===undefined||validBookingModelColors(x.modelColors))&&(x.filamentConsumption===undefined||validConsumptionRecord(x.filamentConsumption))&&(x.quality===undefined||['speed','standard','fine'].includes(x.quality))&&(x.requestedFilaments===undefined||(Array.isArray(x.requestedFilaments)&&x.requestedFilaments.length<=64&&x.requestedFilaments.every(f=>f&&/^#[0-9a-f]{6}$/i.test(f.color)&&typeof f.type==='string'&&f.type.length<=40)))&&typeof x.id==='string'&&x.id.length<=120&&typeof x.title==='string'&&x.title.trim()&&x.title.length<=100&&(x.creator===undefined||(typeof x.creator==='string'&&x.creator.length<=100))&&validBookingDate(x.registeredDate)&&(x.deadline===''||(validBookingDate(x.deadline)&&x.deadline>=x.registeredDate))&&['月','火','水','木','金','土','日'].includes(x.weekday)&&['','A2','A3','EX'].includes(x.className)&&typeof x.desiredColor==='string'&&x.desiredColor.trim()&&x.desiredColor.length<=200&&(x.colorPreference===undefined||['specified','none','random'].includes(x.colorPreference))&&(x.colorTranslucent===undefined||typeof x.colorTranslucent==='boolean')&&/^#[0-9a-f]{6}$/i.test(x.color)&&(x.printStatus===undefined||['印刷済み','印刷予定','印刷途中','未定'].includes(x.printStatus))&&Number.isInteger(x.printMinutes)&&x.printMinutes>=0&&x.printMinutes<=60000&&(x.attachments===undefined||(Array.isArray(x.attachments)&&!bookingAttachmentLimitIssue(x.attachments)&&x.attachments.every(validBookingAttachment)&&new Set(x.attachments.map(a=>a.id)).size===x.attachments.length&&x.attachments.filter(a=>a.kind==='embedded').reduce((n,a)=>n+a.size,0)<=8388608))&&(x.files===undefined||(Array.isArray(x.files)&&x.files.length<=10&&x.files.every(validBookingReference))))}
try{const saved=JSON.parse(storage.getItem(BOOKING_KEY)||'null')||EMBEDDED_DATA.reservations||[];if(validBookings(saved))reservations=saved}catch{}
function todayJST(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date())}
function bookingDefaultDeadline(date){if(!validBookingDate(date))return '';const day=new Date(date+'T00:00:00Z');day.setUTCDate(day.getUTCDate()+7);return day.toISOString().slice(0,10)}
function bookingTags(booking){return [...new Set([...(booking.tags||[]),booking.className].filter(Boolean))]}
function bookingQualityLabel(value){return ({speed:'速さ優先',standard:'標準',fine:'きれいさ優先'})[value]||'標準'}
function sortedBookingColors(colors){
 if(colors.length<2)return colors;
 const compare=filamentSortCollator.compare;
 return colors.map(entry=>{
  const name=bookingFilamentName(entry).split(' / ')[0];
  const family=filamentColorFamilyTags({colorName:name,color:entry.color}).join('・');
  return {entry,name,family};
 }).sort((a,b)=>compare(a.family,b.family)||compare(a.name,b.name)||
   compare(a.entry.color,b.entry.color)||compare(a.entry.name||'',b.entry.name||''))
   .map(row=>row.entry);
}
function bookingSwatchChip(choice,none=false){
 return '<i class="booking-color-chip '+(none?'swatch-no-preference':swatchClass(choice))+'" style="'+swatchStyle(choice,choice.color)+'" aria-hidden="true"></i>';
}
function bookingColorSwatches(x){return sortedBookingColors(x.requestedFilaments?.length?x.requestedFilaments:[{color:x.color}]).map(f=>'<i class="booking-color-chip '+(x.colorPreference==='none'?'swatch-no-preference':swatchClass({translucent:f.translucent??x.colorTranslucent,name:f.name||x.desiredColor}))+'" style="'+swatchStyle(x,f.color)+'" aria-hidden="true"></i>').join('')}
function bookingFilamentName(filament){
 const name=displayColorName(filament.name).trim(),hex=normalizeHex(filament.color);
 if(!hex)return name;
 const upper=name.toUpperCase();
 const technical=!name||upper===hex||upper===[filament.type,hex].filter(Boolean).join(' ').toUpperCase()||
  (/^(?:PLA|PETG|ABS|ASA|TPU|TPE|PC|PA|PVA|HIPS|PPS|PPA)[A-Z0-9 +._-]* #[0-9A-F]{6}$/.test(upper)&&upper.endsWith(hex));
 if(!technical)return name;
 return (filamentColorFamilyTags({color:hex})[0]||hex).replace(/系$/,'');
}
function bookingColorSummary(name,color,filaments){
 if(!filaments?.length)return bookingFilamentName({name,color});
 const first=filaments[0];
 if(filaments.length===1)return bookingFilamentName({...first,name:first.name||name});
 const labels=sortedBookingColors(filaments).slice(0,4).map(f=>bookingFilamentName(f).split(' / ')[0]);
 return labels.join('・')+(filaments.length>4?' ほか'+(filaments.length-4)+'色':'');
}
function bookingProgressColors(booking){
 const chosen=bookingSelectedColors({name:booking.desiredColor,color:booking.color,preference:booking.colorPreference,translucent:booking.colorTranslucent,filaments:booking.requestedFilaments});
 for(const model of booking.modelColors||[]){
  const present=model.kind==='attachment'?booking.attachments?.some(file=>file.id===model.id):booking.files?.includes(model.id);
  if(present&&model.colorPreference!=='none')chosen.push({name:displayColorName(model.desiredColor),color:model.color,translucent:model.colorTranslucent});
 }
 const colors=new Map();
 for(const entry of chosen){
  const name=entry.name,color=entry.color.toUpperCase(),key=JSON.stringify([color,name]);
  if(colors.has(key))continue;
  const label=entry===chosen[0] && booking.requestedFilaments?.length===1
   ?bookingColorSummary(booking.desiredColor,color,booking.requestedFilaments):bookingFilamentName(entry);
  colors.set(key,{key,name:label,color,translucent:entry.translucent});
 }
 return sortedBookingColors([...colors.values()]);
}
function bookingColorStatusOverrides(booking){
 const rows=bookingStatus(booking)==='印刷済み'?[]:(booking.filamentUsage?.colorProgress||[]);
 return new Map(rows.map(row=>[row.key,row.status]));
}
function bookingRequestedColorMarkup(booking){
 const colors=bookingProgressColors(booking);
 const none=!colors.length && booking.colorPreference==='none';
 if(none)colors.push({color:booking.color,name:'希望なし'});
 const statuses=bookingColorStatusOverrides(booking);
 const pills=colors.map(c=>{
  const status=c.key?(statuses.get(c.key)||bookingStatus(booking)):'';
  const label=esc(c.name.split(' / ')[0]);
  const swatch=bookingSwatchChip(c,none);
  const badge=status?'<span class="booking-color-status" data-status="'+esc(status)+'">'+esc(status)+'</span>':'';
  return '<span class="booking-color-pill" title="'+esc([c.name,c.color,status].filter(Boolean).join(' · '))+'">'+swatch+'<strong>'+label+'</strong>'+badge+'</span>';
 }).join('');
 return '<span class="booking-color-label '+(none?'is-no-preference':'has-requested-color')+'" aria-label="希望色"><span class="booking-color-samples">'+pills+'</span>'+(booking.colorPreference==='random'?'<small class="booking-random-label">ランダム</small>':'')+'</span>';
}
function durationLabel(minutes){const hours=Math.floor(minutes/60),rest=minutes%60;return (hours?hours+'時間':'')+(rest?rest+'分':'')||'0分'}
function bookingPrintTime(booking){
  if(!booking.printMinutes)return {seconds:null,label:'時間未取得'};
  const usage=booking.filamentUsage;
  if(usage?.timeSource==='manual')return {seconds:booking.printMinutes*60,label:durationLabel(booking.printMinutes),source:'manual'};
  const plates=usage?.plates||[];
  const awaitingFile=booking.attachments?.some(file=>
    /\.gcode\.3mf$/i.test(file.name) && !plates.some(plate=>plate.attachmentId===file.id));
  if(awaitingFile||plates.some(plate=>plate.seconds===null))return {seconds:null,label:'合計未確定'};
  if(usage?.missingPrintData)return {seconds:null,label:'時間未取得'};
  const plateSeconds=plates.reduce((sum,plate)=>sum+plate.seconds,0);
  if(plates.length && booking.printMinutes===Math.max(1,Math.ceil(plateSeconds/60))){
    const seconds=plates.reduce((sum,plate)=>sum+plate.seconds*(usage.fileQuantities?.find(q=>q.kind==='attachment'&&q.id===plate.attachmentId)?.quantity||1),0);
    return {seconds,label:exactPrintDuration(seconds),source:usage.timeSource};
  }
  return {seconds:booking.printMinutes*60,label:durationLabel(booking.printMinutes)};
}
function bookingTotalTimeMarkup(booking){
 const time=bookingPrintTime(booking),source=time.source;
 return time.label+(time.seconds!==null&&source==='file'?'（ファイルから取得）':time.seconds!==null&&source==='manual'?'（手入力）':'');
}
function summedBookingTime(bookings){
  let total=0,unknown=0;
  for(const booking of bookings){
    const {seconds}=bookingPrintTime(booking);
    if(seconds===null)unknown++;
    else total+=seconds;
  }
  if(!unknown)return exactPrintDuration(total);
  if(unknown===bookings.length)return '未確定（'+unknown+'件）';
  return exactPrintDuration(total)+'（未確定'+unknown+'件）';
}
function displayDate(value){return value.replaceAll('-','/')}
function bookingStatus(booking){return booking.printStatus||'印刷予定'}
function bookingWeekdayMarkup(booking, className){
  const day=esc(bookingWeekday(booking));
  return '<span class="'+className+'" data-weekday="'+day+'">'+day+'曜日</span>';
}
function bookingRegisteredMarkup(booking){return '<time datetime="'+booking.registeredDate+'">'+esc(displayDate(booking.registeredDate))+'</time>'}
function bookingDue(booking,today=todayJST()){
  if(!booking.deadline)return {days:Infinity,tone:'undecided',label:'期限未定'};
  const days=Math.round((Date.parse(booking.deadline+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000);
  if(bookingStatus(booking)==='印刷済み')return {days,tone:'complete',label:'印刷済み'};
  return {days,tone:days<0?'overdue':days<=2?'soon':'normal',label:days<0?Math.abs(days)+'日超過':days===0?'本日期限':days===1?'明日期限':'あと'+days+'日'};
}
function statusMarkup(booking){const status=bookingStatus(booking),tone=status==='印刷済み'?'printed':status==='印刷途中'?'printing':status==='未定'?'undecided':'planned';if((window.spoolCan&&!window.spoolCan('bookings_edit'))||booking._sharedBookingSource?.canEdit===false)return '<span class="print-state '+tone+'" data-readonly-booking-status>'+esc(status)+'</span>';return '<button type="button" class="print-state booking-status-trigger '+tone+'" data-quick-booking-status="'+esc(booking.id)+'" aria-haspopup="dialog" aria-label="'+esc(booking.title)+'の印刷情報を変更：'+status+'"'+(window.spoolCan&&!window.spoolCan('bookings_edit')?' disabled':'')+'>'+(tone==='printed'?'✓ ':tone==='planned'?'● ':tone==='printing'?'◐ ':'— ')+status+'<span aria-hidden="true">⌄</span></button>'}
let bookingStatusEditId=null;
function closeBookingStatus(){const id=bookingStatusEditId;$('#bookingStatusDialog').close();bookingStatusEditId=null;
 if($('#bookingReviewDialog').open){($('#bookingReviewStatus button')||$('#bookingReviewDone')).focus();return;}
 const trigger=$$('[data-quick-booking-status]').find(button=>button.dataset.quickBookingStatus===id&&button.offsetParent!==null);(trigger||$('#addBooking')).focus()}
function openBookingStatus(button){
 if(window.spoolCan&&!window.spoolCan('bookings_edit')){toast('印刷情報を変更する権限がありません。');return;}
 const booking=reservations.find(x=>x.id===button.dataset.quickBookingStatus);if(!booking||booking._sharedBookingSource?.canEdit===false)return;
 $('#bookingStatusColors').hidden=!bookingProgressColors(booking).length;
 bookingStatusEditId=booking.id;$('#bookingStatusWork').textContent=booking.title;$('#bookingStatusError').textContent='';
 $$('[data-set-booking-status]').forEach(option=>option.setAttribute('aria-pressed',String(option.dataset.setBookingStatus===bookingStatus(booking))));
 const dialog=$('#bookingStatusDialog'),anchor=button.getBoundingClientRect();dialog.showModal();
 const rect=dialog.getBoundingClientRect(),gap=8,padding=16;dialog.style.left=Math.max(padding,Math.min(anchor.left,innerWidth-rect.width-padding))+'px';dialog.style.top=Math.max(padding,Math.min(anchor.bottom+gap+rect.height<=innerHeight-padding?anchor.bottom+gap:anchor.top-rect.height-gap,innerHeight-rect.height-padding))+'px';
 dialog.querySelector('[aria-pressed="true"]').focus();
}
$('#bookingStatusColors').onclick=()=>{
 const id=bookingStatusEditId;
 closeBookingStatus();
 if(!$('#bookingReviewDialog').open)openBookingReview(id);
 const details=$('#bookingReviewColors');
 if(details&&!details.hidden){details.open=true;details.querySelector('summary').focus();}
};
$('#closeBookingStatus').onclick=closeBookingStatus;
$('#bookingStatusDialog').addEventListener('cancel',event=>{event.preventDefault();closeBookingStatus()});
$('#bookingStatusDialog').addEventListener('click',event=>{const rect=event.currentTarget.getBoundingClientRect();if(event.target===event.currentTarget&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom))closeBookingStatus()});
$$('[data-set-booking-status]').forEach(button=>button.onclick=async()=>{
 const id=bookingStatusEditId,booking=reservations.find(x=>x.id===id),status=button.dataset.setBookingStatus;
 if(!booking){closeBookingStatus();return;}
 if((window.spoolCan&&!window.spoolCan('bookings_edit'))||booking._sharedBookingSource?.canEdit===false){$('#bookingStatusError').textContent='印刷情報を変更する権限がありません。';return;}
 if(bookingStatus(booking)===status){closeBookingStatus();return;}
 if(booking._sharedBookingSource){button.disabled=true;try{await window.spoolSaveSharedBooking(id,{printStatus:status});closeBookingStatus();toast('共有元と共有先の印刷情報を更新しました')}catch(error){$('#bookingStatusError').textContent=error.message}finally{button.disabled=false}return;}
 if(saveBookings(reservations.map(x=>x.id===id?{...x,printStatus:status}:x))){closeBookingStatus();toast('印刷情報を「'+status+'」に変更しました');}
 else $('#bookingStatusError').textContent='印刷情報を保存できませんでした。権限と保存容量を確認してください。';
});
function deadlineMarkup(booking){if(!booking.deadline)return '<span class="deadline-undecided">未定</span>'; const due=bookingDue(booking);return '<div class="booking-deadline '+due.tone+(due.days===0&&due.tone==='soon'?' is-today':'')+'"><time datetime="'+booking.deadline+'">'+esc(displayDate(booking.deadline))+'</time><small>'+due.label+'</small></div>'}
const defaultBookingStatusFilter = 'unfinished';
function bookingMatchesStatus(booking, filter) {
  if (!filter) return true;
  const status = bookingStatus(booking);
  return filter === defaultBookingStatusFilter ? status !== '印刷済み' : status === filter;
}
function resetBookingFilters(){window.spoolBookingResetQuick?.();$('#bookingSearch').value='';$('#bookingClass').value='';$('#bookingStatusFilter').value=defaultBookingStatusFilter;$('#bookingTagFilter').value='';renderBookings()}
function renderBookings(){fillFacetFilter('#bookingTagFilter',reservations.flatMap(bookingTags),'すべてのタグ','タグなし');
  const q=$('#bookingSearch').value.trim().toLowerCase().replace(/^#/,''),tag=$('#bookingTagFilter').value,cls=$('#bookingClass').value,status=$('#bookingStatusFilter').value;
  const planned=reservations.filter(x=>bookingStatus(x)==='印刷予定'),completed=reservations.filter(x=>bookingStatus(x)==='印刷済み'),undecided=reservations.filter(x=>bookingStatus(x)==='未定');
  const unfinishedCount = reservations.length - completed.length;
  $('#bookingUnfinished').textContent = unfinishedCount;
  $('#bookingCompleted').textContent=completed.length;
  const urgent=reservations.filter(x=>bookingStatus(x)!=='印刷済み'&&bookingDue(x).days<=2).length;$('#bookingUrgent').textContent=urgent;$('.booking-urgent-stat').classList.toggle('has-urgent',urgent>0);
  $('#bookingPendingTime').textContent=summedBookingTime(reservations.filter(x=>bookingStatus(x)!=='印刷済み'));
  $('#bookingTabPrinting').textContent=reservations.filter(x=>bookingStatus(x)==='印刷途中').length;$('#bookingTabAll').textContent=reservations.length;
  $('#bookingTabUnfinished').textContent=unfinishedCount;$('#bookingTabPlanned').textContent=planned.length;$('#bookingTabUndecided').textContent=undecided.length;$('#bookingTabCompleted').textContent=completed.length;$('#navBookingCount').textContent=reservations.length;
  $$('[data-booking-status]').forEach(button=>{const active=button.dataset.bookingStatus===status;button.classList.toggle('selected',active);button.setAttribute('aria-pressed',String(active))});
  const newestFirst=$('#bookingSort').value==='registered';
  const shown=reservations.filter(x=>(!window.spoolBookingQuickMatches||window.spoolBookingQuickMatches(x))&&(!cls||(cls==='__blank__'?!x.className:x.className===cls))&&bookingMatchesStatus(x,status)&&facetMatches(tag,bookingTags(x))&&(!q||[x.title,x.creator,displayColorName(x.desiredColor),...bookingProgressColors(x).map(f=>f.name),...bookingTags(x)].join(' ').toLowerCase().includes(q)));
  // New reservations are appended. Break ties within the same minute by insertion order.
  if(newestFirst)shown.reverse();
  shown.sort((a,b)=>{
    if(newestFirst)return b.registeredDate.localeCompare(a.registeredDate)||String(b.registeredTime||'').localeCompare(String(a.registeredTime||''));
    return Number(bookingStatus(a)==='印刷済み')-Number(bookingStatus(b)==='印刷済み')||(a.deadline||'9999-99-99').localeCompare(b.deadline||'9999-99-99')||a.registeredDate.localeCompare(b.registeredDate);
  });
  searchBookingResults=shown;$('#bookingFilterCount').textContent=[cls,tag,window.spoolBookingQuickActive?.()].filter(Boolean).length||'';
  const editButton=x=>'<div class="booking-row-actions"><button type="button" data-review-booking="'+esc(x.id)+'" title="印刷前に予約内容を確認" aria-label="印刷前に予約内容を確認">内容確認</button>'+(x._sharedBookingSource?''+(x._sharedBookingSource.canStop?'<button data-stop-booking-sync="'+esc(x.id)+'">同期を停止</button>':''):(window.spoolCanShareBooking?.()?'<button data-sync-booking="'+esc(x.id)+'">共有先と同期</button>':''))+'<button class="booking-edit" data-edit-booking="'+esc(x.id)+'" aria-label="'+esc(x.title)+'の予約を編集">編集 ↗</button></div>'+(window.spoolBookingWorkflowMarkup?.(x)||'');
  const bookingDetails=bookingDetailsMarkup;
  const colorLabel=bookingRequestedColorMarkup;
  window.spoolFilteredBookings?.(shown);
  $('#bookingRows').innerHTML=shown.map(x=>'<tr data-booking-id="'+esc(x.id)+'" class="booking-row '+(bookingStatus(x)==='印刷済み'?'is-printed':'')+'"><td class="work-cell"><strong class="work-title">'+esc(x.title)+'</strong><div class="booking-work-meta">'+colorLabel(x)+tagsMarkup(bookingTags(x),true)+'</div>'+(typeof bookingFilamentUsageMarkup==='function'?bookingFilamentUsageMarkup(x):'')+'</td><td>'+bookingWeekdayMarkup(x,'booking-weekday')+'</td><td>'+statusMarkup(x)+'</td><td class="booking-duration">'+(bookingTotalTimeMarkup(x))+'<small class="booking-quality-label">'+bookingQualityLabel(x.quality)+'</small></td><td>'+deadlineMarkup(x)+'</td><td class="booking-registered">'+bookingRegisteredMarkup(x)+'</td><td>'+editButton(x)+'</td></tr>'+(bookingDetails(x)?'<tr class="booking-details-row" data-booking-details-for="'+esc(x.id)+'"><td colspan="7">'+bookingDetails(x)+'</td></tr>':'')).join('');
  $('#bookingCards').innerHTML=shown.map(x=>{
    const time=bookingTotalTimeMarkup(x);
    return '<article data-booking-id="'+esc(x.id)+'" class="booking-card '+bookingDue(x).tone+'">'+
      '<h3>'+esc(x.title)+'</h3><div class="booking-card-top">'+bookingWeekdayMarkup(x,'booking-card-weekday')+statusMarkup(x)+'</div>'+
      '<div class="booking-work-meta">'+colorLabel(x)+tagsMarkup(bookingTags(x),true)+'</div>'+
      (typeof bookingFilamentUsageMarkup==='function'?bookingFilamentUsageMarkup(x):'')+
      '<div class="booking-card-metrics"><div><span>期限</span>'+deadlineMarkup(x)+'</div>'+
      '<div><span>印刷時間</span><strong>'+esc(time)+'</strong><small class="booking-quality-label">'+bookingQualityLabel(x.quality)+'</small></div></div>'+
      '<button type="button" class="booking-expand" data-booking-expand="'+esc(x.id)+'" aria-expanded="false" aria-label="'+esc(x.title)+'の詳細・操作">詳細・操作</button>'+
      bookingDetails(x)+'<div class="booking-card-footer"><div class="booking-card-registration"><span>登録日</span>'+bookingRegisteredMarkup(x)+'</div>'+editButton(x)+'</div></article>';
  }).join('');
  $('#bookingEmpty').hidden=!!shown.length;$('#bookingEmptyTitle').textContent=reservations.length?'条件に一致する予約がありません':'最初の印刷予約を登録しましょう';$('#bookingEmptyCopy').textContent=reservations.length?'検索やクラス、印刷情報の条件を変更してください。':'作品名・希望色・期限を決めて、印刷の予定をまとめられます。';$('#emptyAddBooking').hidden=!!reservations.length;$('#resetBookingFilters').hidden=!(q||cls||tag||window.spoolBookingQuickActive?.());
  window.spoolBookingViewsRendered?.();
  bindModelFileActions();
  $$('[data-sync-booking]').forEach(button=>button.onclick=()=>window.spoolBookingSharing(button.dataset.syncBooking));
  $$('[data-stop-booking-sync]').forEach(button=>button.onclick=()=>window.spoolStopBookingSharing(button.dataset.stopBookingSync));
  $$('[data-quick-booking-status]').forEach(button=>button.onclick=()=>openBookingStatus(button));
  $$('[data-edit-booking]').forEach(button=>button.onclick=()=>openBooking(button.dataset.editBooking));if(typeof refreshSearchPanel==='function')refreshSearchPanel();window.spoolRefreshPermissions?.();window.spoolBookingExperienceRendered?.();window.spoolBookingPrintProgressRendered?.();window.spoolBookingDownloadsRendered?.();window.spoolConsumptionRendered?.();
}
function showBookingView(show){
  window.spoolRememberPosition?.(show);
  bookingsShowing=show;$('#bookingView').hidden=!show;
  for(const selector of ['.stats','.inventory','.footnote'])$(selector).hidden=show;
  $('#add').hidden=show;$('#openLibrary').hidden=show;$('#addBooking').hidden=!show;
  $('#showInventory').classList.toggle('selected',!show);$('#showBookings').classList.toggle('selected',show);
  $('#showInventory').setAttribute('aria-pressed',String(!show));$('#showBookings').setAttribute('aria-pressed',String(show));
  $('#navInventory').classList.toggle('active',!show);$('#navBookings').classList.toggle('active',show);
  for(const [id,active]of [['#navInventory',!show],['#navBookings',show]])active?$(id).setAttribute('aria-current','page'):$(id).removeAttribute('aria-current');
  $('.page-title h1').innerHTML=(show?'印刷予約':'フィラメント')+'<span class="heading-dot">.</span>';
  $('.page-title .eyebrow').textContent=show?'PRINT QUEUE':'MATERIAL LIBRARY';
  $('.page-title p').textContent=show?'作品・希望色・期限を整理して、次の印刷へ。':'素材も、色も、残量も。あなたのコレクションをひと目で。';
  $('header strong').textContent=show?'印刷予約':'フィラメント';if(show)renderBookings();
}
$('#showBookings').onclick=$('#navBookings').onclick=()=>showBookingView(true);$('#showInventory').onclick=()=>showBookingView(false);
$$('[data-nav]').forEach(button=>button.addEventListener('click',()=>showBookingView(false)));
$$('[data-booking-status]').forEach(button=>button.onclick=()=>{$('#bookingStatusFilter').value=button.dataset.bookingStatus;renderBookings()});
$('#resetBookingFilters').onclick=resetBookingFilters;
let bookingPendingFiles=[],bookingAttachments=[],bookingSaving=false,bookingModelColors=[],bookingFileQuantities=[];
const bookingFileSelection=new Set();
const bookingPendingIds=new WeakMap();
function bookingPendingId(file){if(!bookingPendingIds.has(file))bookingPendingIds.set(file,crypto.randomUUID());return bookingPendingIds.get(file)}
function validBookingModelColors(value){return Array.isArray(value)&&new Set(value.map(x=>x?.kind+':'+x?.id)).size===value.length&&value.every(x=>x&&['attachment','reference'].includes(x.kind)&&typeof x.id==='string'&&x.id.length>0&&x.id.length<=2048&&typeof x.desiredColor==='string'&&x.desiredColor.trim()&&x.desiredColor.length<=200&&/^#[0-9a-f]{6}$/i.test(x.color)&&(x.colorPreference===undefined||['specified','none'].includes(x.colorPreference))&&(x.colorTranslucent===undefined||typeof x.colorTranslucent==='boolean'))}
function bookingModelReferenceName(value){if(!validBookingFile(value))return value;if(/^https:/i.test(value)){try{const name=new URL(value).pathname.split('/').pop();try{return decodeURIComponent(name)}catch{return name}}catch{return value}}return value.split(/[\\/]/).pop()}
function bookingModelCandidates(){const refs=String($('#bookingForm').elements.namedItem('files').value||'').split(/\r?\n/).map(x=>x.trim()).filter(validBookingFile).map(id=>({kind:'reference',id,name:bookingModelReferenceName(id)}));return [...bookingAttachments.map(x=>({kind:'attachment',id:x.id,name:x.name})),...bookingPendingFiles.map(x=>({kind:'attachment',id:bookingPendingId(x),name:x.name})),...refs].filter((x,i,a)=>a.findIndex(y=>y.kind===x.kind&&y.id===x.id)===i)}
function fileQuantityEstimate(kind,id,quantity){
 const plates=kind==='attachment'?(bookingUsageMetadata?.plates||[]).filter(p=>p.attachmentId===id):[];
 if(!Number.isSafeInteger(quantity)||quantity<1)return '';
 const total=key=>plates.length&&plates.every(p=>Number.isFinite(p[key]))?plates.reduce((sum,p)=>sum+p[key],0)*quantity:null;
 const grams=total('grams');
 return quantity+'個分：'+exactPrintDuration(total('seconds'))+' · '+(grams===null?'使用量未取得':grams.toLocaleString('ja-JP',{maximumFractionDigits:3})+' g');
}
function refreshQuantityEstimates(){
 for(const input of $$('[data-quantity-id]')){
  const estimate=input.parentElement.querySelector('[data-file-estimate]');
  if(estimate)estimate.textContent=fileQuantityEstimate(input.dataset.quantityKind,input.dataset.quantityId,input.valueAsNumber);
 }
}
function quantityInput(kind,id,name){
 const row=bookingFileQuantities.find(q=>q.kind===kind&&q.id===id);
 return '<label class="file-print-quantity">印刷個数 <input type="number" min="1" max="9007199254740991" step="1" required inputmode="numeric" data-quantity-kind="'+kind+'" data-quantity-id="'+esc(id)+'" aria-label="'+esc(name)+'の印刷個数" value="'+esc(String(row?row.quantity:1))+'"> 個<small data-file-estimate>'+fileQuantityEstimate(kind,id,row?row.quantity:1)+'</small></label>';
}
function quantityMarkup(booking,kind,id){
 const row=booking.filamentUsage?.fileQuantities?.find(q=>q.kind===kind&&q.id===id);
 return '<small class="model-file-quantity">印刷個数：'+(row?.quantity||1)+'個</small>';
}
function usageWithFileQuantities(attachments){
 const usage=bookingFilamentUsageSnapshot();
 const refs=$('#bookingForm').elements.namedItem('files').value.split(/\r?\n/).map(line=>line.trim());
 const fileQuantities=bookingFileQuantities.filter(row=>row.kind==='reference'?refs.includes(row.id):attachments.some(file=>file.id===row.id));
 const previous=reservations.find(b=>b.id===bookingEditId)?.filamentUsage?.colorProgress;
 let colorProgress=[];
 if(previous?.length){
  const choice=JSON.parse($('#bookingColor').value);
  const colors=bookingProgressColors({desiredColor:choice.name,color:choice.color,colorPreference:choice.preference,requestedFilaments:choice.filaments,attachments,files:refs,modelColors:bookingModelColorsSnapshot(attachments)});
  colorProgress=previous.filter(row=>colors.some(c=>c.key===row.key));
 }
 const memo=$('#bookingForm').elements.namedItem('bookingMemo').value.trim();
 const timeSource=$('#bookingForm').elements.namedItem('printDuration').value.trim()?bookingDurationSource:'';
 if(!memo&&!fileQuantities.length&&!colorProgress.length&&!['file','manual'].includes(timeSource))return usage;
 return {...(usage||{grams:null,millimeters:null,filaments:[]}),...(['file','manual'].includes(timeSource)?{timeSource}:{}),...(memo?{memo}:{}),...(fileQuantities.length?{fileQuantities}:{}),...(colorProgress.length?{colorProgress}:{})};
}
$('#bookingForm').addEventListener('input',event=>{
 const input=event.target;
 if(!input.matches?.('[data-quantity-id]'))return;
 const {quantityKind:kind,quantityId:id}=input.dataset;
 const quantity=input.valueAsNumber;
 input.setCustomValidity(Number.isSafeInteger(quantity)&&quantity>=1?'':'印刷個数は1以上の整数で指定してください。');
 bookingFileQuantities=bookingFileQuantities.filter(row=>row.kind!==kind||row.id!==id);
 if(quantity!==1)bookingFileQuantities.push({kind,id,quantity:Number.isFinite(quantity)?quantity:''});
 refreshQuantityEstimates();
});
function bookingModelColorsSnapshot(attachments=bookingAttachments){const refs=String($('#bookingForm').elements.namedItem('files').value||'').split(/\r?\n/).map(x=>x.trim());if(attachments.length+new Set(refs.filter(validBookingFile)).size<2)return [];return bookingModelColors.filter(x=>x.kind==='attachment'?attachments.some(f=>f.id===x.id):refs.includes(x.id))}
function bookingFamilyChoices(){
 return $$('[data-family-color]').map(button=>({name:button.textContent,color:button.dataset.familyColor}));
}
const missingBookingColorMessage='希望色を選択してください。「希望なし」も選べます。';
const bookingColorLimitMessage='希望色は64色まで選択できます。';
function clearBookingColorError(){
 const error=$('#bookingError');
 if([missingBookingColorMessage,bookingColorLimitMessage].includes(error.textContent))error.textContent='';
}
function modelColorOptionMarkup(choice){
 if(!choice)return '<span class="model-color-inherit" aria-hidden="true">↳</span>予約全体の希望色を使う';
 const style=choice.preference==='none'?'swatch-no-preference':swatchClass(choice);
 return '<i aria-hidden="true" class="booking-color-chip '+style+'" style="'+swatchStyle(choice,choice.color)+'"></i><span>'+esc(choice.name)+'</span>';
}
function renderBookingModelColors(){
 const list=bookingModelCandidates(),rows=$('#bookingModelColorRows');
 const current=reservations.find(x=>x.id===bookingEditId);
 const colors=[{name:'希望なし',color:'#808080',preference:'none'},...bookingColors(current).flatMap(x=>x[1]),...bookingFamilyChoices()];
 $('#bookingReferenceQuantities').innerHTML=list.filter(model=>model.kind==='reference').map(model=>'<div><span>'+esc(model.name)+'</span>'+quantityInput(model.kind,model.id,model.name)+'</div>').join('');
 $('#bookingModelColors').hidden=list.length<2;
 rows.setAttribute('tabindex',list.length>=3?'0':'-1');
 rows.innerHTML=list.map((model,index)=>{
  const saved=bookingModelColors.find(c=>c.kind===model.kind&&c.id===model.id);
  const selected=saved?{name:saved.desiredColor,color:saved.color,preference:saved.colorPreference,translucent:saved.colorTranslucent}:null;
  return '<div class="booking-model-color-row"><strong>'+esc(model.name)+'</strong><details class="model-color-picker"><summary data-model-color="'+index+'" aria-label="'+esc(model.name+'の希望色：'+(selected?.name||'予約全体の希望色を使う'))+'">'+modelColorOptionMarkup(selected)+'</summary><div class="model-color-options"></div></details></div>';
 }).join('');
 for(const picker of $$('.model-color-picker')){
  const summary=picker.querySelector('summary'),model=list[Number(summary.dataset.modelColor)];
  picker.ontoggle=()=>{
   if(!picker.open)return;
   for(const other of rows.querySelectorAll('.model-color-picker[open]'))if(other!==picker)other.open=false;
   const saved=bookingModelColors.find(c=>c.kind===model.kind&&c.id===model.id);
   const choices=[null,...colors];
   if(saved&&!colors.some(c=>c.name===saved.desiredColor&&c.color===saved.color))choices.push({name:saved.desiredColor,color:saved.color,preference:saved.colorPreference,translucent:saved.colorTranslucent});
   const options=picker.querySelector('.model-color-options');
   options.innerHTML=choices.map((c,i)=>{
    const selected=c?saved?.desiredColor===c.name&&saved.color===c.color:!saved;
    return '<button type="button" data-choice="'+i+'" aria-pressed="'+selected+'">'+modelColorOptionMarkup(c)+'</button>';
   }).join('');
   options.onclick=event=>{
    const button=event.target.closest('button[data-choice]');if(!button)return;
    const choice=choices[Number(button.dataset.choice)];
    bookingModelColors=bookingModelColors.filter(c=>c.kind!==model.kind||c.id!==model.id);
    if(choice)bookingModelColors.push({kind:model.kind,id:model.id,desiredColor:choice.name,color:choice.color,colorPreference:choice.preference||'specified',colorTranslucent:!!choice.translucent});
    summary.innerHTML=modelColorOptionMarkup(choice);
    summary.setAttribute('aria-label',model.name+'の希望色：'+(choice?.name||'予約全体の希望色を使う'));
    options.replaceChildren();picker.open=false;summary.focus();summary.dispatchEvent(new Event('input',{bubbles:true}));
   };
  };
  picker.onkeydown=event=>{if(event.key==='Escape'&&picker.open){event.preventDefault();event.stopPropagation();picker.open=false;summary.focus()}};
 }
}
function bookingModelColorMarkup(booking){return compactBookingFileList((booking.modelColors||[]).map(c=>{const name=c.kind==='attachment'?(booking.attachments||[]).find(x=>x.id===c.id)?.name:(booking.files||[]).includes(c.id)?bookingModelReferenceName(c.id):null;return name?'<div class="booking-model-color-summary"><strong>'+esc(name)+'</strong><span>'+bookingColorSwatches(c)+''+esc(bookingFilamentName({name:c.desiredColor,color:c.color}))+'</span></div>':''}).filter(Boolean),'モデルごとの希望色')}

function registeredWeekday(date){return validBookingDate(date)?['日','月','火','水','木','金','土'][new Date(date+'T00:00:00Z').getUTCDay()]:''}
function bookingWeekday(booking){return registeredWeekday(booking.deadline)||booking.weekday||registeredWeekday(booking.registeredDate)}
function updateBookingWeekday(){
 const fields=$('#bookingForm').elements,date=fields.namedItem('deadline').value;
 const unknown=$('#bookingDeadlineUnknown').checked,day=!unknown&&registeredWeekday(date);
 if(day)fields.namedItem('weekday').value=day;
 $('#bookingWeekdayField').hidden=!unknown;
 $('#bookingDeadlineCaption').textContent=day?displayDate(date)+'（'+day+'）'+(bookingAutoDeadline===date?' · 登録日の7日後':''):'';
}
function parsePrintDuration(value){if(typeof value!=='string')return null;const text=value.trim().replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/：/g,':').replace(/\s/g,'');let minutes,m;if((m=text.match(/^(\d{1,4}):(\d{1,2})$/))){if(Number(m[2])>59)return null;minutes=Number(m[1])*60+Number(m[2])}else if((m=text.match(/^(?:(\d{1,4})時間)?(?:(\d{1,5})分)?$/))&&(m[1]||m[2])){minutes=Number(m[1]||0)*60+Number(m[2]||0)}else if(/^\d{1,5}$/.test(text)){minutes=Number(text)}else return null;return Number.isInteger(minutes)&&minutes>0&&minutes<=60000?minutes:null}
function bookingColors(current){const groupsByColor=new Map();for(const x of items.filter(x=>!isPlanned(x))){const entry={name:displayColorName(x.colorName)+' / '+x.name+' ('+x.brand+')',color:x.color.toUpperCase(),translucent:isTranslucentFilament(x),type:x.material},key=JSON.stringify(entry);const option=groupsByColor.get(key)||{...entry,remaining:0};option.remaining+=x.remaining;groupsByColor.set(key,option)}const colors=[...groupsByColor.values()];const groups=colors.length?[['登録ライブラリ',colors]]:[];if(current&&current.colorPreference!=='none'){const selected=bookingSelectedColors({name:current.desiredColor,color:current.color,preference:current.colorPreference,translucent:current.colorTranslucent,filaments:current.requestedFilaments||[]}),available=[...colors,...bookingFamilyChoices()],missing=selected.filter(c=>!available.some(x=>displayColorName(x.name)===displayColorName(c.name)&&x.color===c.color));if(missing.length)groups.unshift(['登録済みの希望色',missing])}return groups}
function bookingSelectedColors(chosen){if(!chosen||chosen.preference==='none')return [];if(chosen.filaments?.length)return chosen.filaments.map(f=>({name:typeof f.name==='string'&&f.name.length>0?displayColorName(f.name):[f.type,f.color].filter(Boolean).join(' '),color:f.color,translucent:!!f.translucent,type:f.type}));return [{...chosen,name:displayColorName(chosen.name)}]}
function toggleBookingColor(choice){let chosen;try{chosen=JSON.parse($('#bookingColor').value)}catch{}const selected=chosen?.preference==='random'?[]:bookingSelectedColors(chosen),index=selected.findIndex(c=>displayColorName(c.name)===displayColorName(choice.name)&&c.color===choice.color);if(index>=0)selected.splice(index,1);else{if(selected.length>=64){$('#bookingError').textContent=bookingColorLimitMessage;return}selected.push(choice)}if(!selected.length){$('#bookingColor').value='';clearBookingColorError();renderBookingColors();return}if(selected.length===1){setBookingColorChoice(selected[0]);return}const filaments=selected.map(c=>({name:c.name.slice(0,200),color:c.color,type:c.type||'',translucent:!!c.translucent})),names=selected.map(c=>displayColorName(c.name).split(' / ')[0]),summary=names.join('・');setBookingColorChoice({name:summary.length<=200?summary:names.slice(0,3).join('・').slice(0,170)+' ほか'+(names.length-3)+'色',color:selected[0].color,translucent:!!selected[0].translucent,filaments})}
function setBookingColorChoice({remaining,group,...choice},preference='specified'){$('#bookingColor').value=JSON.stringify({...choice,preference});clearBookingColorError();renderBookingColors()}
function chooseRandomBookingColor(){const choices=bookingColors(null).flatMap(([,values])=>values).filter(color=>color.remaining>0);if(!choices.length){$('#bookingError').textContent='ランダム選択には、残量のあるフィラメントが必要です。';return null}const previous=(()=>{try{return JSON.parse($('#bookingColor').value)}catch{return null}})(),pool=choices.length>1?choices.filter(x=>x.name!==previous?.name||x.color!==previous?.color):choices;const value=new Uint32Array(1);if(crypto.getRandomValues)crypto.getRandomValues(value);else value[0]=Math.floor(Math.random()*4294967296);const available=pool.length?pool:choices;const chosen=available[value[0]%available.length];setBookingColorChoice(chosen,'random');$('#bookingError').textContent='';return chosen}
function filterBookingColors(colors,query){
 if(!query)return colors;
 const words=query.normalize('NFKC').toLowerCase().split(/\s+/);
 return colors.filter(color=>{
  const text=[color.name,bookingFilamentName(color),color.type].join(' ').normalize('NFKC').toLowerCase();
  const hex=color.color.toLowerCase();
  return words.every(word=>text.includes(word)||(word.startsWith('#')&&hex.startsWith(word))||hex.slice(1)===word);
 });
}
function renderBookingColors(current=reservations.find(x=>x.id===bookingEditId)){const q=displayColorName($('#bookingColorSearch').value).trim().toLowerCase();$('#bookingColorSearchDetails').classList.toggle('has-query',!!q);$('#bookingColorSearchDetails>summary').setAttribute('aria-label',q?'希望色を検索（検索中：'+q+'）':'希望色を検索');let chosen;try{chosen=JSON.parse($('#bookingColor').value)}catch{}$('#bookingGoColor').textContent=chosen?'希望色を確認・変更する ↓':'次へ：希望色を選ぶ ↓';const preference=chosen?.preference||'specified',colors=bookingColors(current).flatMap(([group,values])=>values.map(x=>({...x,group})));const filtered=filterBookingColors(colors,q);$('#bookingColorSearchClear').hidden=!q;$('#bookingColorCount').textContent=q?'「'+q+'」の検索結果：'+filtered.length+'件':colors.length+'色';$('#bookingColorChoices').innerHTML=filtered.map(x=>{const value=JSON.stringify(x),active=bookingSelectedColors(chosen).some(c=>displayColorName(c.name)===displayColorName(x.name)&&c.color===x.color);return '<button type="button" class="booking-color-choice '+(active?'is-selected':'')+'" data-booking-color="'+esc(value)+'" aria-pressed="'+active+'"><i class="'+swatchClass(x)+'" style="'+swatchStyle(x,x.color)+'" aria-hidden="true"></i><span><strong>'+esc(bookingFilamentName(x).split(' / ')[0])+'</strong><small>'+(x.group==='登録済みの希望色'?'以前の指定 · ':'')+esc(x.name.split(' / ').slice(1).join(' / '))+'</small>'+(x.remaining===undefined?'':'<small>'+ (x.remaining>0?'残り '+esc(x.remaining.toLocaleString(undefined,{maximumFractionDigits:3}))+' g':'在庫切れ')+'</small>')+'<code>'+esc(x.color)+'</code></span><b aria-hidden="true">'+(active?'✓':'')+'</b></button>'}).join('')||'<p class="color-choice-empty">'+(colors.length?'一致する色がありません。検索条件を変えてください。':'ライブラリにフィラメントを登録すると、ここに色が表示されます。「希望なし」でも登録できます。')+'</p>';$$('[data-booking-color]').forEach(button=>button.onclick=()=>{
 const value=button.dataset.bookingColor;
 toggleBookingColor(JSON.parse(value));
 $$('[data-booking-color]').find(option=>option.dataset.bookingColor===value)?.focus({preventScroll:true});
});$('#bookingNoPreference').setAttribute('aria-pressed',String(preference==='none'));$('#bookingNoPreference').classList.toggle('is-active',preference==='none');$('#bookingRandom').setAttribute('aria-pressed',String(preference==='random'));$('#bookingRandom').classList.toggle('is-active',preference==='random');$$('[data-family-color]').forEach(button=>{
 const active=preference==='specified'&&bookingSelectedColors(chosen).some(c=>c.name===button.textContent&&c.color===button.dataset.familyColor);
 button.setAttribute('aria-pressed',String(active));
 button.classList.toggle('is-active',active);
});const canDraw=bookingColors(null).some(([,options])=>options.some(color=>color.remaining>0));
 $('#bookingRandom').disabled=!canDraw;
 $('#bookingDrawHint').hidden=canDraw;
 const drawLabel=preference==='random'?'もう一度抽選':'ランダム';
 $('#bookingDrawLabel').textContent=drawLabel;
 $('#bookingRandom').setAttribute('aria-label',drawLabel);
 renderSelectedBookingColors(chosen,preference);}
function renderSelectedBookingColors(chosen,preference){
 const summary=$('#bookingSelectedColor');
 if(chosen && preference!=='none'){
  const colors=sortedBookingColors(bookingSelectedColors(chosen));
  summary.innerHTML='<strong>'+(preference==='random'?'ランダムで選択':'選択中')+'</strong><small>色名を押して解除</small>'+colors.map((color,index)=>{
   const name=bookingFilamentName(color);
   return '<button type="button" class="selected-booking-color" data-remove-booking-color="'+index+'" aria-label="'+esc(name+'を外す')+'"><i class="'+swatchClass(color)+'" style="'+swatchStyle(color,color.color)+'" aria-hidden="true"></i><span>'+esc(name)+'</span></button>';
  }).join('');
  for(const button of $$('[data-remove-booking-color]')){
   button.onclick=()=>{
    const index=Number(button.dataset.removeBookingColor);
    if(preference==='random'){
     $('#bookingColor').value='';
     clearBookingColorError();
     renderBookingColors();
    }else toggleBookingColor(colors[index]);
    const remaining=$$('[data-remove-booking-color]');
    (remaining[Math.min(index,remaining.length-1)]||$('#bookingNoPreference')).focus({preventScroll:true});
   };
  }
  return;
 }
 summary.innerHTML=chosen?'<strong>選択中</strong>'+bookingColorSwatches({requestedFilaments:chosen.filaments,color:chosen.color,colorPreference:preference,colorTranslucent:chosen.translucent,desiredColor:chosen.name})+'<span>'+'希望なし（色を指定しません）'+'</span>':'未選択 · 色を指定しない場合は「希望なし」を選んでください。'}
$('#bookingNoPreference').onclick=()=>{setBookingColorChoice({name:'希望なし',color:'#D7DFDA'},'none');$('#bookingError').textContent=''};$('#bookingRandom').onclick=chooseRandomBookingColor;
$$('[data-family-color]').forEach(button=>button.onclick=()=>toggleBookingColor({name:button.textContent,color:button.dataset.familyColor}));
function updateBookingDeadline(){const f=$('#bookingForm').elements,unknown=$('#bookingDeadlineUnknown').checked;f.namedItem('deadline').disabled=unknown;f.namedItem('deadline').required=!unknown;updateBookingWeekday()}
function bookingFileValid(file){return file&&typeof file.name==='string'&&file.name.length<=240&&/\.(stl|obj|3mf|amf|step|stp|gcode)$/i.test(file.name)&&file.size>0&&file.size<=(window.spoolBookingFileUpload?104857600:5242880)}
function goToBookingColor(){
 const heading=$('#bookingPlanHeading');
 heading.focus({preventScroll:true});
 heading.scrollIntoView({block:'start'});
}
$('#bookingGoColor').onclick=goToBookingColor;
function updateBookingFileFeedback(){
  const count=bookingAttachments.length+bookingPendingFiles.length;
  const pending=bookingPendingFiles.length;
  const files=pending?bookingPendingFiles:bookingAttachments;
  const latest=files[files.length-1];
  $('#bookingImportPick').classList.toggle('has-files',count>0);
  $('#bookingPickTitle').textContent=latest?latest.name+(files.length>1?'　ほか'+(files.length-1)+'件':''):'ファイルを選択、またはここにドロップ';
  $('#bookingPickHint').textContent=pending?'選択済み · 「予約を保存」で添付します。さらに追加できます。':count?'保存済み · クリックまたはドロップで追加':'3MF・G-codeに記録された印刷時間や色を自動入力します';
  const references=$('#bookingForm').elements.namedItem('files').value.split(/\r?\n/).map(line=>line.trim()).filter(validBookingReference);
  const hasFile=count>0||references.some(validBookingFile);
  $('#bookingGoColor').hidden=!hasFile;
  const missing=typeof missingBookingDraftFiles==='function'?missingBookingDraftFiles().length:0;
  const parts=[];
  if(bookingAttachments.length)parts.push(bookingAttachments.length+'件保存済み');
  if(bookingPendingFiles.length)parts.push(bookingPendingFiles.length+'件保存待ち');
  if(missing)parts.push(missing+'件再追加待ち');
  if(references.length)parts.push('参照・メモ '+references.length+'件');
  if(count+missing>=3)parts.push('一覧内をスクロール');
  $('#bookingFileCount').textContent=parts.join(' / ');
  $('#bookingFileListHeading').hidden=!parts.length;
  $('#bookingFileFeedback').textContent='';
}
function withoutBookingAttachment(booking,id){const next={...booking,attachments:(booking.attachments||[]).filter(f=>f.id!==id)};if(booking.modelColors!==undefined)next.modelColors=booking.modelColors.filter(c=>c.kind!=='attachment'||c.id!==id);if(booking.filamentUsage!==undefined)next.filamentUsage=removePrintAttachments(booking.filamentUsage,[id],next);const plates=next.filamentUsage?.plates;if(plates?.length&&plates.every(p=>p.seconds!==null))next.printMinutes=Math.max(1,Math.ceil(plates.reduce((n,p)=>n+p.seconds,0)/60));return next}
window.spoolWithoutBookingAttachment=withoutBookingAttachment;
function canDeleteBookingContent(file=false){return !window.spoolCan||window.spoolCan('bookings_create')||window.spoolCan(file?'files_delete':'bookings_delete')}
async function deleteBookingContent(fileId=null){
 if(bookingSaving||!bookingEditId||!canDeleteBookingContent(!!fileId))return;
 const current=reservations.find(b=>b.id===bookingEditId),file=current?.attachments?.find(f=>f.id===fileId);if(!current||fileId&&!file)return;
 const label=file?'「'+file.name+'」の添付情報':'「'+current.title+'」の予約';
 if(!confirm(label+'を削除しますか？'))return;
 if(!confirm('【最終確認】'+label+'を削除します。\nこの予約を表示する共有元・すべての同期先にも反映され、予約の保存／キャンセルに関係なく確定します。\n'+(file?'オンライン保管・PCのファイル本体は削除しません。':'予約と添付情報を削除します。記録済みの在庫使用量は戻りません。元のファイルや過去のバックアップは残ります。')+'\n実行しますか？'))return;
 if(typeof resetBookingImport==='function')resetBookingImport();$('#bookingError').textContent='';bookingSaving=true;window.spoolBookingProgress?.('prepare');$('#bookingSavingTitle').textContent=file?'添付情報を削除中':'予約を削除中';$('#bookingSavingCopy').textContent='削除が反映されるまでお待ちください。';$('#bookingSavingDialog').showModal();
 try{
  let result;
  if(window.spoolDeleteBookingContent)result=await window.spoolDeleteBookingContent(current.id,fileId);
  else{const next=file?withoutBookingAttachment(current,fileId):null;if(!saveBookings(reservations.filter(b=>next||b.id!==current.id).map(b=>b.id===current.id?next:b)))throw Error('削除を保存できませんでした。権限と保存容量を確認してください。');}
  if(file){const latest=reservations.find(b=>b.id===current.id);if(!latest)throw Error('予約が見つかりません。開き直してください。');bookingAttachments=structuredClone(latest.attachments||[]);bookingModelColors=bookingModelColors.filter(c=>c.kind!=='attachment'||c.id!==fileId);refreshBookingUsageAfterRemoval([fileId]);renderBookingPendingFiles();if(typeof inspectBookingFiles==='function')void inspectBookingFiles(bookingAttachments.some(f=>/\.gcode\.3mf$/i.test(f.name)),true);window.spoolBookingAttachmentDeleted?.(latest);toast(result?.refreshFailed?'削除しました。表示を再読み込みしてください。':'予約から添付情報を削除しました。');}
  else{window.spoolBookingSaveCompleted?.(current.id);closeBookingEditor();toast(result?.refreshFailed?'削除しました。表示を再読み込みしてください。':'予約を削除しました。');}
 }catch(error){$('#bookingError').textContent=error.code==='40001'?'予約が更新されています。閉じて再読み込みしてから削除してください。':error.code==='42501'?'この予約を削除する権限がありません。':error.message||'削除できませんでした。';}
 finally{bookingSaving=false;$('#bookingSavingDialog').close();$('#bookingSavingTitle').textContent='予約保存中';if($('#bookingDialog').open)$('#closeBooking').focus();}
}
function selectableBookingFiles(){return [...(canDeleteBookingContent(true)?bookingAttachments.map(f=>({key:'s:'+f.id,id:f.id,name:f.name,saved:true})):[]),...bookingPendingFiles.map(f=>({key:'p:'+bookingPendingId(f),id:bookingPendingId(f),name:f.name,saved:false}))]}
function updateBookingFileSelection(){const files=selectableBookingFiles(),keys=new Set(files.map(f=>f.key));for(const key of bookingFileSelection)if(!keys.has(key))bookingFileSelection.delete(key);$('#bookingFileBatchTools').hidden=!bookingFileSelection.size;$('#bookingFileSelectedCount').textContent=bookingFileSelection.size+'件選択';$('#bookingFilesSelectAll').hidden=files.length<2;$('#bookingFilesSelectAll').disabled=bookingSaving||bookingFileSelection.size===files.length;const includesSaved=files.some(f=>f.saved&&bookingFileSelection.has(f.key));$('#bookingFilesDelete').textContent=includesSaved?'選択したファイルを予約から削除':'選択したファイルの追加を取り消す';$('#bookingFilesClear').disabled=$('#bookingFilesDelete').disabled=bookingSaving;for(const input of $$('[data-booking-file-select]')){input.checked=bookingFileSelection.has(input.dataset.bookingFileSelect);input.disabled=bookingSaving||!keys.has(input.dataset.bookingFileSelect)}}
window.spoolRefreshBookingFileSelection=updateBookingFileSelection;
function bookingFileSelectMarkup(key,name,allowed){return allowed&&selectableBookingFiles().length>=2?'<label class="booking-file-select"><input type="checkbox" data-booking-file-select="'+esc(key)+'" aria-label="'+esc(name)+'を選択"><span class="sr-only">'+esc(name)+'を選択</span></label>':'<span class="file-item-mark">▧</span>'}
async function deleteSelectedBookingFiles(){
 if(bookingSaving)return;const selected=selectableBookingFiles().filter(f=>bookingFileSelection.has(f.key));if(!selected.length)return;
 const saved=selected.filter(f=>f.saved),pending=selected.filter(f=>!f.saved),id=bookingEditId,scope=typeof bookingExperienceKey==='function'?bookingExperienceKey():'';const sameContext=()=>bookingEditId===id&&(typeof bookingExperienceKey!=='function'||bookingExperienceKey()===scope);if(saved.length&&(!id||!canDeleteBookingContent(true)))return;
 const names=selected.map(f=>'・'+f.name).join('\n');if(!confirm('選択した'+selected.length+'件のファイルを予約から削除しますか？\n'+names))return;
 if(!confirm('【最終確認】'+selected.length+'件を削除します。\n'+(saved.length?'保存済みの添付情報は共有元・すべての同期先にも反映され、保存／キャンセルに関係なく確定します。\n':'')+'元のファイル本体は削除しません。\n実行しますか？'))return;
 let completed=0,refreshFailed=false;const removed=new Set();bookingSaving=true;window.spoolBookingProgress?.('prepare');$('#bookingError').textContent='';if(typeof resetBookingImport==='function')resetBookingImport();$('#bookingSavingTitle').textContent='選択したファイルを削除中';$('#bookingSavingCopy').textContent='削除が反映されるまでお待ちください。';$('#bookingSavingDialog').showModal();updateBookingFileSelection();
 try{
  if(saved.length){if(window.spoolDeleteBookingContent){for(const file of saved){if(!canDeleteBookingContent(true))throw Error('ファイルを削除する権限がありません。');$('#bookingSavingCopy').textContent=(completed+1)+' / '+saved.length+'件を処理中';const result=await window.spoolDeleteBookingContent(id,file.id);completed++;removed.add(file.key);if(result?.refreshFailed){refreshFailed=true;throw Error('削除は反映されましたが、表示を更新できませんでした。再読み込みしてから残りを確認してください。');}}}
   else{const current=reservations.find(b=>b.id===id);if(!current||saved.some(f=>!current.attachments?.some(a=>a.id===f.id)))throw Error('予約のファイルが更新されています。開き直してください。');const next=saved.reduce((b,f)=>withoutBookingAttachment(b,f.id),current);if(!saveBookings(reservations.map(b=>b.id===id?next:b)))throw Error('削除を保存できませんでした。');for(const f of saved)removed.add(f.key);completed=saved.length;}}
  const pendingIds=new Set(pending.map(f=>f.id));bookingPendingFiles=bookingPendingFiles.filter(f=>!pendingIds.has(bookingPendingId(f)));for(const f of pending)removed.add(f.key);completed+=pending.length;
  toast(completed+'件のファイルを予約から削除しました。');
 }catch(error){if(!sameContext())return;const message=error.code==='40001'?'予約が更新されています。再読み込みしてから残りを確認してください。':error.code==='42501'?'ファイルを削除する権限がありません。':error.message||'削除できませんでした。';$('#bookingError').textContent=(completed?completed+'件は削除済みです。':'')+message;}
 finally{
  bookingSaving=false;if(!sameContext()){if(!$('#bookingDialog').open){$('#bookingSavingDialog').close();$('#bookingSavingTitle').textContent='予約保存中';$('#bookingSavingCopy').textContent='保存が完了するまでお待ちください。';}return;}
  if(id){const latest=reservations.find(b=>b.id===id);if(latest)bookingAttachments=structuredClone(latest.attachments||[]);}
  const removedIds=new Set(selected.filter(f=>removed.has(f.key)).map(f=>f.id));bookingModelColors=bookingModelColors.filter(c=>c.kind!=='attachment'||!removedIds.has(c.id));refreshBookingUsageAfterRemoval([...removedIds]);for(const key of removed)bookingFileSelection.delete(key);
  bookingSaving=false;renderBookingPendingFiles();if(id){const latest=reservations.find(b=>b.id===id);if(latest)window.spoolBookingAttachmentDeleted?.(latest);}if(!refreshFailed&&typeof inspectBookingFiles==='function')void inspectBookingFiles(bookingAttachments.some(f=>/\.gcode\.3mf$/i.test(f.name)),true);$('#bookingSavingDialog').close();$('#bookingSavingTitle').textContent='予約保存中';$('#bookingSavingCopy').textContent='保存が完了するまでお待ちください。';if($('#bookingDialog').open)$('#closeBooking').focus();
 }
}
$('#bookingFilesSelectAll').onclick=()=>{for(const f of selectableBookingFiles())bookingFileSelection.add(f.key);renderBookingPendingFiles()};$('#bookingFilesClear').onclick=()=>{bookingFileSelection.clear();renderBookingPendingFiles()};$('#bookingFilesDelete').onclick=deleteSelectedBookingFiles;
function renderBookingPendingFiles(){renderBookingModelColors();updateBookingFileFeedback();$('#bookingFileLimit').textContent='STLは11件まで。3MF・G-codeは件数制限なし。OBJ・AMF・STEP・STPは合計10件まで。'+(window.spoolBookingFileUpload?'1件100MBまで。保存後はオンライン添付になります。':'1件5MB・合計8MBまで。JSONにもファイル本体を同梱します。');$('#bookingPendingFiles').innerHTML=bookingAttachments.map(x=>'<li class="booking-attachment-card">'+bookingFileSelectMarkup('s:'+x.id,x.name,canDeleteBookingContent(true))+'<span class="booking-attachment-name"><strong>'+esc(x.name)+'</strong><small>'+modelFileSize(x.size)+' · '+(x.kind==='online'?'オンライン添付・保存済み':'バックアップに同梱・保存済み')+'</small></span>'+quantityInput('attachment',x.id,x.name)+'<div class="booking-attachment-actions">'+modelAttachmentActions(x)+(canDeleteBookingContent(true)?'<button type="button" data-remove-saved-booking-file="'+esc(x.id)+'" class="danger" aria-label="'+esc(x.name)+'を予約から削除">予約から削除</button>':'')+'</div></li>').join('')+bookingPendingFiles.map((file,i)=>'<li class="booking-attachment-card">'+bookingFileSelectMarkup('p:'+bookingPendingId(file),file.name,true)+'<span class="booking-attachment-name"><strong>'+esc(file.name)+'</strong><small>'+modelFileSize(file.size)+' · 保存待ち</small></span>'+quantityInput('attachment',bookingPendingId(file),file.name)+'<button type="button" data-remove-booking-file="'+i+'" aria-label="'+esc(file.name)+'の追加を取り消す">×</button></li>').join('');$$('[data-booking-file-select]').forEach(input=>input.onchange=()=>{input.checked?bookingFileSelection.add(input.dataset.bookingFileSelect):bookingFileSelection.delete(input.dataset.bookingFileSelect);updateBookingFileSelection()});updateBookingFileSelection();$$('[data-remove-saved-booking-file]').forEach(button=>button.onclick=()=>deleteBookingContent(button.dataset.removeSavedBookingFile));$$('[data-remove-booking-file]').forEach(button=>button.onclick=()=>{const removed=bookingPendingFiles.splice(Number(button.dataset.removeBookingFile),1);refreshBookingUsageAfterRemoval(removed.map(bookingPendingId));renderBookingPendingFiles()});bindModelFileActions();window.spoolBookingPendingRendered?.();const list=$('#bookingPendingFiles'),count=list.children?.length??(bookingPendingFiles.length+bookingAttachments.length);list.setAttribute('data-file-scroll',String(count>=3));list.setAttribute('tabindex',count>=3?'0':'-1')}
function showBookingFileIssue(message){$('#bookingFileFeedback').textContent=message;}
function stageBookingFiles(files){if(window.spoolCan&&(!window.spoolCan('files_upload')||!window.spoolCan('bookings_edit'))){$('#bookingError').textContent='ファイル追加と予約編集の権限が必要です。';return;}const incoming=Array.from(files||[]);if(bookingSaving)return;for(const file of incoming){let issue='';if(!/\.(stl|obj|3mf|amf|step|stp|gcode)$/i.test(file.name))issue='対応していない形式です。STL・3MF・OBJ・AMF・STEP・STP・GCODEから選択してください。';else if(file.name.length>240)issue='ファイル名が長すぎます。240文字以内にしてください。';else if(!file.size)issue='ファイルが空です。内容を確認してください。';else if(file.size>(window.spoolBookingFileUpload?104857600:5242880))issue='容量が上限を超えています。'+(window.spoolBookingFileUpload?'1件100MB':'1件5MB')+'までです。';if(issue){showBookingFileIssue((incoming.length>1?'今回選んだファイルは追加されていません。':'')+file.name+'：'+issue);return}}const previousCount=bookingPendingFiles.length,next=[...bookingPendingFiles];for(const file of incoming)if(!next.some(x=>x.name===file.name&&x.size===file.size&&x.lastModified===file.lastModified))next.push(file);const limitIssue=bookingAttachmentLimitIssue([...bookingAttachments,...next]);if(limitIssue){showBookingFileIssue(limitIssue);return}if(!window.spoolBookingFileUpload&&next.reduce((n,f)=>n+f.size,bookingAttachments.reduce((n,f)=>n+f.size,0))>8388608){showBookingFileIssue('オフライン添付は予約ごとに合計8MBまでです。大きなファイルは保存先・URLを指定してください。');return}bookingPendingFiles=next;renderBookingPendingFiles();if(next.length===previousCount)$('#bookingFileFeedback').textContent='同じファイルは追加済みです。';if(typeof inspectBookingFiles==='function')inspectBookingFiles(incoming)}
async function embedBookingFiles(files){let completed=0;window.spoolBookingProgress?.('prepareFiles',{total:files.length,completed});return Promise.all(files.map(async file=>{const result={id:bookingPendingId(file),name:file.name,size:file.size,kind:'embedded',data:await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('ファイルを読み取れませんでした。'));reader.readAsDataURL(new Blob([file],{type:'application/octet-stream'}))})};window.spoolBookingProgress?.('prepareFiles',{total:files.length,completed:++completed,name:file.name});return result}))}

function closeBookingEditor(){window.spoolBookingWillClose?.();$('#bookingDialog').close()}
function openBooking(id){if(window.spoolCan&&!(id?(window.spoolCan('bookings_edit')||window.spoolCan('bookings_delete')||window.spoolCan('bookings_create')||window.spoolCan('files_delete')):window.spoolCan('bookings_create'))){toast('予約を編集する権限がありません。');return;}window.spoolResetBookingReadonly?.();bookingEditId=id||null;bookingFileQuantities=structuredClone(reservations.find(x=>x.id===id)?.filamentUsage?.fileQuantities||[]);bookingModelColors=structuredClone(reservations.find(x=>x.id===id)?.modelColors||[]);bookingPendingFiles=[];bookingFileSelection.clear();bookingSaving=false;const form=$('#bookingForm');form.reset();$('#bookingError').textContent='';$('#bookingFileFeedback').textContent='';$('#bookingColorSearch').value='';$('#bookingColorSearchDetails').open=false;const current=reservations.find(x=>x.id===id),date=current?.registeredDate||todayJST();bookingAttachments=structuredClone(current?.attachments||[]);form.elements.namedItem('registeredDate').value=date;bookingAutoDeadline=current?null:bookingDefaultDeadline(date);form.elements.namedItem('deadline').value=current?current.deadline:bookingAutoDeadline;form.elements.namedItem('deadline').min=date;$('#bookingDeadlineUnknown').checked=!!current&&!current.deadline;updateBookingDeadline();form.elements.namedItem('title').value=current?.title||'';form.elements.namedItem('creator').value=current?.creator||'';form.elements.namedItem('bookingMemo').value=current?.filamentUsage?.memo||'';form.elements.namedItem('tags').value=(current?bookingTags(current):[]).join(', ');form.elements.namedItem('files').value=(current?.files||[]).join('\n');form.elements.namedItem('weekday').value=bookingWeekday(current||{registeredDate:date,deadline:bookingAutoDeadline});form.elements.namedItem('className').value=current?.className||'';form.elements.namedItem('quality').value=current?.quality||'standard';form.elements.namedItem('printStatus').innerHTML=(current?['印刷予定','印刷途中','未定','印刷済み']:['印刷予定','印刷途中','未定']).map(value=>'<option>'+value+'</option>').join('');form.elements.namedItem('printStatus').value=current?.printStatus||'印刷予定';form.elements.namedItem('printDuration').value=current?.printMinutes?Math.floor(current.printMinutes/60)+':'+String(current.printMinutes%60).padStart(2,'0'):'';bookingDurationSource=current?.filamentUsage?.timeSource|| (current?.printMinutes?'saved':'');updateBookingTimeSource();$('#bookingColor').value=current?JSON.stringify({name:current.desiredColor,color:current.color,preference:current.colorPreference||'specified',translucent:!!current.colorTranslucent,filaments:current.requestedFilaments||[]}):'';renderBookingColors(current);renderBookingPendingFiles();$('#bookingDurationHint').textContent='例：1:30（1時間30分）。「90分」でも入力できます。';$('#deleteBooking').hidden=!current;$('#bookingDialogTitle').textContent=current?'印刷予約を編集':'印刷予約を登録';$('#saveBookingButton').disabled=false;$('#bookingDialog').showModal();
  if(!id){
    $('#bookingTitle').focus({preventScroll:true});
    $('.booking-form-scroll').scrollTop=0;
  }
}
function saveBookings(next){if(window.spoolAuthorizeChange&&!window.spoolAuthorizeChange('reservations',next))return false;if(!validBookings(next)){$('#bookingError').textContent='登録日・作品名・希望色・印刷時間を確認してください。';return false}try{storage.setItem(BOOKING_KEY,JSON.stringify(next));reservations=next;renderBookings();if(typeof queueOfflineSave==='function')queueOfflineSave();return true}catch{toast('予約を端末に保存できません。保存容量を確認してください。');return false}}
$('#bookingForm').onsubmit=async event=>{event.preventDefault();if(bookingSaving)return;if(window.spoolBookingBeforeSave&&!window.spoolBookingBeforeSave())return;const data=Object.fromEntries(new FormData(event.target));let tags;try{tags=parseTags(data.tags)}catch(error){$('#bookingError').textContent=error.message;return;}const files=String(data.files||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(files.length>10||!files.every(validBookingReference)){$('#bookingError').textContent='保存先・URL・メモは1行2048文字以内、10件まで入力してください。';$('#bookingReferenceOpen').click();return}let color;try{color=JSON.parse(data.desiredColor);if(!/^#[0-9a-f]{6}$/i.test(color.color)||!String(color.name).trim())throw Error()}catch{$('#bookingError').textContent=missingBookingColorMessage;goToBookingColor();$('#bookingNoPreference').focus({preventScroll:true});return}const printMinutes=parsePrintDuration(data.printDuration)||0;if(data.printDuration.trim()&&!printMinutes){$('#bookingError').textContent='印刷時間は「1:30」や「90分」の形式で、1分以上1000時間以内で入力してください。';$('#bookingExtraDetails').open=true;event.target.elements.namedItem('printDuration').focus();return}const savedUsage=usageWithFileQuantities(bookingAttachments);let booking={...reservations.find(x=>x.id===bookingEditId),files,...(savedUsage!==null||reservations.find(x=>x.id===bookingEditId)?.filamentUsage!==undefined?{filamentUsage:savedUsage}:{}),attachments:bookingAttachments,modelColors:bookingModelColorsSnapshot(),...(!bookingEditId&&window.spoolCurrentUserId?.()?{createdBy:window.spoolCurrentUserId()}:{}),id:bookingEditId||window.spoolBookingDraftId?.()||crypto.randomUUID(),registeredDate:data.registeredDate,registeredTime:bookingEditId?reservations.find(x=>x.id===bookingEditId)?.registeredTime:new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit'}).format(new Date()),tags,title:data.title.trim(),creator:data.creator===undefined?(reservations.find(x=>x.id===bookingEditId)?.creator||''):String(data.creator).trim(),weekday:bookingWeekday({deadline:$('#bookingDeadlineUnknown').checked?'':data.deadline,weekday:data.weekday,registeredDate:data.registeredDate}),className:data.className||'',quality:data.quality||'standard',requestedFilaments:color.filaments||[],printStatus:data.printStatus,desiredColor:color.name,color:color.color,colorPreference:color.preference||'specified',colorTranslucent:!!color.translucent,printMinutes,deadline:$('#bookingDeadlineUnknown').checked?'':data.deadline};if(!validBookings([booking])){$('#bookingError').textContent='登録日と期限、入力内容を確認してください。';return}
if(!bookingAttachments.length && !bookingPendingFiles.length && !files.some(validBookingFile)){
  $('#bookingError').textContent='';
  if(!confirm('「'+booking.title+'」をファイルなしで保存しますか？ ファイルは予約の編集から後で追加できます。'))return;
}
window.spoolBookingDraftPreparing?.(booking.id);bookingSaving=true;window.spoolBookingProgress?.('prepare');$('#bookingSavingDialog').showModal();$('#saveBookingButton').disabled=true;$('#saveBookingButton').textContent=bookingPendingFiles.length?'ファイルを保存中…':'保存中…';try{if(bookingPendingFiles.length&&!window.spoolBookingFileUpload){booking={...booking,attachments:[...bookingAttachments,...await embedBookingFiles(bookingPendingFiles)]};booking.modelColors=bookingModelColorsSnapshot(booking.attachments);const usage=usageWithFileQuantities(booking.attachments);if(usage)booking.filamentUsage=usage;}if(booking._sharedBookingSource){await window.spoolSaveSharedBooking(booking.id,booking);if(bookingPendingFiles.length){try{const uploaded=await window.spoolBookingFileUpload(booking.id,bookingPendingFiles,bookingPendingFiles.map(bookingPendingId));window.spoolBookingFilesCommitted?.(bookingPendingFiles,uploaded);bookingAttachments=[...bookingAttachments,...uploaded];bookingPendingFiles=[];}catch(error){window.spoolBookingFilesCommitted?.(bookingPendingFiles,error.uploadedAttachments||[]);bookingAttachments=[...bookingAttachments,...(error.uploadedAttachments||[])];bookingPendingFiles=error.remainingFiles||bookingPendingFiles;renderBookingPendingFiles();throw error;}await window.spoolSaveSharedBooking(booking.id,{attachments:bookingAttachments,modelColors:bookingModelColorsSnapshot(),...(bookingUsageMetadata?.plates||bookingFileQuantities.length?{filamentUsage:usageWithFileQuantities(bookingAttachments)}:{})});}window.spoolBookingSaveCompleted?.(booking.id);closeBookingEditor();toast('共有元と共有先の予約を保存しました');return;}const next=bookingEditId?reservations.map(x=>x.id===bookingEditId?booking:x):[...reservations,booking];if(!saveBookings(next))return;bookingEditId=booking.id;if(bookingPendingFiles.length&&window.spoolBookingFileUpload){const uploaded=await window.spoolBookingFileUpload(booking.id,bookingPendingFiles,bookingPendingFiles.map(bookingPendingId));window.spoolBookingFilesCommitted?.(bookingPendingFiles,uploaded);bookingAttachments=[...bookingAttachments,...uploaded];if(!saveBookings(reservations.map(x=>x.id===booking.id?{...x,attachments:bookingAttachments,modelColors:bookingModelColorsSnapshot(),...(bookingUsageMetadata?.plates||bookingFileQuantities.length?{filamentUsage:usageWithFileQuantities(bookingAttachments)}:{})}:x)))throw Error('添付情報を保存できませんでした。');}bookingPendingFiles=[];await window.spoolFlushBookingSave?.();window.spoolBookingSaveCompleted?.(booking.id);closeBookingEditor();toast('印刷予約を保存しました')}catch(error){if(!booking._sharedBookingSource&&error.uploadedAttachments?.length){window.spoolBookingFilesCommitted?.(bookingPendingFiles,error.uploadedAttachments);bookingAttachments=[...bookingAttachments,...error.uploadedAttachments];saveBookings(reservations.map(x=>x.id===booking.id?{...x,attachments:bookingAttachments,modelColors:bookingModelColorsSnapshot(),...(bookingUsageMetadata?.plates||bookingFileQuantities.length?{filamentUsage:usageWithFileQuantities(bookingAttachments)}:{})}:x));bookingPendingFiles=error.remainingFiles||[];renderBookingPendingFiles()}$('#bookingError').textContent='入力内容は画面に保持されています。'+(error.message||'ファイルを保存できませんでした。再度お試しください。')}finally{bookingSaving=false;$('#bookingSavingDialog').close();$('#saveBookingButton').disabled=false;$('#saveBookingButton').textContent='予約を保存'}};
$('#bookingForm').elements.namedItem('registeredDate').onchange=()=>{const f=$('#bookingForm').elements,date=f.namedItem('registeredDate').value;const deadline=f.namedItem('deadline');if(bookingAutoDeadline!==null&&deadline.value===bookingAutoDeadline){bookingAutoDeadline=bookingDefaultDeadline(date);deadline.value=bookingAutoDeadline;}deadline.min=date;const day=registeredWeekday(date);if(day&&$('#bookingDeadlineUnknown').checked)f.namedItem('weekday').value=day;updateBookingWeekday()};
$('#bookingForm').elements.namedItem('printDuration').oninput=()=>{const minutes=parsePrintDuration($('#bookingForm').elements.namedItem('printDuration').value);$('#bookingDurationHint').textContent=minutes?durationLabel(minutes):'例：1:30（1時間30分）。「90分」でも入力できます。'};
$('#bookingSavingDialog').addEventListener('cancel',event=>event.preventDefault());
$('#bookingForm').elements.namedItem('files').addEventListener('input',renderBookingModelColors);
$('#bookingForm').elements.namedItem('deadline').addEventListener('input',()=>{bookingAutoDeadline=null;updateBookingWeekday()});
$('#bookingDeadlineUnknown').onchange=updateBookingDeadline;$('#bookingColorSearch').oninput=()=>renderBookingColors();
$('#bookingColorSearchClear').onclick=()=>{
 const input=$('#bookingColorSearch');
 input.value='';
 renderBookingColors();
 if($('#bookingColorSearchDetails').open)input.focus();
 else $('#bookingColorSearchDetails>summary').focus();
};
$('#bookingFileInput').onchange=()=>{try{stageBookingFiles($('#bookingFileInput').files)}finally{$('#bookingFileInput').value=''}};
$('#deleteBooking').onclick=()=>deleteBookingContent();
$('#addBooking').onclick=$('#emptyAddBooking').onclick=()=>openBooking();$('#closeBooking').onclick=$('#cancelBooking').onclick=()=>{if(bookingSaving){$('#bookingError').textContent='ファイルの保存が終わるまでお待ちください。';return}closeBookingEditor()};$('#bookingDialog').addEventListener('cancel',event=>{if(bookingSaving)event.preventDefault()});$('#bookingSearch').oninput=renderBookings;$('#bookingTagFilter').onchange=$('#bookingClass').onchange=$('#bookingSort').onchange=$('#bookingStatusFilter').onchange=renderBookings;
$('#bookingStatusFilter').value=defaultBookingStatusFilter;showBookingView(false);renderBookings();
