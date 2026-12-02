// A glossy plane with three embedded PNG swatches. glTF defaults metallicFactor to 1.
export async function colorGlb(page) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 3;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ['red', 'lime', 'blue'].forEach((color, x) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, 0, 1, 1);
    });
    return canvas.toDataURL().split(',')[1];
  });
  const positions = new Float32Array([-1,-1,0, 1,-1,0, -1,1,0, -1,1,0, 1,-1,0, 1,1,0]);
  const uv = new Float32Array([0,1, 1,1, 0,0, 0,0, 1,1, 1,0]);
  const parts = [Buffer.from(positions.buffer), Buffer.from(uv.buffer), Buffer.from(png,'base64')];
  let byteLength = 0;
  const bufferViews = parts.map(part => {
    const byteOffset = byteLength;
    byteLength += part.length;
    return {buffer:0, byteOffset, byteLength:part.length};
  });
  const json = Buffer.from(JSON.stringify({
    asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0,TEXCOORD_0:1}, material:0}]}],
    materials:[{pbrMetallicRoughness:{roughnessFactor:0.08, baseColorTexture:{index:0}}}],
    textures:[{source:0,sampler:0}], samplers:[{magFilter:9728,minFilter:9728}],
    images:[{bufferView:2,mimeType:'image/png'}], buffers:[{byteLength}], bufferViews,
    accessors:[
      {bufferView:0,componentType:5126,count:6,type:'VEC3',min:[-1,-1,0],max:[1,1,0]},
      {bufferView:1,componentType:5126,count:6,type:'VEC2'}
    ]
  }));
  const padded = size => Math.ceil(size / 4) * 4;
  const length = 28 + padded(json.length) + padded(byteLength);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  [0x46546c67,2,length,padded(json.length),0x4e4f534a].forEach((word,i)=>header.writeUInt32LE(word,i*4));
  binHeader.writeUInt32LE(padded(byteLength),0);
  binHeader.writeUInt32LE(0x004e4942,4);
  return {name:'second.glb',mimeType:'model/gltf-binary',buffer:Buffer.concat([
    header,json,Buffer.alloc(padded(json.length)-json.length,32),binHeader,...parts,Buffer.alloc(padded(byteLength)-byteLength)
  ])};
}

export async function visibleSwatches(image, screenshot) {
  return image.evaluate(async (element, png) => {
    const img = new Image();
    img.src = png ? 'data:image/png;base64,' + png : element.src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 120;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 120, 120);
    const {data} = ctx.getImageData(0, 0, 120, 120);
    const counts = [0,0,0];
    for (let i = 0; i < data.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        if (data[i+c] > 80 && data[i+c] > 2 * Math.max(data[i+(c+1)%3],data[i+(c+2)%3])) counts[c]++;
      }
    }
    return counts;
  }, screenshot?.toString('base64'));
}
