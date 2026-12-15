import {downloadBlob} from './project.js';
import {unzipSync,strFromU8} from 'three/addons/libs/fflate.module.js';

export function parseSlice(text){
  const timed=text.match(/^;\s*(?:estimated printing time[^=]*=|model printing time:|total estimated time:)\s*([^\r\n;]+)/im);
  let minutes=0;
  if(timed) for(const [,n,unit] of timed[1].matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi)) minutes+=Number(n)*({d:1440,h:60,m:1,s:1/60})[unit.toLowerCase()];
  if(!minutes)minutes=Number(text.match(/^;\s*TIME:\s*([\d.]+)/im)?.[1]||0)/60;
  const weights=(text.match(/^;\s*filament used \[g\]\s*[:=]\s*([\d.,\t ]+)/im)?.[1]||'').trim().split(',').map(Number);
  if(weights.some(n=>!Number.isFinite(n)||n<0)||weights.length>64)throw Error('材料の重量データを確認してください。');
  let changes=0,last;
  for(const [,n] of text.matchAll(/^T(\d+)\s*(?:;[^\r\n]*)?$/gm)){
    if(+n>=64)continue;
    if(last!==undefined&&last!==n)changes++;
    last=n;
  }
  return {minutes:Math.ceil(minutes),weights,changes};
}
export function plan(select,getData,name,notify) {
  let weights=[],data,readId=0;
  function reset(){
    readId++;
    data=null;
    weights=[];
    rows.replaceChildren();
    report.textContent='';
    select('#minutes').value='0';
    select('#job-name').value='';
    select('#slice-info').textContent='';
  }
  const report=select('#cost-report'),rows=select('#ams-rows');
  const number=id=>select('#'+id).valueAsNumber;
  function update(){
    const total=weights.reduce((x,y)=>x+y,0);
    const cost=total/1000*number('price'),power=number('minutes')/60*number('watts')/1000*number('tariff');
    const used=new Map();
    for(const [i,row] of [...rows.children].entries()){
      const id=row.querySelector('select').value;
      if(id&&weights[i]>0)used.set(id,(used.get(id)||0)+weights[i]);
    }
    const alerts=[];
    for(const [id,grams] of used){
      const item=data?.items.find(x=>x.id===id);
      if(item && grams>item.remaining)alerts.push(item.name+' が '+(grams-item.remaining).toFixed(1)+' g 不足');
    }
    if([cost,power].some(n=>!Number.isFinite(n)||n<0))report.textContent='単価・時間・消費電力を確認してください。';
    else report.textContent=total.toFixed(2)+' g ／ 材料 '+cost.toFixed(1)+' 円 ＋ 電気 '+power.toFixed(1)+' 円 ＝ 約 '+(cost+power).toFixed(1)+' 円'+(alerts.length?'\n'+alerts.join('\n'):'');
    return {used,alerts};
  }
  function build(){
    data=getData();rows.replaceChildren();
    weights.forEach((g,i)=>{
      const label=document.createElement('label');
      label.textContent='T'+i+'　'+g+' g';
      const input=document.createElement('select');
      input.add(new Option('フィラメントを割り当てる',''));
      for(const item of data?.items||[]){
        if(!item.id || !Number.isFinite(item.remaining) || item.inventoryStatus && item.inventoryStatus!=='owned'|| !/^#[a-f0-9]{6}$/i.test(item.color))continue;
        input.add(new Option(item.color+' '+item.name+' ('+item.remaining+' g)',item.id));
      }
      input.onchange=update;label.append(input);rows.append(label);
    });
    update();
  }
  for(const id of ['minutes','watts','price','tariff'])select('#'+id).oninput=update;
  select('#refresh-stock').onclick=build;
  select('#slice-file').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file)return;
    const current=++readId;
    weights=[];data=null;rows.replaceChildren();report.textContent='';
    select('#minutes').value='0';
    select('#slice-info').textContent='読み込み中…';
    try{
      if(file.size>160*1024**2)throw Error('160 MB以下のファイルを指定してください。');
      let text;
      if(/\.3mf$/i.test(file.name)){
        let size=0;
        const zip=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{
          if(!/\.gcode$/i.test(f.name))return false;
          if((size+=f.originalSize)>160*1024**2)throw Error('展開後のG-codeが大きすぎます。');
          return true;
        }});
        if(Object.keys(zip).length!==1)throw Error('1プレート分のG-codeを選んでください。');
        text=strFromU8(Object.values(zip)[0]);
      }else text=await file.text();
      if(current!==readId)return;
      const result=parseSlice(text);
      if(!result.minutes && !result.weights.some(Boolean))throw Error('時間または重量を取得できません。');
      weights=result.weights;
      select('#minutes').value=String(result.minutes);
      select('#slice-info').textContent=file.name+' ／ T番号の切り替え '+result.changes+' 回'+(!result.minutes?' ／ 時間不明、入力が必要です':'')+(!weights.some(Boolean)?' ／ 重量不明、材料費を含みません':'');
      build();
    }catch(error){if(current!==readId)return;weights=[];rows.replaceChildren();report.textContent='';select('#slice-info').textContent=error.message;}
  };
  function output(consume){
    try {
      if(!data || data!==getData() || !weights.some(Boolean))throw Error('在庫JSONと重量付きG-codeを読み込み、一覧を更新してください。');
      const {used,alerts}=update();
      if(weights.some((g,i)=>g>0 && !rows.children[i].querySelector('select').value))throw Error('すべての使用材料を割り当ててください。');
      if(consume && alerts.length)throw Error('在庫不足です。割り当てを確認してください。');
      const copy=structuredClone(data);
      const selected=copy.items.filter(x=>used.has(x.id));
      if(selected.length!==used.size || !selected.length)throw Error('在庫のIDを確認してください。');
      const now=new Date();
      const date=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
      if(consume){
        if(!confirm('印刷済みの使用量を引いた在庫のコピーを作成します。元ファイルは変更されません。'))return;
        for(const item of selected)item.remaining=Number((item.remaining-used.get(item.id)).toFixed(3));
      }else{
        const minutes=number('minutes');
        if(!Number.isInteger(minutes)||minutes<0||minutes>60000)throw Error('印刷時間は0〜60,000分の整数で指定してください。');
        const filaments=selected.map(item=>({color:item.color,name:String(item.colorName||item.color).slice(0,70),type:String(item.material||'').slice(0,40)}));
        copy.reservations??=[];
        if(copy.reservations.length>=2000)throw Error('予約の上限です。');
        copy.reservations.push({id:crypto.randomUUID(),title:(select('#job-name').value.trim()||name()||'モデル着色').slice(0,100),tags:[],registeredDate:date,deadline:'',weekday:'日月火水木金土'[now.getDay()],className:'',desiredColor:filaments.map(f=>f.name).join(' / ').slice(0,200),colorPreference:'specified',color:filaments[0].color,requestedFilaments:filaments,printStatus:'印刷予定',printMinutes:minutes});
      }
      copy.savedAt=now.toISOString();
      downloadBlob(new Blob([JSON.stringify(copy)],{type:'application/json'}),consume?'SPOOL-after-print.json':'SPOOL-with-booking.json');
      notify('更新したコピーを出力しました。元の在庫には反映していません。');
    }catch(error){notify(error.message,true);}
  }
  select('#booking-copy').onclick=()=>output(false);
  select('#consume-copy').onclick=()=>output(true);
  return {reset,invalidate(){data=null;rows.replaceChildren();update();}};
}
