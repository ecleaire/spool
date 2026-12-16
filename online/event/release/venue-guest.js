import {eventRequest} from './gallery-requests.js';
export function setupVenue(queue){
   const venue=sessionStorage.getItem('spool-venue');
   const intro=document.querySelector('.venue-intro');
   if(!venue){
     intro.querySelector('span').textContent='抽選には会場の専用リンクからアクセスしてください。';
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
     frame.src='./wheel.html?overlay=1';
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
}
