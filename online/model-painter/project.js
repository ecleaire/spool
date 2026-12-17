// Original files plus stable triangle indices, independent of export material grouping.
const magic = 'SPOOL-PAINT-1';
// Keep the original single-finish IDs. Mixed finishes use three base-101
// digits and one bit for retaining the underlying color and texture.
export const mixFinish=(clear,metal,gloss)=>1024+2*(clear+101*(metal+101*gloss));
export const usesSource=id=>id>=1024 ? id%2===1 : id>=400;
export const plainFinish=id=>id>=1024 ? id-id%2 : id%400;
export const sourceFinish=id=>id+(id>=1024?1:400);
export function validCoating(code){
  if(code===0)return true;
  const finish=Math.floor(code/16777216)-1;
  return Number.isSafeInteger(code)&&finish>=0&&(finish<=305||(finish>=400&&finish<=705)||(finish>=1024&&finish<=mixFinish(100,100,100)+1));
}
export function finishInfo(id){
  if(id>=1024){
    const n=Math.floor((id-1024)/2);
    return [5,n%101,Math.floor(n/101)%101,Math.floor(n/10201)];
  }
  id%=400;
  return id<3 ? [id,id===2?75:0] : [2+Math.floor((id-3)/101),(id-3)%101];
}
export function decode(code) {
  if (!code) return;
  return {hex:'#'+(code & 0xffffff).toString(16).padStart(6,'0'), finish:Math.floor(code/16777216)-1};
}
// Keep map identity across rename, visibility, merge and paint records.
function packHistory(stack,undo,redo){
  const ids=new Map(stack.layers.map((l,i)=>[l.maps,i])), chunks=[], extra=[];
  function maps(layer){
    if(!ids.has(layer.maps)){
      ids.set(layer.maps,ids.size);
      extra.push(...layer.maps);
    }
    return ids.get(layer.maps);
  }
  const state=s=>({active:s.active,layers:s.layers.map(l=>({...l,maps:maps(l)}))});
  function step(c){
    const head={time:c.time,label:c.label,thumb:c.thumb};
    if(c.shape||c.uv){
      if(c.before)chunks.push(c.before);
      if(c.after)chunks.push(c.after);
      return {...head,kind:c.shape?'shape':'uv',part:stack.indices.get(c.entry),before:!!c.before,after:!!c.after};
    }
    if(c.label)return {...head,kind:'layers',before:state(c.before),after:state(c.after)};
    const data=new Float64Array(c.length*4);
    const code=v=>v?(v.finish+1)*16777216+parseInt(v.hex.slice(1),16):0;
    c.forEach(({entry,layer,face,before,after},i)=>{
      data[4*i]=maps(layer);data[4*i+1]=stack.indices.get(entry)*500000+face;
      data[4*i+2]=code(before);data[4*i+3]=code(after);
    });
    chunks.push(data);
    if(c.autoUV)chunks.push(c.autoUV.values);
    return {...head,kind:'paint',operation:c.operation,length:c.length,auto:c.autoUV?stack.indices.get(c.autoUV.entry):null};
  }
  const steps=[...undo,...redo.slice().reverse()].map(step);
  return {meta:{steps,cursor:undo.length,extra:ids.size-stack.layers.length},chunks:[...extra,...chunks]};
}

export function restoreHistory(stack,saved){
  const undo=[],redo=[];
  if(!saved?.history)return {undo,redo};
  const {steps,cursor,extra}=saved.history, bytes=saved.historyBytes;
  const fail=()=>{throw Error('作業履歴のデータが不正です。');};
  const integer=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
  if(!Array.isArray(steps)||steps.length>100||!integer(cursor,steps.length)||!integer(extra,steps.length))fail();
  let offset=0,weight=0;
  function read(Type,n,paint=false){
    const start=offset;
    offset+=n*Type.BYTES_PER_ELEMENT;
    if(offset>bytes.byteLength)fail();
    const data=new Type(bytes.slice(start,offset));
    if(!paint&&!data.every(Type===Float64Array?validCoating:Number.isFinite))fail();
    return data;
  }
  const pool=stack.layers.map(l=>l.maps);
  const count=stack.parts.reduce((n,e)=>n+e.count,0);
  if(!count||extra*count>2500000)fail();
  for(let i=0;i<extra;i++)pool.push(stack.parts.map(e=>read(Float64Array,e.count)));
  function state(s){
    if(!Array.isArray(s.layers)||!s.layers.length||s.layers.length>12||!integer(s.active,s.layers.length-1))fail();
    const layers=s.layers.map(({name,visible,locked,maps})=>{
      if(typeof name!=='string'||name.length>40||typeof visible!=='boolean'||typeof locked!=='boolean'||!integer(maps,pool.length-1))fail();
      return {name,visible,locked,maps:pool[maps]};
    });
    if(new Set(layers.map(l=>l.maps)).size!==layers.length)fail();
    return {layers,active:s.active};
  }
  function part(i){
    if(!integer(i,stack.parts.length-1))fail();
    return stack.parts[i];
  }
  const refs=pool.map((maps,i)=>stack.layers[i]??{maps});
  for(const h of steps){
    if(typeof h.time!=='string'||h.time.length>64)fail();
    let c;
    if(h.kind==='paint'){
      if(!integer(h.length,2500000-weight)||!h.length||h.operation!=null&&(typeof h.operation!=='string'||h.operation.length>100))fail();
      c=[];c.operation=h.operation;
      const data=read(Float64Array,h.length*4,true);
      for(let i=0;i<data.length;i+=4){
        const layer=refs[data[i]],entry=part(Math.floor(data[i+1]/500000)),face=data[i+1]%500000;
        if(!layer||!integer(face,entry.count-1)||!validCoating(data[i+2])||!validCoating(data[i+3]))fail();
        c.push({entry,layer,face,before:decode(data[i+2]),after:decode(data[i+3])});
      }
      if(h.auto!==null){
        const entry=part(h.auto);
        c.autoUV={entry,values:read(Float32Array,entry.count*6)};
        c.weight=c.length+entry.count*2;
      }
    }else{
      if(typeof h.label!=='string'||!h.label||h.label.length>100)fail();
      c={label:h.label,length:1};
      if(h.kind==='layers'){
        c.before=state(h.before);c.after=state(h.after);c.weight=count;
      }else if(h.kind==='uv'||h.kind==='shape'){
        c.entry=part(h.part);c[h.kind]=true;
        const n=c.entry.count*(c.shape?9:6);
        if(h.before)c.before=read(Float32Array,n);
        if(h.after)c.after=read(Float32Array,n);
        c.weight=c.entry.count*(c.shape?6:4);
      }else fail();
    }
    weight+=c.weight||c.length;
    if(weight>2500000&&steps.length>1)fail();
    if(typeof h.thumb==='string'&&h.thumb.length<4800&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(h.thumb))c.thumb=h.thumb;
    c.time=h.time;
    (undo.length<cursor?undo:redo).push(c);
  }
  if(offset!==bytes.byteLength)fail();
  return {undo,redo:redo.reverse()};
}
export function project(files, stack, undo=[], redo=[], session=null) {
  const history=packHistory(stack,undo,redo);
  const layers=stack.layers.flatMap(layer=>layer.maps);
  const uv=stack.parts.map(e=>e.uvEdited?e.mesh.geometry.attributes.uv.array:null);
  const shape=stack.parts.map(e=>e.shape);
  const header = new TextEncoder().encode(JSON.stringify({
    session,history:history.meta,shape:shape.map(Boolean),magic:'SPOOL-PAINT-6',uv:uv.map(Boolean), detail:stack.detail||0, fix:stack.fix||0, files:files.map(f=>[f.name,f.size]), counts:stack.parts.map(e=>e.count),
    active:stack.active, layers:stack.layers.map(({name,visible,locked})=>({name,visible,locked}))
  }));
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0,header.length);
  const blob=new Blob([size,header,...layers,...uv.filter(Boolean),...shape.filter(Boolean),...files,...history.chunks], {type:'application/octet-stream'});
  if(blob.size>290*1024**2||header.length>1024**2)throw Error("作業ファイルのサイズ上限を超えました。");
  return blob;
}
export async function unpack(blob) {
  const fail = () => {throw Error('保存データの形式またはサイズが不正です。')};
  if (blob.size<8 || blob.size>290*1024**2) fail();
  const n = new DataView(await blob.slice(0,4).arrayBuffer()).getUint32(0);
  if(n>1024**2) fail();
  let offset = n+4;
  const info = JSON.parse(await blob.slice(4,offset).text());
  let history;
  if(info.magic==='SPOOL-PAINT-6'){
    if(!info.history)fail();
    history=info.history;
    info.magic='SPOOL-PAINT-5';
  }
  if(![magic,'SPOOL-PAINT-2','SPOOL-PAINT-3','SPOOL-PAINT-4','SPOOL-PAINT-5'].includes(info.magic) || !Array.isArray(info.counts) || !Array.isArray(info.files) || info.files.length>4096) fail();
  if(info.magic===magic) {info.layers=[{name:'ベース',visible:true,locked:false}];info.active=0;}
  if(!Array.isArray(info.layers)||info.layers.length<1||info.layers.length>12||!Number.isInteger(info.active)||!info.layers[info.active]) fail();
  const detail=info.detail??0;
  if(!Number.isInteger(detail)||detail<0||detail>8) fail();
  const wide=info.magic==='SPOOL-PAINT-5';
  const layers=[];
  for(const layer of info.layers) {
    if(typeof layer?.name!=='string'||layer.name.length>40||typeof layer.visible!=='boolean'||typeof layer.locked!=='boolean') fail();
    const arrays = [];
  let faces = 0;
  for(const count of info.counts) {
    if(!Number.isSafeInteger(count) || count<1 || (faces+=count)>500000) fail();
    const size=count*(wide?8:4);
    if(offset+size>blob.size)fail();
    const bytes=await blob.slice(offset,offset+size).arrayBuffer();
    const data=wide?new Float64Array(bytes):Float64Array.from(new Uint32Array(bytes));
    if(data.length!==count||data.some(v=>!validCoating(v)))fail();
    offset+=size;
    arrays.push(data);
  }
    layers.push({name:layer.name,visible:layer.visible,locked:layer.locked,maps:arrays});
  }
  const fix=info.fix??0;
  if(![0,1,2].includes(fix))fail();
  const uv=[];
  if(['SPOOL-PAINT-3','SPOOL-PAINT-4','SPOOL-PAINT-5'].includes(info.magic)){
    if(!Array.isArray(info.uv)||info.uv.length!==info.counts.length)fail();
    for(const [i,present] of info.uv.entries()){
      if(!present){uv.push(null);continue;}
      const n=info.counts[i]*24;
      const data=new Float32Array(await blob.slice(offset,offset+n).arrayBuffer());
      if(data.byteLength!==n||!data.every(Number.isFinite))fail();
      uv.push(data);offset+=n;
    }
  }
  const shape=[];
  if(['SPOOL-PAINT-4','SPOOL-PAINT-5'].includes(info.magic)){
    if(!Array.isArray(info.shape)||info.shape.length!==info.counts.length)fail();
    for(const [i,present] of info.shape.entries()){
      if(!present){shape.push(null);continue;}
      const n=info.counts[i]*36;
      const data=new Float32Array(await blob.slice(offset,offset+n).arrayBuffer());
      if(data.byteLength!==n||!data.every(Number.isFinite))fail();
      shape.push(data);offset+=n;
    }
  }
  const files = info.files.map(([name,length])=>{
    if(typeof name!=='string' || /[\\/]/.test(name) || !Number.isSafeInteger(length) || length<0) fail();
    const f = new File([blob.slice(offset,offset+length)],name);
    offset+=length;
    return f;
  });
  if(offset>blob.size||(!history&&offset!==blob.size))fail();
  const historyBytes=history?await blob.slice(offset).arrayBuffer():null;
  return {files,saved:{session:info.session,history,historyBytes,layers,active:info.active,detail,uv,fix,shape}};
}
let connection;
function openDrafts(){
  if(connection) return connection;
  const opening=new Promise((resolve,reject)=>{
    const req=indexedDB.open('spool-model-painter-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('drafts');
    req.onsuccess=()=>{
      const db=req.result;
      const detach=()=>{if(connection===opening)connection=undefined;};
      db.onclose=detach;
      db.onversionchange=()=>{detach();db.close();};
      resolve(db);
    };
    req.onerror=()=>reject(req.error);
  });
  connection=opening;
  opening.catch(()=>{if(connection===opening)connection=undefined;});
  return opening;
}
export async function draft(action, value, key="current") {
  const opening=openDrafts();
  const db=await opening;
  const mode=action.startsWith('get')?'readonly':'readwrite';
  let tx;
  try {tx=db.transaction('drafts',mode);}
  catch(error){
    // Retry only if the connection closed before any request was submitted.
    if(error.name!=='InvalidStateError')throw error;
    if(connection===opening)connection=undefined;
    tx=(await openDrafts()).transaction('drafts',mode);
  }
  return new Promise((resolve,reject)=>{
    const store=tx.objectStore('drafts');
    if(key==='current'&&(action==='put'||action==='delete')){
      if(action==='delete'){
        for(const name of ['previous','currentMeta'])store.delete(name);
      }else{
        const prev=store.get('current'),meta=store.get('currentMeta'),history=store.get('previous');
        history.onsuccess=()=>{
          const items=history.result??[];
          if(prev.result)items.unshift({blob:prev.result,date:meta.result});
          store.put(items.slice(0,3),'previous');
          store.put(Date.now(),'currentMeta');
        };
      }
    }
    const request=action==='put'?store.put(value,key):store[action](key);
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error ?? new DOMException('保存処理が中断されました。','AbortError'));
  });
}
export function downloadBlob(blob,name) {
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
