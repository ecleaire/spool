import * as THREE from 'three';
import {unzipSync,strFromU8} from 'three/addons/libs/fflate.module.js';

// Static mesh subset. Never interpret printer instructions or fetch linked files.
export function read3mf(buffer) {
  let size=0;
  const zip=unzipSync(new Uint8Array(buffer),{filter:entry=>{
    if(!/^(3D\/.+\.model|Metadata\/project_settings\.config)$/i.test(entry.name)) return false;
    if((size+=entry.originalSize)>96*1024**2) throw Error('展開後の3MFが大きすぎます。');
    return true;
  }});
  const docs=new Map(), models=new Map(), stack=new Set();
  let slots=[];
  for(const [path,bytes] of Object.entries(zip)){
    if(path.endsWith('.config')){
      try {const data=JSON.parse(strFromU8(bytes)); if(Array.isArray(data.filament_colour))slots=data.filament_colour;} catch {}
      continue;
    }
    const source=strFromU8(bytes);
    if(/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('未対応の3MFです。');
    const doc=new DOMParser().parseFromString(source,'application/xml');
    if(doc.querySelector('parsererror') || doc.documentElement.localName!=='model') throw Error('3MFのモデル情報を読み取れません。');
    const colors=new Map();
    for(const node of doc.querySelectorAll('basematerials,colorgroup')){
      colors.set(node.getAttribute('id'),Array.from(node.children,c=>c.getAttribute('displaycolor')||c.getAttribute('color')));
    }
    docs.set(path,{doc,colors});
    for(const obj of doc.querySelectorAll('resources > object')) models.set(path+'#'+obj.getAttribute('id'),obj);
  }
  const path=[...docs.keys()].find(p=>/^3D\/[^/]+\.model$/i.test(p));
  if(!path) throw Error('3MFの本体がありません。');
  const doc=docs.get(path).doc;
  const unit={micron:.001,millimeter:1,centimeter:10,meter:1000,inch:25.4,foot:304.8}[doc.documentElement.getAttribute('unit')||'millimeter'];
  if(typeof unit!=='number') throw Error('3MFの寸法単位を確認してください。');
  const root=new THREE.Group();
  root.scale.setScalar(unit);root.rotation.x=-Math.PI/2;
  let total=0,instances=0,approx=false;
  function add(node,file,parent){
    const external=node.getAttributeNS('http://schemas.microsoft.com/3dmanufacturing/production/2015/06','path');
    if(external) file=external.replace(/^\//,'');
    const key=file+'#'+node.getAttribute('objectid');
    const obj=models.get(key);
    if(!obj||stack.has(key)||stack.size>40||++instances>8192) throw Error('3MFのパーツ構成に対応していません。');
    stack.add(key);
    const group=new THREE.Group();
    parent.add(group);
    if(node.hasAttribute('transform')){
      const m=node.getAttribute('transform').trim().split(/\s+/).map(Number);
      if(m.length!==12||!m.every(Number.isFinite)) throw Error('3MFの座標変換が不正です。');
      group.matrix.set(m[0],m[3],m[6],m[9],m[1],m[4],m[7],m[10],m[2],m[5],m[8],m[11],0,0,0,1);
      group.matrix.decompose(group.position,group.quaternion,group.scale);
    }
    for(const child of obj.querySelectorAll('components > component')) add(child,file,group);
    const faces=obj.querySelectorAll('triangles > triangle');
    if(faces.length){
      if((total+=faces.length)>500000) throw Error('最大50万面までです。');
      const points=Array.from(obj.querySelectorAll('vertices > vertex'),v=>['x','y','z'].map(k=>Number(v.getAttribute(k))));
      const position=new Float32Array(faces.length*9), colors=new Float32Array(position.length);
      const color=new THREE.Color();
      faces.forEach((face,i)=>{
        const palette=docs.get(file).colors.get(face.getAttribute('pid')||obj.getAttribute('pid'));
        const code=face.getAttribute('paint_color');
        const slot=code==='4'?0:code==='8'?1:/^[0-9A-D]C$/i.test(code)?parseInt(code[0],16)+2:-1;
        for(let j=0;j<3;j++){
          const vertex=points[Number(face.getAttribute('v'+(j+1)))];
          if(!vertex||!vertex.every(Number.isFinite)) throw Error('3MFの頂点が不正です。');
          const index=face.getAttribute('p'+(j+1))??face.getAttribute('p1')??obj.getAttribute('pindex')??0;
          const hex=palette?.[index]??slots[slot];
          if((code || face.hasAttribute('pid')) && !hex) approx=true;
          color.set(typeof hex==='string' && /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(hex)?hex.slice(0,7):'#c0cbc6');
          position.set(vertex,i*9+j*3);color.toArray(colors,i*9+j*3);
        }
      });
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.BufferAttribute(position,3));
      geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
      const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide}));
      mesh.name=obj.getAttribute('name')||'3MF '+node.getAttribute('objectid');group.add(mesh);
    }
    stack.delete(key);
  }
  for(const item of doc.querySelectorAll('build > item')) add(item,path,root);
  root.userData.approximateColors=approx;
  return root;
}
