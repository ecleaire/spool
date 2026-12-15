import * as THREE from 'three';

// Weld only coincident endpoints. A UV seam or a projection change splits the island.
export function islands(entry, axes, uv) {
  const pos=entry.mesh.geometry.attributes.position;
  const ids=new Map(),edges=new Map(),stride=entry.count*3+1;
  const group=Int32Array.from({length:entry.count},(_,i)=>i);
  function root(i){
    while(group[i]!==i){group[i]=group[group[i]];i=group[i];}
    return i;
  }
  function vertex(i,axis){
    let key=axis+':'+pos.getX(i)+','+pos.getY(i)+','+pos.getZ(i);
    if(uv)key+=':'+uv.getX(i)+','+uv.getY(i);
    if(!ids.has(key))ids.set(key,ids.size);
    return ids.get(key);
  }
  for(let f=0;f<entry.count;f++){
    const axis=axes?.[f]??0;
    const a=vertex(3*f,axis),b=vertex(3*f+1,axis),c=vertex(3*f+2,axis);
    link(a,b,f);link(b,c,f);link(c,a,f);
  }
  function link(a,b,f){
    if(a===b)return;
    const key=Math.min(a,b)*stride+Math.max(a,b);
    const previous=edges.get(key);
    if(previous===undefined)edges.set(key,f);
    else group[root(f)]=root(previous);
  }
  for(let f=0;f<group.length;f++)group[f]=root(f);
  return group;
}

// Use the dominant signed normal for connected planar patches. In triangle
// mode each face instead uses its own orthonormal basis, preserving angles.
export function unwrap(entry,separate){
  if(entry.count>150000)throw Error('自動展開は1パーツ15万面までです。細分化の倍率を下げてください。');
  const p=entry.mesh.geometry.attributes.position;
  const values=new Float64Array(entry.count*6),axes=new Int8Array(entry.count);
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),normal=a.clone(),point=a.clone(),vertical=a.clone();
  for(let f=0;f<entry.count;f++){
    a.fromBufferAttribute(p,3*f);
    b.fromBufferAttribute(p,3*f+1).sub(a);
    c.fromBufferAttribute(p,3*f+2).sub(a);
    normal.crossVectors(b,c);
    const abs=normal.toArray().map(Math.abs);
    const axis=abs.indexOf(Math.max(...abs)),sign=normal.getComponent(axis)<0?-1:1;
    axes[f]=sign*(axis+1);
    if(separate)vertical.crossVectors(normal.normalize(),b.normalize());
    for(let j=0;j<3;j++){
      point.fromBufferAttribute(p,3*f+j);
      if(separate)point.sub(a);
      values[6*f+2*j]=separate?point.dot(b):sign*point.getComponent((axis+1)%3);
      values[6*f+2*j+1]=separate?point.dot(vertical):point.getComponent((axis+2)%3);
    }
  }
  const group=separate?null:islands(entry,axes);
  const boxes=new Map();
  for(let i=0;i<values.length;i+=2){
    const f=Math.floor(i/6),id=group?group[f]:f;
    if(!boxes.has(id))boxes.set(id,{u:Infinity,v:Infinity,right:-Infinity,top:-Infinity});
    const box=boxes.get(id);
    box.u=Math.min(box.u,values[i]);box.v=Math.min(box.v,values[i+1]);
    box.right=Math.max(box.right,values[i]);box.top=Math.max(box.top,values[i+1]);
  }
  const list=[...boxes.values()];
  let area=0,largest=0;
  for(const box of list){
    box.w=box.right-box.u;box.h=box.top-box.v;
    largest=Math.max(largest,box.w,box.h);area+=box.w*box.h;
  }
  if(!area||!Number.isFinite(area))throw Error('展開できる面がありません。');
  list.sort((a,b)=>b.h-a.h);
  const pad=Math.sqrt(area/list.length)*.035;
  const limit=Math.max(largest,Math.sqrt(area)*1.08)+2*pad;
  let x=pad,y=pad,row=0,right=0;
  for(const box of list){
    if(x>pad&&x+box.w+pad>limit){x=pad;y+=row+pad;row=0;}
    box.x=x;box.y=y;
    x+=box.w+pad;right=Math.max(right,x);row=Math.max(row,box.h);
  }
  const height=y+row+pad,span=Math.max(right,height);
  for(let i=0;i<values.length;i+=2){
    const f=Math.floor(i/6),box=boxes.get(group?group[f]:f);
    values[i]=(values[i]-box.u+box.x+(span-right)/2)/span;
    values[i+1]=(values[i+1]-box.v+box.y+(span-height)/2)/span;
  }
  return {values:Float32Array.from(values),count:list.length};
}
