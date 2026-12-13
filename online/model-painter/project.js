// Original files plus stable triangle indices, independent of export material grouping.
const magic = 'SPOOL-PAINT-1';
export function snapshot(entries) {
  return [...entries.values()].map(({count, paint}) => {
    const data = new Uint32Array(count);
    for (const [face, coat] of paint) data[face] = (coat.finish+1)*16777216 + parseInt(coat.hex.slice(1),16);
    return data;
  });
}
export function decode(code) {
  if (!code) return;
  return {hex:'#'+(code & 0xffffff).toString(16).padStart(6,'0'), finish:(code>>>24)-1};
}
export function project(files, layers) {
  const header = new TextEncoder().encode(JSON.stringify({
    magic, files:files.map(f=>[f.name,f.size]), counts:layers.map(a=>a.length)
  }));
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0,header.length);
  return new Blob([size,header,...layers,...files], {type:'application/octet-stream'});
}
export async function unpack(blob) {
  const fail = () => {throw Error('保存データの形式またはサイズが不正です。')};
  if (blob.size<8 || blob.size>205*1024**2) fail();
  const n = new DataView(await blob.slice(0,4).arrayBuffer()).getUint32(0);
  if(n>1024**2) fail();
  let offset = n+4;
  const info = JSON.parse(await blob.slice(4,offset).text());
  if(info.magic!==magic || !Array.isArray(info.counts) || !Array.isArray(info.files) || info.files.length>4096) fail();
  const arrays = [];
  let faces = 0;
  for(const count of info.counts) {
    if(!Number.isSafeInteger(count) || count<1 || (faces+=count)>500000) fail();
    const data = new Uint32Array(await blob.slice(offset,offset+4*count).arrayBuffer());
    if(data.length!==count || data.some(v=>v && ((v>>>24)<1 || (v>>>24)>3))) fail();
    offset+=count*4;
    arrays.push(data);
  }
  const files = info.files.map(([name,length])=>{
    if(typeof name!=='string' || /[\\/]/.test(name) || !Number.isSafeInteger(length) || length<0) fail();
    const f = new File([blob.slice(offset,offset+length)],name);
    offset+=length;
    return f;
  });
  if(offset!==blob.size) fail();
  return {files,arrays};
}
let connection;
export function draft(action, value) {
  connection ??= new Promise((resolve,reject)=>{
    const req=indexedDB.open('spool-model-painter-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('drafts');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  return connection.then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction('drafts',action==='get'?'readonly':'readwrite');
    const store=tx.objectStore('drafts');
    const request=action==='put'?store.put(value,'current'):store[action]('current');
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error);
  }));
}
export function downloadBlob(blob,name) {
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
