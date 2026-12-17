import {Vector2,Vector3} from 'three';
import {sampleFace} from './models.js';
import {plainFinish,usesSource} from './project.js';

function faceColor(entry,face){
  const paint=entry.paint.get(face);
  if(paint&&!usesSource(paint.finish))return paint.hex;
  const map=entry.materials[entry.base[face]].map;
  const key=map?.channel===1?'uv1':'uv';
  const attr=entry.mesh.geometry.attributes[key];
  if(!map||!attr)return sampleFace(entry,face);
  const hit={point:new Vector3(),[key]:new Vector2()};
  for(let i=face*3;i<face*3+3;i++){
    hit.point.add(entry.mesh.getVertexPosition(i,new Vector3()));
    hit[key].add(new Vector2().fromBufferAttribute(attr,i));
  }
  hit[key].multiplyScalar(1/3);
  entry.mesh.localToWorld(hit.point.multiplyScalar(1/3));
  return sampleFace(entry,face,hit);
}

function owner(stack,k,face){
  for(let n=stack.layers.length-1;n>=0;n--){
    const layer=stack.layers[n];
    if(layer.visible&&layer.maps[k][face])return layer;
  }
  return stack.current;
}

export function setupRemap(select,state,parseHex,commit){
  const dialog=select('#remap'),list=select('#map-list'),status=select('#map-status');
  const apply=select('#map-apply'),search=select('#map-search'),tools=select('#map-tools');
  const size=24;
  let session,frame;
  dialog.onclose=()=>{if(dialog.open)return;session=null;list.replaceChildren();};
  select('#map-close').onclick=()=>dialog.close();
  select('#map-open').onclick=async()=>{
    const {stack,revision,color,busy}=state();
    if(!stack||busy||dialog.open)return;
    const s=session={stack,revision,active:stack.active,colors:[],editable:[],rows:[],page:0,targets:new Map(),locked:0};
    tools.hidden=true;apply.disabled=true;search.value='';list.replaceChildren();
    status.textContent='モデルの色を集計中…';
    dialog.showModal();
    const counts=new Map();
    let start=performance.now(),total=0;
    for(const [k,e] of stack.parts.entries()){
      const colors=[];
      s.colors.push(colors);s.editable.push(new Uint8Array(e.count));
      for(let f=0;f<e.count;f++){
        if(++total%256===0&&performance.now()-start>18){
          status.textContent=total.toLocaleString()+' 面を集計中…';
          await new Promise(requestAnimationFrame);
          if(session!==s||!dialog.open)return;
          start=performance.now();
        }
        const hex=faceColor(e,f),layer=owner(stack,k,f);
        colors.push(hex);
        const row=counts.get(hex)??{hex,count:0,editable:0};
        row.count++;
        if(layer.visible&&!layer.locked){row.editable++;s.editable[k][f]=1;}
        else s.locked++;
        counts.set(hex,row);
      }
    }
    s.rows=[...counts.values()].sort((a,b)=>b.count-a.count);
    s.filtered=s.rows;
    select('#map-all').textContent='全色を '+color.toUpperCase()+' に';
    select('#map-all').onclick=()=>{
      s.targets.clear();
      for(const r of s.rows)if(r.editable&&r.hex!==color)s.targets.set(r.hex,color);
      render();
    };
    tools.hidden=false;render();
  };
  function update(){
    const s=session;
    const valid=!list.querySelector('[aria-invalid=true]');
    status.textContent=valid?s.rows.length.toLocaleString()+' 色中 '+s.targets.size.toLocaleString()+' 色を変更'+(s.locked?'（保護 '+s.locked.toLocaleString()+' 面）':''):'HEXを #FF8040 または #F80 の形式で入力してください。';
    apply.disabled=!valid||!s.targets.size;
    select('#map-prev').disabled=!valid||!s.page;
    select('#map-next').disabled=!valid||(s.page+1)*size>=s.filtered.length;
    search.disabled=!valid;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      if(session===s&&dialog.open&&valid)state().preview(select('#map-preview'),s);
    });
  }
  function render(){
    const s=session;
    list.replaceChildren();
    for(const {hex,count,editable} of s.filtered.slice(s.page*size,(s.page+1)*size)){
      const row=document.createElement('div');
      row.innerHTML='<span></span><small></small><b>→</b><input type="color"><input maxlength="7" spellcheck="false"><button>↶</button>';
      const [src,n,,picker,field,reset]=row.children;
      src.textContent=hex.toUpperCase();src.style.setProperty('--source',hex);
      n.textContent=count.toLocaleString()+' 面'+(!editable?'・保護':'');
      picker.setAttribute('aria-label',hex+' の変換先');
      field.setAttribute('aria-label',hex+' の変換先HEX');
      reset.setAttribute('aria-label',hex+' に戻す');
      picker.disabled=field.disabled=reset.disabled=!editable;
      function set(value,typing=false){
        field.setAttribute('aria-invalid',String(!value));
        if(value){
          picker.value=value;
          if(!typing)field.value=value.toUpperCase();
          if(value===hex)s.targets.delete(hex);else s.targets.set(hex,value);
          row.classList.toggle('changed',value!==hex);
        }
      }
      set(s.targets.get(hex)??hex);
      field.oninput=()=>{set(parseHex(field.value),true);update();};
      picker.oninput=()=>{set(picker.value);update();};
      reset.onclick=()=>{set(hex);update();};
      list.append(row);
    }
    if(!s.filtered.length)list.textContent='該当する色がありません。';
    list.scrollTop=0;
    select('#map-page').textContent=(s.page+1)+' / '+Math.max(1,Math.ceil(s.filtered.length/size));
    update();
  }
  search.oninput=()=>{
    session.filtered=session.rows.filter(r=>r.hex.includes(search.value.trim().toLowerCase()));
    session.page=0;render();
  };
  select('#map-reset').onclick=()=>{session.targets.clear();render();};
  select('#map-prev').onclick=()=>{session.page--;render();};
  select('#map-next').onclick=()=>{session.page++;render();};
  apply.onclick=()=>{
    const s=session,{stack,revision,busy}=state();
    if(busy||s.stack!==stack||s.active!==stack.active||s.revision!==revision){
      status.textContent='作業状態が変わりました。閉じてから再度開いてください。';return;
    }
    // Use the original snapshot for every lookup so swaps never cascade.
    const changes=[];
    for(const [k,entry] of stack.parts.entries()){
      for(let face=0;face<entry.count;face++){
        const hex=s.targets.get(s.colors[k][face]);
        if(!hex)continue;
        const layer=owner(stack,k,face);
        if(layer.locked||!layer.visible)continue;
        const before=entry.paint.get(face);
        changes.push({entry,face,layer,before,after:{hex,finish:plainFinish(before?.finish??0)}});
      }
    }
    dialog.close();
    commit(changes);
  };
}
