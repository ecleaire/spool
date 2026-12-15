import {finishInfo,usesSource} from './project.js';
import {repair} from './repair.js';
import {subdivide} from './detail.js';
import {read3mf} from './read3mf.js';
import {PLYLoader} from 'three/addons/loaders/PLYLoader.js';
import * as THREE from 'three';
import {STLLoader} from 'three/addons/loaders/STLLoader.js';
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js';
import {MTLLoader} from 'three/addons/loaders/MTLLoader.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

export const extension = name => name.split('.').at(-1).toLowerCase();
const modelTypes = new Set(['stl', 'obj', 'glb', 'gltf','3mf','ply']);
const supportedMaterials = /\.mtl$/i;

export function disposeModel(root) {
  const resources = new Set();
  root?.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    for (const material of [node.material].flat().filter(Boolean)) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture && value!==reflections) resources.add(value);
    }
  });
  for (const resource of resources) resource.dispose();
}

export async function readModel(files) {
  const models=files.filter(file=>modelTypes.has(extension(file.name)));
  if(models.length<=1) return readSingle(files);
  if(files.reduce((n,f)=>n+f.size,0)>200*1024**2 || models.length>24) throw Error('一度に24モデル、合計200 MBまでです。');
  const root=new THREE.Group(), sources=new Set(), assets=files.filter(file=>!models.includes(file));
  let cursor=0;
  try {
    for(const file of models){
      const model=await readSingle([file,...assets]);
      const group=new THREE.Group();
      group.name=file.name;
      group.add(model.root);root.add(group);
      if(model.root.animations?.length) throw Error('アニメーション付きモデルは個別に開いてください。');
      const box=new THREE.Box3().setFromObject(model.root);
      const width=box.max.x-box.min.x;
      group.position.x=cursor-box.min.x;
      cursor+=width+Math.max(width*.08,.001);
      for(const source of model.sources) sources.add(source);
    }
    return {root,sources:[...sources],name:'models-'+models.length};
  } catch(error){disposeModel(root);throw error;}
}

async function readSingle(files) {
  const models = files.filter(file => modelTypes.has(extension(file.name)));
  if (models.length !== 1) throw Error('STL・OBJ・GLB・glTF・PLY・3MFを選んでください。');
  if (files.reduce((bytes, file) => bytes + file.size, 0) > 200 * 1024 ** 2) {
    throw Error('ファイルの合計を200 MB以下にしてください。');
  }
  const [file] = models;
  const used=new Set([file]);
  const urls = new Map();
  const manager = new THREE.LoadingManager();
  let missingFile;
  let failedAsset = false;
  manager.onError = () => { failedAsset = true; };
  manager.setURLModifier(url => {
    if (/^(blob:|data:)/i.test(url)) return url;
    const filename = decodeURIComponent(url.split(/[?#]/)[0]).replaceAll('\\','/').split('/').at(-1);
    const matches = files.filter(asset => asset !== file && asset.name.normalize('NFC') === filename.normalize('NFC'));
    if (matches.length !== 1) {
      missingFile ??= filename;
      return 'data:application/octet-stream,';
    }
    const [asset] = matches;
    used.add(asset);
    if (!urls.has(asset)) urls.set(asset, URL.createObjectURL(asset));
    return urls.get(asset);
  });
  let root;
  try {
    const format = extension(file.name);
    if(format==='3mf') root=read3mf(await file.arrayBuffer());
    else if(format==='ply'){
      const geometry=new PLYLoader().parse(await file.arrayBuffer());
      if(!geometry.index) throw Error('面を持つPLYを選んでください。');
      root=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({side:THREE.DoubleSide,vertexColors:!!geometry.attributes.color}));
    } else if (format === 'stl') {
      const geometry = new STLLoader(manager).parse(await file.arrayBuffer());
      const material = new THREE.MeshStandardMaterial({color: geometry.hasColors ? 0xffffff : 0xc0cbc6, vertexColors: !!geometry.hasColors, side: THREE.DoubleSide});
      root = new THREE.Mesh(geometry, material);
      root.rotation.x = -Math.PI / 2;
    } else if (format === 'obj') {
      const source = await file.text();
      const loader = new OBJLoader(manager);
      const libraries = [...source.matchAll(/^\s*mtllib[ \t]+([^\r\n]+)/gm)].map(match => match[1].trim());
      const available = files.filter(asset => supportedMaterials.test(asset.name));
      if (libraries.length && available.length) {
        const ready = new Promise(resolve => { manager.onLoad = resolve; });
        manager.itemStart('obj');
        try {
          const mtl = new MTLLoader(manager);
          const material = new Map();
          for (const library of libraries) {
            const name = library.replaceAll('\\','/').split('/').at(-1);
            const asset = available.find(item => item.name.normalize('NFC') === name.normalize('NFC'));
            if (!asset) throw Error('関連ファイル「' + name + '」も一緒に選択してください。');
            used.add(asset);
            const parsed = mtl.parse(await asset.text(), '');
            for (const key of Object.keys(parsed.materialsInfo)) material.set(key, parsed);
          }
          loader.setMaterials({create: name => material.get(name)?.create(name)});
          root = loader.parse(source);
        } finally {
          manager.itemEnd('obj');
          await ready;
        }
      } else {
        root = loader.parse(source);
      }
      root.traverse(node => {
        if (!node.isMesh) return;
        const original = [node.material].flat();
        const converted = original.map(material => new THREE.MeshStandardMaterial({
          name: material.name, color: material.color, map: material.map ?? null,
          opacity: material.opacity, transparent: material.transparent, vertexColors: material.vertexColors,
          side: material.side, roughness: .78,
        }));
        for (const material of original) material.dispose();
        node.material = Array.isArray(node.material) ? converted : converted[0];
      });
    } else {
      const result = await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
      root = result.scene;
      root.animations = result.animations;
    }
    if (failedAsset || missingFile) throw Error('関連ファイルを読み込めませんでした。');
    return {root, name: file.name, sources:[...used]};
  } catch (error) {
    disposeModel(root);
    if (missingFile) throw Error('関連ファイル「' + missingFile + '」を1つ、一緒に選択してください。');
    if (/DRACOLoader|KTX2Loader/.test(error.message)) {
      throw Error('Draco・KTX2で圧縮されたモデルは、圧縮を解除してから読み込んでください。');
    }
    throw error;
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url);
  }
}

// A neutral studio with broad light panels gives metals reflections even offline.
let reflections;
function studio(){
  if(reflections)return reflections;
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=256;
  const ctx=canvas.getContext('2d');
  const sky=ctx.createLinearGradient(0,0,0,256);
  for(const [y,color] of [[0,'#fcfcff'],[.43,'#9099a3'],[.51,'#35383e'],[.62,'#a6a6a6'],[1,'#545457']])sky.addColorStop(y,color);
  ctx.fillStyle=sky;ctx.fillRect(0,0,512,256);
  ctx.fillStyle='#fff';
  for(const [x,w] of [[20,60],[153,14],[252,90],[420,22]])ctx.fillRect(x,38,w,104);
  reflections=new THREE.CanvasTexture(canvas);
  reflections.mapping=THREE.EquirectangularReflectionMapping;
  reflections.colorSpace=THREE.SRGBColorSpace;
  return reflections;
}
function setupFinish(material){
  if(!material.isMeshStandardMaterial||!/^SPOOL (metallic|glossy|clear|mixed)/.test(material.name))return;
  material.envMap=studio();
  material.envMapIntensity=material.metalness>0?1.1:.42;
  if(material.transparent)material.depthWrite=false;
}
function coatingSlot(entry,face,id){
  const base=usesSource(id)?entry.base[face]:-1;
  const key=id+2097152*(base+1);
  if(entry.coats.has(key))return entry.coats.get(key);
  const [type,amount,metal,gloss]=finishInfo(id),t=amount/100;
  const source=entry.materials[base];
  const opt={side:THREE.DoubleSide,vertexColors:true,roughness:.66,name:'SPOOL face paint'};
  if(source){
    opt.color=source.color??0xffffff;
    opt.map=source.map??null;
    opt.vertexColors=!!source.vertexColors;
    opt.normalMap=source.normalMap??null;
  }
  if(type===1)Object.assign(opt,{roughness:1,name:'SPOOL matte paint'});
  if(type===2)Object.assign(opt,{roughness:amount===75?.22:.7-.64*t,clearcoat:t,clearcoatRoughness:.45-.42*t,name:'SPOOL glossy paint'});
  if(type===3)Object.assign(opt,{roughness:.16,transparent:t>0,opacity:1-t,depthWrite:t===0,name:'SPOOL clear '+amount});
  if(type===4)Object.assign(opt,{roughness:.3,metalness:t,name:'SPOOL metallic paint'});
  if(type===5){
    const shine=gloss/100;
    Object.assign(opt,{name:'SPOOL mixed paint',transparent:t>0,opacity:1-t,depthWrite:t===0,
      metalness:metal/100,roughness:.66-.6*shine,clearcoat:shine,clearcoatRoughness:.45-.42*shine});
  }
  const material=type===0&&!source
    ? new THREE.MeshBasicMaterial({name:opt.name,vertexColors:true,side:opt.side})
    : (type===2||type===5)?new THREE.MeshPhysicalMaterial(opt):new THREE.MeshStandardMaterial(opt);
  setupFinish(material);
  const slot=entry.mesh.material.push(material)-1;
  entry.coats.set(key,slot);
  return slot;
}

// Some STL writers emit zero normals. Lit paint needs a usable normal even
// when the original material was unlit or relied on flat shading.
function repairNormals(geometry) {
  const normals = geometry.getAttribute('normal');
  if (!normals) {
    geometry.computeVertexNormals();
    return geometry.attributes.position.count;
  }
  let repaired=0;
  const positions = geometry.getAttribute('position');
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let i = 0; i < normals.count; i++) {
    const lengthSq = normal.fromBufferAttribute(normals, i).lengthSq();
    if (Number.isFinite(lengthSq) && lengthSq > 1e-12) continue;
    const start = i - i % 3;
    a.fromBufferAttribute(positions, start);
    b.fromBufferAttribute(positions, start + 1);
    c.fromBufferAttribute(positions, start + 2);
    THREE.Triangle.getNormal(a, b, c, normal);
    normals.setXYZ(i, normal.x, normal.y, normal.z);
    repaired++;
  }
  return repaired;
}

export function prepareFaces(root,detail=0,fix=0) {
  const originals = new Set();
  const entries = new Map();
  let total = 0;
  const fixes={duplicates:0,degenerate:0,flipped:0,holes:0};
  try {
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      if (mesh.isInstancedMesh) throw Error('インスタンス化されたモデルは、通常のメッシュに変換してから読み込んでください。');
      const source = mesh.geometry;
      const factor=4**detail;
      let count = (source.index?.count ?? source.attributes.position?.count ?? 0) / 3 * factor;
      if (!Number.isInteger(count) || !count) return;
      total += count;
      if (total > 500000) throw Error('最大50万面まで編集できます。モデルの面数を減らしてください。');
      const geometry = source.index ? source.toNonIndexed() : source.clone();
      const materials=[mesh.material].flat();
      let sourceBase=new Uint32Array(count/factor);
      if(materials.length>1)for(const group of source.groups)sourceBase.fill(group.materialIndex,group.start/3,(group.start+group.count)/3);
      if(fix){
        const result=repair(geometry,sourceBase,fix===2);
        for(const key of Object.keys(fixes)) fixes[key]+=result[key];
        sourceBase=result.material;total-=count;count=sourceBase.length*factor;total+=count;
        if(total>500000)throw Error('修復後の面数が50万面を超えます。');
      }
      subdivide(geometry,detail);
      const repaired=repairNormals(geometry);
      const base=new Uint32Array(count);
      for(let i=0;i<count;i++)base[i]=sourceBase[Math.floor(i/factor)];
      const originalColor = geometry.getAttribute('color');
      const stride = originalColor?.itemSize === 4 ? 4 : 3;
      const colors = new Float32Array(count * 3 * stride).fill(1);
      for (let i = 0; originalColor && i < originalColor.count; i++) {
        colors[i * stride] = originalColor.getX(i);
        colors[i * stride + 1] = originalColor.getY(i);
        colors[i * stride + 2] = originalColor.getZ(i);
        if (stride === 4) colors[i * stride + 3] = originalColor.getW(i);
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors.slice(), stride));
      const index = new Uint32Array(count * 3);
      geometry.setIndex(new THREE.BufferAttribute(index, 1));
      geometry.clearGroups();
      mesh.geometry = geometry;
      originals.add(source);
      mesh.material = [...materials];
      mesh.material.forEach(setupFinish);
      const entry = {coats:new Map(),repaired, mesh, count, base, materials, index, colors, stride, paint: new Map()};
      groupFaces(entry);
      entries.set(mesh, entry);
    });
  } finally {
    for (const geometry of originals) geometry.dispose();
  }
  if (!entries.size) throw Error('着色できる三角形の面が見つかりませんでした。');
  return {entries, total,fixes};
}

const mixedColor = new THREE.Color();
const brushColor=new THREE.Color();
let lastHex;
export function setFace(entry, face, value) {
  const {mesh, colors, stride, paint}=entry;
  const slot=value ? coatingSlot(entry,face,value.finish) : entry.base[face];
  if(entry.slots[face]!==slot){
    entry.slots[face]=slot;
    entry.regroup=true;
  }
  const attribute = mesh.geometry.getAttribute('color');
  if(value)paint.set(face,value);else paint.delete(face);
  if (value && !usesSource(value.finish)) {
    if(lastHex!==value.hex){brushColor.set(value.hex);lastHex=value.hex;}
    for (let vertex = face * 3; vertex < face * 3 + 3; vertex++) {
      if (stride === 4) attribute.setXYZW(vertex, brushColor.r, brushColor.g, brushColor.b, 1);
      else attribute.setXYZ(vertex, brushColor.r, brushColor.g, brushColor.b);
    }
  } else {
    const start = face * 3 * stride;
    attribute.array.set(colors.subarray(start, start + 3 * stride), start);
  }
  // Coalesce pending uploads, including edits made while a part is hidden.
  const start=face*3*stride, size=3*stride;
  const range=attribute.updateRanges[0];
  if(!range) attribute.addUpdateRange(start,size);
  else {
    const end=Math.max(range.start+range.count,start+size);
    range.start=Math.min(range.start,start);
    range.count=end-range.start;
  }
  attribute.needsUpdate=true;
}

// Keep the three vertices of each original face stable while grouping draw calls by material.
export function groupFaces(entry) {
  const {mesh,count,base,materials,index}=entry;
  if(!entry.slots) entry.slots=base.slice();
  else if(!entry.regroup) return;
  entry.regroup=false;
  const {slots}=entry;
  const geometry=mesh.geometry;
  const sizes = new Uint32Array(mesh.material.length);
  for (let face = 0; face < count; face++) sizes[slots[face]] += 3;
  const offsets = new Uint32Array(sizes.length);
  geometry.clearGroups();
  let start = 0;
  for (let i = 0; i < sizes.length; i++) {
    offsets[i] = start;
    if (sizes[i]) geometry.addGroup(start, sizes[i], i);
    start += sizes[i];
  }
  for (let face = 0; face < count; face++) {
    const slot = slots[face];
    const offset = offsets[slot];
    index[offset] = face * 3;
    index[offset + 1] = face * 3 + 1;
    index[offset + 2] = face * 3 + 2;
    offsets[slot] += 3;
  }
  geometry.index.needsUpdate = true;
}

const sampleCanvas = document.createElement('canvas');
sampleCanvas.width = sampleCanvas.height = 1;
const sampleContext = sampleCanvas.getContext('2d', {willReadFrequently:true});
const uv = new THREE.Vector2(), vertices = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const barycentric = new THREE.Vector3();
export function sampleFace(entry, face, hit) {
  const painted = entry.paint.get(face);
  if (painted && !usesSource(painted.finish)) return painted.hex;
  const {mesh, base, materials, colors, stride} = entry;
  const material = materials[base[face]];
  const result = material.color?.clone() ?? new THREE.Color(0xffffff);
  if (material.vertexColors) {
    for (let i = 0; i < 3; i++) mesh.getVertexPosition(face * 3 + i, vertices[i]);
    if(hit)THREE.Triangle.getBarycoord(mesh.worldToLocal(hit.point.clone()), ...vertices, barycentric);
    else barycentric.setScalar(1/3);
    if (barycentric.x >= 0 && barycentric.y >= 0 && barycentric.z >= 0) {
      const start = face * 3 * stride;
      const channel = i => colors[start + i] * barycentric.x +
        colors[start + stride + i] * barycentric.y + colors[start + 2 * stride + i] * barycentric.z;
      result.multiply(mixedColor.setRGB(channel(0), channel(1), channel(2)));
    }
  }
  const map = material.map;
  const mapUV = map?.channel === 1 ? hit?.uv1 : hit?.uv;
  if (map?.image && mapUV && sampleContext) {
    try {
      map.updateMatrix();
      map.transformUv(uv.copy(mapUV));
      const {width, height} = map.image;
      const x = THREE.MathUtils.clamp(Math.floor(uv.x * width), 0, width - 1);
      const y = THREE.MathUtils.clamp(Math.floor(uv.y * height), 0, height - 1);
      sampleContext.clearRect(0, 0, 1, 1);
      sampleContext.drawImage(map.image, x, y, 1, 1, 0, 0, 1, 1);
      const [r, g, b] = sampleContext.getImageData(0, 0, 1, 1).data;
      result.multiply(mixedColor.setRGB(r / 255, g / 255, b / 255, map.colorSpace || THREE.SRGBColorSpace));
    } catch {
      // Some texture formats are GPU-only. The material's base color is still available.
    }
  }
  return '#' + result.getHexString();
}

// Fill edge-connected faces on the clicked plane without crossing a fold,
// a gap, or a change in the original material or applied paint.
export function coplanarFaces(entry, seed, angle = 0) {
  const {mesh, count, base, paint} = entry;
  const geometry = mesh.geometry;
  geometry.computeBoundingBox();
  const extent = geometry.boundingBox.getSize(new THREE.Vector3()).length();
  const tolerance = Math.max(extent * 1e-6, Number.EPSILON);
  const position = geometry.getAttribute('position');
  const [a,b,c] = vertices;
  const planeNormal = new THREE.Vector3();
  const normal = new THREE.Vector3();
  function readTriangle(face) {
    a.fromBufferAttribute(position, face * 3);
    b.fromBufferAttribute(position, face * 3 + 1);
    c.fromBufferAttribute(position, face * 3 + 2);
  }
  readTriangle(seed);
  THREE.Triangle.getNormal(a, b, c, planeNormal);
  if (!planeNormal.lengthSq()) return [seed];
  const origin = a.clone();
  const color = paint.get(seed);
  const vertexKeys = new Map();
  const edgeFaces = new Map();
  const edgesByFace = new Map();
  const inPlane = point => Math.abs(planeNormal.dot(point.sub(origin))) <= tolerance;
  function weldedVertex(point) {
    const key = [point.x, point.y, point.z].map(component => Math.round(component / tolerance)).join(',');
    if (!vertexKeys.has(key)) vertexKeys.set(key, vertexKeys.size);
    return vertexKeys.get(key);
  }
  const edgeKey = (u,v) => Math.min(u,v) * (count * 3 + 1) + Math.max(u,v);
  for (let face = 0; face < count; face++) {
    const coating = paint.get(face);
    if (color?.hex !== coating?.hex || color?.finish !== coating?.finish || (!color && base[seed] !== base[face])) continue;
    readTriangle(face);
    THREE.Triangle.getNormal(a, b, c, normal);
    if (angle ? planeNormal.dot(normal) < Math.cos(angle * Math.PI / 180) - 1e-7 : planeNormal.dot(normal) < .9995 || !inPlane(a) || !inPlane(b) || !inPlane(c)) continue;
    const u = weldedVertex(a), v = weldedVertex(b), w = weldedVertex(c);
    const edges = [edgeKey(u,v), edgeKey(v,w), edgeKey(w,u)];
    edgesByFace.set(face, edges);
    for (const edge of edges) {
      const neighbours = edgeFaces.get(edge);
      if (neighbours) neighbours.push(face);
      else edgeFaces.set(edge, [face]);
    }
  }
  const visited = new Set([seed]);
  const pending = [seed];
  while (pending.length) {
    for (const edge of edgesByFace.get(pending.pop()) ?? []) {
      const neighbours = edgeFaces.get(edge);
      if (!neighbours) continue;
      edgeFaces.delete(edge);
      for (const face of neighbours) {
        if (visited.has(face)) continue;
        visited.add(face);
        pending.push(face);
      }
    }
  }
  return visited;
}
