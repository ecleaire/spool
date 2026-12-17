import * as T from 'three';
import {setFace,groupFaces} from './models.js';
import {plainFinish} from './project.js';

export function studio($,state,redraw,notify){
  const hidden=new Set(),edges=new Map(),offsets=new Map();
  const solo=$('#solo-selection'),explode=$('#explode'),axis=$('#clip-axis'),lines=$('#edge-lines');
  const pink=new T.MeshBasicMaterial({color:0xff3981,side:T.DoubleSide});
  const lineMat=new T.LineBasicMaterial({color:0x203c49,transparent:true,opacity:.85});
  const cut=new T.Plane();
  const buttons=[...document.querySelectorAll('[data-view]')];
  for(const original of buttons){
    const b=document.createElement('button');
    b.textContent=original.textContent;b.onclick=()=>original.click();$('#fast-views').append(b);
  }
  // Extract creases and outer edges separately for each visible paint/material group.
  function outline(entry){
    const geometry=entry.mesh.geometry,positions=geometry.attributes.position;
    const buckets=new Map();
    for(let f=0;f<entry.count;f++){
      const id=entry.paint.get(f)?.hex??entry.base[f];
      if(!buckets.has(id))buckets.set(id,[]);
      buckets.get(id).push(f*3,f*3+1,f*3+2);
    }
    const segments=[];
    const temp=new T.BufferGeometry();
    temp.setAttribute('position',positions);
    for(const indices of buckets.values()){
      temp.setIndex(indices);
      const lines=new T.EdgesGeometry(temp,25);
      const a=lines.attributes.position.array;
      for(let i=0;i<a.length;i++)segments.push(a[i]);
      lines.dispose();
    }
    temp.dispose();
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(segments,3));
    return new T.LineSegments(g,lineMat);
  }
  function clearEdges(){
    for(const line of edges.values())line.geometry.dispose();
    edges.clear();
  }
  function reset(){
    hidden.clear();clearEdges();offsets.clear();solo.checked=lines.checked=false;
    $('#uncolored').checked=$('#clip-side').checked=false;
    axis.value='';explode.value=$('#clip-offset').value='0';
    refreshList();redraw();
  }
  function refreshList(){
    const {stack}=state(),list=$('#part-checks');
    list.replaceChildren();
    stack?.parts.forEach((e,k)=>{
      const l=document.createElement('label'),c=document.createElement('input');
      c.type='checkbox';c.checked=!hidden.has(e);
      c.onchange=()=>{if(c.checked)hidden.delete(e);else hidden.add(e);redraw();};
      l.append(c,' '+$('#parts').options[k].text);list.append(l);
    });
  }
  $('#view-default').onclick=reset;
  $('#show-parts').onclick=()=>{hidden.clear();solo.checked=false;refreshList();redraw();};
  $('#only-part').onclick=()=>{
    const {stack}=state();if(!stack)return;
    hidden.clear();stack.parts.forEach((e,i)=>{if(i!==$('#parts').selectedIndex)hidden.add(e);});
    refreshList();redraw();
  };
  $('#studio-view').oninput=redraw;
  solo.onchange=()=>{
    if(solo.checked&&!state().selected.size){solo.checked=false;notify('先に面を選択してください。');}
    redraw();
  };
  function plane(){
    if(!axis.value)return null;
    const side=$('#clip-side').checked?-1:1;
    cut.normal.set(0,0,0)[axis.value.toLowerCase()]=side;
    cut.constant=-side*Number($('#clip-offset').value)/100;
    return cut;
  }
  function visible(entry,f){
    const {selected}=state();
    return !hidden.has(entry)&&(!solo.checked||!selected.size||selected.get(entry)?.has(f));
  }
  function offset(e,i,n){
    if(!offsets.has(e)){
      const center=new T.Box3().setFromObject(e.mesh).getCenter(new T.Vector3());
      const angle=i*Math.PI*2/n;
      center.add(new T.Vector3(Math.cos(angle),Math.sin(angle),0).multiplyScalar(.3));
      offsets.set(e,center.normalize());
    }
    return offsets.get(e);
  }
  // Temporary visibility, transforms and groups are shared by drawing and hit testing only.
  function view(fn,display=false){
    const {stack,scene,renderer,selected,overlay}=state();
    if(!stack)return fn();
    const saved=[],clips=renderer.clippingPlanes,highlight=overlay.visible;
    const isolate=solo.checked&&selected.size,spread=Number(explode.value)/100;
    if(!selected.size)solo.checked=false;
    const clipping=plane();
    if(!clipping&&!hidden.size&&!isolate&&!spread&&!(display&&(lines.checked||$('#uncolored').checked)))return fn();
    scene.updateMatrixWorld(true);
    try{
      if(clipping)renderer.clippingPlanes=[clipping];
      if(hidden.size||spread||isolate)overlay.visible=false;
      stack.parts.forEach((e,i)=>{
        const m=e.mesh,g=m.geometry,old=m.material,mask=m.layers.mask,groups=g.groups;
        const pos=spread?m.position.clone():null;
        let line;
        saved.push(()=>{
          if(line)m.remove(line);
          if(pos)m.position.copy(pos);
          m.layers.mask=mask;g.groups=groups;m.material=old;
        });
        if(hidden.has(e)||(isolate&&!selected.has(e))){m.layers.mask=0;return;}
        if(spread&&stack.parts.length>1){
          const dir=offset(e,i,stack.parts.length).clone().multiplyScalar(spread*1.35);
          const inv=new T.Matrix4().copy(m.parent.matrixWorld).invert();
          m.position.add(dir.applyMatrix4(inv).sub(new T.Vector3().applyMatrix4(inv)));
        }
        if(isolate){
          const faces=selected.get(e);g.groups=[];
          for(const group of groups){
            let run;
            for(let j=group.start;j<group.start+group.count;j+=3){
              if(!faces.has(e.index[j]/3)){run=null;continue;}
              if(!run){run={start:j,count:0,materialIndex:group.materialIndex};g.groups.push(run);}
              run.count+=3;
            }
          }
        }
        if(display&&$('#uncolored').checked)m.material=old.map((mat,j)=>j<e.materials.length?pink:mat);
        if(display&&lines.checked&&!isolate){
          if(!edges.has(e))edges.set(e,outline(e));
          line=edges.get(e);m.add(line);
        }
      });
      scene.updateMatrixWorld(true);
      return fn();
    }finally{
      for(const undo of saved)undo();
      renderer.clippingPlanes=clips;overlay.visible=highlight;
      scene.updateMatrixWorld(true);
    }
  }
  function snapshot(target,w,h){
    const {canvas,overlay,render,flush}=state();
    const old=overlay.visible;overlay.visible=false;
    try{
      flush();render();
      target.width=w;target.height=h;
      const ctx=target.getContext('2d'),scale=Math.min(w/canvas.width,h/canvas.height);
      ctx.fillStyle=$('#background').value;ctx.fillRect(0,0,w,h);
      ctx.drawImage(canvas,(w-canvas.width*scale)/2,(h-canvas.height*scale)/2,canvas.width*scale,canvas.height*scale);
    }finally{overlay.visible=old;}
  }
  function preview(target,session){
    const {stack}=state();
    if(!stack||session&&session.stack!==stack)return;
    const edits=[],touched=new Set();
    try{
      for(const [k,e] of stack.parts.entries()){
        for(let f=0;f<e.count;f++){
          if(!session&&!e.paint.has(f))continue;
          const before=e.paint.get(f);
          let after;
          if(session){
            const hex=session.targets.get(session.colors[k][f]);
            if(!hex||!session.editable[k][f])continue;
            after={hex,finish:plainFinish(before?.finish??0)};
          }
          edits.push([e,f,before]);touched.add(e);setFace(e,f,after);
        }
        if(touched.has(e))groupFaces(e);
      }
      snapshot(target,target.width,target.height);
    }finally{
      for(const [e,f,before] of edits)setFace(e,f,before);
      for(const e of touched)groupFaces(e);
      redraw();
    }
  }
  const wipe=$('#wipe-position');
  wipe.oninput=()=>$('#wipe-after').style.clipPath='inset(0 0 0 '+wipe.value+'%)';
  $('#wipe-open').onclick=()=>{
    const {stack,canvas}=state();if(!stack)return;
    const w=900,h=Math.min(1100,Math.round(w*canvas.height/canvas.width));
    snapshot($('#wipe-after'),w,h);
    const original=$('#wipe-before');original.width=w;original.height=h;
    preview(original);wipe.oninput();$('#wipe').showModal();
  };
  const tools=$('.mode'),base=[...tools.querySelectorAll('[data-mode]')];
  const choice=$('#tool-choice');
  for(const b of base)choice.add(new Option(b.textContent,b.dataset.mode));
  const key='spool-tool-order';
  try{
    const order=JSON.parse(localStorage.getItem(key));
    if(Array.isArray(order))for(const name of order){
      const b=base.find(x=>x.dataset.mode===name);if(b)tools.append(b);
    }
  }catch{}
  function move(d){
    const b=base.find(x=>x.dataset.mode===choice.value);
    if(!d)tools.append(...base);
    else if(d<0)b.previousElementSibling?.before(b);
    else b.nextElementSibling?.after(b);
    try{localStorage.setItem(key,JSON.stringify([...tools.children].map(x=>x.dataset.mode)));}catch{}
  }
  $('#tool-left').onclick=()=>move(-1);$('#tool-right').onclick=()=>move(1);$('#tool-reset').onclick=()=>move(0);
  $('#fast-mirror').onchange=()=>$('#mirror').checked=$('#fast-mirror').checked;
  $('#mirror').onchange=()=>$('#fast-mirror').checked=$('#mirror').checked;
  return {view,plane,reset,visible,preview,snapshot,clearEdges};
}
