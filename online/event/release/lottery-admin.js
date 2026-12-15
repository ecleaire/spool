import {eventRequest} from './gallery-requests.js';

const local=ms=>new Date(ms+32400000).toISOString().slice(0,16);
const stamp=value=>Date.parse(value+':00+09:00');
const request=(options={})=>eventRequest('/admin/lottery',{signal:AbortSignal.timeout(18000),...options});

export function setupLottery(admin,queue){
 if(document.getElementById('lottery-entry'))return;
 if(!admin){
   if(new URLSearchParams(location.search).get('venue')!=='1')return;
   try{if(!sessionStorage.getItem('spool-venue'))return}catch{return}
 }
 const button=document.createElement('button');
 button.type='button';
 button.id='lottery-entry';
 button.textContent=admin?'会場抽選の設定':'会場ルーレット';
 button.className=admin?'secondary':'primary';
 document.querySelector('.works-heading').after(button);
 if(!admin){
   const venue=sessionStorage.getItem('spool-venue');
   const modal=document.createElement('dialog');
   modal.id='venue-wheel';
   modal.setAttribute('aria-label','プレゼントルーレット');
   modal.innerHTML='<button type="button" class="secondary">×　作品に戻る</button>';
   document.body.append(modal);
   let timer,revision=0,frame,offered;
   function openWheel(){
     if(modal.open)return;
     frame=document.createElement('iframe');
     frame.title='プレゼントルーレット';
     frame.src='./venue.html?overlay=1';
     modal.append(frame);
     modal.showModal();
   }
   modal.querySelector('button').onclick=()=>modal.close();
   modal.addEventListener('close',()=>{
     frame?.remove();frame=null;check(false);
   });
   window.addEventListener('message',e=>{
     if(e.origin===location.origin&&frame&&e.source===frame.contentWindow&&e.data==='venue-return')modal.close();
   });
   button.onclick=openWheel;
   async function check(auto){
     const current=++revision;
     try{
       const status=await eventRequest('/lottery',{method:'POST',body:JSON.stringify({venue,action:'status'}),signal:AbortSignal.timeout(15000)});
       if(current!==revision||modal.open||queue.saving())return;
       const {reason,count,works}=status;
       button.textContent=status.entry?.win?(status.entry.claimed?'景品は受け取り済みです。':'当たり画面を表示'):reason==='more'?'会場抽選　'+Math.min(2,works)+'/2作品　'+count+'/10回':reason==='ready'?'ルーレットを回す':'会場ルーレット';
       const ticket=status.day+'/'+status.attempts;
       if(auto&&reason==='ready'&&offered!==ticket){offered=ticket;openWheel()}
       if(auto&&reason==='more'&&count===10&&works===1){
         const notice=document.querySelector('#detail-reactions .reaction-status');
         if(notice&&!notice.textContent)notice.textContent='あと1作品にリアクションすると抽選できます！';
       }
     }catch{if(current===revision)button.textContent='会場ルーレットで状況を確認'}
   }
   window.addEventListener('spool-reaction-saved',()=>{
     ++revision;clearTimeout(timer);
     timer=setTimeout(()=>check(true),500);
   });
   check(false);
   return;
 }
 const dialog=document.createElement('dialog');
 dialog.id='lottery-admin';
 dialog.setAttribute('aria-labelledby','lottery-heading');
 dialog.innerHTML=`<form>
 <div class="lottery-heading"><h2 id="lottery-heading">会場抽選の設定</h2><button type="button" name="refreshCounts">集計を更新</button></div>
 <div class="lottery-totals" aria-live="polite">
 <div>当選<b></b></div><div>残り<b></b></div><div>受取済み<b></b></div><div>今の1時間<b></b></div>
 </div>
 <small id="lottery-state"></small>
 <p role="status" tabindex="-1"></p>
 <label class="lottery-check"><input type="checkbox" name="open"> 抽選を受け付ける</label>
 <div class="lottery-pair">
 <label>景品総数（個）<input required type="number" min="0" max="1000000" name="total"></label>
 <label>毎時の上限（個）<input required type="number" min="0" max="1000000" name="hourly"></label>
 </div>
 <small>景品は当選時に確保します。毎時の上限は日本時間の毎時00分にリセットされます。</small>
 <label>基本の当選確率（%）<input required type="number" min="0" max="100" step="0.01" name="percent"></label>
 <strong>時間枠（日本時間）</strong>
 <small id="slot-guide"></small>
 <div id="slots"></div>
 <button type="button" id="addSlot">＋ 時間枠を追加</button>
 <label>会場専用リンク<input readonly name="link" placeholder="初回保存で発行"></label>
 <button type="button" id="copyVenue">リンクをコピー</button>
 <small>リンクを知っている人が参加できます。会場内だけで共有してください。</small>
 <label class="lottery-check"><input type="checkbox" name="rotate"> リンクを再発行し、旧リンクを無効にする</label>
 <div class="lottery-footer"><small id="edit-state"></small><button type="button" id="closeVenue">閉じる</button><button class="primary">設定を保存</button></div>
 </form>`;
 document.body.append(dialog);
 const form=dialog.querySelector('form'),fields=form.elements,info=form.querySelector('p');
 const slots=form.querySelector('#slots'),editState=form.querySelector('#edit-state');
 let saved,dirty=false,busy=false;
 function notice(text,error=false){
   info.textContent=text;
   info.classList.toggle('lottery-error',error);
   if(text)info.scrollIntoView({block:'nearest'});
 }
 function changed(){
   dirty=true;
   editState.textContent='未保存';
   info.textContent='';
   guide();
 }
 function guide(){
   const scheduled=!!slots.childElementCount;
   form.querySelector('#slot-guide').textContent=scheduled?
     '登録した時間枠内だけ抽選できます。基本の確率は使いません。枠の上限・毎時の上限・残り景品数のうち、最初に達した時点で受付を止めます。':
     '時間枠がない場合は、受付中いつでも基本の確率で抽選できます。';
   fields.addSlot.disabled=slots.childElementCount>=100;
 }
 form.oninput=changed;
 function addSlot(slot){
   const row=document.createElement('div');
   row.className='lottery-slot';
   row.innerHTML='<label>開始<input type="datetime-local" required></label><label>終了<input type="datetime-local" required></label><label>当選確率（%）<input type="number" required min="0" max="100" step=".01"></label><label>枠の上限（個）<input type="number" required min="1" max="1000000"></label><small></small><button type="button">枠を削除</button>';
   const values=[local(slot.start),local(slot.end),slot.percent,slot.limit];
   row.querySelectorAll('input').forEach((el,i)=>el.value=values[i]);
   const note=row.querySelector('small');
   note.textContent=slot.won==null?'追加予定':'当選 '+slot.won+' / '+slot.limit+' 個';
   row.oninput=()=>note.textContent='変更後に再集計します';
   row.querySelector('button').onclick=()=>{
     if(!confirm('この枠を設定から外しますか？ 当選済みの記録は残ります。'))return;
     row.remove();changed();fields.addSlot.focus();
   };
   slots.append(row);
   return row;
 }
 fields.addSlot.onclick=()=>{
   const end=slots.lastElementChild?.querySelectorAll('input')[1].value;
   const start=end?stamp(end):Math.floor(Date.now()/3600000)*3600000;
   if(!Number.isFinite(start)||start>=4102444740000)return notice('直前の終了日時を確認してください。',true);
   const row=addSlot({start,end:start+3600000,percent:fields.percent.valueAsNumber||0,limit:fields.hourly.valueAsNumber||1});
   changed();row.scrollIntoView({block:'nearest'});
 };
 function updateCounts(s){
   const numbers=[s.won,s.total-s.won,s.claimed,s.current];
   form.querySelectorAll('.lottery-totals b').forEach((el,i)=>el.textContent=numbers[i]+'個');
   const state=!s.open?'受付停止中':s.won>=s.total?'景品終了':s.next===null?'時間枠終了':s.next>s.serverTime?'次回 '+local(s.next).slice(5).replace('T',' '):'受付中';
   form.querySelector('#lottery-state').textContent=state+'　／　'+local(s.serverTime).slice(11)+' 時点（日本時間）';
 }
 function load(s){
   saved=s;dirty=false;editState.textContent='';
   updateCounts(s);slots.replaceChildren();s.slots.forEach(addSlot);
   for(const k of ['total','hourly','percent'])fields[k].value=s[k];
   fields.open.checked=s.open;
   fields.rotate.checked=false;
   fields.link.value=s.venue?new URL('./venue.html#'+s.venue,location.href).href:'';
   fields.copyVenue.disabled=!s.venue;
   guide();notice('');
 }
 async function refresh(){
   if(busy)return;
   busy=true;fields.refreshCounts.disabled=true;
   try{
     const s=await request();
     if(dirty){
       updateCounts(s);
       notice(s.version===saved.version?'集計のみ更新しました。入力内容は未保存です。':'別の管理者が変更しました。閉じて最新の設定を開いてください。',s.version!==saved.version);
     }else load(s);
   }catch(e){notice(e.message,true)}
   finally{busy=false;fields.refreshCounts.disabled=false}
 }
 fields.refreshCounts.onclick=refresh;
 button.onclick=async()=>{
   button.disabled=true;
   try{load(await request());dialog.showModal();form.scrollTop=0}
   catch(e){alert(e.message)}finally{button.disabled=false}
 };
 const canClose=()=>!busy&&(!dirty||confirm('保存していない変更を破棄しますか？'));
 fields.closeVenue.onclick=()=>{if(canClose())dialog.close()};
 dialog.oncancel=e=>{if(!canClose())e.preventDefault()};
 fields.copyVenue.onclick=async()=>{
   try{await navigator.clipboard.writeText(fields.link.value);notice('会場専用リンクをコピーしました。')}
   catch{notice('選択したリンクをコピーしてください。');fields.link.select()}
 };
 form.onsubmit=async e=>{
   e.preventDefault();
   if(busy)return;
   const data={version:saved.version,open:fields.open.checked,rotate:fields.rotate.checked};
   for(const k of ['total','hourly','percent'])data[k]=fields[k].valueAsNumber;
   data.slots=[...slots.children].map(row=>{
     const [a,b,p,n]=row.querySelectorAll('input');
     return {start:stamp(a.value),end:stamp(b.value),percent:p.valueAsNumber,limit:n.valueAsNumber};
   }).sort((a,b)=>a.start-b.start);
   if(data.open&&(!data.total||!data.hourly))return notice('受付を始めるには景品総数と毎時の上限を1以上にしてください。',true);
   if(data.slots.some((slot,i)=>slot.start>=slot.end||i&&slot.start<data.slots[i-1].end))return notice('終了を開始より後に設定し、枠が重ならないようにしてください。',true);
   if(data.rotate&&saved.venue&&!confirm('配布したリンクは当選画面も含めて使えなくなります。再発行しますか？'))return;
   if(saved.slots.length&&!data.slots.length&&data.open&&!confirm('最後の時間枠がなくなり、いつでも抽選できるようになります。保存しますか？'))return;
   busy=true;form.inert=true;editState.textContent='保存中…';
   try{load(await request({method:'PUT',body:JSON.stringify(data)}));notice('設定を保存しました。');form.scrollTop=0}
   catch(error){
     editState.textContent='要確認';
     notice(error.status&&error.status<500?error.message:'保存結果を確認できません。再度開き、設定を確認してください。',true);
   }finally{form.inert=false;busy=false}
 };
}
