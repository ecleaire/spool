import {eventRequest} from './gallery-requests.js';

function monday(day){
  const date=new Date(day+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  return date.toISOString().slice(0,10);
}

function groupDays(rows,weekly){
  const groups=new Map();
  for(const row of rows){
    const key=weekly?monday(row.day):row.day;
    const group=groups.get(key)||{
      from:row.day,opening:BigInt(row.opening),received:0n,adjustment:0n,baseline:row.baseline
    };
    group.to=row.day;
    group.closing=BigInt(row.closing);
    group.received+=BigInt(row.received);
    group.adjustment+=BigInt(row.adjustment);
    group.today=row.today;
    groups.set(key,group);
  }
  return [...groups.values()];
}

const displayAmount=value=>value.toLocaleString('ja-JP');
const signedAmount=value=>(value>0n?'+':'')+displayAmount(value);
const rowLabel=row=>row.from===row.to?row.from:row.from+' 〜 '+row.to;

export function initReactionHistory(panel){
  const find=selector=>panel.querySelector(selector);
  const work=find('#reaction-history-work'),group=find('#reaction-history-group'),sort=find('#reaction-history-sort');
  const from=find('#reaction-history-from'),to=find('#reaction-history-to'),metric=find('#reaction-history-metric');
  const status=find('#reaction-history-status'),scope=find('#reaction-history-scope');
  const table=find('table'),plot=find('#reaction-history-plot'),chart=find('.reaction-history-chart');
  let controller,data;

  function render(){
    if(!data)return;
    const start=from.value||data.startedOn,end=to.value||data.today;
    const chronological=data.rows.filter(row=>row.day>=start && row.day<=end).sort((a,b)=>a.day.localeCompare(b.day));
    const rows=groupDays(chronological,group.value==='week');
    chart.hidden=table.hidden=rows.length===0;
    if(!rows.length){
      status.textContent=start>end?'開始日を終了日以前にしてください。':'指定した期間の記録はありません。';
      return;
    }
    status.textContent=rows.length+(group.value==='week'?'週':'日')+'分を表示';
    const highest=rows.reduce((max,row)=>row[metric.value]>max?row[metric.value]:max,1n);
    plot.replaceChildren(...rows.map(row=>{
      const point=document.createElement('li'),bar=document.createElement('span'),label=document.createElement('small');
      const value=row[metric.value];
      const caption=rowLabel(row)+' '+(metric.value==='received'?'増加 ':'終了・現在 ')+displayAmount(value)+'件';
      point.title=caption;
      point.setAttribute('aria-label',caption);
      bar.style.setProperty('--height',Number(value*10000n/highest)/100+'%');
      label.textContent=row.to.slice(5).replace('-','/');
      point.append(bar,label);
      return point;
    }));
    const sorted=[...rows];
    if(sort.value==='recent')sorted.reverse();
    if(sort.value==='increase')sorted.sort((a,b)=>a.received===b.received?b.to.localeCompare(a.to):a.received>b.received?-1:1);
    table.tBodies[0].replaceChildren(...sorted.map(row=>{
      const tr=document.createElement('tr');
      const label=document.createElement('th');
      label.scope='row';
      label.textContent=rowLabel(row)+(row.baseline?'（記録開始）':'');
      tr.append(label);
      for(const value of [displayAmount(row.opening),signedAmount(row.received),
        displayAmount(row.closing)+(row.today?'（現在）':''),
        row.adjustment===0n?'—':signedAmount(row.adjustment)]){
        const td=document.createElement('td');
        td.textContent=value;
        tr.append(td);
      }
      return tr;
    }));
  }

  async function load(){
    controller?.abort();
    controller=new AbortController();
    const current=controller;
    data=null;
    table.hidden=chart.hidden=true;
    scope.textContent='';
    if(!work.value){status.textContent='記録を表示する作品がありません。';return}
    status.textContent='記録を読み込んでいます…';
    try{
      const response=await eventRequest('/admin/reaction-history/'+encodeURIComponent(work.value),{signal:current.signal});
      if(current.signal.aborted)return;
      data=response;
      for(const field of [from,to])field.max=data.today;
      scope.textContent='記録開始 '+data.startedOn+'（日本時間）。開始日は記録を始めた時点の累計です。';
      render();
    }catch(error){
      if(!current.signal.aborted)status.textContent=error.message||'記録を読み込めませんでした。';
    }
  }

  work.addEventListener('change',load);
  find('#reaction-history-refresh').addEventListener('click',load);
  for(const control of [group,sort,metric,from,to])control.addEventListener('change',render);
  find('#reaction-history-clear').addEventListener('click',()=>{from.value='';to.value='';render()});
  return async()=>{
    controller?.abort();
    const current=new AbortController();
    controller=current;
    work.disabled=true;
    table.hidden=chart.hidden=true;
    scope.textContent='';
    status.textContent='作品を読み込んでいます…';
    try{
      const selected=work.value;
      const {works}=await eventRequest('/admin/reaction-history',{signal:current.signal});
      if(current.signal.aborted)return;
      work.replaceChildren(...works.map(item=>new Option(
        item.title+(item.deleted?'（削除済み）':item.visibility==='hidden'?'（非公開）':''),item.id
      )));
      if(works.some(item=>item.id===selected))work.value=selected;
      work.disabled=false;
      void load();
    }catch(error){
      if(!current.signal.aborted)status.textContent=error.message||'作品を読み込めませんでした。';
    }
  };
}
