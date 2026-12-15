import * as THREE from 'three';
export function putUV(entry,values){
  const mesh=entry.mesh;
  if(values)mesh.geometry.setAttribute('uv',new THREE.BufferAttribute(values,2));
  else mesh.geometry.deleteAttribute('uv');
  entry.uvEdited=!!values;
}
export function setupUV(select,state,save,notify){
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
  function render(){
    if(!panel.open)return;
    const entry=state().entry;
    ctx.fillStyle='#15332c';ctx.fillRect(0,0,size,size);
    if(!entry)return;
    const uv=drag?.values??entry.mesh.geometry.attributes.uv?.array;
    if(!uv){
      ctx.fillStyle='white';ctx.font='22px sans-serif';ctx.fillText('平面投影でUVを作成',28,52);return;
    }
    ctx.lineWidth=1;ctx.strokeStyle='#477263';ctx.beginPath();
    for(let n=1;n<8;n++){
      const x=n*size/8;
      ctx.moveTo(x,0);ctx.lineTo(x,size);ctx.moveTo(0,x);ctx.lineTo(size,x);
    }
    ctx.stroke();
    const indices=drag?.indices??vertices(entry);
    ctx.strokeStyle='#b5facd';ctx.beginPath();
    for(let j=0;j<indices.length;j+=3){
      for(let k=0;k<3;k++){
        const i=indices[j+k]*2;
        ctx[k?'lineTo':'moveTo'](uv[i]*size,(1-uv[i+1])*size);
      }
      ctx.closePath();
    }
    ctx.stroke();
  }
  function commit(entry,after){
    if(!after.every(Number.isFinite))return notify('座標が範囲外です。',true);
    const src=entry.mesh.geometry.attributes.uv;
    let before;
    if(src){before=new Float32Array(src.count*2);for(let i=0;i<src.count;i++){before[i*2]=src.getX(i);before[i*2+1]=src.getY(i);}}
    save({label:'UV編集',uv:true,entry,before,after,length:1,weight:entry.count*4});
    render();
  }
  function edit(action){
    const {entry,busy}=state();
    if(!entry||busy)return;
    const geo=entry.mesh.geometry;
    const uv=geo.attributes.uv;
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
    const uv=entry?.mesh.geometry.attributes.uv;
    if(!uv||busy||drag)return;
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
    if(drag?.id!==e.pointerId)return;
    const [u,v]=at(e);
    for(const i of drag.targets){drag.values[i*2]=u;drag.values[i*2+1]=v;}
    render();
  };
  area.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    const {entry,values}=drag;drag=null;
    if(entry===state().entry && !state().busy)commit(entry,values);
  };
  area.onpointercancel=()=>{drag=null;render();};
  return render;
}
