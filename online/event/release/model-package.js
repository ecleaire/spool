// Older WebKit supports AbortController without the signal composition helpers.
export function checkModelAbort(signal){
  if(signal?.aborted)throw signal.reason ?? new DOMException("Aborted","AbortError");
}
export function combineModelSignals(signals){
  const sources=signals.filter(Boolean);
  if(typeof AbortSignal.any==="function")return AbortSignal.any(sources);
  const controller=new AbortController();
  function cancel({target}){
    for(const source of sources)source.removeEventListener("abort",cancel);
    controller.abort(target.reason);
  }
  for(const source of sources){
    if(source.aborted){cancel({target:source});break}
    source.addEventListener("abort",cancel,{once:true});
  }
  return controller.signal;
}
const modelIdleTimeout = 30000;
export async function downloadGalleryFile(file, url, compressed, callerSignal, progress) {
  const controller = new AbortController();
  const signal = combineModelSignals([controller.signal,callerSignal]);
  let timer;
  const resetTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), modelIdleTimeout);
  };
  resetTimeout();
  progress(0);
  try {
    const response = await fetch(url, { credentials: "same-origin", signal, priority:file.speculative?"low":"high" });
    if (!response.ok || !response.body) {
      const error=Error("モデルを取得できません。もう一度お試しください。");
      error.status=response.status;
      throw error;
    }
    // Restart the timeout as bytes arrive so large models can finish on slow connections.
    resetTimeout();
    let received=0;
    // Some WebKit versions support Fetch streams without TransformStream.
    if(typeof TransformStream!=="function" || typeof response.body.pipeThrough!=="function"){
      const reader=response.body.getReader(),chunks=[];
      try{
        while(true){
          const {done,value}=await reader.read();
          if(done)break;
          received+=value.byteLength;
          if(file.speculative && received>12*1024*1024){
            file.prefetchController.abort();
            throw new DOMException("Stopped speculative model download","AbortError");
          }
          chunks.push(value);
          resetTimeout();
          progress(received);
        }
        if(compressed && response.headers.get("Content-Type")?.startsWith("application/gzip"))
          throw new TypeError("Retry without compression");
        return new Blob(chunks,{type:response.headers.get("Content-Type")||"application/octet-stream"});
      }finally{reader.releaseLock()}
    }
    const stream = response.body.pipeThrough(new TransformStream({
      transform(chunk, sink) {
        received+=chunk.byteLength;
        if(file.speculative && received>12*1024*1024){
          file.prefetchController.abort();
          sink.error(new DOMException("Stopped speculative model download","AbortError"));
          return;
        }
        resetTimeout();
        progress(received);
        sink.enqueue(chunk);
      }
    }));
    if(compressed && response.headers.get("Content-Type")?.split(";")[0].trim()==="application/gzip"){
      return await new Response(stream.pipeThrough(new DecompressionStream("gzip")),{
        headers:{"Content-Type":"application/octet-stream"}
      }).blob();
    }
    return await new Response(stream, {headers:response.headers}).blob();
  } catch (error) {
    if (controller.signal.aborted) {
      throw Object.assign(Error("3Dモデルの受信が止まりました。通信状態を確認して、もう一度お試しください。"),{code:"model-idle-timeout"});
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
async function downloadModelFile(file,signal,progress){
  const network=navigator.connection;
  const slow=network?.saveData || ["slow-2g","2g","3g"].includes(network?.effectiveType) ||
    (network?.downlink>0 && network.downlink<6);
  const compressed=typeof TransformStream==="function" && typeof DecompressionStream==="function" && /\.(glb|bin)$/i.test(file.name);
  const mode=slow?"gzip":"auto";
  const firstUrl=compressed?file.url+(file.url.includes("?")?"&":"?")+"transfer="+mode:file.url;
  try{
    return await downloadGalleryFile(file,firstUrl,compressed,signal,progress);
  }catch(error){
    checkModelAbort(signal);
    const temporary=error instanceof TypeError || [408, 500, 502, 503, 504, 546].includes(error.status);
    const failedCompression=compressed && !error.status && error.code!=="model-idle-timeout";
    if(file.speculative || (!temporary && !failedCompression))throw error;
    // Retry a short network interruption once. A damaged gzip stream retries
    // using the ordinary model, so a single transfer format cannot block viewing.
    await new Promise(resolve=>setTimeout(resolve,200));
    checkModelAbort(signal);
    return downloadGalleryFile(file,file.url,false,signal,progress);
  }
}
async function loadGalleryFile(file,{signal,onProgress}={}) {
  checkModelAbort(signal);
  if (file.blob) return;
  if (!file.pending || file.pending.controller.signal.aborted) {
    const controller=new AbortController();
    const pending={controller,received:0,listeners:new Set()};
    const speculation=file.prefetchController?.signal;
    const readSignal=speculation ? combineModelSignals([controller.signal,speculation]) : controller.signal;
    pending.read=downloadModelFile(file,readSignal,received=>{
      pending.received=received;
      for(const listener of pending.listeners)listener(file,received);
    }).then(blob=>{
      checkModelAbort(readSignal);
      file.blob=blob;
    }).finally(()=>{
      if(file.pending===pending)delete file.pending;
    });
    file.pending=pending;
  }
  const {controller,read,received,listeners}=file.pending;
  if(onProgress){
    listeners.add(onProgress);
    onProgress(file,received);
  }
  const cancel=()=>controller.abort(signal.reason);
  signal?.addEventListener("abort",cancel,{once:true});
  try { await read; }
  finally {
    signal?.removeEventListener("abort",cancel);
    listeners.delete(onProgress);
  }
}
async function readModelBytes(model, {parsedGltf = false,signal,onProgress} = {}) {
  const root = model.files.find(file => file.name === model.root);
  if (!root) throw Error("3Dモデル本体が見つかりません。");
  if (model.remoteFiles) await loadGalleryFile(root,{signal,onProgress});
  checkModelAbort(signal);
  const binary = /\.glb$/i.test(root.name) ? await root.blob.arrayBuffer() : null;
  const metadata = await inspectModel(model, binary);
  checkModelAbort(signal);
  if (model.remoteFiles) {
    const resources = [...(metadata.buffers || []), ...(metadata.images || [])];
    await Promise.all(resources
      .filter(resource => resource.uri && !resource.uri.startsWith("data:"))
      .map(resource => loadGalleryFile(resolveModelFile(model, resource.uri),{signal,onProgress})));
  }
  return binary ?? (parsedGltf ? metadata : root.blob.arrayBuffer());
}
var mb = /\.(gltf|glb|bin|png|jpe?g|webp)$/i;
function safeModelPath(i, e = false) {
  let t = i;
  try {
    e && (t = decodeURIComponent(i));
  } catch {
    throw Error("モデルの参照ファイル名を確認してください。");
  }
  let n = t.replaceAll("\\", "/").replace(/^\.\//, "");
  if (!n || n.startsWith("/") || n.split("/").includes("..") || /^[a-z]+:/i.test(n) || /[\x00-\x1f]/.test(n)) throw Error("モデルに外部URLや安全に扱えないファイル名が含まれています。");
  return n.split("/").filter(part=>part!==".").join("/");
}
// Check the same filename and byte limits that the upload API enforces.
export function checkModelSelection(files){
  if(!files.length)throw Error("モデルを選択してください。");
  if(files.length>20)throw Error("ファイル数が上限の20件を超えています。");
  const names=new Set();
  let total=0,hasModel=false;
  for(const file of files){
    const name=safeModelPath(file.webkitRelativePath||file.name);
    if(name.length>250||name.includes(".."))throw Error("「"+name+"」の名前を変更してください。パスを含めて250文字以内で、連続するピリオドは使えません。");
    if(!mb.test(name)&&!/\.stl$/i.test(name))throw Error("「"+name+"」は非対応です。モデル本体・BIN・PNG・JPEG・WebPを選んでください。");
    if(!file.size)throw Error("「"+name+"」は空です。元のファイルを確認して選び直してください。");
    if(names.has(name))throw Error("「"+name+"」が重複しています。ファイルを選び直してください。");
    names.add(name);
    total+=file.size;
    if(/\.(gltf|glb|stl)$/i.test(name))hasModel=true;
  }
  if(total>500*1024*1024)throw Error("モデル本体と関連ファイルを合わせて500MB以内にしてください。");
  if(!hasModel)throw Error("モデル本体（GLB・glTF・STL）も一緒に選んでください。");
  return total;
}
async function packageModelFiles(i, e) {
  let total=checkModelSelection(i);
  if(i.some(file=>/\.stl$/i.test(file.name))){
    const selectedIndex=i.findIndex(file=>(file.webkitRelativePath||file.name)===e);
    const {normalizeStlFiles}=await import("./stl.js");
    i=await normalizeStlFiles(i);
    if(selectedIndex>=0)e=i[selectedIndex].webkitRelativePath||i[selectedIndex].name;
    total=checkModelSelection(i);
  }
  const n=i.map(file=>({name:safeModelPath(file.webkitRelativePath||file.name),blob:file}));
  const s=n.filter(file=>/\.(gltf|glb)$/i.test(file.name));
  const r={root:s.some(file=>file.name===e)?e:s[0].name,roots:s.map(file=>file.name),files:n,total};
  for (let a of r.roots) await inspectModel({ ...r, root: a });
  return r;
}
async function inspectModel(i, binary = null) {
  let e = i.files.find((c) => c.name === i.root);
  if (!e) throw Error("3Dモデル本体が見つかりません。");
  let t;
  try {
    if (/\.glb$/i.test(i.root)) {
      const header = binary ?? await e.blob.slice(0, 20).arrayBuffer();
      const l = new DataView(header);
      if (header.byteLength < 20 || l.getUint32(0, true) !== 1179937895 || l.getUint32(4, true) !== 2 || l.getUint32(8, true) !== e.blob.size || l.getUint32(16, true) !== 1313821514) throw Error();
      let h = l.getUint32(12, true);
      if (h > e.blob.size - 20) throw Error();
      const json = binary ? new TextDecoder().decode(new Uint8Array(binary, 20, h)) : await e.blob.slice(20, 20 + h).text();
      t = JSON.parse(json);
    } else t = JSON.parse(await e.blob.text());
  } catch {
    throw Error("3Dモデルの内容を読み取れません。GLTF 2.0／GLB 2.0のファイルを選んでください。");
  }
  if (t?.asset?.version !== "2.0") throw Error("GLTF 2.0／GLB 2.0に対応しています。");
  if ((t.extensionsRequired || []).some((c) => ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_texture_basisu"].includes(c))) throw Error("この形式の圧縮モデルは表示できません。圧縮せずGLBで書き出してください。");
  for (let c of [...t.buffers || [], ...t.images || []]) if (c.uri) {
    if (typeof c.uri != "string") throw Error("モデルの参照ファイルが正しくありません。");
    if (c.uri.startsWith("data:")) {
      if (!/^data:(application\/(octet-stream|gltf-buffer)|image\/(png|jpeg|webp));base64,/i.test(c.uri)) throw Error("モデルに対応していない埋め込みデータがあります。");
      continue;
    }
    resolveModelFile(i, c.uri);
  }
  if ((t.nodes?.length || 0) > 1e4 || (t.meshes?.length || 0) > 1e4) throw Error("モデルが複雑すぎます。軽量化してお試しください。");
  let s = 0, r = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, a = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
  for (let c of t.accessors || []) {
    if (!Number.isSafeInteger(c.count) || c.count < 0 || !r[c.componentType] || !a[c.type]) throw Error("モデルの頂点データを確認してください。");
    if (s += c.count * r[c.componentType] * a[c.type], !Number.isSafeInteger(s) || s > 256 * 1024 * 1024) throw Error("モデルの展開後データが大きすぎます。軽量化してお試しください。");
  }
  let o = 0;
  for (let c of t.meshes || []) for (let l of c.primitives || []) {
    let h = t.accessors?.[l.attributes?.POSITION];
    if (o += h?.count || 0, o > 2e6) throw Error("モデルの頂点数を200万以下に軽量化してください。");
  }
  return t;
}
function resolveModelFile(model, uri) {
  const path = safeModelPath(uri, true);
  const directory = model.root.slice(0, model.root.lastIndexOf("/") + 1);
  // Resolve within the model directory first, including Unicode-equivalent names.
  for (const candidate of new Set([directory + path, path])) {
    const exact = model.files.find(file => file.name === candidate);
    if (exact) return exact;
    const name = candidate.normalize("NFC");
    const equivalent = model.files.filter(file => file.name.normalize("NFC") === name);
    if (equivalent.length === 1) return equivalent[0];
    if (equivalent.length > 1) throw Error("モデルの参照先を特定できません。同じ名前のファイルを確認してください。");
  }
  const basename = path.split("/").pop();
  const matches = model.files.filter(file => file.name.split("/").pop().normalize("NFC") === basename.normalize("NFC"));
  if (matches.length === 1) return matches[0];
  throw Object.assign(Error("モデルに必要な「" + basename + "」も一緒に選んでください。"),{code:"missing-model-resource"});
}
const defaultBackground = "#edf1e7";
function normalizeBackground(i) {
  return /^#[0-9a-f]{6}$/i.test(i || "") ? i.toLowerCase() : defaultBackground;
}
export {
  defaultBackground,
  loadGalleryFile,
  readModelBytes,
  normalizeBackground,
  packageModelFiles,
  resolveModelFile
};
