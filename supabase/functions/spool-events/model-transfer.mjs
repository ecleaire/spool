const gzipType='application/gzip';
const maxBytes=12*1024*1024;
const activeBuilds=new Set();
const ineligible=new Set();
const compressedKey=key=>key+'.preview-v1.gz';
const modelAsset=asset=>/\.(glb|bin)$/i.test(asset || '');
const sizeOf=file=>file.size ?? (file.body instanceof Blob ? file.body.size : undefined);
const streamOf=body=>body instanceof Blob ? body.stream() : body;
const canCompress=file=>{
  const size=sizeOf(file);
  return !!file.body && size>=128*1024 && size<=maxBytes && typeof CompressionStream==='function';
};

function markIneligible(key){
  if(ineligible.size>=128)ineligible.delete(ineligible.values().next().value);
  ineligible.add(key);
}
function scheduleBuild(key,waitUntil,build){
  if(!waitUntil || activeBuilds.size || ineligible.has(key))return false;
  activeBuilds.add(key);
  const task=Promise.resolve().then(build)
    .catch(()=>{})
    .finally(()=>activeBuilds.delete(key));
  waitUntil(task);
  return true;
}
async function writeCompressed(bucket,key,source){
  // Storage publishes this object only after a complete write. Keep the
  // derivative separate from the original and scoped to its immutable revision.
  await bucket.put(compressedKey(key),source,{httpMetadata:{contentType:gzipType}});
}

export function prepareEventModelCache(bucket,key,asset,waitUntil){
  if(!modelAsset(asset))return;
  scheduleBuild(key,waitUntil,async()=>{
    const already=await bucket.head(compressedKey(key));
    if(already)return;
    const metadata=await bucket.head(key);
    const size=metadata?.size;
    if(!Number.isSafeInteger(size) || size<128*1024 || size>maxBytes){markIneligible(key);return}
    const file=await bucket.get(key);
    if(!file || !canCompress(file))return;
    await writeCompressed(bucket,key,streamOf(file.body).pipeThrough(new CompressionStream('gzip')));
  });
}

export async function readEventModelFile(request,asset,key,bucket,{immutable=false,waitUntil}={}){
  const mode=new URL(request.url).searchParams.get('transfer');
  const eligible=request.method==='GET' && modelAsset(asset) && (mode==='auto' || mode==='gzip');
  const useCache=eligible && immutable && !ineligible.has(key);
  if(useCache){
    const cached=await bucket.get(compressedKey(key)).catch(()=>null);
    if(cached?.body && cached.httpMetadata?.contentType===gzipType){
      return {file:cached,prepared:true};
    }
    if(cached?.body)await streamOf(cached.body).cancel().catch(()=>{});
  }
  const file=await bucket.get(key);
  if(!file || !useCache)return {file,prepared:false};
  if(!canCompress(file)){markIneligible(key);return {file,prepared:false}}
  if(!waitUntil || activeBuilds.size)return {file,prepared:false};
  if(mode==='gzip'){
    const [foreground,background]=streamOf(file.body).pipeThrough(new CompressionStream('gzip')).tee();
    scheduleBuild(key,waitUntil,()=>writeCompressed(bucket,key,background));
    return {file:{...file,body:foreground,httpMetadata:{...file.httpMetadata,contentType:gzipType}},prepared:false,compressed:true};
  }
  const [foreground,background]=streamOf(file.body).tee();
  scheduleBuild(key,waitUntil,()=>writeCompressed(bucket,key,background.pipeThrough(new CompressionStream('gzip'))));
  return {file:{...file,body:foreground},prepared:false};
}

export function eventModelTransfer(request, asset, file, headers) {
  const compression = request.method === 'GET' && modelAsset(asset) &&
    new URL(request.url).searchParams.get('transfer') === 'gzip' &&
    canCompress(file);
  if (!compression) return file.body;
  headers.set('Content-Type', gzipType);
  headers.delete('Content-Length');
  return streamOf(file.body).pipeThrough(new CompressionStream('gzip'));
}
