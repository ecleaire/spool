import {
  Box3,
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  EquirectangularReflectionMapping,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  LoadingManager,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Shape,
  Source,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { readModelBytes, normalizeBackground, resolveModelFile } from "./model-package.js";
const resizedCanvases=new WeakSet();
function disposeScene(i) {
  if (!i) return;
  let e = /* @__PURE__ */ new Set(), t = /* @__PURE__ */ new Set(), n = /* @__PURE__ */ new Set();
  i.traverse((s) => {
    s.geometry && n.add(s.geometry);
    for (let r of Array.isArray(s.material) ? s.material : s.material ? [s.material] : []) {
      t.add(r);
      for (let a of Object.values(r)) a?.isTexture && e.add(a);
    }
  });
  const bitmaps=new Set();
  for (const texture of e) {
    const image=texture.source?.data;
    if(resizedCanvases.has(image))image.width=image.height=1;
    if(texture.source?.data?.close)bitmaps.add(texture.source.data);
    texture.dispose();
  }
  for(const bitmap of bitmaps)bitmap.close();
  for (let s of t) s.dispose();
  for (let s of n) s.dispose();
}
async function limitDetailTextures(scene) {
  const touchApple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
  const constrained=touchApple || (navigator.deviceMemory>0 && navigator.deviceMemory<=4) ||
    matchMedia("(pointer: coarse)").matches;
  if(!constrained)return;
  const byImage=new Map();
  scene.traverse(node=>{
    for(const material of Array.isArray(node.material)?node.material:node.material?[node.material]:[]){
      for(const texture of Object.values(material)){
        const image=texture?.isTexture && texture.image;
        if(!image || Math.max(image.width,image.height)<=2048)continue;
        if(!byImage.has(image))byImage.set(image,new Set());
        byImage.get(image).add(texture);
      }
    }
  });
  for(const [image,textures] of byImage){
    const scale=2048/Math.max(image.width,image.height);
    try{
      const width=Math.max(1,Math.round(image.width*scale));
      const height=Math.max(1,Math.round(image.height*scale));
      let bitmap;
      if(typeof createImageBitmap==="function"){
        try{bitmap=await createImageBitmap(image,{resizeWidth:width,resizeHeight:height,resizeQuality:"low"})}
        catch{/* WebKit may reject bitmap sources or resize options. */}
      }
      if(bitmap?.width!==width || bitmap?.height!==height){
        if(bitmap!==image)bitmap?.close?.();
        const canvas=document.createElement("canvas");
        canvas.width=width;
        canvas.height=height;
        const ctx=canvas.getContext("2d");
        if(!ctx)continue;
        ctx.drawImage(image,0,0,width,height);
        resizedCanvases.add(canvas);
        bitmap=canvas;
      }
      const source=new Source(bitmap);
      for(const texture of textures){
        texture.source=source;
        texture.needsUpdate=true;
      }
      image.close?.();
    }catch{
      // Keep the original image if this decoder cannot resize it.
    }
  }
}
async function parseModel(i, preparedSource, {detailPreview=false}={}) {
  const source = preparedSource ?? await readModelBytes(i, {parsedGltf:true});
  const resourceUrls = new Map();
  const releaseUrls = () => resourceUrls.forEach(url => URL.revokeObjectURL(url));
  const n = new LoadingManager();
  n.setURLModifier((a) => {
    if (a.startsWith("blob:")) return a;
    if (a.startsWith("data:")) {
      if (!/^data:(application\/(octet-stream|gltf-buffer)|image\/(png|jpeg|webp));base64,/i.test(a)) throw Error("対応していないデータ形式です。");
      return a;
    }
    const file=resolveModelFile(i,a);
    if (!resourceUrls.has(file)) resourceUrls.set(file,URL.createObjectURL(file.blob));
    return resourceUrls.get(file);
  });
  let s = new GLTFLoader(n), r;
  try {
    r = await s.parseAsync(source, "");
    if(detailPreview)await limitDetailTextures(r.scene);
    let a = 0, o = /* @__PURE__ */ new Set();
    const dataBuffers = new Set(), images = new Set();
    let estimatedBytes=0;
    if (r.scene.traverse((l) => {
      for (const material of Array.isArray(l.material) ? l.material : l.material ? [l.material] : []) {
        const index = r.parser.associations.get(material)?.materials;
        const pbr = r.parser.json.materials?.[index]?.pbrMetallicRoughness;
        // GLTFLoader can resolve a failed texture as null and still return a white mesh.
        if (pbr?.baseColorTexture && !material.map) {
          throw Error("モデルの色を指定する画像を読み取れません。テクスチャを確認して書き出し直してください。");
        }
        for(const value of Object.values(material)){
          const image=value?.isTexture && value.image;
          if(!image || images.has(image))continue;
          images.add(image);
          estimatedBytes+=(image.width||0)*(image.height||0)*6;
        }
      }
      const geometry=l.geometry;
      if(geometry){
        for(const attribute of [...Object.values(geometry.attributes),geometry.index,...Object.values(geometry.morphAttributes).flat()]){
          const buffer=(attribute?.array || attribute?.data?.array)?.buffer;
          if(!buffer || dataBuffers.has(buffer))continue;
          dataBuffers.add(buffer);
          estimatedBytes+=buffer.byteLength;
        }
      }
      let h = l.geometry?.attributes?.position;
      a += h?.count || 0;
      let u = h?.array || h?.data?.array;
      if (u && !o.has(u)) {
        o.add(u);
        for (let d = 0; d < u.length; d++) if (!Number.isFinite(u[d])) throw Error("モデルの頂点に不正な数値があります。書き出し直してください。");
      }
    }), a > 2e6) throw Error("モデルが大きすぎます。頂点数を200万以下に軽量化してください。");
    let c = new Box3().setFromObject(r.scene);
    if (c.isEmpty() || ![...c.min.toArray(), ...c.max.toArray()].every(Number.isFinite)) throw Error("表示できる形状がモデルにありません。");
    return { scene: r.scene, box: c, estimatedBytes, vertexCount:a, dispose() {
      disposeScene(r.scene), releaseUrls();
    } };
  } catch (a) {
    throw r && disposeScene(r.scene), releaseUrls(), Error(a.message?.includes("モデル") || a.message?.includes("選んで") ? a.message : "3Dモデルを開けません。補助ファイルや書き出し形式を確認してください。");
  }
}
function watchGalleryViewer(viewer, controls) {
  const dialog = viewer.closest("#work-detail");
  if (!dialog) return null;
  const listeners = new AbortController();
  const options = { capture: true, passive: true, signal: listeners.signal };
  const pointers = /* @__PURE__ */ new Set();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let lastActivity = performance.now();
  function activity() {
    controls.autoRotate = false;
    lastActivity = performance.now();
  }
  for (const type of ["pointermove", "click", "wheel", "keydown", "scroll"]) {
    dialog.addEventListener(type, activity, options);
  }
  dialog.addEventListener("pointerdown", (event) => {
    pointers.add(event.pointerId);
    activity();
  }, options);
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, (event) => {
      if (pointers.delete(event.pointerId)) activity();
    }, options);
  }
  window.addEventListener("blur", () => {
    pointers.clear();
    activity();
  }, options);
  document.addEventListener("visibilitychange", activity, options);
  window.addEventListener("pageshow", activity, options);
  controls.autoRotateSpeed = 0.35;
  return {
    update() {
      if (document.hidden || !viewer.getClientRects().length || !dialog.open || pointers.size || document.querySelector("dialog[open]:not(#work-detail)")) {
        activity();
        return;
      }
      const elapsed = performance.now() - lastActivity;
      controls.autoRotate = elapsed >= 8e3 && !reducedMotion.matches;
      if (elapsed >= 18e4) {
        activity();
        if(location.pathname.endsWith("/reaction-invite.html")){
          history.replaceState({...history.state,returnToEventWorks:true},"");
        }else{
          history.replaceState(history.state,"","#works");
        }
        location.reload();
      }
    },
    resume: activity,
    dispose() {
      listeners.abort();
    }
  };
}
// A neutral sky and floor give polished metals something to reflect without an HDR download.
function createReflectionMap() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#ffffff");
  sky.addColorStop(0.5, "#c4c4c4");
  sky.addColorStop(1, "#888888");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new CanvasTexture(canvas);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const shadowLevels={off:0,soft:0.45,medium:0.7,strong:1};

function makeContactShadow(size, scale) {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=64;
  const context=canvas.getContext("2d");
  const fade=context.createRadialGradient(32,32,0,32,32,32);
  fade.addColorStop(0,"rgba(0,0,0,0.4)");
  fade.addColorStop(0.45,"rgba(0,0,0,0.22)");
  fade.addColorStop(1,"rgba(0,0,0,0)");
  context.fillStyle=fade;
  context.fillRect(0,0,64,64);
  const texture=new CanvasTexture(canvas);
  const geometry=new PlaneGeometry(Math.max(0.45,size.x*scale)*1.55,Math.max(0.32,size.z*scale)*1.55);
  const material=new MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,toneMapped:false});
  const shadow=new Mesh(geometry,material);
  shadow.rotation.x=-Math.PI/2;
  shadow.position.y=-size.y*scale/2-0.012;
  return shadow;
}

function showGestureHint(host){
  const hint=document.createElement("div");
  hint.className="model-gesture-hint";
  const icon=document.createElement("span");
  icon.setAttribute("aria-hidden","true");
  icon.textContent="👆";
  const touch=document.createElement("span");
  touch.className="model-gesture-touch";
  touch.textContent="なぞって回転";
  const mouse=document.createElement("span");
  mouse.className="model-gesture-mouse";
  mouse.textContent="ドラッグで回転";
  hint.append(icon,touch,mouse);
  host.append(hint);
  const interaction=new AbortController();
  const dismiss=()=>{hint.remove();interaction.abort()};
  for(const type of ["pointerdown","wheel"]){
    host.addEventListener(type,dismiss,{passive:true,signal:interaction.signal});
  }
  return dismiss;
}

function createModelRenderer(lightweight=false) {
  if(!lightweight){
    try{return new WebGLRenderer({antialias:true,alpha:false})}
    catch{/* Retry without multisampling on memory-constrained devices. */}
  }
  try {
    return new WebGLRenderer({ antialias: false, alpha: false });
  } catch {
    throw Error("このブラウザーでは3D表示を利用できません。写真・モデル画像は引き続き確認できます。");
  }
}

function renderModel(i, e, t, n, {surfaceFinish=n?.surfaceFinish,contactShadow=false,shadowStrength="soft",gestureHint=false,onFirstFrame,renderer,lightweight=false,compactGPU=false}={}) {
  let s;
  try { s = renderer ?? createModelRenderer(lightweight); }
  catch (error) { e.dispose(); throw error; }
  const modestGPU = (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4) ||
    (navigator.deviceMemory > 0 && navigator.deviceMemory <= 2);
  const workDetail=i.closest("#work-detail");
  const reducedResolution = (lightweight || modestGPU) && workDetail;
  const fullPixelRatio=Math.min(window.devicePixelRatio || 1,reducedResolution?1:compactGPU?1.5:2);
  const motionPixelRatio=workDetail?Math.min(fullPixelRatio,e.vertexCount>240000?.8:1):fullPixelRatio;
  const adjustMotionQuality=fullPixelRatio-motionPixelRatio>=.15;
  // Paint the first interactive frame at CSS resolution, then sharpen it.
  let sharpenAt=onFirstFrame && fullPixelRatio>1 ? Infinity : null;
  s.setPixelRatio(sharpenAt===null?fullPixelRatio:1), s.setClearColor(normalizeBackground(t)), s.outputColorSpace = SRGBColorSpace, i.replaceChildren(s.domElement);
  const dismissGestureHint=gestureHint ? showGestureHint(i) : null;
  let r = new Scene(), a = new Group();
  let reflections, hasAuthoredLight=false;
  e.scene.traverse(object => {
    if(object.isLight && object.intensity>0)hasAuthoredLight=true;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material?.metalness > 0 && !material.envMap) {
        material.envMap = reflections ??= createReflectionMap();
      }
    }
  });
  // Share textures, but keep authored material instances intact for a lossless reset.
  const surfaces=[];
  e.scene.traverse(mesh=>{if(mesh.isMesh&&mesh.material)surfaces.push([mesh,mesh.material])});
  const overrides=new Map();
  function setFinish(mode){
    for(const material of overrides.values())material.dispose();
    overrides.clear();
    function finish(src){
      if(!src||!["metal","gloss","clear"].includes(mode))return src;
      if(overrides.has(src))return overrides.get(src);
      const m=new MeshStandardMaterial();
      for(const key of ["map","alphaMap","normalMap","aoMap","bumpMap","side","vertexColors","flatShading","alphaTest","transparent","opacity","depthWrite","emissiveMap","emissiveIntensity","displacementMap","displacementScale","displacementBias"]){
        if(src[key]!==undefined)m[key]=src[key];
      }
      if(src.color)m.color.copy(src.color);
      if(src.normalScale)m.normalScale.copy(src.normalScale);
      if(src.emissive)m.emissive.copy(src.emissive);
      m.envMap=src.envMap??(reflections??=createReflectionMap());
      m.envMapIntensity=mode==="metal" ? 1 : .18;
      m.metalness=mode==="metal" ? .88:0;
      m.roughness=mode==="metal" ? .25:mode==="gloss" ? .13:.09;
      if(mode==="clear"){
        // Tint bright clear plastics so pale geometry stays visible against light backdrops.
        m.color.multiplyScalar(.56);
        m.transparent=true;
        m.opacity=Math.min(.60,m.opacity);
        m.depthWrite=false;
      }
      overrides.set(src,m);
      return m;
    }
    for(const [mesh,original] of surfaces)mesh.material=Array.isArray(original)?original.map(finish):finish(original);
    needsRender=true;
  }
  a.add(e.scene);
  let o = e.box.getCenter(new Vector3()), c = e.box.getSize(new Vector3()), l = 2 / Math.max(c.x, c.y, c.z, 1e-4);
  a.scale.setScalar(l), a.position.copy(o.multiplyScalar(-l)), r.add(a);
  let shadow;
  function setShadow(strength){
    if(!contactShadow)return;
    const opacity=typeof strength==="string" && Object.hasOwn(shadowLevels,strength) ? shadowLevels[strength] : shadowLevels.soft;
    if(!shadow && opacity>0){
      shadow=makeContactShadow(c,l);
      r.add(shadow);
    }
    if(shadow){
      shadow.visible=opacity>0;
      shadow.material.opacity=opacity;
    }
    needsRender=true;
  }
  function renderSnapshot(camera){
    const shadowWasVisible=shadow?.visible;
    if(shadow)shadow.visible=false;
    try{s.render(r,camera)}finally{
      if(shadow){shadow.visible=shadowWasVisible;needsRender=true}
    }
  }
  // Respect lights supplied by the artist. For unlit scenes keep the diffuse
  // key near unit exposure and reflections neutral, without a white hotspot.
  if(!hasAuthoredLight){
    r.add(new HemisphereLight(0xffffff,0xbcbcbc,2.29));
    const key=new DirectionalLight(0xffffff,.72);
    key.position.set(3,7,2);
    const fill=new DirectionalLight(0xffffff,.27);
    fill.position.set(-3,1,-3);
    r.add(key,fill);
  }
  let d = new PerspectiveCamera(38, 1, 0.01, 100), f = new OrbitControls(d, s.domElement);
  f.enableDamping = true, f.minDistance = 1.2, f.maxDistance = 12;
  const axes = ["x", "y", "z"].sort((a2, b) => c[a2] - c[b]);
  const thinAxis = c[axes[0]] < 0.25 * c[axes[1]] ? axes[0] : null;
  const direction = new Vector3(0.45, 0.28, 1);
  if (thinAxis) direction[thinAxis] = 2;
  direction.normalize();
  function frameDistance(sight, aspect) {
    const right = new Vector3().crossVectors(d.up, sight);
    if (right.lengthSq() < 1e-10) right.set(1, 0, 0);
    right.normalize();
    const up = new Vector3().crossVectors(sight, right);
    const vertical = Math.tan(d.fov * Math.PI / 360), horizontal = vertical * aspect;
    let distance = f.minDistance;
    for (const x2 of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const corner = new Vector3(x2 * c.x, y * c.y, z * c.z).multiplyScalar(l / 2);
      const depth = corner.dot(sight);
      distance = Math.max(distance, depth + 1.08 * Math.max(Math.abs(corner.dot(right)) / horizontal, Math.abs(corner.dot(up)) / vertical));
    }
    return distance;
  }
  function fitModel(sight = direction) {
    const distance = frameDistance(sight, d.aspect);
    f.maxDistance = Math.max(12, distance * 2);
    d.far = Math.max(100, f.maxDistance + 4);
    d.updateProjectionMatrix();
    f.target.set(0, 0, 0);
    d.position.copy(sight).multiplyScalar(distance);
    f.update();
  }
  const saved = n && [n.position, n.target].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) && new Vector3().fromArray(n.position).distanceTo(new Vector3().fromArray(n.target)) > 1e-3;
  let initial = true;
  let needsRender = true;
  let interacting=false, interactionUntil=0;
  if(adjustMotionQuality){
    f.addEventListener("start",()=>{
      interacting=true;
      needsRender=true;
    });
    f.addEventListener("end",()=>{
      interacting=false;
      interactionUntil=performance.now()+180;
    });
  }
  let monitor,lastTick;
  function startRenderer(){
    s.setAnimationLoop(drawFrame);
    if(!compactGPU)return;
    clearInterval(monitor);
    lastTick=performance.now();
    monitor=setInterval(()=>{
      if(document.hidden || !i.isConnected || !i.getClientRects().length)return;
      const gl=s.getContext();
      if(gl.isContextLost() || !gl.drawingBufferWidth || !gl.drawingBufferHeight){
        failFrame();
      }else if(performance.now()-lastTick>3000){
        // Safari may drop the pending frame without reporting a lost context.
        s.setAnimationLoop(null);
        needsRender=true;
        lastTick=performance.now();
        s.setAnimationLoop(drawFrame);
      }
    },1500);
  }
  function failFrame(){
    pauseRenderer();
    s.domElement.dispatchEvent(new Event("spool-render-failed"));
  }
  function pauseRenderer(){
    clearInterval(monitor);
    interacting=false;
    interactionUntil=0;
    s.setAnimationLoop(null);
  }
  setFinish(surfaceFinish);
  setShadow(shadowStrength);
  f.addEventListener("change", () => { needsRender = true; });
  const g = () => fitModel();
  function x() {
    const width = i.clientWidth, height = i.clientHeight;
    if (!width || !height) return;
    needsRender = true;
    const aspect = width / height;
    if (!initial && aspect !== d.aspect) {
      const offset = d.position.clone().sub(f.target);
      const sight = offset.clone().normalize();
      const fit = frameDistance(sight, aspect);
      const distance = offset.length() * fit / frameDistance(sight, d.aspect);
      f.maxDistance = Math.max(12, fit * 2, distance);
      d.far = Math.max(100, f.maxDistance + 4);
      d.position.copy(f.target).addScaledVector(sight, distance);
    }
    d.aspect = aspect;
    d.updateProjectionMatrix();
    s.setSize(width, height, false);
    if (initial) {
      initial = false;
      let initialDirection = direction;
      if (saved) {
        const target = new Vector3().fromArray(n.target);
        const sight = new Vector3().fromArray(n.position).sub(target).normalize();
        if (!thinAxis || Math.abs(sight[thinAxis]) >= 0.35) initialDirection = sight;
      }
      fitModel(initialDirection);
    }
  }
  const photoSize = Math.min(2048, s.capabilities.maxTextureSize);
  function captureModelPhoto() {
    // Automatic thumbnails use a square camera even while the form is resizing.
    const size = photoSize;
    const original = s.getSize(new Vector2());
    const ratio = s.getPixelRatio();
    const camera = d.clone();
    camera.clearViewOffset();
    camera.aspect = 1;
    camera.position.copy(direction).multiplyScalar(frameDistance(direction, 1));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    try {
      s.setPixelRatio(1);
      s.setSize(size, size, false);
      renderSnapshot(camera);
      canvas.getContext("2d").drawImage(s.domElement, 0, 0);
    } finally {
      s.setPixelRatio(ratio);
      s.setSize(original.x, original.y, false);
      s.render(r, d);
    }
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error("モデル画像を作成できません。")), "image/png"));
  }
  const m = new ResizeObserver(x);
  const idle = watchGalleryViewer(i, f);
  let previousFrame = performance.now();
  let nextIdleCheck = 0;
  function drawFrame() {
    if(compactGPU)lastTick=performance.now();
    if(!workDetail)return paintFrame();
    try{
      if(s.getContext().isContextLost())throw Error("WebGL context lost");
      paintFrame();
    }catch{
      // Stop after Three.js has queued the next animation frame.
      queueMicrotask(failFrame);
    }
  }
  function paintFrame() {
    const now = performance.now();
    if (now >= nextIdleCheck) {
      idle?.update();
      nextIdleCheck = now + 200;
    }
    if (document.hidden || !i.getClientRects().length) return;
    if(sharpenAt!==null && now>=sharpenAt)sharpenAt=null;
    const startupRatio=sharpenAt===null?fullPixelRatio:1;
    const wantedRatio=interacting || now<interactionUntil?Math.min(startupRatio,motionPixelRatio):startupRatio;
    const changeRatio=s.getPixelRatio()!==wantedRatio;
    if(!needsRender && !f.autoRotate && !changeRatio)return;
    if (modestGPU && now - previousFrame < 1000 / 30) return;
    if(changeRatio)s.setPixelRatio(wantedRatio);
    const moving = f.update(Math.min((now - previousFrame) / 1e3, 0.1));
    if(workDetail && (!s.getContext().drawingBufferWidth || !s.getContext().drawingBufferHeight))
      throw Error("WebGL drawing buffer unavailable");
    s.render(r, d);
    if(onFirstFrame){
      onFirstFrame();
      onFirstFrame=null;
      if(sharpenAt!==null)sharpenAt=now+90;
    }
    previousFrame = now;
    needsRender = moving;
  }
  m.observe(i);
  x();
  startRenderer();
  return { reset: g, setShadow, setFinish,
    pause: pauseRenderer,
    detach() {
      pauseRenderer();
      m.unobserve(i);
      dismissGestureHint?.();
      s.domElement.remove();
    },
    resume() {
      if(s.domElement.parentNode!==i){
        i.replaceChildren(s.domElement);
        m.observe(i);
      }
      s.setAnimationLoop(null);
      idle?.resume();
      previousFrame=performance.now();
      needsRender=true;
      x();
      startRenderer();
    },
    snapshot({ photo = false, framed = false } = {}) {
    if (framed) {
      const original=s.getSize(new Vector2());
      const ratio=s.getPixelRatio();
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=photoSize;
      try {
        f.update();
        s.setPixelRatio(1);
        s.setSize(photoSize,photoSize,false);
        renderSnapshot(d);
        canvas.getContext("2d").drawImage(s.domElement,0,0);
      } finally {
        s.setPixelRatio(ratio);
        s.setSize(original.x,original.y,false);
        s.render(r,d);
      }
      return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error("モデル画像を作成できません。")),"image/png"));
    }
    if (photo) return captureModelPhoto();
    return f.update(), renderSnapshot(d), new Promise((p, M) => s.domElement.toBlob((v) => v ? p(v) : M(Error("モデル画像を作成できません。")), "image/png"));
  }, getView() {
    return { position: d.position.toArray(), target: f.target.toArray() };
  }, setBackground(p) {
    s.setClearColor(normalizeBackground(p));
    needsRender = true;
  }, dispose() {
    clearInterval(monitor);
    dismissGestureHint?.();
    if(shadow){
      shadow.geometry.dispose();
      shadow.material.map.dispose();
      shadow.material.dispose();
    }
    setFinish("original");
    reflections?.dispose();
    idle?.dispose(), m.disconnect(), s.setAnimationLoop(null), f.dispose(), e.dispose(), s.dispose(), s.forceContextLoss(), s.domElement.remove();
    if(compactGPU)s.domElement.width=s.domElement.height=1;
  } };
}
function demoShapes(i) {
  if (i.kind === "tree") return [[new CylinderGeometry(0.12, 0.12, 0.5, 24), [0, -0.7, 0], "#8a6345"], ...[0, 1, 2].map((t) => [new ConeGeometry(0.8 - t * 0.18, 0.8, 40), [0, -0.35 + t * 0.48, 0], i.color])];
  if (i.kind === "gift") return [[new BoxGeometry(1.3, 1.1, 1.3), [0, 0, 0], i.color], [new BoxGeometry(1.42, 0.16, 1.42), [0, 0.6, 0], i.color], [new BoxGeometry(0.19, 1.25, 1.45), [0, 0.06, 0], "#e8c577"], [new BoxGeometry(1.45, 1.25, 0.19), [0, 0.06, 0], "#e8c577"]];
  let e = new Shape();
  for (let t = 0; t < 10; t++) {
    let n = Math.PI / 2 + t * Math.PI / 5, s = t % 2 ? 0.43 : 1, r = Math.cos(n) * s, a = Math.sin(n) * s;
    t ? e.lineTo(r, a) : e.moveTo(r, a);
  }
  return e.closePath(), [[new ExtrudeGeometry(e, { depth: 0.22, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: 0.04, bevelThickness: 0.04 }), [0, 0, -0.11], i.color]];
}
function createDemoModel(i) {
  let e = [], t = [], n = [], s = [], r = [], a = [], o = 0;
  for (let [f, g, x] of demoShapes(i)) {
    let m = f.index ? f.toNonIndexed() : f, p = {};
    for (let v of ["position", "normal"]) {
      let w = m.attributes[v], I = new Uint8Array(w.array.buffer, w.array.byteOffset, w.array.byteLength);
      e.push(I), t.push({ buffer: 0, byteOffset: o, byteLength: I.length }), o += I.length;
      let E = { bufferView: t.length - 1, componentType: 5126, count: w.count, type: "VEC3" };
      v === "position" && (m.computeBoundingBox(), E.min = m.boundingBox.min.toArray(), E.max = m.boundingBox.max.toArray()), n.push(E), p[v === "position" ? "POSITION" : "NORMAL"] = n.length - 1;
    }
    let M = new Color(x);
    a.push({ pbrMetallicRoughness: { baseColorFactor: [M.r, M.g, M.b, 1], metallicFactor: 0, roughnessFactor: 0.65 } }), s.push({ primitives: [{ attributes: p, material: a.length - 1 }] }), r.push({ mesh: s.length - 1, translation: g }), m.dispose(), f.dispose();
  }
  let c = new Uint8Array(o), l = 0;
  for (let f of e) c.set(f, l), l += f.length;
  let h = "";
  for (let f of c) h += String.fromCharCode(f);
  let u = { asset: { version: "2.0", generator: "SPOOL demo fixtures" }, scene: 0, scenes: [{ nodes: r.map((f, g) => g) }], nodes: r, meshes: s, materials: a, buffers: [{ byteLength: o, uri: "data:application/octet-stream;base64," + btoa(h) }], bufferViews: t, accessors: n }, d = new Blob([JSON.stringify(u)], { type: "model/gltf+json" });
  return { root: i.id + ".gltf", files: [{ name: i.id + ".gltf", blob: d }], total: d.size };
}
export {
  createModelRenderer,
  createDemoModel,
  parseModel,
  renderModel
};
