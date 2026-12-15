import * as THREE from 'three';
import {zipSync,strToU8} from 'three/addons/libs/fflate.module.js';

// Flatten visible coatings to one sRGB colour per triangle. Do not bake the
// camera, viewport unit normalization, lights, or selection highlight.
export function exchange(stack,format,scale,wrapper,onSlots) {
  const palette=new Map(), colors=[];
  const origin=stack.parts[0].mesh;
  origin.updateWorldMatrix(true,false);
  const p=new THREE.Vector3(), c=new THREE.Color();
  const parts=[];
  let count=0;
  const inverse=wrapper.matrixWorld.clone().invert();
  if(['3mf','bambu'].includes(format)) inverse.premultiply(new THREE.Matrix4().makeRotationX(Math.PI/2));
  for(const entry of stack.parts) {
    const {mesh,paint,materials,base}=entry;
    mesh.updateWorldMatrix(true,false);
    const local=inverse.clone().multiply(mesh.matrixWorld);
    const vertices=[],faces=[],lookup=new Map();
    const index=i=>{
      mesh.getVertexPosition(i,p).applyMatrix4(local).multiplyScalar(scale);
      const key=p.x+' '+p.y+' '+p.z;
      if(!lookup.has(key)) {lookup.set(key,vertices.length); vertices.push(key);}
      return lookup.get(key);
    };
    for(let i=0;i<entry.count;i++){
      const m=materials[base[i]];
      let hex=paint.get(i)?.hex;
      if(!hex) {
        c.copy(m.color??new THREE.Color(0xffffff));
        if(m.vertexColors) {
          const attr=mesh.geometry.attributes.color;
          const avg=channel=>(attr[channel](3*i)+attr[channel](3*i+1)+attr[channel](3*i+2))/3;
          c.multiply(new THREE.Color(avg('getX'),avg('getY'),avg('getZ')));
        }
        hex='#'+c.getHexString();
      }
      if(!palette.has(hex)){palette.set(hex,colors.length);colors.push(hex);}
      const id=palette.get(hex),a=index(3*i),b=index(3*i+1),d=index(3*i+2);
      faces.push(local.determinant()<0?[a,d,b,id]:[a,b,d,id]);
      count++;
    }
    parts.push({vertices,faces});
  }
  if(format==='ply'){
    const header=strToU8('ply\nformat binary_little_endian 1.0\nelement vertex '+count*3+'\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face '+count+'\nproperty list uchar uint vertex_indices\nend_header\n');
    const data=new DataView(new ArrayBuffer(count*58));
    let offset=0;
    for(const {vertices,faces} of parts) for(const [a,b,d,id] of faces){
      const rgb=parseInt(colors[id].slice(1),16);
      for(const v of [a,b,d]){
        for(const n of vertices[v].split(' ')){data.setFloat32(offset,Number(n),true);offset+=4;}
        for(const shift of [16,8,0])data.setUint8(offset++,rgb>>shift);
      }
    }
    for(let i=0;i<count;i++){
      data.setUint8(offset++,3);
      for(let j=0;j<3;j++){data.setUint32(offset,3*i+j,true);offset+=4;}
    }
    return new Blob([header,data]);
  }
  if(format==='obj'){
    const lines=['mtllib colors.mtl'];
    let offset=1;
    parts.forEach(({vertices,faces},part)=>{
      lines.push('o Part_'+(part+1));
      for(const v of vertices) lines.push('v '+v);
      let last=-1;
      for(const [a,b,d,id] of faces){
        if(id!==last) {last=id;lines.push('usemtl paint_'+id);}
        lines.push('f '+(offset+a)+' '+(offset+b)+' '+(offset+d));
      }
      offset+=vertices.length;
    });
    const mtl=colors.map((hex,i)=>'newmtl paint_'+i+'\nKd '+c.set(hex).convertLinearToSRGB().toArray().join(' ')).join('\n');
    return new Blob([zipSync({'model.obj':strToU8(lines.join('\n')+'\n'),'colors.mtl':strToU8(mtl+'\n')},{level:1})]);
  }
  const bambu=format==='bambu';
  if(bambu && colors.length>16) throw Error('Bambu向けは16色までです。色数を減らしてください。');
  const order=bambu?onSlots?.(colors):null;
  const numbers=Array.isArray(order)?order:colors.map((_,i)=>i+1);
  if(numbers.length!==colors.length||new Set(numbers).size!==numbers.length||numbers.some(n=>!Number.isInteger(n)||n<1||n>16))throw Error('色ごとに異なる番号を指定してください。');
  function slot(index) {
    return index<2?String((index+1)*4):(index-2).toString(16).toUpperCase()+'C';
  }
  const xml='<?xml version="1.0" encoding="UTF-8"?>';
  const model=[xml,'<model unit="millimeter" xml:lang="ja-JP" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">'];
  if(bambu) model[1]=model[1].replace('<model unit','<model xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" unit').replace('<resources>', '<metadata name="Application">SPOOL-01.07.00.00</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><resources>');
  for(const hex of colors) model.push('<base name="Paint_'+hex.slice(1)+'" displaycolor="'+hex.toUpperCase()+'"/>');
  model.push('</basematerials>');
  parts.forEach(({vertices,faces},i)=>{
    model.push('<object id="'+(i+2)+'" type="model" pid="1" pindex="0"><mesh><vertices>');
    for(const v of vertices) {
      const [x,y,z]=v.split(' ');
      model.push('<vertex x="'+x+'" y="'+y+'" z="'+z+'"/>');
    }
    model.push('</vertices><triangles>');
    for(const [a,b,c,id] of faces) model.push('<triangle v1="'+a+'" v2="'+b+'" v3="'+c+'" pid="1" p1="'+id+'"'+(bambu?' paint_color="'+slot(numbers[id]-1)+'"':'')+'/>');
    model.push('</triangles></mesh></object>');
  });
  model.push('</resources><build>');
  parts.forEach((_,i)=>model.push('<item objectid="'+(i+2)+'"/>'));
  model.push('</build></model>');
  return new Blob([zipSync({
    ...(bambu?{'Metadata/slots.csv':strToU8('Slot,HEX\n'+colors.map((hex,i)=>numbers[i]+','+hex).join('\n'))}:{}),
    '[Content_Types].xml':strToU8(xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels':strToU8(xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model':strToU8(model.join(''))
  },{level:1})]);
}
