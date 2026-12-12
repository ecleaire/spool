// A glossy plane with three embedded PNG swatches. glTF defaults metallicFactor to 1.
export async function colorGlb(page) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 4096;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ['red', 'lime', 'blue'].forEach((color, x) => {
      ctx.fillStyle = color;
      const left=Math.floor(x*canvas.width/3);
      const right=Math.floor((x+1)*canvas.width/3);
      ctx.fillRect(left, 0, right-left, 1);
    });
    return canvas.toDataURL().split(',')[1];
  });
  const positions = new Float32Array([-1,-1,0, 1,-1,0, -1,1,0, -1,1,0, 1,-1,0, 1,1,0]);
  const uv = new Float32Array([0,1, 1,1, 0,0, 0,0, 1,1, 1,0]);
  // Include an unused buffer view so the same fixture exercises model transfer compression.
  const parts = [Buffer.from(positions.buffer), Buffer.from(uv.buffer), Buffer.from(png,'base64'), Buffer.alloc(192*1024)];
  return packGlb('second.glb',parts,{
    asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0,TEXCOORD_0:1}, material:0}]}],
    materials:[{pbrMetallicRoughness:{roughnessFactor:0.08, baseColorTexture:{index:0}}}],
    textures:[{source:0,sampler:0}], samplers:[{magFilter:9728,minFilter:9728}],
    images:[{bufferView:2,mimeType:'image/png'}],
    accessors:[
      {bufferView:0,componentType:5126,count:6,type:'VEC3',min:[-1,-1,0],max:[1,1,0]},
      {bufferView:1,componentType:5126,count:6,type:'VEC2'}
    ]
  });
}

function packGlb(name,parts,model){
  let byteLength = 0;
  const bufferViews = parts.map(part => {
    const byteOffset = byteLength;
    byteLength += part.length;
    return {buffer:0, byteOffset, byteLength:part.length};
  });
  const json = Buffer.from(JSON.stringify({
    ...model,buffers:[{byteLength}],bufferViews
  }));
  const padded = size => Math.ceil(size / 4) * 4;
  const length = 28 + padded(json.length) + padded(byteLength);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  [0x46546c67,2,length,padded(json.length),0x4e4f534a].forEach((word,i)=>header.writeUInt32LE(word,i*4));
  binHeader.writeUInt32LE(padded(byteLength),0);
  binHeader.writeUInt32LE(0x004e4942,4);
  return {name,mimeType:'model/gltf-binary',buffer:Buffer.concat([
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

// A matte, upward-facing surface is the brightest common orientation in the studio.
export async function pastelGlb(page) {
  const palette=[[230,191,161],[167,212,230],[175,175,175]];
  const png=await page.evaluate(rgb=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='rgb('+rgb.join(',')+')';ctx.fillRect(0,0,1,1);
    return canvas.toDataURL().split(',')[1];
  },palette[2]);
  const linear=byte=>((byte/255+0.055)/1.055)**2.4;
  const vertices=new Float32Array([-1,0,-1,-1,0,1,1,0,1,-1,0,-1,1,0,1,1,0,-1]);
  const uv=new Float32Array([0,0,0,1,1,1,0,0,1,1,1,0]);
  const rgba=[...palette[1].map(b=>Math.round(linear(b)*255)),255];
  const pbr={metallicFactor:0,roughnessFactor:1};
  const attributes=[{POSITION:0},{POSITION:0,COLOR_0:2},{POSITION:0,TEXCOORD_0:1}];
  const file=packGlb('pastels.glb',[
    Buffer.from(vertices.buffer),Buffer.from(uv.buffer),Buffer.from(Array(6).fill(rgba).flat()),Buffer.from(png,'base64')
  ],{
    asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,1,2]}],
    nodes:attributes.map((_,i)=>({mesh:i,translation:[2*i-2,0,0]})),
    meshes:attributes.map((a,i)=>({primitives:[{attributes:a,material:i}]})),
    materials:[{baseColorFactor:[...palette[0].map(linear),1]}, {}, {baseColorTexture:{index:0}}]
      .map(params=>({pbrMetallicRoughness:{...pbr,...params}})),
    images:[{bufferView:3,mimeType:'image/png'}],textures:[{source:0}],
    accessors:[
      {bufferView:0,componentType:5126,type:'VEC3',count:6,min:[-1,0,-1],max:[1,0,1]},
      {bufferView:1,componentType:5126,type:'VEC2',count:6},
      {bufferView:2,componentType:5121,type:'VEC4',count:6,normalized:true}
    ]
  });
  return {file,palette};
}

export async function checkPastelPixels(img,palette,screenshot){
  return img.evaluate(async(element,{palette,png})=>{
    const photo=new Image();photo.src=png?'data:image/png;base64,'+png:element.src;
    await photo.decode();
    const canvas=document.createElement('canvas');canvas.width=160;canvas.height=120;
    const ctx=canvas.getContext('2d');ctx.drawImage(photo,0,0,160,120);
    const {data}=ctx.getImageData(0,0,160,120);
    return palette.map(rgb=>{
      let count=0;
      for(let i=0;i<data.length;i+=4)if(rgb.every((value,c)=>Math.abs(data[i+c]-value)<=12))count++;
      return count;
    });
  },{palette,png:screenshot?.toString('base64')});
}
