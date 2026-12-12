// Shared tools: native records only; persistence and permissions stay with existing bridges.
(()=>{
 const $=s=>document.querySelector(s);
 const scope=()=>JSON.stringify([typeof window.spoolBookingContext==='function'?window.spoolBookingContext():typeof fileMeta==='object'?fileMeta.fileName:'offline',window.spoolWorkspaceEpoch?.(),typeof fileLinkEpoch==='number'?fileLinkEpoch:0]);
 // Revision is checked separately by prepare/flush; scope must survive our own acknowledged save.
 const context=()=>{const c=window.spoolBookingContext?.();return window.spoolBookingContext?JSON.stringify([c?.account,c?.library,window.spoolWorkspaceEpoch?.()]):scope()};
 const allowed=x=>!x._sharedSource&&(!window.spoolCan||window.spoolCan(filamentPermission(x,'edit')));
 let batch=[],batchScope='',plan=null,busy=false,applied=false,stale=false;
 window.spoolBulkEditRefresh=()=>{const denied=items.filter(x=>selected.has(x.id)).some(x=>!allowed(x));$('#bulkEdit').disabled=!selected.size||denied;$('#bulkEditHint').hidden=!denied;$('#bulkEditHint').textContent=denied?'一括編集：共有元の在庫、または編集権限のない項目が含まれています。共有元で編集してください。':'';};
 const close=id=>{if(id==='bulkEditDialog'&&busy)return;$('#'+id).close()};
 document.querySelectorAll('[data-tools-close]').forEach(b=>b.onclick=()=>close(b.dataset.toolsClose));
 $('#bulkEditDialog').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 $('#bulkEdit').onclick=()=>{if(!selected.size)return;batch=structuredClone(items.filter(x=>selected.has(x.id)));batchScope=context();if(!batch.length||batch.some(x=>!allowed(x))){toast('共有元の在庫、または編集権限のない項目が含まれています。共有元で編集してください。');return;}
 $('#bulkEditForm').reset();for(const b of $('#bulkEditForm').querySelectorAll('button,input,select,textarea'))b.disabled=false;plan=null;applied=false;stale=false;$('#bulkEditSave').disabled=true;$('#bulkEditError').textContent='';$('#bulkEditPreview').innerHTML='';$('#bulkEditScope').textContent=batch.length+' 件を編集 · '+(window.spoolBookingContext?.()?.name||'現在のライブラリ');$('#bulkEditDialog').showModal();};
 function invalidate(){if(applied)return;plan=null;$('#bulkEditSave').disabled=true;$('#bulkEditPreview').innerHTML='';}
 for(const id of ['bulkLocationEnabled','bulkLocation','bulkTagsEnabled','bulkTagsMode','bulkTags','bulkNoteEnabled','bulkNoteMode','bulkNote'])$('#'+id).addEventListener('input',invalidate);
 function makePlan(){if(!['bulkLocationEnabled','bulkTagsEnabled','bulkNoteEnabled'].some(id=>$('#'+id).checked))throw Error('変更する項目を選んでください。');return batch.map(x=>{const n={...x};if($('#bulkLocationEnabled').checked)n.location=$('#bulkLocation').value.trim();if($('#bulkTagsEnabled').checked){const tags=parseTags($('#bulkTags').value),mode=$('#bulkTagsMode').value;n.tags=mode==='replace'?tags:mode==='remove'?(x.tags||[]).filter(t=>!tags.includes(t)):[...new Set([...(x.tags||[]),...tags])];if(!validTags(n.tags))throw Error('変更後のタグは各フィラメント20個以内にしてください。');}if($('#bulkNoteEnabled').checked){const note=$('#bulkNote').value.trim();n.note=$('#bulkNoteMode').value==='append'?[x.note,note].filter(Boolean).join('\n'):note;if(n.note.length>2000)throw Error('変更後のメモは2,000文字以内にしてください。');}return n;});}
 $('#bulkEditCheck').onclick=()=>{try{plan=makePlan();if(JSON.stringify(plan)===JSON.stringify(batch))throw Error('変更がありません。');$('#bulkEditPreview').innerHTML=plan.map((n,i)=>'<article><strong>'+esc(n.name+' / '+n.colorName)+'</strong>'+['location','tags','note'].filter(k=>JSON.stringify(n[k])!==JSON.stringify(batch[i][k])).map(k=>'<p>'+({location:'保管場所',tags:'タグ',note:'メモ'})[k]+'：<del>'+esc(String(batch[i][k]||'空欄'))+'</del> → <ins>'+esc(String(n[k]||'空欄'))+'</ins></p>').join('')+'</article>').join('');$('#bulkEditSave').disabled=false;$('#bulkEditError').textContent='内容を確認して保存してください。';}catch(e){plan=null;$('#bulkEditSave').disabled=true;$('#bulkEditError').textContent=e.message;}};
 function batchCurrent(retry=false){const current=new Map(items.map(x=>[x.id,x]));return batch.every((before,index)=>{const item=current.get(before.id);if(!item||!allowed(item))return false;if(!retry)return JSON.stringify(item)===JSON.stringify(before);const after=plan[index];return Object.keys(after).filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key])).every(key=>JSON.stringify(item[key])===JSON.stringify(after[key]));});}
 $('#bulkEditForm').onsubmit=async e=>{e.preventDefault();if(busy||!plan)return;busy=true;for(const b of $('#bulkEditForm').querySelectorAll('button,input,select,textarea'))b.disabled=true;
 try{if(context()!==batchScope)throw Object.assign(Error('表示先が変わりました。開き直してください。'),{code:'BATCH_STALE'});if(!batchCurrent(applied))throw Object.assign(Error('対象のデータ・権限が変わりました。開き直してください。'),{code:'BATCH_STALE'});if(!applied){if(window.spoolConfirmFilamentBatchChange&&!window.spoolConfirmFilamentBatchChange(batch.filter((x,i)=>JSON.stringify(x)!==JSON.stringify(plan[i]))))return;await window.spoolPreparePrintConsumption?.();if(context()!==batchScope||!batchCurrent())throw Object.assign(Error('対象のデータ・権限が変わりました。開き直してください。'),{code:'BATCH_STALE'});const changes=new Map(plan.map(x=>[x.id,structuredClone(x)]));if(!save(items.map(x=>changes.get(x.id)||x)))throw Error('変更を保存できませんでした。');applied=true;}await window.spoolFlushBookingSave?.();$('#bulkEditDialog').close();toast(batch.length+' 件を編集しました。');}
 catch(error){stale=error.code==='BATCH_STALE';$('#bulkEditError').textContent=error.message+(applied&&!stale?' 変更は画面に保持されています。再試行すると保存のみを行います。':'');}
 finally{busy=false;for(const b of $('#bulkEditForm').querySelectorAll('button,input,select,textarea'))b.disabled=(applied||stale)&&b.id!=='bulkEditSave'&&!b.dataset.toolsClose;$('#bulkEditSave').disabled=stale||!plan;}};

 // Absolute remaining weight, using the same permissions and canonical shared-save path as usage.
 let remainingBusy=false;
 const canChangeRemaining=item=>!!item&&!isPlanned(item)&&(!window.spoolCan||window.spoolCan('inventory_edit')||window.spoolCan('inventory_use'))&&(!item._sharedSource||Number.isInteger(item._sharedSource.revision)&&(item._sharedSource.canUseOwned===true||item._sharedSource.canEditOwned===true&&window.spoolCan?.('inventory_edit')));
 window.spoolDetailRemainingBusy=()=>remainingBusy;
 window.spoolDetailRemainingMarkup=item=>isPlanned(item)?'':'<form id="filamentDetailRemainingForm" data-item-id="'+esc(item.id)+'" class="detail-remaining-form" '+(canChangeRemaining(item)?'':'hidden')+'><label for="filamentDetailRemaining">残量を変更（g）</label><div class="detail-remaining-quick"><button type="button" id="filamentDetailMinus10" data-remaining-decrement="10" aria-label="入力中の残量を10g減らす">−10g</button><button type="button" id="filamentDetailMinus100" data-remaining-decrement="100" aria-label="入力中の残量を100g減らす">−100g</button><small>調整後に「残量を保存」で反映</small></div><div><input id="filamentDetailRemaining" type="number" inputmode="decimal" min="0" max="'+item.capacity+'" step="any" required value="'+item.remaining+'"><button type="submit" id="filamentDetailRemainingSave">残量を保存</button></div><small>使用した量ではなく、現在の残量を入力してください。0〜'+item.capacity.toLocaleString()+' g</small><p id="filamentDetailRemainingMessage" role="status"></p></form>';
 window.spoolRefreshDetailRemaining=()=>{const form=$('#filamentDetailRemainingForm');if(!form)return;const allowed=canChangeRemaining(items.find(x=>x.id===form.dataset.itemId));form.hidden=!allowed;for(const el of form.querySelectorAll('input,button'))el.disabled=remainingBusy||!allowed||form.dataset.savedStale==='true'||el.tagName==='INPUT'&&form.dataset.applied==='true'||el.hasAttribute('data-remaining-decrement')&&(form.dataset.applied==='true'||!$('#filamentDetailRemaining').value.trim()||!Number.isFinite(Number($('#filamentDetailRemaining').value))||Number($('#filamentDetailRemaining').value)<=0);};
 window.spoolBindDetailRemaining=id=>{const form=$('#filamentDetailRemainingForm');if(!form)return;let baseline=structuredClone(items.find(x=>x.id===id)),applied=false;const initialContext=context();
 const input=$('#filamentDetailRemaining'),message=$('#filamentDetailRemainingMessage');
 const showPending=()=>{if(!remainingBusy&&!applied){const value=Number(input.value);message.textContent=input.value.trim()&&Number.isFinite(value)&&value>=0&&value<=baseline.capacity&&value!==baseline.remaining?'未保存の変更です。「残量を保存」で反映します。':'';}window.spoolRefreshDetailRemaining();};
 input.addEventListener('input',showPending);
 for(const button of form.querySelectorAll('[data-remaining-decrement]'))button.onclick=()=>{if(remainingBusy||applied)return;const item=items.find(x=>x.id===id),value=Number(input.value),amount=Number(button.dataset.remainingDecrement);if(context()!==initialContext||!canChangeRemaining(item)){message.textContent='権限・表示先が変わりました。詳細を開き直してください。';return;}if(!input.value.trim()||!Number.isFinite(value)||value<0||value>baseline.capacity){message.textContent='0〜'+baseline.capacity+' gの残量を入力してください。';return;}
 // Subtract from the draft decimal text without introducing floating-point tails.
 const [whole,fraction='']=String(value).split('.'),next=value<=amount?0:Number(String(Number(whole)-amount)+(fraction?'.'+fraction:''));input.value=String(next);showPending();};
 form.onsubmit=async event=>{event.preventDefault();if(remainingBusy)return;const input=$('#filamentDetailRemaining'),value=Number(input.value),message=$('#filamentDetailRemainingMessage');if(!input.value.trim()||!Number.isFinite(value)||value<0||value>baseline.capacity){message.textContent='0〜'+baseline.capacity+' gの残量を入力してください。';return;}
 const current=()=>items.find(x=>x.id===id),unchanged=()=>{const x=current();return context()===initialContext&&canChangeRemaining(x)&&x.capacity===baseline.capacity&&x.remaining===(applied?value:baseline.remaining)&&x._sharedSource?.revision===baseline._sharedSource?.revision;};
 if(!unchanged()){message.textContent='残量・権限・表示先が変わりました。詳細を開き直してください。';return;}if(!applied&&value===baseline.remaining){message.textContent='残量は変更されていません。';return;}if(!applied&&window.spoolConfirmFilamentChange&&!window.spoolConfirmFilamentChange(current()))return;
 remainingBusy=true;window.spoolRefreshDetailRemaining();for(const key of ['#closeFilamentDetails','#closeFilamentDetailsFooter','#filamentDetailsEdit'])$(key).disabled=true;message.textContent='残量を保存しています…';
 try{if(!applied){await window.spoolPreparePrintConsumption?.();if(!unchanged())throw Error('残量・権限・表示先が変わりました。詳細を開き直してください。');const x=current();if(x._sharedSource){const use=x._sharedSource.canUseOwned===true;if(!await window.spoolSaveSharedFilament?.(id,{remaining:value},use))throw Error('共有元の残量を保存できませんでした。権限と接続を確認してください。');if(context()!==initialContext)return;if(current()?.remaining!==value){form.dataset.savedStale='true';message.textContent='保存しました。最新の残量を表示できないため、詳細を閉じて再読み込みしてください。';return;}}else{if(!save(items.map(x=>x.id===id?{...x,remaining:value}:x)))throw Error('残量を変更できませんでした。');applied=true;form.dataset.applied='true';}}
 if(!baseline._sharedSource)await window.spoolFlushBookingSave?.();if(context()!==initialContext)return;
 const bodyScroll=$('#filamentDetailsBody').scrollTop,dialogScroll=$('#filamentDetails').scrollTop;remainingBusy=false;openFilamentDetails(id);$('#filamentDetailsBody').scrollTop=bodyScroll;$('#filamentDetails').scrollTop=dialogScroll;$('#filamentDetailRemainingMessage').textContent='残量を '+value.toLocaleString()+' g に変更しました。';$('#filamentDetailRemaining').focus({preventScroll:true});
 }catch(error){if(context()===initialContext){message.textContent=error.message+(applied?' 画面の変更は保持されています。再試行すると保存のみを行います。':'');if(applied)input.disabled=true;}}
 finally{remainingBusy=false;for(const key of ['#closeFilamentDetails','#closeFilamentDetailsFooter','#filamentDetailsEdit'])$(key).disabled=false;window.spoolRefreshDetailRemaining();if(applied&&form.isConnected&&$('#filamentDetailRemainingForm')===form)input.disabled=true;}
 };window.spoolRefreshDetailRemaining();};
 let filtered=[],weekMode=false,bookingDisplay='list',anchor=todayJST(),expandedContext='',expandedBookings=new Set();
 const setAnchor=date=>{anchor=date<'0001-01-08'?'0001-01-08':date>'9999-12-24'?'9999-12-24':date};
 const shift=(date,n)=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 const monday=date=>shift(date,-((new Date(date+'T00:00:00Z').getUTCDay()+6)%7));
 function card(x){const colors=bookingColorSummary(x.desiredColor,x.color,x.requestedFilaments);return '<button type="button" class="week-booking" data-week-booking="'+esc(x.id)+'"><strong>'+esc(x.title)+'</strong><span class="week-booking-meta"><span class="week-status">'+esc(bookingStatus(x))+'</span><span>'+esc(bookingTotalTimeMarkup(x))+'</span></span><span class="week-color week-color-icons" role="img" aria-label="'+esc('希望色：'+colors)+'" title="'+esc(colors)+'">'+bookingColorSwatches(x)+'</span>'+tagsMarkup(bookingTags(x))+'</button>'}
 function renderWeek(focus=''){const start=monday(anchor),days=Array.from({length:7},(_,i)=>shift(start,i)),today=todayJST(),week=filtered.filter(x=>days.includes(x.deadline)),undated=filtered.filter(x=>!x.deadline);
 const undatedOpen=$('#bookingWeek .week-undated')?.open;
 $('#bookingWeek').innerHTML='<div class="workspace-tools-bar week-toolbar"><button type="button" data-week-move="-7" aria-label="前の週">←</button><strong class="week-range">'+esc(start.replaceAll('-','/')+' 〜 '+days[6].slice(5).replace('-','/'))+'</strong><button type="button" data-week-move="7" aria-label="次の週">→</button><button type="button" id="weekToday">今週</button><label>日付<input type="date" id="weekDate" min="0001-01-08" max="9999-12-24" value="'+esc(anchor)+'"></label></div><div class="week-overview"><strong>この週 '+week.length+'件</strong><span>合計 '+esc(summedBookingTime(week))+'</span><small>期限で表示 · 絞り込み適用中の件数</small></div><div class="week-days">'+days.map(d=>{const weekday=registeredWeekday(d),bookings=filtered.filter(x=>x.deadline===d);return '<section class="week-day'+(d===today?' is-today':'')+(bookings.length?' has-bookings':' is-empty')+'"'+(d===today?' aria-current="date"':'')+'><div class="week-day-heading"><h3><time datetime="'+d+'"><span class="week-day-date">'+Number(d.slice(5,7))+'/'+Number(d.slice(8))+'</span><span class="week-day-name" data-weekday="'+weekday+'">'+weekday+'曜日</span></time></h3>'+(d===today?'<span class="week-today-label">今日</span>':'')+'<span class="week-day-count">'+bookings.length+'件</span></div><div class="week-day-bookings">'+(bookings.map(card).join('')||'<span class="week-empty-label">予約なし</span>')+'</div></section>'}).join('')+'</div><details class="week-undated"'+(undatedOpen?' open':'')+'><summary>期限未定 <span>'+undated.length+'件</span></summary><div class="week-undated-bookings">'+(undated.map(card).join('')||'<span class="week-empty-label">期限未定の予約はありません</span>')+'</div></details>';
 $('#bookingWeek').querySelectorAll('[data-week-move]').forEach(b=>b.onclick=()=>{setAnchor(shift(anchor,Number(b.dataset.weekMove)));renderWeek('[data-week-move="'+b.dataset.weekMove+'"]')});$('#weekToday').onclick=()=>{anchor=todayJST();renderWeek('#weekToday')};$('#weekDate').onchange=e=>{if(validBookingDate(e.target.value)){setAnchor(e.target.value);renderWeek('#weekDate')}};$('#bookingWeek').querySelectorAll('[data-week-booking]').forEach(b=>b.onclick=()=>openBookingReview(b.dataset.weekBooking));if(focus)$('#bookingWeek').querySelector(focus)?.focus();}
 const displayButtons={list:'#bookingListMode',cards:'#bookingCardMode',compact:'#bookingCompactMode',table:'#bookingTableMode',week:'#bookingWeekMode'};
 function mode(value,persist=true){
  bookingDisplay=Object.hasOwn(displayButtons,value)?value:'list';weekMode=bookingDisplay==='week';bookingDisplayPreference=bookingDisplay;
  $('#bookingView').setAttribute('data-booking-view',bookingDisplay);$('#bookingWeek').hidden=!weekMode;$('.booking-table-scroll').classList.toggle('tools-calendar-hidden',weekMode);$('#bookingCards').classList.toggle('tools-calendar-hidden',weekMode);
  for(const [key,selector]of Object.entries(displayButtons))$(selector).setAttribute('aria-pressed',String(key===bookingDisplay));
  const hint=$('#bookingDisplayHint');hint.hidden=bookingDisplay!=='table';hint.textContent='表は左右にスクロールして確認できます。';
  renderBookings();if(persist)saveDisplayPreferences();
 }
 for(const [key,selector]of Object.entries(displayButtons))$(selector).onclick=()=>mode(key);
 window.spoolSetBookingDisplay=mode;window.spoolBookingDisplay=()=>bookingDisplay;
 window.spoolBookingViewsRendered=()=>{
  const key=context();if(key!==expandedContext){expandedContext=key;expandedBookings.clear();}
  const live=new Set(reservations.map(booking=>booking.id));for(const id of expandedBookings)if(!live.has(id))expandedBookings.delete(id);
  for(const button of document.querySelectorAll('[data-booking-expand]')){const id=button.dataset.bookingExpand,card=button.closest('.booking-card'),apply=()=>{const open=expandedBookings.has(id);card.classList.toggle('is-expanded',open);button.setAttribute('aria-expanded',String(open));button.setAttribute('aria-label',(card.querySelector('h3')?.textContent||'予約')+(open?'の詳細を閉じる':'の詳細・操作'));button.textContent=open?'詳細を閉じる':'詳細・操作';};apply();button.onclick=()=>{expandedBookings.has(id)?expandedBookings.delete(id):expandedBookings.add(id);apply();};}
 };
 window.spoolFilteredBookings=shown=>{filtered=shown;if(weekMode)renderWeek();if($('#attachmentOrganizerDialog').open)renderFiles();};
 const canOrganize=()=>!window.spoolCan||window.spoolCan('files_organize');
 window.spoolRefreshAttachmentOrganizer=()=>{const allowed=canOrganize();$('#attachmentOrganizer').hidden=!allowed;if(!allowed){$('#attachmentOrganizerDialog').close();$('#attachmentRows').innerHTML='';}};
 function renderFiles(){if(!canOrganize()){$('#attachmentOrganizerDialog').close();$('#attachmentRows').innerHTML='';return;}const q=$('#attachmentQuery').value.trim().toLowerCase(),type=$('#attachmentType').value;const rows=reservations.flatMap(b=>[...(b.attachments||[]).map(a=>({booking:b,name:a.name,size:a.size||0,kind:/\.(3mf|gcode)$/i.test(a.name)?'print':'model',storage:a.kind==='online'?'オンライン添付':'JSON内に保存'})),...(b.files||[]).map(name=>({booking:b,name,size:0,kind:'reference',storage:'リンク・パス・メモ'}))]);const shown=rows.filter(x=>(type==='all'||x.kind===type)&&(x.name+' '+x.booking.title).toLowerCase().includes(q)).sort((a,b)=>$('#attachmentSort').value==='size'?b.size-a.size:a.name.localeCompare(b.name,'ja'));$('#attachmentSummary').textContent=shown.length+' / '+rows.length+' 件 · 登録容量 '+(rows.some(x=>x.size)?modelFileSize(rows.reduce((n,x)=>n+x.size,0)):'0 KB');$('#attachmentRows').innerHTML=shown.map(x=>'<article class="attachment-organizer-row"><div><strong>'+esc(x.name)+'</strong><small>'+esc(x.booking.title)+' · '+esc(x.storage)+(x.size?' · '+modelFileSize(x.size):'')+'</small></div><button type="button" data-file-booking="'+esc(x.booking.id)+'">予約を確認</button></article>').join('')||'<p>対象の添付はありません。</p>';$('#attachmentRows').querySelectorAll('[data-file-booking]').forEach(b=>b.onclick=()=>{$('#attachmentOrganizerDialog').close();openBookingReview(b.dataset.fileBooking)});}
 $('#attachmentOrganizer').onclick=()=>{if(!canOrganize())return;$('#attachmentQuery').value='';$('#attachmentType').value='all';$('#attachmentSort').value='name';renderFiles();$('#attachmentOrganizerDialog').showModal()};for(const id of ['attachmentQuery','attachmentType','attachmentSort'])$('#'+id).addEventListener('input',renderFiles);
 window.spoolRefreshAttachmentOrganizer();mode(bookingDisplayPreference,false);
})();


(()=>{
 const scope=()=>{const c=window.spoolBookingContext?.();return c?JSON.stringify([c.account,c.library]):window.spoolBookingContext?null:'offline'};
 const key=name=>'spool-tools-v1:'+scope()+':'+name;
 function read(name,fallback){
   try{return scope()?JSON.parse((name==='stockDraft'?sessionStorage:localStorage).getItem(key(name))||'null')??fallback:fallback}catch{return fallback}
 }
 function write(name,value){
   try{if(scope())(name==='stockDraft'?sessionStorage:localStorage).setItem(key(name),JSON.stringify(value))}catch{toast('端末に設定を保存できませんでした')}
 }
 const positions=new Map();
 window.spoolRememberPosition=show=>{
   if(show===bookingsShowing)return;
   const here=scope();
   positions.set(here+bookingsShowing,window.scrollY);
   window.requestAnimationFrame?.(()=>{if(here===scope()&&show===bookingsShowing)window.scrollTo(0,positions.get(here+show)||0)});
 };
 const form=$('#form'),restore=document.createElement('button');
 restore.type='button';restore.textContent='前回の入力を復元';restore.hidden=true;
 $('#form .dialog-head').after(restore);
 let draftScope;
 window.offerStockDraft=()=>{
   draftScope=scope();
   const draft=read('stockDraft',null);
   restore.hidden=!!editId||!draft?.values||Date.now()-draft.time>7*86400000;
   restore.onclick=()=>{
     if(editId||draftScope!==scope()||!draft?.values)return;
     $('#manualFilamentEntry').click();
     for(const name of fields)if(typeof draft.values[name]==='string')form.elements.namedItem(name).value=draft.values[name];
     photo='';imageJob++;$('#photo').value='';$('#colorHex').value=form.elements.namedItem('color').value;
     updateVariantField();updatePreview();refreshTagEditors();renderColorPresets();
     restore.hidden=true;toast('入力を復元しました。画像は選び直してください。');
   };
 };
 const fields=['brand','material','variant','name','colorName','color','capacity','remaining','diameter','location','tags','note','inventoryStatus'];
 form.addEventListener('input',()=>{
   if(editId||!$('#editor').open||scope()!==draftScope)return;
   const values=Object.fromEntries(fields.map(name=>[name,form.elements.namedItem(name)?.value]));
   write('stockDraft',{values,time:Date.now()});
 });
 window.clearStockDraft=()=>{if(!editId&&scope()===draftScope)write('stockDraft',null)};

 function panel(title,anchor,render){
   const box=document.createElement('details'),body=document.createElement('div'),head=document.createElement('summary');
   box.className='planning-panel';head.textContent=title;box.append(head,body);anchor.before(box);
   const refresh=()=>{if(box.open)render(body);else body.textContent=''};
   box.ontoggle=refresh;return refresh;
 }
 const grams=n=>Number(n.toFixed(3)).toLocaleString('ja-JP')+' g';
 const stockPanel=panel('商品別在庫・予約後の残量・消費履歴',$('.inventory .section-top'),body=>{
   const groups=new Map(),stock=items.filter(i=>!isPlanned(i));
   const norm=s=>String(s||'').normalize('NFKC').trim().toUpperCase();
   for(const i of stock){
     const id=JSON.stringify([i.brand,i.name,i.material,i.variant,i.colorName,i.color,i.diameter,i.capacity].map(norm));
     if(!groups.has(id))groups.set(id,{item:i,count:0,left:0,demand:0});
     const group=groups.get(id);group.count++;group.left+=i.remaining;
   }
   const list=[...groups.values()],history=new Map();
   const unresolved=[];
   const warn=(b,message)=>unresolved.push({b,message});
   for(const b of reservations){
     const record=b.filamentConsumption;
     if(record?.status==='active'){
       const day=Number.isFinite(Date.parse(record.recordedAt))?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date(record.recordedAt)):'日付不明';
       history.set(day,(history.get(day)||0)+record.entries.reduce((sum,e)=>sum+e.grams,0));
       continue;
     }
     if(bookingStatus(b)==='印刷済み')continue;
     const needs=bookingStockNeeds(b);
     if(!needs?.length){warn(b,'使用量または色が未指定');continue}
     for(const row of needs){
       if(row.grams===0)continue;
       if(!(row.grams>0)||!row.color){warn(b,row.color?'使用量が未指定':'色が未指定');continue}
       const matches=list.filter(g=>norm(g.item.color)===norm(row.color)&&(!row.type||norm(g.item.material)===norm(row.type)));
       if(matches.length===1)matches[0].demand+=row.grams;
       else warn(b,[row.type,row.color,grams(row.grams),matches.length?matches.length+'商品が該当':'一致する在庫なし'].filter(Boolean).join(' ・ '));
     }
   }
   const max=Math.max(1,...history.values());
   const short=list.filter(g=>g.demand>g.left+0.0005).length;
   body.innerHTML='<p><strong>不足 '+short+' 商品</strong>　未集計 '+unresolved.length+' 件　｜　未完了の予約を反映した目安です。</p>'+
     (unresolved.length?'<details><summary>未集計の予約を確認</summary>'+unresolved.map(({b,message},index)=>
       '<div class="plan-row"><strong>'+esc(b.title)+'</strong><span>'+esc(message)+'</span><button type="button" data-check-usage="'+index+'">予約を確認</button></div>').join('')+'</details>':'')+
    list.sort((a,b)=>(a.left-a.demand)-(b.left-b.demand)).map(({item:i,count,left,demand})=>
     '<div class="plan-row"><strong>'+esc([i.brand,i.name,i.colorName,i.diameter+' mm',grams(i.capacity)].filter(Boolean).join(' / '))+' × '+count+'</strong><span>残量 '+grams(left)+'　予約 '+grams(demand)+'</span>'+
     (demand>left+0.0005?'<b style="color:#952708">不足 '+grams(demand-left):'<b>使用可能 '+grams(left-demand))+'</b></div>').join('')+
     '<h3>印刷での消費量（日別）</h3>'+([...history].sort().reverse().map(([day,n])=>'<div class="plan-row">'+esc(day)+'<meter max="'+max+'" value="'+n+'"></meter>'+grams(n)+'</div>').join('')||'記録はありません');
   for(const button of body.querySelectorAll('[data-check-usage]')){
     button.onclick=()=>openBookingReview(unresolved[Number(button.dataset.checkUsage)].b.id);
   }
 });
 let schedule={};
 const orderPanel=panel('印刷順と完了予定',$('#bookingView .workspace-tools-bar'),body=>{
   const saved=read('order',[]),ids=Array.isArray(saved)?saved:[],rank=new Map(ids.map((id,i)=>[id,i]));
   const queue=reservations.filter(b=>['印刷予定','印刷途中'].includes(bookingStatus(b))).sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
   const context=scope(),current=queue.map(b=>b.id);
   if(schedule.context!==context)schedule={context,start:'',gap:0,undo:[]};
   if(schedule.last!==JSON.stringify(current))schedule.undo=[];
   let source;
   body.innerHTML='<div class="plan-controls"><label>開始日時（日本時間）<input type="datetime-local" step="60" data-plan-start></label><button type="button" data-plan-now>今から</button><label>印刷の間隔（分）<input type="number" min="0" max="1440" step="1" data-plan-gap></label></div><p>この端末での試算です。1台で順に印刷し、印刷途中の作品も全時間で計算します。</p><div class="plan-controls" data-plan-actions></div><p role="status"></p>';
   const start=body.querySelector('[data-plan-start]'),gap=body.querySelector('[data-plan-gap]');
   const actions=body.querySelector('[data-plan-actions]'),summary=body.querySelector('[role=status]');
   start.value=schedule.start;
   gap.value=schedule.gap;
   const now=body.querySelector('[data-plan-now]');
   now.onclick=()=>{start.value='';updateTimes()};
   start.oninput=gap.oninput=updateTimes;
   function applyOrder(){
     const next=queue.map(b=>b.id);
     if(context!==scope()||JSON.stringify(current)===JSON.stringify(next))return;
     schedule.undo.push(current);
     if(schedule.undo.length>20)schedule.undo.shift();
     schedule.last=JSON.stringify(next);
     write('order',next);orderPanel();
   }
   const undo=document.createElement('button');
   undo.type='button';undo.textContent='並べ替えを戻す';undo.disabled=!schedule.undo.length;
   undo.onclick=()=>{
     if(context!==scope()||!schedule.undo.length)return;
     const previous=schedule.undo.pop();
     schedule.last=JSON.stringify(previous);write('order',previous);orderPanel();
   };
   const byDeadline=document.createElement('button');
   byDeadline.type='button';byDeadline.textContent='期限が近い順に並べる';
   byDeadline.hidden=queue.length<2;
   byDeadline.onclick=()=>{
     queue.sort((a,b)=>Number(bookingStatus(b)==='印刷途中')-Number(bookingStatus(a)==='印刷途中')||
       (a.deadline||'9999-12-31').localeCompare(b.deadline||'9999-12-31'));
     applyOrder();
   };
   actions.append(byDeadline,undo);
   const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'});
   function move(i,j){
     if(i===undefined||j<0||j>=queue.length||i===j)return;
     queue.splice(j,0,queue.splice(i,1)[0]);applyOrder();
   }
   const slots=[];
   const clock=new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tokyo'});
   function updateTimes(){
     const valid=start.validity.valid&&gap.validity.valid;
     let time=start.value?Date.parse(start.value+'+09:00'):Date.now();
     if(!valid||!Number.isFinite(time)){
       summary.textContent='開始日時と印刷の間隔（0〜1440分の整数）を確認してください。';
       for(const slot of slots)slot.info.textContent='計算待ち';
       return;
     }
     schedule.start=start.value;schedule.gap=Number(gap.value);
     now.setAttribute('aria-pressed',String(!start.value));
     let lateCount=0;
     for(const {b,info,seconds,index} of slots){
       if(time!==null&&index)time+=schedule.gap*60000;
       const begin=time;
       time=begin!==null&&seconds?begin+seconds*1000:null;
       info.textContent=time!==null?clock.format(begin)+' → '+clock.format(time)+' 完了予定':'前の予約の時間が未確定';
       if(!seconds)info.textContent='印刷時間が未入力';
       if(b.deadline){
         const late=time!==null&&dayFormat.format(time)>b.deadline;
         if(late)lateCount++;
         const due=document.createElement('b');
         due.textContent=(late?'期限超過の見込み ・ ':'期限 ')+displayDate(b.deadline);
         due.style.display='block';
         if(late)due.style.color='#952708';
         info.append(due);
       }
     }
     summary.textContent=!slots.length?'印刷待ちの予約はありません':slots.length+' 件　'+(time===null?'全体の完了時刻は未確定':'最終完了 '+clock.format(time))+(lateCount?'　期限超過の見込み '+lateCount+' 件':'');
   }
   queue.forEach((b,i)=>{
     const row=document.createElement('div'),seconds=bookingPrintTime(b).seconds;
     row.className='plan-row';row.draggable=true;
     row.innerHTML='<strong>⠿ '+(i+1)+'　'+esc(b.title)+'　'+esc(exactPrintDuration(seconds))+'</strong><span></span><div><button type="button" aria-label="前へ">↑</button> <button type="button" aria-label="後へ">↓</button></div>';
     slots.push({b,info:row.querySelector('span'),seconds,index:i});
     const [up,down]=row.querySelectorAll('button');
     up.disabled=!i;down.disabled=i===queue.length-1;
     up.onclick=()=>move(i,i-1);down.onclick=()=>move(i,i+1);
     row.ondragstart=e=>{source=i;e.dataTransfer.setData('text/plain',String(i))};
     row.ondragover=e=>e.preventDefault();row.ondrop=e=>{e.preventDefault();move(source,i)};row.ondragend=()=>source=undefined;
     body.append(row);
   });
   updateTimes();
 });
 const update=window.spoolFilteredBookings;
 window.spoolFilteredBookings=shown=>{update?.(shown);orderPanel();stockPanel()};
 const original=render;
 render=function(){original();stockPanel()};
})();
