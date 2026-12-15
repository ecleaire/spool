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
export function project(files, stack) {
  const layers=stack.layers.flatMap(layer=>layer.maps);
  const uv=stack.parts.map(e=>e.uvEdited?e.mesh.geometry.attributes.uv.array:null);
  const shape=stack.parts.map(e=>e.shape);
  const header = new TextEncoder().encode(JSON.stringify({
    shape:shape.map(Boolean),magic:'SPOOL-PAINT-5',uv:uv.map(Boolean), detail:stack.detail||0, fix:stack.fix||0, files:files.map(f=>[f.name,f.size]), counts:stack.parts.map(e=>e.count),
    active:stack.active, layers:stack.layers.map(({name,visible,locked})=>({name,visible,locked}))
  }));
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0,header.length);
  return new Blob([size,header,...layers,...uv.filter(Boolean),...shape.filter(Boolean),...files], {type:'application/octet-stream'});
}
export async function unpack(blob) {
  const fail = () => {throw Error('保存データの形式またはサイズが不正です。')};
  if (blob.size<8 || blob.size>290*1024**2) fail();
  const n = new DataView(await blob.slice(0,4).arrayBuffer()).getUint32(0);
  if(n>1024**2) fail();
  let offset = n+4;
  const info = JSON.parse(await blob.slice(4,offset).text());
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
  if(offset!==blob.size) fail();
  return {files,saved:{layers,active:info.active,detail,uv,fix,shape}};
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
