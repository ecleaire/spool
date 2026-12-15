import * as THREE from 'three';

export function reshape(entry,positions){
  const g=entry.mesh.geometry;
  if(!entry.initialSurface)entry.initialSurface={position:g.attributes.position,normal:g.attributes.normal};
  entry.shape=positions;
  if(positions){
    g.setAttribute('position',new THREE.BufferAttribute(positions,3));
    g.deleteAttribute('normal');
    g.computeVertexNormals();
  }else{
    g.setAttribute('position',entry.initialSurface.position);
    g.setAttribute('normal',entry.initialSurface.normal);
  }
  g.computeBoundingBox();g.computeBoundingSphere();
}

// A welded point moves once even when a material boundary duplicates its vertices.
export function sculpt(entry,selected,action,amount){
  const geo=entry.mesh.geometry,attr=geo.attributes.position;
  if(geo.attributes.skinIndex||Object.keys(geo.morphAttributes).length) throw Error('スキン・モーフのないパーツを選択してください。');
  if(entry.count>150000)throw Error('形状編集は1パーツ15万面までです。');
  if(!selected?.size) throw Error('対象パーツの面を選択してください。');
  const vertices=new Map(),points=[];
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),normal=a.clone();
  for(let i=0;i<attr.count;i++){
    const v=new THREE.Vector3().fromBufferAttribute(attr,i);
    const key=v.toArray().join(',');
    if(!vertices.has(key))vertices.set(key,{v,n:new THREE.Vector3(),neighbors:new Set(),selected:false});
    const p=vertices.get(key);
    if(selected.has(Math.floor(i/3)))p.selected=true;
    points.push(p);
  }
  for(let i=0;i<points.length;i+=3){
    const u=points[i],v=points[i+1],w=points[i+2];
    THREE.Triangle.getNormal(a.copy(u.v),b.copy(v.v),c.copy(w.v),normal);
    for(const p of [u,v,w]){
      if(!p.selected)continue;
      p.n.add(normal);
      for(const other of [u,v,w])if(p!==other)p.neighbors.add(other);
    }
  }
  geo.computeBoundingBox();
  const size=geo.boundingBox.getSize(a),step=Math.max(...size.toArray())*amount/100;
  for(const p of vertices.values()){
    if(!p.selected)continue;
    p.moved=p.v.clone();
    if(action==='smooth'&&p.neighbors.size){
      a.set(0,0,0);
      for(const n of p.neighbors)a.add(n.v);
      p.moved.lerp(a.divideScalar(p.neighbors.size),Math.min(.9,amount/10));
    }else if(action!=='smooth')p.moved.addScaledVector(p.n.normalize(),action==='inflate'?step:-step);
  }
  const result=new Float32Array(attr.count*3);
  points.forEach((p,i)=>(p.moved||p.v).toArray(result,3*i));
  if(!result.every(Number.isFinite))throw Error('形状を計算できません。');
  return result;
}
