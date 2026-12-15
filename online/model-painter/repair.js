import * as THREE from 'three';

// Work on a private, non-indexed copy. Only simple triangular openings can
// be filled without making assumptions about polygon triangulation.
export function repair(geo,base,cap){
  if(geo.attributes.skinIndex||Object.keys(geo.morphAttributes).length)throw Error('スキン・モーフ付きモデルでは形状修復をオフにしてください。');
  if(base.length>150000)throw Error('形状修復は1パーツ15万面までです。');
  const pos=geo.attributes.position,ids=new Map(),seen=new Set(),faces=[],edges=new Map();
  const vector=new THREE.Vector3(),a=vector.clone(),b=vector.clone(),c=vector.clone();
  function id(i){
    const k=pos.getX(i)+','+pos.getY(i)+','+pos.getZ(i);
    if(!ids.has(k))ids.set(k,ids.size);
    return ids.get(k);
  }
  let duplicates=0,degenerate=0,flipped=0,holes=0;
  for(let f=0;f<base.length;f++){
    const indices=[3*f,3*f+1,3*f+2],v=indices.map(id);
    a.fromBufferAttribute(pos,indices[0]);b.fromBufferAttribute(pos,indices[1]);c.fromBufferAttribute(pos,indices[2]);
    if(!b.sub(a).cross(c.sub(a)).lengthSq()){degenerate++;continue;}
    const key=v.slice().sort((x,y)=>x-y).join(',');
    if(seen.has(key)){duplicates++;continue;}
    seen.add(key);
    const face={v,indices,material:base[f],links:[],flip:null};faces.push(face);
    for(let i=0;i<3;i++){
      const x=v[i],y=v[(i+1)%3],edge=Math.min(x,y)*500001+Math.max(x,y);
      if(!edges.has(edge))edges.set(edge,[]);
      edges.get(edge).push({face,i,x,y});
    }
  }
  if(!faces.length) throw Error('修復後に有効な面が残りません。');
  for(const links of edges.values()){
    if(links.length!==2)continue;
    const [u,v]=links,reverse=u.x===v.x;
    u.face.links.push([v.face,reverse]);v.face.links.push([u.face,reverse]);
  }
  for(const first of faces){
    if(first.flip!==null)continue;
    first.flip=false;
    const queue=[first];
    for(const face of queue){
      for(const [other,reverse] of face.links){
        if(other.flip!==null)continue;
        other.flip=face.flip!==reverse;queue.push(other);
      }
    }
    if(queue.filter(f=>f.flip).length>queue.length/2)for(const f of queue)f.flip=!f.flip;
  }
  if(cap){
    const boundary=new Map(),inbound=new Map();
    for(const links of edges.values()){
      if(links.length!==1)continue;
      const {face,i,x,y}=links[0];
      const [from,to,index]=face.flip?[y,x,face.indices[(i+1)%3]]:[x,y,face.indices[i]];
      boundary.set(from,boundary.has(from)?null:{from,to,index,material:face.material});
      inbound.set(to,(inbound.get(to)||0)+1);
    }
    for(const u of boundary.values()){
      if(!u)continue;
      const v=boundary.get(u.to),w=v&&boundary.get(v.to);
      if(!w||w.to!==u.from||u.from>v.from||u.from>w.from)continue;
      const points=[u.from,v.from,w.from];
      if(points.some(p=>inbound.get(p)!==1)||seen.has(points.sort((x,y)=>x-y).join(',')))continue;
      faces.push({indices:[u.index,w.index,v.index],material:u.material,flip:false});holes++;
    }
  }
  const material=new Uint32Array(faces.length);
  faces.forEach((face,i)=>{
    if(face.flip){face.indices.reverse();flipped++;}
    material[i]=face.material;
  });
  for(const [name,src] of Object.entries(geo.attributes)){
    if(name==='normal'||name==='tangent'){geo.deleteAttribute(name);continue;}
    const dst=new THREE.BufferAttribute(new Float32Array(faces.length*3*src.itemSize),src.itemSize);
    let n=0;
    for(const face of faces)for(const j of face.indices){
      for(let k=0;k<src.itemSize;k++)dst.setComponent(n,k,src.getComponent(j,k));
      n++;
    }
    geo.setAttribute(name,dst);
  }
  geo.computeVertexNormals();geo.computeBoundingBox();geo.computeBoundingSphere();
  return {material,duplicates,degenerate,flipped,holes};
}
