import {unwrap,islands} from './unwrap.js';
import {downloadBlob} from './project.js';
import * as THREE from 'three';
export function putUV(entry,values){
  const mesh=entry.mesh;
  if(values)mesh.geometry.setAttribute('uv',new THREE.BufferAttribute(values,2));
  else mesh.geometry.deleteAttribute('uv');
  entry.uvEdited=!!values;
}
export function setupUV(select,state,save,notify,apply){
  const area=select('#uv-canvas'),ctx=area.getContext('2d'),panel=select('#uv-panel');
  let drag;
  const size=area.width;
  function vertices(entry){
    const {selected}=state();
    const indices=[];
    if(selected.size){
      for(const f of selected.get(entry)||[])indices.push(f*3,f*3+1,f*3+2);
    }else for(let i=0;i<entry.count*3;i++)indices.push(i);
    return indices;
  }
  const part=select('#uv-part'),message=select('#uv-message');
  let current,stroke,cache,mode='brush',preview;
  const buttons=panel.querySelectorAll('[data-uv-mode]');
  const tips={brush:'なぞって着色',fill:'区画を押して一括着色',erase:'なぞって消去',select:'押して面を選択',island:'押して区画を選択',move:'頂点をドラッグして移動'};
  function setTool(value){
    mode=value;
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.uvMode===mode));
    const info=current?.mesh.geometry.attributes.uv?'UVあり':preview?.info;
    message.textContent=preview?.error&&!current?.mesh.geometry.attributes.uv?preview.error:(info?info+'　':'')+tips[mode];
  }
  for(const b of buttons)b.onclick=()=>setTool(b.dataset.uvMode);
  select('#uv-advanced').ontoggle=e=>{
    if(!e.target.open&&['select','island','move'].includes(mode))setTool('brush');
  };
  // Keep the generated chart separate until a paint or UV edit is made.
  function coordinates(entry){
    if(!entry)return;
    const geometry=entry.mesh.geometry;
    if(geometry.attributes.uv)return geometry.attributes.uv;
    if(preview?.position!==geometry.attributes.position){
      preview={position:geometry.attributes.position};
      try{
        const result=unwrap(entry,false);
        preview.uv=new THREE.BufferAttribute(result.values,2);
        preview.info=result.count.toLocaleString()+' 区画を自動展開';
      }catch(error){preview.error=error.message;}
    }
    return preview.uv;
  }
  function draw(canvas,entry,values,highlight){
    const c=canvas.getContext('2d'),w=canvas.width;
    const chosen=state().selected.get(entry);
    c.fillStyle='#15332c';c.fillRect(0,0,w,w);
    c.lineWidth=w/900;
    for(let f=0;f<entry.count;f++){
      c.beginPath();
      for(let j=0;j<3;j++){
        const k=f*6+2*j;
        c[j?'lineTo':'moveTo'](values[k]*w,(1-values[k+1])*w);
      }
      c.closePath();
      const marked=highlight&&chosen?.has(f);
      c.fillStyle=entry.paint.get(f)?.hex??'#395b50';c.fill();
      c.strokeStyle=marked?'#ffda46':'#b5facd';c.lineWidth=w/(marked?220:950);c.stroke();
    }
  }
  function render(){
    if(!panel.open){current=preview=cache=drag=stroke=null;return;}
    const {entry}=state();
    const parts=select('#parts');
    if(current!==entry){
      current=entry;preview=cache=stroke=drag=null;mode="brush";
      part.replaceChildren(...[...parts.options].map(o=>new Option(o.text,o.value)));
      part.selectedIndex=parts.selectedIndex;
      select('#uv-part-row').hidden=parts.options.length<2;
    }
    ctx.fillStyle='#15332c';ctx.fillRect(0,0,size,size);
    if(!entry)return;
    const uv=coordinates(entry);
    setTool(mode);
    if(!uv){
      ctx.fillStyle='white';ctx.font='22px sans-serif';ctx.fillText('詳細から平面投影をお試しください',28,52);return;
    }
    if(cache?.uv!==uv)cache=null;
    draw(area,entry,drag?.values??uv.array,true);
  }
  part.onchange=()=>{
    select('#parts').selectedIndex=part.selectedIndex;
    select('#parts').dispatchEvent(new Event('change'));
  };
  select('#unwrap').onclick=()=>{
    const {entry,busy}=state();
    if(!entry||busy||stroke||drag)return;
    try{
      const result=unwrap(entry,select('#unwrap-mode').value==='tri');
      commit(entry,result.values,'UV展開');
      setTool('brush');
      message.textContent=result.count.toLocaleString()+' 区画に展開しました。色を選んで展開図をなぞってください。';
    }catch(error){notify(error.message,true);}
  };
  select('#uv-png').onclick=()=>{
    const {entry}=state();
    const uv=coordinates(entry);
    if(!uv)return notify('先にUV展開してください。',true);
    const out=document.createElement('canvas');out.width=out.height=2048;
    draw(out,entry,uv.array,false);
    out.toBlob(blob=>blob?downloadBlob(blob,'UV-layout.png'):notify('PNGを作成できませんでした。',true));
  };
  // Spatial bins keep repeated pen samples independent of the full face count.
  function locate(entry,u,v){
    if(u<0||v<0||u>1||v>1)return -1;
    const uv=coordinates(entry);
    const bin=x=>Math.min(23,Math.max(0,Math.floor(24*x)));
    if(cache?.uv!==uv){
      cache={uv,bins:Array.from({length:576},()=>[]),wide:[]};
      for(let f=0;f<entry.count;f++){
        const i=f*3;
        const a=uv.getX(i),b=uv.getX(i+1),c=uv.getX(i+2),d=uv.getY(i),e=uv.getY(i+1),h=uv.getY(i+2);
        const x=bin(Math.min(a,b,c)),y=bin(Math.min(d,e,h)),r=bin(Math.max(a,b,c)),t=bin(Math.max(d,e,h));
        if((r-x+1)*(t-y+1)>32){cache.wide.push(f);continue;}
        for(let j=y;j<=t;j++)for(let k=x;k<=r;k++)cache.bins[j*24+k].push(f);
      }
    }
    for(const faces of [cache.bins[bin(v)*24+bin(u)],cache.wide])for(const f of faces){
      const i=f*3,x=uv.getX(i),y=uv.getY(i),a=uv.getX(i+1)-x,b=uv.getY(i+1)-y,c=uv.getX(i+2)-x,d=uv.getY(i+2)-y;
      const det=a*d-b*c;
      if(Math.abs(det)<1e-15)continue;
      const s=((u-x)*d-(v-y)*c)/det,t=((v-y)*a-(u-x)*b)/det;
      if(s>=-1e-7&&t>=-1e-7&&s+t<=1.0000001)return f;
    }
    return -1;
  }
  function sample(e){
    const [u,v]=at(e),{entry,last,faces}=stroke;
    const [x,y]=last??[u,v];
    const steps=Math.min(512,Math.max(1,Math.ceil(Math.hypot(u-x,v-y)*size)));
    for(let n=1;n<=steps;n++){
      const f=locate(entry,x+(u-x)*n/steps,y+(v-y)*n/steps);
      if(f<0||faces.has(f))continue;
      faces.add(f);
      const uv=cache.uv;
      ctx.beginPath();
      for(let i=f*3;i<f*3+3;i++)ctx[i===f*3?'moveTo':'lineTo'](uv.getX(i)*size,(1-uv.getY(i))*size);
      ctx.fillStyle=stroke.mode==='erase'?'#395b50':select('#color').value;ctx.fill();
    }
    stroke.last=[u,v];
  }
  function startPainting(e,entry,uv){

    if(mode==='brush'||mode==='erase'){
      stroke={entry,id:e.pointerId,mode,faces:new Set(),uv};
      area.setPointerCapture(e.pointerId);sample(e);return;
    }
    const hit=locate(entry,...at(e));
    if(hit<0)return;
    const faces=new Set([hit]);
    if(mode!=='select'){
      if(entry.count>150000)return notify('区画操作は1パーツ15万面までです。',true);
      cache.groups??=islands(entry,null,uv);
      cache.groups.forEach((g,f)=>{if(g===cache.groups[hit])faces.add(f);});
    }
    apply(entry,faces,mode,e.shiftKey,uv);
  }
  function commit(entry,after,label='UV編集'){
    if(!after.every(Number.isFinite))return notify('座標が範囲外です。',true);
    const src=entry.mesh.geometry.attributes.uv;
    let before;
    if(src){before=new Float32Array(src.count*2);for(let i=0;i<src.count;i++){before[i*2]=src.getX(i);before[i*2+1]=src.getY(i);}}
    save({label,uv:true,entry,before,after,length:1,weight:entry.count*4});
    render();
  }
  function edit(action){
    const {entry,busy}=state();
    if(!entry||busy)return;
    const geo=entry.mesh.geometry;
    const uv=coordinates(entry);
    const indices=vertices(entry);
    if(!indices.length)return notify('一覧のパーツと選択した面を合わせてください。',true);
    const values=new Float32Array(entry.count*6);
    if(uv)for(let i=0;i<uv.count;i++){values[i*2]=uv.getX(i);values[i*2+1]=uv.getY(i);}
    if(action==='project'){
      geo.computeBoundingBox();
      const {min,max}=geo.boundingBox;
      const [a,b]=select('#uv-axis').value.split('');
      const p=new THREE.Vector3();
      for(const i of indices){
        p.fromBufferAttribute(geo.attributes.position,i);
        values[i*2]=(p[a]-min[a])/(max[a]-min[a]||1);
        values[i*2+1]=(p[b]-min[b])/(max[b]-min[b]||1);
      }
    }else{
      if(!uv)return notify('先に平面投影してください。',true);
      const [dx,dy,scale,deg]=['u','v','scale','angle'].map(id=>select('#uv-'+id).valueAsNumber);
      if(![dx,dy,scale,deg].every(x=>Number.isFinite(x)&&Math.abs(x)<=10000)||scale===0)return notify('UVの数値を確認してください。',true);
      const rad=deg*Math.PI/180,s=Math.sin(rad)*scale,c=Math.cos(rad)*scale;
      for(const i of indices){
        const x=values[i*2]-.5,y=values[i*2+1]-.5;
        values[i*2]=.5+x*c-y*s+dx;values[i*2+1]=.5+x*s+y*c+dy;
      }
    }
    commit(entry,values);
  }
  select('#uv-project').onclick=()=>edit('project');
  select('#uv-transform').onclick=()=>edit('transform');
  panel.ontoggle=render;
  select('#parts').addEventListener('change',render);
  function at(e){
    const r=area.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width,1-(e.clientY-r.top)/r.height];
  }
  area.onpointerdown=e=>{
    const {entry,busy}=state();
    const uv=coordinates(entry);
    if(busy||drag||stroke||!e.isPrimary||e.button!==0)return;
    if(!uv)return notify('先にUV展開してください。',true);
    if(mode!=='move')return startPainting(e,entry,uv);
    const indices=vertices(entry),[u,v]=at(e);
    let best=.055,hit;
    for(const i of indices){
      const d=Math.hypot(uv.getX(i)-u,uv.getY(i)-v);
      if(d<best){best=d;hit=i;}
    }
    if(hit===undefined)return;
    const targets=indices.filter(i=>uv.getX(hit)===uv.getX(i)&&uv.getY(hit)===uv.getY(i));
    drag={entry,indices,targets,values:Float32Array.from(uv.array),id:e.pointerId};
    area.setPointerCapture(e.pointerId);
  };
  area.onpointermove=e=>{
    if(stroke?.id===e.pointerId)return sample(e);
    if(drag?.id!==e.pointerId)return;
    const [u,v]=at(e);
    for(const i of drag.targets){drag.values[i*2]=u;drag.values[i*2+1]=v;}
    render();
  };
  area.onpointerup=e=>{
    if(stroke?.id===e.pointerId){
      sample(e);
      const {entry,faces,mode,uv}=stroke;stroke=null;
      if(entry===state().entry&&uv===coordinates(entry)&&!state().busy&&faces.size)apply(entry,faces,mode,false,uv);
      render();return;
    }
    if(drag?.id!==e.pointerId)return;
    const {entry,values}=drag;drag=null;
    if(entry===state().entry && !state().busy)commit(entry,values);
  };
  area.onpointercancel=area.onlostpointercapture=e=>{
    if(e.pointerId===drag?.id||e.pointerId===stroke?.id){drag=stroke=null;render();}
  };
  return render;
}
