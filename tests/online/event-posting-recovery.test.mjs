import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startDirectGalleryReads} from '../../online/event/release/gallery-requests.js';
import {loadGalleryFile,packageModelFiles,resolveModelFile} from '../../online/event/release/model-package.js';
import {validEntryPhotoFile,prepareEntryPhoto} from '../../online/event/release/entry-photo.js';

test('expired initial member credential retries reads with the current page identity',async t=>{
  for(const status of [200,401,403]){
    const forwarded=[];
    t.mock.method(globalThis,'fetch',async (url,options)=>{
      if(url instanceof URL)return Response.json({error:'expired'},{status:401});
      forwarded.push(url);
      assert.equal(options.method??'GET','GET');
      return Response.json(status===200?{canSubmit:true}:{error:'denied'},{status});
    });
    const reads=startDirectGalleryReads({url:'https://example.invalid'},'expired',Promise.resolve());
    const [session]=await Promise.all([reads.session,reads.works,reads.reactions]);
    assert.deepEqual(forwarded.sort(),['/api/reactions','/api/session','/api/works']);
    if(status===200)assert.equal(session.value.canSubmit,true);
    else assert.equal(session.reason.status,status);
    t.mock.restoreAll();
  }
});

test('legacy image MIME names reach signature validation',async()=>{
  for(const [name,type] of [['photo.png','image/x-png'],['photo.jpg','image/pjpeg']]){
    const invalid=new File(['invalid'],name,{type});
    assert.ok(validEntryPhotoFile(invalid));
    await assert.rejects(prepareEntryPhoto(invalid,'写真'),/形式を確認/);
  }
});

test('glTF matches equivalent Japanese filenames without changing upload names',async()=>{
  const name='パーツ.bin';
  const root=new File([JSON.stringify({asset:{version:'2.0'},buffers:[{uri:encodeURIComponent(name),byteLength:4}]})],'star.gltf');
  const bin=new File(['data'],name.normalize('NFD'));
  const packaged=await packageModelFiles([root,bin]);
  assert.equal(packaged.files[1].name,bin.name);
  const nearby={name:'models/'+bin.name},other={name};
  assert.equal(resolveModelFile({root:'models/star.gltf',files:[other,nearby]},name),nearby);
  await assert.rejects(packageModelFiles([root]),/一緒に選んで/);
});

test('model download retries a transient response but preserves permission errors',async t=>{
  for(const status of [403,503]){
    let reads=0;
    const file={name:'model.glb',url:'/api/files/work/model-0'};
    t.mock.method(globalThis,'fetch',async()=>{
      if(++reads===1)return new Response(null,{status});
      return new Response('mesh data');
    });
    if(status===503){
      await loadGalleryFile(file);
      assert.equal(await file.blob.text(),'mesh data');
      assert.equal(reads,2);
    }else{
      await assert.rejects(loadGalleryFile(file),{status});
      assert.equal(reads,1);
    }
    t.mock.restoreAll();
  }
});

test('switching away aborts the stale model transfer and allows the same file to reopen',async t=>{
  let reads=0,firstSignal;
  const file={name:'model.glb',url:'/api/files/work/model-0'};
  t.mock.method(globalThis,'fetch',async(url,{signal})=>{
    if(++reads!==1)return new Response('fresh model');
    firstSignal=signal;
    return new Promise((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    });
  });
  const current=new AbortController();
  const stopped=loadGalleryFile(file,{signal:current.signal});
  const rejected=assert.rejects(stopped,{name:'AbortError'});
  current.abort();
  assert.equal(firstSignal.aborted,true);
  await Promise.all([loadGalleryFile(file),rejected]);
  assert.equal(await file.blob.text(),'fresh model');
  assert.equal(reads,2);
});

test('opening a prefetched model starts progress reporting at bytes already received',async t=>{
  let stream,reads=0,firstChunk;
  const delivered=new Promise(resolve=>{firstChunk=resolve});
  t.mock.method(globalThis,'fetch',async()=>{
    reads++;
    return new Response(new ReadableStream({start(controller){stream=controller}}));
  });
  const file={name:'model.glb',url:'/api/files/work/model-0'};
  const prefetch=loadGalleryFile(file,{onProgress:(f,bytes)=>{if(bytes)firstChunk()}});
  stream.enqueue(new Uint8Array(1024));
  await delivered;
  const amounts=[];
  const selected=loadGalleryFile(file,{onProgress:(f,bytes)=>amounts.push(bytes)});
  stream.enqueue(new Uint8Array(2048));
  stream.close();
  await Promise.all([prefetch,selected]);
  assert.deepEqual(amounts,[1024,3072]);
  assert.equal(reads,1);
});
