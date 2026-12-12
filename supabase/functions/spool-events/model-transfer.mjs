const gzipType='application/gzip';
const liveCompressionLimit=12*1024*1024;
const preparedLimit=48*1024*1024;
const partSize=5*1024*1024;
const activeBuilds=new Set();
const ineligible=new Set();
const compressedKey=key=>key+'.preview-v1.gz';
const modelAsset=asset=>/\.(glb|bin)$/i.test(asset || '');
const sizeOf=file=>file.size ?? (file.body instanceof Blob ? file.body.size : undefined);
const streamOf=body=>body instanceof Blob ? body.stream() : body;
const canCompress=(file,limit=liveCompressionLimit)=>{
  const size=sizeOf(file);
  return !!file.body && size>=128*1024 && size<=limit && typeof CompressionStream==='function';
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
async function writeCompressed(bucket,key,source,{large=false,isCurrent}={}){
  const target=compressedKey(key);
  const options={httpMetadata:{contentType:gzipType}};
  if(!large){
    await bucket.put(target,source,options);
  }else{
    // Keep only one part in memory. An unsuccessful upload never replaces a
    // completed Storage object, and is aborted to release its staged parts.
    const {uploadId}=await bucket.createMultipartUpload(target,options);
    const upload=bucket.resumeMultipartUpload(target,uploadId);
    const reader=source.getReader();
    const buffer=new Uint8Array(partSize);
    const parts=[];
    let used=0;
    const flush=async()=>{
      const partNumber=parts.length+1;
      const {etag}=await upload.uploadPart(partNumber,buffer.subarray(0,used));
      parts.push({partNumber,etag});
      used=0;
    };
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        for(let offset=0;offset<value.byteLength;){
          const length=Math.min(value.byteLength-offset,partSize-used);
          buffer.set(value.subarray(offset,offset+length),used);
          used+=length;
          offset+=length;
          if(used===partSize)await flush();
        }
      }
      if(used)await flush();
      await upload.complete(parts);
    }catch(error){
      await reader.cancel().catch(()=>{});
      await upload.abort().catch(()=>{});
      throw error;
    }finally{
      reader.releaseLock();
    }
  }
  // A revision may have changed while its compression was running.
  if(isCurrent && !await isCurrent())await bucket.delete(target);
}

export function prepareEventModelCache(bucket,key,asset,waitUntil,isCurrent){
  if(!modelAsset(asset))return;
  scheduleBuild(key,waitUntil,async()=>{
    const already=await bucket.head(compressedKey(key));
    if(already)return;
    const metadata=await bucket.head(key);
    const size=metadata?.size;
    if(!Number.isSafeInteger(size) || size<128*1024 || size>preparedLimit){markIneligible(key);return}
    const file=await bucket.get(key);
    if(!file || !canCompress(file,preparedLimit))return;
    await writeCompressed(bucket,key,streamOf(file.body).pipeThrough(new CompressionStream('gzip')),
      {large:size>liveCompressionLimit,isCurrent});
  });
}

export function dropEventModelCache(bucket,prefix,assets,waitUntil){
  if(!waitUntil || !Array.isArray(assets))return;
  const keys=assets.flatMap((asset,index)=>modelAsset(asset)?[compressedKey(prefix+'model-'+index)]:[]);
  if(keys.length)waitUntil(Promise.allSettled(keys.map(async key=>bucket.delete(key))));
}

export async function readEventModelFile(request,asset,key,bucket,{immutable=false,waitUntil,isCurrent}={}){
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
  if(!canCompress(file,preparedLimit)){markIneligible(key);return {file,prepared:false}}
  if(!waitUntil || activeBuilds.size)return {file,prepared:false};
  if(!canCompress(file)){
    // A slow client must not buffer a second copy while the cache is built.
    prepareEventModelCache(bucket,key,asset,waitUntil,isCurrent);
    return {file,prepared:false};
  }
  if(mode==='gzip'){
    const [foreground,background]=streamOf(file.body).pipeThrough(new CompressionStream('gzip')).tee();
    scheduleBuild(key,waitUntil,()=>writeCompressed(bucket,key,background,{isCurrent}));
    return {file:{...file,body:foreground,httpMetadata:{...file.httpMetadata,contentType:gzipType}},prepared:false,compressed:true};
  }
  const [foreground,background]=streamOf(file.body).tee();
  scheduleBuild(key,waitUntil,()=>writeCompressed(bucket,key,background.pipeThrough(new CompressionStream('gzip')),{isCurrent}));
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
