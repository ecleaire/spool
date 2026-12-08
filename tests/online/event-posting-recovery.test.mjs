import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startDirectGalleryReads} from '../../online/event/release/gallery-requests.js';
import {packageModelFiles,resolveModelFile} from '../../online/event/release/model-package.js';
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
