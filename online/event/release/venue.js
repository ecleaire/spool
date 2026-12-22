import {demo} from './venue-test.js';
const overlay=window.parent!==window&&new URLSearchParams(location.search).get('overlay')==='1';
function returnToWorks(){parent.postMessage('venue-return',location.origin)}
const get=id=>document.getElementById(id);
const wheel=get('disc'), spin=get('spin'), dialog=document.querySelector('dialog');
wheel.style.transform='rotate(60deg)';
let venue=demo?"test":location.hash.slice(1);
try{
 if(demo){ /* No live venue credential. */ }else if(venue){
   if(!/^[a-f0-9-]{36}$/.test(venue))throw Error('invalid');
   sessionStorage.setItem('spool-venue',venue);
   history.replaceState(null,'',location.pathname+location.search);
 }
 else venue=sessionStorage.getItem('spool-venue');
 if(!localStorage.getItem('spool-event-guest-v1'))throw Error();
}catch{
 throw Error('ブラウザの保存設定と会場リンクをご確認ください。');
}
window.addEventListener('hashchange',()=>location.reload());
if(!venue)throw Error('会場の専用リンクから開いてください。');
const {eventTimeout,eventRequest}=await import('./gallery-requests.js');
const call=action=>eventRequest('/lottery',{method:'POST',body:JSON.stringify({action,venue,attempt:(last?.attempts??0)+1,day:last?.day,number:last?.entry?.number}),signal:eventTimeout(20000)});
let busy=false,last,refreshTimer,recovery=0,refreshPending=false,unconfirmedDraw=null;
const channel=!demo&&typeof BroadcastChannel==='function'?new BroadcastChannel('spool-event-claim'):null;
function schedule(s){
 clearTimeout(refreshTimer);
 const midnight=Date.parse(s.day+'T00:00:00+09:00')+86400000;
 const next=s.reason==='wait'?Math.min(midnight,s.next):midnight;
 const delay=['ready','closed','more'].includes(s.reason)?30000:86400000;
 refreshTimer=setTimeout(refreshVisit,Math.max(1500,Math.min(delay,next-s.serverTime+500)));
}
const info=get('event-loading').querySelector('span');
function render(s){
 recovery=0;
 last=s;
 schedule(s);
 if(dialog.open&&(!s.entry||s.entry.claimed||s.day!==dialog.dataset.day||dialog.dataset.attempt!==String(s.attempts))){
   receipt.close();dialog.close();
 }
 if(s.entry?.win)wheel.style.transform='rotate(0deg)';
 else if(!s.entry||wheel.style.transform==='rotate(0deg)')wheel.style.transform='rotate(60deg)';
 get('progress').value=s.count;
 get('count').textContent=(s.attempts===1&&!s.entry?.win?'再挑戦　':'')+s.count+' / 10 回';
 get('gallery').hidden=s.reason!=='more';
 if(overlay){
   get('gallery').textContent='作品に戻る';
   get('gallery').onclick=e=>{e.preventDefault();returnToWorks()};
 }
 if(overlay&&s.entry?.win&&!s.entry.claimed&&!dialog.open)show(s);
 spin.disabled=s.reason!=='ready'&&!(s.entry?.win&&!s.entry.claimed);
 spin.textContent=s.reason==='done'?'本日は抽選済み':s.attempts===1?'もう一度回す':'ルーレットを回す';
 if(spin.disabled)spin.textContent=({closed:'受付停止中',wait:'次の受付までお待ちください',ended:'受付終了',sold:'景品終了',done:s.entry?.claimed?'受け取り済み':'本日は抽選済み'})[s.reason]||spin.textContent;
 if(s.entry?.win&&!s.entry.claimed)spin.textContent='当たり画面を表示';
 info.textContent=({more:s.count===10?'別の作品にもリアクションしよう！':'2作品以上に合計10回。あと'+(10-s.count)+'回！',ready:'準備完了！ ルーレットを回そう。',closed:'現在、抽選の受付を停止しています。',sold:'景品がなくなったため抽選は終了しました。',ended:'予定している抽選枠は終了しました。',wait:'次の受付は'+new Date(s.next+32400000).toISOString().slice(5,16).replace('T',' ').replace('-','/')+'（日本時間）です。',done:s.entry?.claimed?'景品は受け取り済みです。':s.entry?.win?demo?'テスト当選・景品引換不可':'当たり！ 先生に画面を見せてね。':'今日の抽選は終了です。参加してくれてありがとう！'})[s.reason];
}
function show(s){
 const {win,number}=s.entry;
 get('gift').style.display=win?'block':'none';
 get('teacher').hidden=!win;
 get('result').textContent=demo?'テスト当選':win?'大当たり！':'はずれ';
 get('message').textContent=demo?'テスト専用・景品引換不可':win?'3Dプリンターでつくった\n特製キーホルダーをプレゼント！\n'+s.day+'　No. '+number:'参加してくれてありがとう！';
 get('message').classList.toggle('thanks',!win);
 get('retry').textContent='もう一度チャンス！ 今から2作品以上に合計10回リアクションすると再挑戦できます。';
 get('retry').hidden=win||s.attempts!==1||!['more','ready','wait'].includes(s.reason);
 get('close').textContent=demo?'受け取りをテスト':win?'受け取った':'閉じる';
 dialog.dataset.day=s.day;dialog.dataset.attempt=String(s.attempts);
 dialog.showModal();
}
async function run(action){
 if(busy)return;
 busy=true;
 if(action==='draw')spin.textContent='抽選中…';
 if(action==='status')info.textContent='最新の状態を確認中…';
 spin.disabled=get('refresh').disabled=get('close').disabled=true;
 try{
   const requested=(last?.attempts??0)+1;
   if(action==='draw')unconfirmedDraw={day:last.day,attempt:requested};
   const s=await call(action);
   const recovered=action==='status'&&unconfirmedDraw?.day===s.day&&unconfirmedDraw.attempt===s.attempts;
   if(!refreshPending&&recovered&&s.entry&&!s.entry.claimed&&!dialog.open)show(s);
   if(action==='draw'&&s.entry&&s.attempts===requested&&!s.entry.claimed){
     spin.textContent='抽選中…';
     const end=s.entry.win?0:60*(1+Math.floor(Math.random()*5));
     const rotate=n=>'rotate('+n+'deg)';
     if(wheel.animate)await wheel.animate([{transform:wheel.style.transform},{transform:rotate(1800+end)}],
       {duration:matchMedia('(prefers-reduced-motion: reduce)').matches?1:3400,easing:'cubic-bezier(.14,.62,.16,1)'}).finished;
     wheel.style.transform=rotate(end);
     if(!refreshPending)show(s);
   }
   if(action==='claim'){
     if(!s.entry?.claimed)throw Error('受け取り未確認');
     channel?.postMessage({day:s.day,number:s.entry.number});
     receipt.close();
     dialog.close();
   }
   if(!refreshPending||action==='claim'){render(s);unconfirmedDraw=null}
 }catch(error){
   if(![401,403].includes(error.status)){
     clearTimeout(refreshTimer);
     refreshTimer=setTimeout(refreshVisit,Math.min(30000,2000*2**Math.min(4,recovery++)));
   }
   if([401,403,409].includes(error.status)){
     receipt.close();dialog.close();get('gallery').hidden=true;
     info.textContent=error.message;spin.textContent='更新してください';
   }else if(receipt.open)get('receiptNote').textContent='受け取りを確認できませんでした。通信状態を確認して、もう一度確定してください。';
   else {spin.textContent='再確認中…';info.textContent=unconfirmedDraw?'抽選結果を確認しています。再抽選は行いません。':'接続を確認しています。自動で再試行します。'}
 }finally{
   busy=false;get('refresh').disabled=get('close').disabled=false;
   if(refreshPending){refreshPending=false;queueMicrotask(refreshVisit)}
 }
}
spin.onclick=()=>run(last?.entry?.win?'status':'draw').then(()=>{if(!dialog.open&&last?.entry?.win&&!last.entry.claimed&&!spin.disabled)show(last)});
get('refresh').onclick=()=>run('status');
const receipt=get('receipt');
function confirmReceipt(){
 get('receiptTitle').textContent=demo?'受け取りテストを完了しますか？':'キーホルダーを受け取りましたか？';
 get('receiptNote').textContent=demo?'テスト用の当選です。景品との引き換えはできません。':'確定すると、当たり画面はもう表示できません。';
 if(!receipt.open)receipt.showModal();
 get('receiptTitle').focus();
}
get('proceed').onclick=finishReceipt;
get('back').onclick=()=>receipt.close();
async function finishReceipt(){
 if(busy)return;
 get('proceed').disabled=get('back').disabled=true;
 get('proceed').textContent='確認中…';
 try{await run('claim');if(overlay&&last?.entry?.claimed)returnToWorks()}finally{
   get('proceed').disabled=get('back').disabled=false;
   get('proceed').textContent='受け取りを確定する';
 }
}
receipt.oncancel=e=>{if(busy)e.preventDefault()};
get('close').onclick=()=>last.entry.win?confirmReceipt():overlay?returnToWorks():dialog.close();
dialog.oncancel=e=>e.preventDefault();
function refreshVisit(){
 if(document.hidden)return;
 if(busy){refreshPending=true;return}
 if(receipt.open&&navigator.onLine===false)return;
 run('status');
}
channel?.addEventListener('message',event=>{
 if(event.data?.day===last?.day){if(busy)refreshPending=true;else refreshVisit()}
});
window.addEventListener('pageshow',e=>{if(e.persisted)refreshVisit()});
window.addEventListener('online',refreshVisit);
document.addEventListener('visibilitychange',refreshVisit);
await run('status');
