import * as THREE from 'three';

// Index shared edges in source coordinates, independent of material draw groups.
function edges(entry, callback) {
  const p=entry.mesh.geometry.attributes.position;
  const vertices=new Map(), links=new Map();
  const stride=entry.count*3+1;
  function id(i) {
    const key=p.getX(i)+','+p.getY(i)+','+p.getZ(i);
    if(!vertices.has(key)) vertices.set(key,vertices.size);
    return vertices.get(key);
  }
  for(let face=0;face<entry.count;face++){
    const a=id(3*face), b=id(3*face+1), c=id(3*face+2);
    callback?.(face,a,b,c);
    function link(i,j) {
      const k=Math.min(i,j)*stride+Math.max(i,j);
      const prior=links.get(k);
      if(prior===undefined) links.set(k,face);
      else if(typeof prior==='number') links.set(k,[prior,face]);
      else prior.push(face);
    }
    link(a,b); link(b,c); link(c,a);
  }
  return links;
}

export function resizeSelection(entry,original,grow) {
  const result=new Set(original);
  if(original?.size) {
    for(const faces of edges(entry).values()) {
      if(typeof faces==='number') {
        if(!grow) result.delete(faces);
        continue;
      }
      if(faces.some(f=>original.has(f)) && faces.some(f=>!original.has(f))){
        for(const f of faces) grow?result.add(f):result.delete(f);
      }
    }
  }
  return result;
}

export function inspect(entries,root) {
  let zero=0, open=0, overlap=0, crowded=0, area=0, repaired=0;
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),triangle=new THREE.Triangle(a,b,c);
  root.updateWorldMatrix(true,true);
  const local=root.parent.matrixWorld.clone().invert();
  const box=new THREE.Box3();
  for(const entry of entries.values()){
    repaired+=entry.repaired;
    const seen=new Set();
    const links=edges(entry,(face,u,v,w)=>{
      const key=[u,v,w].sort((x,y)=>x-y).join(',');
      if(seen.has(key)) overlap++;
      seen.add(key);
      for(const [j,point] of [a,b,c].entries()) {
        entry.mesh.getVertexPosition(face*3+j,point).applyMatrix4(entry.mesh.matrixWorld).applyMatrix4(local);
        box.expandByPoint(point);
      }
      const size=triangle.getArea();
      if(size===0) zero++;
      area+=size;
    });
    for(const neighbours of links.values()){
      if(typeof neighbours==='number') open++;
      else if(neighbours.length>2) crowded++;
    }
  }
  const size=box.getSize(a).toArray().map(x=>Number(x.toPrecision(5))).join(' × ');
  return ['寸法 XYZ　'+size,'表面積　'+Number(area.toPrecision(6)),'パーツ　'+entries.size,
    '補正した頂点法線　'+repaired,'面積ゼロ　'+zero,'重複面　'+overlap,'開いた辺　'+open,'3面以上が接する辺　'+crowded].join('\n');
}

export function heightFunction(wrapper,axis) {
  wrapper.updateWorldMatrix(true,true);
  const box=new THREE.Box3().setFromObject(wrapper,true);
  const span=box.max[axis]-box.min[axis];
  const v=new THREE.Vector3();
  return (entry,i)=>{
    let sum=0;
    for(let j=0;j<3;j++) sum+=entry.mesh.getVertexPosition(i*3+j,v).applyMatrix4(entry.mesh.matrixWorld)[axis];
    return span?THREE.MathUtils.clamp((sum/3-box.min[axis])/span,0,1):0;
  };
}
