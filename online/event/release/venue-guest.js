import {demo,resetDemo} from './venue-test.js';
import {eventRequest} from './gallery-requests.js';
export function setupVenue(queue){
   const venue=demo?'test':sessionStorage.getItem('spool-venue');
   const intro=document.querySelector('.venue-intro');
   const hint=intro.querySelector('span');
   hint.setAttribute('aria-live','polite');
   if(!venue){
     intro.querySelector('span').textContent='作品への応援はここからできます。抽選に参加するには会場専用リンクを開いてください。';
     return;
   }
   const button=document.createElement('button');
   button.type='button';
   button.id='lottery-entry';
   button.textContent='会場ルーレット';
   button.className='primary';
   intro.append(button);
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
     frame.src=demo?'./venue-test-wheel.html?overlay=1':'./wheel.html?overlay=1';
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
   button.onclick=()=>demo&&button.dataset.reset?resetDemo():openWheel();
   async function check(auto){
     const current=++revision;
     try{
       const status=await eventRequest('/lottery',{method:'POST',body:JSON.stringify({venue,action:'status'}),signal:AbortSignal.timeout(15000)});
       if(current!==revision||modal.open||queue.saving())return;
       const {reason,count,works}=status;
       button.textContent=status.entry?.win?(status.entry.claimed?'景品は受け取り済みです。':'当たり画面を表示'):reason==='more'?'会場抽選　'+Math.min(2,works)+'/2作品　'+count+'/10回':reason==='ready'?'ルーレットを回す':'会場ルーレット';
       hint.textContent=({
         more:count===10?'あと1作品にリアクションすると抽選できます！':'2作品以上に合計10回リアクションで抽選。あと'+(10-count)+'回！',
         ready:'条件達成！ ルーレットを回せます。',
         closed:'現在、抽選の受付は停止中です。作品への応援はできます。',
         sold:'景品がなくなったため、抽選は終了しました。',
         ended:'本イベントの抽選受付は終了しました。',
         wait:'次の受付は'+new Date(status.next).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+'（日本時間）です。',
         done:status.entry?.win&&!status.entry.claimed?'当たり画面を先生に見せてください。':'今日の抽選は終了しました。'
       })[reason];
       button.hidden=['closed','sold','ended','wait'].includes(reason);
       if(demo&&reason==='done'){
         hint.textContent=status.entry.claimed?'テスト完了。もう一度試せます。':'テスト当選・景品引換不可';
         if(status.entry.claimed){button.textContent='もう一度テストする';button.dataset.reset='1'}
       }
       const ticket=status.day+'/'+status.attempts;
       if(auto&&reason==='ready'&&offered!==ticket){offered=ticket;openWheel()}
       if(auto&&reason==='more'&&count===10&&works===1){
         const notice=document.querySelector('#detail-reactions .reaction-status');
         if(notice&&!notice.textContent)notice.textContent='あと1作品にリアクションすると抽選できます！';
       }
     }catch(error){
       if(current!==revision)return;
       button.hidden=error.status===403;
       hint.textContent=button.hidden?'リンクが無効です。会場で最新のリンクを確認してください。':'抽選の状況を確認できませんでした。';
       button.textContent='抽選状況を再確認';
     }
   }
   window.addEventListener('spool-reaction-saved',()=>{
     ++revision;clearTimeout(timer);
     timer=setTimeout(()=>check(true),500);
   });
   check(false);
}
