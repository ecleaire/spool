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
   const footer=document.querySelector('#detail-reactions');
   const progress=document.createElement('div');
   progress.id='venue-progress';
   progress.setAttribute('role','status');
   progress.hidden=true;
   function attachProgress(){
     if(progress.parentNode!==footer)footer.append(progress);
   }
   new MutationObserver(attachProgress).observe(footer,{childList:true});
   attachProgress();
   let timer,refresh,revision=0,frame,offered,retry=false;
   function schedule(ms){
     clearTimeout(refresh);
     refresh=setTimeout(()=>{if(!document.hidden&&!modal.open)check(false)},Math.max(1500,ms));
   }
   function resume(){if(!document.hidden&&!modal.open)check(false)}
   document.addEventListener('visibilitychange',resume);
   window.addEventListener('online',resume);
   window.addEventListener('pageshow',e=>{if(e.persisted)resume()});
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
   button.onclick=()=>{
     if(retry){button.disabled=true;button.textContent='確認中…';check(false);return}
     if(demo&&button.dataset.reset){resetDemo();return}
     openWheel();
   };
   async function check(auto){
     const current=++revision;
     try{
       const status=await eventRequest('/lottery',{method:'POST',body:JSON.stringify({venue,action:'status'}),signal:AbortSignal.timeout(15000)});
       if(current!==revision||modal.open)return;
       if(queue.saving()){schedule(1600);return}
       retry=false;
       button.disabled=false;
       delete button.dataset.reset;
       clearTimeout(refresh);
       if(!demo){
         const midnight=Date.parse(status.day+'T00:00:00+09:00')+86400000;
         const next=status.reason==='wait'?Math.min(midnight,status.next):midnight;
         schedule(Math.min(next-status.serverTime+500,status.reason==='closed'?60000:86400000));
       }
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
       if(!demo&&reason==='done'&&(!status.entry?.win||status.entry.claimed)){
         button.hidden=true;
         if(status.entry?.claimed)hint.textContent='景品は受け取り済みです。ご参加ありがとうございました！';
       }
       progress.hidden=reason!=='more'&&reason!=='ready';
       progress.textContent=reason==='ready'?'抽選できます！':count>=9&&works<2?'あと1作品にリアクションで抽選！':
         (status.attempts?'再挑戦':'抽選まで')+'　あと'+(10-count)+'回 ・ '+Math.min(2,works)+'/2作品';
       const ticket=status.day+'/'+status.attempts;
       if(auto&&reason==='ready'&&offered!==ticket){offered=ticket;openWheel()}

     }catch(error){
       if(current!==revision)return;
       clearTimeout(refresh);
       retry=true;
       button.disabled=false;
       progress.hidden=true;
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
