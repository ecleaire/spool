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

const allWorks=':all';
const workTitle=item=>item.title+(item.deleted?'（削除済み）':item.visibility==='hidden'?'（非公開）':'');
const chartColors=['#176746','#8e3d18','#225fa0','#7b3b87','#9b600f','#008071','#a64262','#3e5884','#51691b','#6d4834'];
const colorFor=index=>chartColors[index%chartColors.length];

function overviewSeries(data,works,start,end,weekly){
  const days=[];
  const first=Math.max(Date.parse(start),Date.parse(data.startedOn));
  const last=Math.min(Date.parse(end),Date.parse(data.today));
  for(const date=new Date(first);date.getTime()<=last;date.setUTCDate(date.getUTCDate()+1)){
    days.push(date.toISOString().slice(0,10));
  }
  if(!days.length)return [];
  const pointsByWork=new Map();
  for(const point of data.points){
    if(!pointsByWork.has(point.workId))pointsByWork.set(point.workId,new Map());
    pointsByWork.get(point.workId).set(point.day,point);
  }
  return works.map(work=>{
    const points=pointsByWork.get(work.id)||new Map();
    let carry=0n;
    for(const [day,point] of points)if(day<days[0])carry=BigInt(point.closing);
    const daily=days.map(day=>{
      const point=points.get(day);
      const opening=point?BigInt(point.opening):carry;
      const received=point?BigInt(point.received):0n;
      carry=point?BigInt(point.closing):carry;
      return {day,opening,received,closing:carry,adjustment:carry-opening-received,
        today:day===data.today,baseline:day===data.startedOn};
    });
    return {...work,rows:groupDays(daily,weekly)};
  });
}

function sumSeries(series){
  if(!series.length)return [];
  return series[0].rows.map((row,index)=>{
    const total={...row,opening:0n,received:0n,closing:0n,adjustment:0n};
    for(const item of series)for(const key of ['opening','received','closing','adjustment']){
      total[key]+=item.rows[index][key];
    }
    return total;
  });
}

function makeComparisonChart(canvas){
  const tip=document.createElement('output');
  tip.style.cssText='display:block;white-space:pre-wrap;line-height:1.7';
  canvas.after(tip);
  canvas.tabIndex=0;
  let inspect;
  canvas.onpointermove=e=>inspect?.(e.clientX-canvas.getBoundingClientRect().left);
  canvas.onpointerleave=()=>tip.textContent='';
  canvas.onfocus=()=>inspect?.(canvas.clientWidth);
  canvas.onblur=()=>tip.textContent='';
  let series=[],metric='received';
  function draw(){
    if(!series.length || canvas.clientWidth<1)return;
    const width=canvas.clientWidth,height=canvas.clientHeight,scale=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(width*scale);
    canvas.height=Math.round(height*scale);
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.scale(scale,scale);
    ctx.font='12px system-ui, sans-serif';
    ctx.fillStyle='#234636';
    const labels=series[0].rows;
    const max=series.reduce((highest,work)=>work.rows.reduce((value,row)=>row[metric]>value?row[metric]:value,highest),0n);
    const left=Math.max(30,ctx.measureText(displayAmount(max)).width+10),right=width-12,top=16,bottom=height-26;
    if(right<=left)return;
    const x=index=>labels.length===1?(left+right)/2:left+index*(right-left)/(labels.length-1);
    inspect=position=>{
      const i=Math.max(0,Math.min(labels.length-1,Math.round((position-left)/(right-left)*(labels.length-1))));
      tip.textContent=rowLabel(labels[i])+'　'+series.map(w=>workTitle(w)+' '+displayAmount(w.rows[i][metric])).join('　｜　');
    };
    const y=value=>bottom-(max===0n?0:Number(value*10000n/max)/10000)*(bottom-top);
    ctx.textAlign='right';
    ctx.textBaseline='middle';
    const ticks=max===0n?[0n]:[...new Set([0n,max/2n,max])];
    for(const tick of ticks){
      const line=y(tick);
      ctx.strokeStyle='#d4dfd0';
      ctx.beginPath();
      ctx.moveTo(left,line);
      ctx.lineTo(right,line);
      ctx.stroke();
      ctx.fillText(displayAmount(tick),left-7,line);
    }
    ctx.textBaseline='top';
    const step=Math.max(1,Math.ceil((labels.length-1)/Math.max(1,Math.floor((right-left)/55))));
    for(let index=0;index<labels.length;index+=step){
      ctx.textAlign=index===0?'left':'center';
      ctx.fillText(labels[index].to.slice(5).replace('-','/'),x(index),bottom+7);
    }
    series.forEach((work,index)=>{
      const color=colorFor(work.palette??index);
      ctx.strokeStyle=color;
      ctx.fillStyle=color;
      ctx.lineWidth=2;
      ctx.setLineDash(index>=chartColors.length?[5,4]:[]);
      ctx.beginPath();
      work.rows.forEach((row,i)=>i===0?ctx.moveTo(x(i),y(row[metric])):ctx.lineTo(x(i),y(row[metric])));
      ctx.stroke();
      if(work.rows.length===1){
        ctx.beginPath();
        ctx.arc(x(0),y(work.rows[0][metric]),4,0,Math.PI*2);
        ctx.fill();
      }
    });
  }
  new ResizeObserver(draw).observe(canvas);
  return (next,field)=>{
    inspect=null;tip.textContent='';series=next;
    metric=field;
    draw();
  };
}

export function initReactionHistory(panel){
  const find=selector=>panel.querySelector(selector);
  const work=find('#reaction-history-work'),group=find('#reaction-history-group'),sort=find('#reaction-history-sort');
  const from=find('#reaction-history-from'),to=find('#reaction-history-to'),metric=find('#reaction-history-metric');
  const status=find('#reaction-history-status'),scope=find('#reaction-history-scope');
  const table=find('#reaction-history-table'),plot=find('#reaction-history-plot'),chart=find('.reaction-history-chart');
  const chartMode=find('#reaction-history-mode'),comparison=find('#reaction-history-comparison'),legend=find('#reaction-history-legend');
  const workTable=find('#reaction-history-work-table'),drawComparison=makeComparisonChart(find('#reaction-history-canvas'));
  const summary=find('#reaction-history-summary'),adjustment=find('#reaction-history-adjustment');
  let controller,data,works=[];
  const muted=new Set(),trend=document.createElement('p'),csv=document.createElement('button');
  csv.type='button';csv.className='secondary';csv.textContent='CSVを保存';
  summary.after(trend,csv);
  const total=w=>w.rows.reduce((n,r)=>n+r.received,0n);
  function compare(rows,series,combined,start,end){
    const last=rows.at(-1).to;
    const shift=(date,n)=>new Date(Date.parse(date)-86400000*n).toISOString().slice(0,10);
    const counts=new Map();
    for(const point of combined?data.points:data.rows){
      counts.set(point.day,(counts.get(point.day)||0n)+BigInt(point.received));
    }
    const count=day=>day<data.startedOn?null:counts.get(day)??0n;
    const difference=n=>{
      const was=count(shift(last,n)),now=count(last);
      if(was==null||now==null)return '記録なし';
      return signedAmount(now-was)+' 件'+(was?' ('+Number((now-was)*1000n/was)/10+'%)':now?'（前回 0 件）':'');
    };
    trend.textContent=last+(last===data.today?'（本日途中）':'')+' の増加数　前日比 '+difference(1)+'　前週同曜日比 '+difference(7);
    if(combined){
      const days=(Date.parse(last)-Date.parse(rows[0].from))/86400000+1;
      const prevStart=shift(rows[0].from,days);
      const prev=prevStart<data.startedOn?[]:overviewSeries(data,works,prevStart,shift(rows[0].from,1),false);
      const scores=list=>list.map(total);
      const rank=(values,value)=>1+values.filter(n=>n>value).length;
      const before=scores(prev),current=scores(series);
      series.forEach((w,i)=>{
        w.rank=rank(current,current[i]);
        const delta=prev.length?rank(before,before[i])-w.rank:null;
        w.badge=w.rank+'位 '+(delta===null?'':delta===0?'→':delta>0?'↑'+delta:'↓'+(-delta));
      });
      trend.textContent+='　｜　順位は期間内の増加数順。矢印は直前の同じ日数との比較です。';
    }
    csv.onclick=()=>{
      const lines=[['作品','開始日','終了日','開始','増加','終了・現在','調整','期間順位']];
      for(const w of combined?series:[{title:work.selectedOptions[0].text,rows}])
        for(const row of w.rows)lines.push([w.title,row.from,row.to,row.opening,row.received,row.closing,row.adjustment,w.rank||'']);
      const body=lines.map(line=>line.map((v,i)=>'"'+(i===0&&/^\s*[=+@-]/.test(v)?"'":'')+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob(['\ufeff',body],{type:'text/csv;charset=utf-8'}));
      link.download='SPOOL-'+start+'_'+end+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    };
  }

  function renderSummary(rows){
    const first=rows[0],last=rows.at(-1);
    find('#reaction-history-period').textContent=rowLabel({from:first.from,to:last.to});
    find('#reaction-history-opening-label').textContent=first.baseline?'記録開始時点':'開始時点';
    find('#reaction-history-closing-label').textContent=last.today?'現在の累計':'終了時点の累計';
    find('#reaction-history-opening').textContent=displayAmount(first.opening)+' 件';
    find('#reaction-history-received').textContent=signedAmount(rows.reduce((sum,row)=>sum+row.received,0n))+' 件';
    find('#reaction-history-closing').textContent=displayAmount(last.closing)+' 件';
    const adjusted=rows.reduce((sum,row)=>sum+row.adjustment,0n);
    adjustment.hidden=adjusted===0n;
    adjustment.textContent=adjusted===0n?'':'期間内の累計の調整 '+signedAmount(adjusted)+' 件';
  }

  function renderWorkComparison(series){
    const sorted=[...series];
    if(sort.value==='increase')sorted.sort((a,b)=>a.rank-b.rank);
    if(sort.value==='oldest')sorted.reverse();
    workTable.tBodies[0].replaceChildren(...sorted.map(item=>{
      const row=document.createElement('tr'),name=document.createElement('th'),button=document.createElement('button');
      name.scope='row';
      button.type='button';
      button.className='secondary';
      button.textContent=workTitle(item);
      button.onclick=()=>{work.value=item.id;void load()};
      name.append(item.badge+' ',button);
      row.append(name);
      for(const value of [displayAmount(item.rows[0].opening),
        signedAmount(item.rows.reduce((sum,period)=>sum+period.received,0n)),displayAmount(item.rows.at(-1).closing)]){
        const cell=document.createElement('td');
        cell.textContent=value;
        row.append(cell);
      }
      return row;
    }));
  }

  function render(){
    if(!data)return;
    const start=from.value||data.startedOn,end=to.value||data.today;
    if(works.every(w=>muted.has(w.id)))muted.clear();
    const weekly=group.value==='week',combined=work.value===allWorks;
    const series=combined?overviewSeries(data,works,start,end,weekly):[];
    const rows=combined?sumSeries(series):groupDays(
      data.rows.filter(row=>row.day>=start && row.day<=end).sort((a,b)=>a.day.localeCompare(b.day)),weekly
    );
    summary.hidden=chart.hidden=table.hidden=rows.length===0;
    workTable.hidden=!combined||!rows.length;
    chartMode.closest('label').hidden=!combined;
    const overlay=combined && chartMode.value==='works' && rows.length>0;
    plot.hidden=overlay;
    comparison.hidden=!overlay;
    trend.hidden=csv.hidden=!rows.length;
    series.forEach((w,i)=>w.palette=i);
    drawComparison(overlay?series.filter(w=>!muted.has(w.id)):[],metric.value);
    if(!rows.length){
      status.textContent=start>end?'開始日を終了日以前にしてください。':'指定した期間の記録はありません。';
      return;
    }
    status.textContent=rows.length+(group.value==='week'?'週':'日')+'分を表示';
    compare(rows,series,combined,start,end);renderSummary(rows);
    if(combined)renderWorkComparison(series);
    legend.replaceChildren(...(overlay?series.map((item,index)=>{
      const entry=document.createElement('li'),key=document.createElement('span');
      key.style.backgroundColor=colorFor(index);
      const toggle=document.createElement('button');
      toggle.type='button';toggle.className='secondary';
      toggle.setAttribute('aria-pressed',String(!muted.has(item.id)));
      toggle.style.opacity=muted.has(item.id)?'.6':'1';
      toggle.append(key,document.createTextNode(workTitle(item)));
      toggle.onclick=()=>{
        if(muted.has(item.id))muted.delete(item.id);
        else if(series.some(w=>w.id!==item.id&&!muted.has(w.id)))muted.add(item.id);
        render();legend.children[index]?.querySelector('button').focus({preventScroll:true});
      };
      entry.append(toggle);
      return entry;
    }):[]));
    const highest=rows.reduce((max,row)=>row[metric.value]>max?row[metric.value]:max,1n);
    plot.replaceChildren(...rows.map(row=>{
      const point=document.createElement('li'),track=document.createElement('div'),bar=document.createElement('span');
      const label=document.createElement('small'),amount=document.createElement('strong');
      track.className='reaction-history-track';
      const value=row[metric.value];
      const caption=rowLabel(row)+' '+(metric.value==='received'?'増加 ':'終了・現在 ')+displayAmount(value)+'件';
      point.title=caption;
      point.setAttribute('aria-label',caption);
      bar.style.setProperty('--height',Number(value*10000n/highest)/100+'%');
      label.textContent=row.to.slice(5).replace('-','/');
      amount.textContent=displayAmount(value);
      track.append(bar);
      point.append(amount,track,label);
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
    trend.hidden=csv.hidden=true;csv.onclick=null;
    controller?.abort();
    controller=new AbortController();
    const current=controller;
    data=null;
    summary.hidden=table.hidden=chart.hidden=workTable.hidden=true;
    scope.textContent='';
    if(!work.value){status.textContent='記録を表示する作品がありません。';return}
    status.textContent='記録を読み込んでいます…';
    try{
      const path=work.value===allWorks?'/admin/reaction-overview':'/admin/reaction-history/'+encodeURIComponent(work.value);
      const response=await eventRequest(path,{signal:current.signal});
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
  find('#reaction-history-refresh').addEventListener('click',refreshWorks);
  for(const control of [group,sort,metric,chartMode,from,to])control.addEventListener('change',render);
  find('#reaction-history-clear').addEventListener('click',()=>{from.value='';to.value='';render()});
  for(const button of panel.querySelectorAll('[data-reaction-period]')){
    button.addEventListener('click',()=>{
      if(!data)return;
      const start=new Date(data.today+'T00:00:00Z');
      start.setUTCDate(start.getUTCDate()-Number(button.dataset.reactionPeriod)+1);
      const day=start.toISOString().slice(0,10);
      from.value=day<data.startedOn?data.startedOn:day;
      to.value=data.today;
      render();
    });
  }

  async function refreshWorks(){
    muted.clear();trend.hidden=csv.hidden=true;csv.onclick=null;
    controller?.abort();
    const current=new AbortController();
    controller=current;
    data=null;
    work.disabled=true;
    summary.hidden=table.hidden=chart.hidden=workTable.hidden=true;
    scope.textContent='';
    status.textContent='作品を読み込んでいます…';
    try{
      const selected=work.value;
      const response=await eventRequest('/admin/reaction-history',{signal:current.signal});
      if(current.signal.aborted)return;
      works=response.works;
      work.replaceChildren(...(works.length?[new Option('全作品',allWorks)]:[]),
        ...works.map(item=>new Option(workTitle(item),item.id)));
      if(works.some(item=>item.id===selected))work.value=selected;
      work.disabled=false;
      void load();
    }catch(error){
      if(!current.signal.aborted)status.textContent=error.message||'作品を読み込めませんでした。';
    }
  }
  return refreshWorks;
}
