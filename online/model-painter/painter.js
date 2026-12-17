import {studio} from './studio.js';
import {setupMotion} from './motion.js';
import {setupRemap} from './remap.js';
import {reshape,sculpt} from './sculpt.js';
import {collaboration} from './collab.js';
import {setupUV,putUV} from './uv.js';
import {palettes,nearest} from './palette.js';
import {workspace} from './workspace.js';
import {plan} from './planning.js';
import {library} from './library.js';
import {present} from './presentation.js';
import {stampTools} from './detail.js';
import {exchange} from './exchange.js';
import {PaintStack} from './layers.js';
import {resizeSelection,inspect,heightFunction} from './geometry.js';
import {inventory,lab} from './stock.js';
import {finishInfo,mixFinish,usesSource,plainFinish,sourceFinish,decode,project,restoreHistory,unpack,draft,downloadBlob} from './project.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {readModel, disposeModel, prepareFaces, groupFaces, sampleFace, coplanarFaces} from './models.js';
import {createFacePicker} from './face-picker.js';

const select = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const status = select('#status');
let messageTimer;
function announce(message, error = false) {
  clearTimeout(messageTimer); status.style.opacity='1';
  if(!error) messageTimer=setTimeout(()=>status.style.opacity='0',4500);
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function start(renderer) {
  const viewport = select('#viewport');
  const stage = select('.stage');
  const canvas = renderer.domElement;
  viewport.append(canvas);
  const brushOutline = document.createElement('div');
  brushOutline.className = 'brush-outline';
  brushOutline.hidden = true;
  viewport.append(brushOutline);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, .02, 100);
  const wrapper = new THREE.Group();
  const selectionOverlay = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    color: 0x36bff2, opacity: .5, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }));
  selectionOverlay.frustumCulled = false;
  selectionOverlay.renderOrder = 5;
  const key = new THREE.DirectionalLight(0xfff7eb, 2.15);
  key.position.set(3, 5, 4);
  const fill = new THREE.DirectionalLight(0xe4ecff, 1.0);
  fill.position.set(-4, 2, -3);
  scene.add(wrapper, selectionOverlay, key, fill, new THREE.HemisphereLight(0xfffcf1, 0xd6e2d7, 1.7));
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const controls = new OrbitControls(camera, canvas);
  const facePicker = createFacePicker(renderer, scene, camera, canvas);
  controls.minDistance = .15;
  controls.maxDistance = 24;
  controls.addEventListener('change', requestRender);
  controls.addEventListener('change', facePicker.invalidate);
  new ResizeObserver(() => {
    if (!viewport.clientWidth || !viewport.clientHeight) return;
    camera.aspect = viewport.clientWidth / viewport.clientHeight;
    camera.updateProjectionMatrix();
    if(!graphicsLost) renderer.setSize(viewport.clientWidth, viewport.clientHeight, false);
    facePicker.invalidate();
    requestRender();
  }).observe(viewport);

  let root, fileName, entries, mode, pendingFrame, stroke;
  let paintMeshes = [];
  let selectionDirty = false, highlightSelection = false;
  let busy = false, graphicsLost=false;
  const undo = [], redo = [], modified = new Set();
  const selected = new Map();
  const vertex = new THREE.Vector3();
  const cursor = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const color = select('#color');
  const colorPicker = select('#color-picker');
  const openPicker = select('#open-color-picker');
  const recentPalette = select('#recent-colors');
  const recentKey = 'spool-model-painter-recent-colors-v1';
  const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value);
  let recentColors = [], shownColor=color.value, previousColor;
  try {
    const stored = JSON.parse(localStorage.getItem(recentKey));
    if (Array.isArray(stored)) recentColors = [...new Set(stored.filter(validColor))].slice(0, 12);
  } catch {
    // The palette remains usable with storage blocked.
  }
  const diameter = select('#diameter');
  const finish = select('#finish');
  const levels=[0,0,75,50,75];
  const number=select('#finish-number'),slider=select('#finish-range');
  function setLevel(amount,editing=false){
    const type=Number(finish.value);
    levels[type]=Math.min(100,Math.max(0,Math.round(amount)));
    slider.value=String(levels[type]);
    if(!editing)number.value=slider.value;
    for(const button of all('[data-amount]'))button.setAttribute('aria-pressed',String(button.dataset.amount===slider.value));
    select('#amount-help').textContent=type===3?(levels[type]===100?'完全に透明になります。':'値が大きいほど背景が透けます。'):'値が大きいほど強くなります。';
  }
  const mixTypes=[3,4,2];
  const mixRows=mixTypes.map(type=>{
    const row=select('#mix-'+type);
    const field=row.querySelector('input[type=number]'),range=row.querySelector('input[type=range]');
    function sync(amount,typing=false){
      levels[type]=Math.min(100,Math.max(0,Math.round(amount)));
      range.value=String(levels[type]);
      if(!typing)field.value=range.value;
      for(const b of row.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.textContent===range.value));
      select('#mix-warning').hidden=levels[3]!==100;
    }
    field.oninput=()=>{if(Number.isFinite(field.valueAsNumber))sync(field.valueAsNumber,true);};
    field.onblur=field.onchange=()=>sync(levels[type]);
    range.oninput=()=>sync(+range.value);
    for(const b of row.querySelectorAll('button'))b.onclick=()=>sync(+b.textContent);
    return ()=>sync(levels[type]);
  });
  function showFinish(){
    const type=Number(finish.value);
    select('#amount-controls').hidden=type<2||type===5;
    select('#mix-controls').hidden=type!==5;
    if(type===5){mixRows.forEach(sync=>sync());return;}
    select('#amount-label').textContent=['','','光沢度','透明度','メタリック度'][type];
    setLevel(levels[type]);
  }
  function finishId(){
    const type=Number(finish.value);
    if(type===5)return mixFinish(levels[3],levels[4],levels[2]);
    return type<2 || (type===2 && levels[type]===75)?type:3+101*(type-2)+levels[type];
  }
  finish.onchange=showFinish;
  number.oninput=()=>{if(Number.isFinite(number.valueAsNumber))setLevel(number.valueAsNumber,true);};
  number.onchange=number.onblur=()=>setLevel(levels[Number(finish.value)]);
  slider.oninput=()=>setLevel(+slider.value);
  for(const button of all('[data-amount]'))button.onclick=()=>setLevel(+button.dataset.amount);
  showFinish();
  const extend = select('#extend-selection');
  const selectionCount = select('#selection-count');
  const paintSelected = select('#paint-selected');
  let stack;
  const layerList=select('#layer-list');
  let displayedLayer;
  function showLayers(){
    const buttons=all('[data-layer]');
    for(const el of [layerList,select('#layer-name'),...buttons]) el.disabled=!stack || busy;
    if(!stack) return;
    layerList.replaceChildren(...stack.layers.map((layer,i)=>new Option(
      (layer.visible?'● ':'○ ')+(layer.locked?'🔒 ':'')+layer.name,String(i)
    )).reverse());
    layerList.value=String(stack.active);
    if(displayedLayer!==stack.current){
      displayedLayer=stack.current;
      select('#layer-name').value=stack.current.name;
    }
    select('[data-layer="visible"]').textContent=stack.current.visible?'非表示':'表示';
    select('[data-layer="locked"]').textContent=stack.current.locked?'ロック解除':'ロック';
  }
  layerList.onchange=()=>{
    if(!stack || stroke || busy) return showLayers();
    stack.active=Number(layerList.value);showLayers();
    announce(stack.current.name+' を選択しました。');
  };
  function refreshStack(){
    for(const e of entries.values()) modified.add(e);
    selectionOverlay.visible=false;
    facePicker.invalidate();requestRender();
  }
  for(const button of all('[data-layer]')) button.onclick=()=>{
    if(!stack||stroke||busy) return;
    const action=button.dataset.layer;
    const before=stack.state(), label='レイヤーの'+button.textContent;
    try {
      if(!stack.edit(action,select('#layer-name').value)) return;
      const changes={before,after:stack.state(),label,length:1,weight:stack.parts.reduce((n,e)=>n+e.count,0)};
      refreshStack();record(changes);announce(label+'を行いました。');
    } catch(error){announce(error.message,true);}
  };
  const denyPaint=()=>!stack?.editable;
  function lockedMessage(){announce('編集するレイヤーを表示してロックを解除してください。',true);}
  let sources=[], dirty=false, timer, revision=0, storedSelection, savedPaint, savedView;
  const auto=select('#autosave'), restore=select('#restore'), draftStatus=select('#draft-status');
  try { auto.checked=localStorage.getItem('spool-painter-autosave')!=='off'; } catch {}
  const storageError=()=>{draftStatus.textContent='端末に保存できません。「作業を保存」を使ってください。';};
  function projectFile(){
    return project(sources,stack,undo,redo,{
      motion:motion.snapshot(),camera:camera.position.toArray(),target:controls.target.toArray(),
      hex:color.value,finish:finishId(),diameter:diameter.value,mode,part:parts.selectedIndex
    });
  }
  function setFinish(id){
    const [type,...values]=finishInfo(id);
    if(type===5)mixTypes.forEach((key,i)=>levels[key]=values[i]);
    else levels[type]=values[0];
    finish.value=String(type);showFinish();
  }
  function resumeSession(s){
    if(!s)return;
    motion.restore(s.motion);
    const vector=v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<1000);
    if(vector(s.camera)&&vector(s.target)){
      camera.position.fromArray(s.camera);controls.target.fromArray(s.target);controls.update();
    }
    if(validColor(s.hex)){color.value=s.hex;showColor();}
    if(Number.isInteger(s.finish)&&s.finish>=0&&s.finish<=mixFinish(100,100,100))setFinish(s.finish);
    if(+s.diameter>=1&&+s.diameter<=360){
      diameter.value=s.diameter;select('#diameter-value').textContent=diameter.value==='1'?'1 面':diameter.value+' px';
    }
    if(Number.isInteger(s.part)&&parts.options[s.part])parts.selectedIndex=s.part;
    if(['rotate','paint','select','bucket','erase','pick'].includes(s.mode))setMode(s.mode);
  }
  async function backupList(){
    if(!select('#backups').open)return;
    const list=select('#backup-list');
    list.replaceChildren();
    try{
      const [current,date,older]=await Promise.all([draft('get'),draft('get',null,'currentMeta'),draft('get',null,'previous')]);
      const backups=current?[{blob:current,date},...(older??[])]:[];
      list.replaceChildren(...backups.map(({blob,date},i)=>{
        const b=document.createElement('button');
        b.textContent=(i?'前の版 '+i:'最新')+'　'+(date?new Date(date).toLocaleString('ja-JP'):'日時不明')+'　'+(blob.size/1048576).toFixed(1)+' MB';
        b.onclick=()=>load([new File([blob],'backup.spoolpaint')]);
        return b;
      }));
      if(!backups.length)list.textContent='下書きはありません。';
    }catch{storageError();}
  }
  select('#backups').ontoggle=backupList;
  select('#continue-work').onclick=()=>restore.click();
  draft('get').then(data=>{
    restore.disabled=!data;select('#continue-work').hidden=!data;
    if(revision)return;
    draftStatus.textContent=data?'復元できる下書きがあります':auto.checked?'端末内に最新の作業を自動保存':'自動保存オフ';
  }).catch(()=>{if(!revision) storageError();});
  let draftPending=false, savingRevision, retryRevision;
  function changed() {
    dirty=true;syncSaveStatus();
    revision++;
    clearTimeout(timer);
    if(!auto.checked) return;
    draftPending=true;
    draftStatus.textContent='自動保存待ち…';
    timer=setTimeout(saveDraft,650);
  }
  function saveSettings(){
    if(!root||busy||stroke||!auto.checked)return;
    revision++;draftPending=true;
    clearTimeout(timer);
    draftStatus.textContent='自動保存待ち…';
    timer=setTimeout(saveDraft,1000);
  }
  for(const id of ['motion','anim-options']){
    select('#'+id).addEventListener('change',saveSettings);
    select('#'+id).addEventListener('click',event=>{
      if(event.target.matches('button:not([data-present])')&&!motion.playing)saveSettings();
    });
  }
  async function saveDraft() {
    const current=revision;
    if(!root || !auto.checked || !draftPending || savingRevision===current) return;
    if(stroke){clearTimeout(timer);timer=setTimeout(saveDraft,650);return;}
    savingRevision=current;
    try {
      await draft('put',projectFile());
      restore.disabled=false;backupList();
      if(current===revision){
        draftPending=false;
        draftStatus.textContent='端末に保存済み '+new Date().toLocaleTimeString('ja-JP');
      }
    } catch(error){
      if(current!==revision)return;
      if(retryRevision!==current && ['AbortError','UnknownError','InvalidStateError'].includes(error.name)){
        retryRevision=current;
        draftStatus.textContent='自動保存を再試行しています…';
        clearTimeout(timer);
        timer=setTimeout(saveDraft,1000);
      }else storageError();
    } finally {if(savingRevision===current)savingRevision=undefined;}
  }
  auto.onchange=()=>{
    try {localStorage.setItem('spool-painter-autosave',auto.checked?'on':'off');} catch {}
    clearTimeout(timer);
    revision++;
    draftStatus.textContent=auto.checked?'自動保存オン':'自動保存オフ';
    draftPending=auto.checked && !!root;
    if(draftPending) saveDraft();
  };
  select('#forget').onclick=async()=>{
    if(!confirm('この端末の下書きと過去の自動保存を全て削除しますか？')) return;
    clearTimeout(timer); draftPending=false; const current=++revision;
    try {await draft('delete'); restore.disabled=true;select('#continue-work').hidden=true;backupList(); if(current===revision) draftStatus.textContent='下書きを削除しました。';}
    catch {storageError();}
  };
  restore.onclick=async()=>{
    try {
      const blob=await draft('get');
      if(blob) await load([new File([blob],'draft.spoolpaint')]);
      else announce('下書きがありません。');
    } catch {storageError();}
  };
  window.addEventListener('beforeunload',event=>{
    if(dirty || stroke?.changes.length) {event.preventDefault(); event.returnValue=true;}
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && draftPending && auto.checked) {clearTimeout(timer); saveDraft();}
  });
  library(select,()=>{
    if(!root||busy||stroke)return;
    flushFaces();
    const highlight=selectionOverlay.visible;
    const thumb=document.createElement('canvas');
    thumb.width=640;thumb.height=Math.max(1,Math.round(640*canvas.height/canvas.width));
    try{
      selectionOverlay.visible=false;renderView();
      thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);
    }finally{selectionOverlay.visible=highlight;requestRender();}
    const version=revision;
    return {thumb:thumb.toDataURL('image/png'),blob:projectFile(),name:basename(),
      position:camera.position.toArray(),target:controls.target.toArray(),saved:()=>{if(version===revision){dirty=false;syncSaveStatus();}}};
  },async work=>{
    const prior=root;
    await load([new File([work.blob],'work.spoolpaint')]);
    if(root===prior)return false;
    camera.position.fromArray(work.position);controls.target.fromArray(work.target);controls.update();requestRender();
    return true;
  },announce);
  const basename=()=>fileName.replace(/\.[^.]+$/,'');
  select('#save-project').onclick=()=>{
    if(!root || busy || stroke) return;
    try {downloadBlob(projectFile(),basename()+'.spoolpaint');}
    catch {return announce('作業ファイルを作成できませんでした。編集内容は画面に残っています。',true);}
    dirty=false;syncSaveStatus();
    announce('変更履歴 '+(undo.length+redo.length)+' 件を含む作業ファイルのダウンロードを開始しました。');
  };
  select('#selection-count').onclick=()=>changeSelection(null,null,false);
  function choose(predicate) {
    if(!root || busy || stroke) return;
    selected.clear();
    for(const entry of entries.values()) {
      const faces=new Set();
      for(let i=0;i<entry.count;i++) if(predicate(entry,i)) faces.add(i);
      if(faces.size) selected.set(entry,faces);
    }
    highlightSelection=true; selectionDirty=true; setMode('select'); updateButtons();
    announce(selected.size?selectionCount.textContent:'条件に合う面がありません。');
  }
  select('#store-selection').onclick=()=>{
    if(!selected.size) return announce('先に面を選択してください。');
    storedSelection=new Map([...selected].map(([entry,faces])=>[entry,new Set(faces)]));
    select('#recall-selection').disabled=false;
    announce('選択範囲を記録しました。');
  };
  select('#recall-selection').onclick=()=>choose((entry,i)=>storedSelection?.get(entry)?.has(i));
  const angle=select('#angle');
  angle.oninput=()=>select('#degrees').textContent=angle.value+'°';
  select('#range-select').onclick=()=>{
    if(!root) return;
    const lo=select('#low').valueAsNumber, hi=select('#high').valueAsNumber;
    if(!(lo>=0 && hi<=100 && lo<=hi)) return announce('高さは0〜100%で、下限から順に指定してください。',true);
    const axis=select('#axis').value.toLowerCase();
    const height=heightFunction(wrapper,axis);
    choose((entry,i)=>{
      const h=100*height(entry,i);
      return h>=lo-1e-6 && h<=hi+1e-6;
    });
  };
  function report() {
    const counts=new Map();
    let total=0, painted=0;
    for(const entry of entries.values()) {
      total+=entry.count;
      painted+=entry.paint.size;
      for(const {hex} of entry.paint.values()) counts.set(hex,(counts.get(hex)||0)+1);
    }
    return {total,painted,counts:[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))};
  }
  function usage() {
    if(!entries || !select('#usage').open) return;
    const {total,painted,counts}=report();
    const list=select('#used');
    list.replaceChildren(counts.length+' 色・未着色 '+(total-painted).toLocaleString()+' 面');
    for(const [hex,count] of counts.slice(0,256)){
      const button=document.createElement('button');
      button.textContent=hex.toUpperCase()+'　'+count.toLocaleString()+' 面 ('+(100*count/total).toFixed(1)+'%)';
      button.style.setProperty('--coat',hex);
      button.onclick=()=>choose((e,i)=>e.paint.get(i)?.hex===hex);
      list.append(button);
    }
    if(counts.length>256) list.append('上位256色を表示。全色はCSVで確認できます。');
  }
  select('#usage').ontoggle=usage;
  setupRemap(select,()=>({preview:tools3d.preview,stack,revision,color:color.value,busy:busy||!!stroke||!!drag}),parseHex,changes=>{
    for(const {entry,face,layer,after} of changes){
      stack.write(entry,face,after,layer);
      modified.add(entry);
    }
    changes.operation='色の一括変換';
    record(changes);
    requestRender();
    announce(changes.length.toLocaleString()+' 面の色を変換しました。');
  });
  select('#recipe').onclick=()=>{
    if(!root) return;
    const {total,counts,painted}=report();
    const lines=['塗色,面数,面数比率(%)',...[...counts,['未着色',total-painted]].map(([hex,n])=>[hex,n,(n*100/total).toFixed(3)].join(','))];
    downloadBlob(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv'}),basename()+'-colors.csv');
  };
  let favorites=[];
  const starKey='spool-painter-stars';
  try {favorites=JSON.parse(localStorage.getItem(starKey)||'[]').filter(validColor).slice(0,48);} catch {}
  function stars() {select('#favorites').replaceChildren(...favorites.map(hex=>swatch(hex.toUpperCase(),hex))); showColor();}
  select('#star').onclick=()=>{
    const hex=color.value;
    favorites=favorites.includes(hex)?favorites.filter(h=>h!==hex):[hex,...favorites].slice(0,48);
    try {localStorage.setItem(starKey,JSON.stringify(favorites));} catch {announce('この画面でのみ保持されます。');}
    stars();
  };
  select('#reset-recent').onclick=()=>{
    recentColors=[]; renderRecentColors();
    try {localStorage.removeItem(recentKey);} catch {}
  };
  function parseHex(text){
    let digits=text.trim().replace(/^#/,'').toLowerCase();
    if(digits.length===3)digits=[...digits].map(c=>c+c).join('');
    return validColor('#'+digits)?'#'+digits:null;
  }
  select('#apply-hex').onclick=()=>{
    const hex=parseHex(select('#hex-input').value);
    if(!hex) return announce('HEXは #F80 または #FF8800 のように入力してください。',true);
    color.value=hex; showColor();
    if(mode!=='select' && mode!=='bucket') setMode('paint');
    applyChosenColor();
  };
  const refreshStock=inventory(select,color,swatch,announce);
  stars();
  select('#checkpoint').onclick=()=>{
    if(!root || stroke || busy) return;
    savedPaint=stack.current.maps.map(a=>a.slice()); select('#revert').disabled=false;
    announce('編集レイヤーの配色を記録しました。');
  };
  select('#revert').onclick=()=>{
    if(!savedPaint || busy || stroke) return;
    if(denyPaint()) return lockedMessage();
    const changes=[];
    [...entries.values()].forEach((entry,k)=>savedPaint[k].forEach((code,i)=>applyColor(changes,entry,i,decode(code),true)));
    record(changes); selectionOverlay.visible=false; requestRender();
    announce(changes.length+' 面を記録時の配色に戻しました。');
  };
  function syncSaveStatus(){
    const save=select('#save-project');
    save.toggleAttribute('data-pending',dirty);
    save.title=dirty?'作業ファイルに未保存（Ctrl / ⌘ + S）':'履歴付きで保存（Ctrl / ⌘ + S）';
    select('#log-save').textContent=root?(dirty?'作業ファイルに未保存 · ':'')+draftStatus.textContent:'';
  }
  new MutationObserver(syncSaveStatus).observe(draftStatus,{childList:true});
  function centerHistory(){
    const list=select('#history'), current=list.querySelector('[aria-current]');
    if(current)list.scrollTop+=current.getBoundingClientRect().top-list.getBoundingClientRect().top-(list.clientHeight-current.offsetHeight)/2;
  }
  function refreshHistory(){
    syncSaveStatus();
    function row(position,label,hex){
      const li=document.createElement('li'),b=document.createElement('button');
      li.classList.toggle('future',position>undo.length);
      b.type='button';b.dataset.position=position;
      b.disabled=busy||!!stroke||position===undo.length;
      if(position===undo.length)b.setAttribute('aria-current','step');
      if(hex){
        const chip=document.createElement('span');
        chip.className='chip';chip.style.backgroundColor=hex;b.append(chip);
      }
      b.append((position===undo.length?'現在　':position>undo.length?'やり直し可　':'')+position+' · '+label);
      b.onclick=()=>{
        if(busy||stroke)return;
        select('#change-log').close();
        seekHistory(position);
      };
      li.append(b);return li;
    }
    const list=select('#history');
    const items=[...undo,...redo.slice().reverse()];
    select('#log-position').textContent='現在の作業　'+undo.length+' / '+items.length;
    list.replaceChildren(...items.map((changes,i)=>{
      const hex=changes[0]?.after?.hex;
      const label=changes.label||[(changes.operation||'着色'),changes.length.toLocaleString()+' 面',hex||'消去'].join('・');
      const item=row(i+1,changes.time+'　'+label,hex);
      if(changes.thumb){
        const img=document.createElement('img');
        img.src=changes.thumb;img.width=54;img.height=36;img.alt='';
        item.firstChild.prepend(img);
      }
      return item;
    }).reverse());
    if(items.length)list.append(row(0,'履歴の先頭'));
    if(select('#change-log').open)centerHistory();
    if(!items.length)list.textContent='まだ変更はありません。';
    select('#log-undo').disabled=busy||!undo.length;
    select('#log-redo').disabled=busy||!redo.length;
  }
  const wireCopies=new Map();
  const previewCoats={
    silk:new THREE.MeshPhysicalMaterial({vertexColors:true,roughness:.24,clearcoat:.45,sheen:1,sheenColor:0xffffff,side:THREE.DoubleSide}),
    metal:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.33,metalness:.55,side:THREE.DoubleSide}),
    glass:new THREE.MeshStandardMaterial({vertexColors:true,transparent:true,opacity:.48,roughness:.19,depthWrite:false,side:THREE.DoubleSide}),
    xray:new THREE.MeshBasicMaterial({color:0x63d3eb,transparent:true,opacity:.16,depthWrite:false,side:THREE.DoubleSide}),
    normals:new THREE.MeshNormalMaterial({side:THREE.DoubleSide}),
    depth:new THREE.MeshDepthMaterial({side:THREE.DoubleSide})
  };
  select('#surface').onchange=requestRender;
  select('#azimuth').oninput=event=>{
    const phi=event.target.value*Math.PI/180;
    key.position.set(5*Math.sin(phi),5,5*Math.cos(phi));requestRender();
  };
  select('#lighting').oninput=event=>{key.color.set(event.target.value);requestRender();};
  const flatPaint=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  function renderView() {
    if(graphicsLost)return;
    const restore=[];
    const highlighted=selectionOverlay.visible;
    if(select('#flat').checked) selectionOverlay.visible=false;
    try {
      const surface=select('#surface').value;
      if(entries && (surface!=='normal'||select('#flat').checked || select('#wire').checked)) {
        for(const entry of entries.values()) {
          const original=entry.mesh.material;
          restore.push([entry.mesh,original]);
          entry.mesh.material=original.map((material,i)=>{
            const painted=i>=entry.materials.length;
            const preview=select('#flat').checked&&painted?flatPaint:painted||['normals','depth','xray'].includes(surface)?previewCoats[surface]??material:material;
            if(!select('#wire').checked) return preview;
            if(!wireCopies.has(preview)){
              const copy=preview.clone(); copy.wireframe=true; wireCopies.set(preview,copy);
            }
            return wireCopies.get(preview);
          });
        }
      }
      tools3d.view(()=>renderer.render(scene,camera),true);
    } finally {
      selectionOverlay.visible=highlighted;
      for(const [mesh,original] of restore){

        mesh.material=original;
      }
    }
  }
  for(const id of ['flat','wire']) select('#'+id).onchange=requestRender;
  const lamps=scene.children.filter(o=>o.isLight).map(o=>[o,o.intensity]);
  select('#light').oninput=event=>{
    for(const [lamp,power] of lamps) lamp.intensity=power*event.target.value/100;
    requestRender();
  };
  select('#background').oninput=event=>stage.style.background=event.target.value;
  for(const button of all('[data-view]')) button.onclick=()=>{
    const dir=new THREE.Vector3(...button.dataset.view.split(',').map(Number));
    camera.position.copy(dir.multiplyScalar(camera.position.distanceTo(controls.target)).add(controls.target));
    controls.update(); requestRender();
  };
  select('#bookmark').onclick=()=>{
    savedView=[camera.position.clone(),controls.target.clone()];
    select('#recall').disabled=false; announce('視点を記録しました。');
  };
  select('#recall').onclick=()=>{
    camera.position.copy(savedView[0]); controls.target.copy(savedView[1]); controls.update(); requestRender();
  };
  select('#png').onclick=()=>{
    if(!root || busy || stroke) return;
    const visible=selectionOverlay.visible;
    const name=basename()+'.png';
    try {
      selectionOverlay.visible=false; flushFaces(); renderView();
      canvas.toBlob(blob=>blob?downloadBlob(blob,name):announce('画像を保存できませんでした。',true));
    } finally {selectionOverlay.visible=visible;requestRender();}
  };
  const region=select('#region');
  const marquee=select('#marquee');
  const trace=select('#trace');
  function traceMask(path){
    const box=canvas.getBoundingClientRect();
    trace.width=canvas.clientWidth;trace.height=canvas.clientHeight;
    const ctx=trace.getContext('2d',{willReadFrequently:true});
    ctx.beginPath();
    for(const [x,y] of path) ctx.lineTo(x-box.left,y-box.top);
    ctx.closePath();
    ctx.fillStyle='rgba(27,180,142,.26)';ctx.fill('evenodd');
    ctx.lineWidth=2;ctx.strokeStyle='#127257';ctx.stroke();
    trace.hidden=false;
  }
  function resolveMask(path){
    if(!path) return null;
    traceMask(path);
    const w=trace.width,h=trace.height,rect=canvas.getBoundingClientRect();
    const pixels=trace.getContext('2d').getImageData(0,0,w,h).data;
    return (x,y)=>{
      const u=Math.floor(x-rect.left),v=Math.floor(y-rect.top);
      return u>=0 && u<w && v>=0 && v<h && pixels[(v*w+u)*4+3]>0;
    };
  }
  let drag;
  function finishArea(event){
    if(!drag || event.pointerId!==drag.id) return;
    const {x,y,add,path}=drag;
    const mask=path && path.length>=3?resolveMask(path):null;
    trace.hidden=true;
    drag=null;
    marquee.hidden=true;
    if(event.type!=='pointerup') return;
    if(!mask && Math.hypot(x-event.clientX,y-event.clientY)<4){
      const hit=faceAt(x,y);
      changeSelection(hit?.entry,hit?.face,add);
      return;
    }
    const hits=new Map();
    const remember=(entry,i)=>{
      if(!hits.has(entry)) hits.set(entry,new Set());
      hits.get(entry).add(i);
    };
    if(select('#through').checked){
      const bounds=canvas.getBoundingClientRect(),v=new THREE.Vector3(),center=new THREE.Vector3();
      scene.updateMatrixWorld(true);
      for(const entry of entries.values()) for(let i=0;i<entry.count;i++){
        center.set(0,0,0);
        for(let j=0;j<3;j++) center.add(entry.mesh.getVertexPosition(3*i+j,v));
        center.multiplyScalar(1/3).applyMatrix4(entry.mesh.matrixWorld).project(camera);
        if(Math.abs(center.z)>1) continue;
        const u=bounds.left+(center.x+1)*bounds.width/2,w=bounds.top+(1-center.y)*bounds.height/2;
        if(mask?mask(u,w):(u-x)*(u-event.clientX)<=0 && (w-y)*(w-event.clientY)<=0) remember(entry,i);
      }
    } else {
      try {
        facePicker.invalidate();
        if(mask){
          const box=canvas.getBoundingClientRect();
          facePicker.readStroke(box.left,box.top,box.right,box.bottom,0,remember,true,mask);
        } else facePicker.readStroke(x,y,event.clientX,event.clientY,0,remember,true);
      } catch {return announce('矩形の取得に失敗しました。クリック選択をお試しください。',true);}
    }
    const old=new Map(selected);
    const combine=select('#combine').value;
    choose((e,i)=>{
      const had=old.get(e)?.has(i),hit=hits.get(e)?.has(i);
      if(combine==='remove') return had&&!hit;
      if(combine==='intersect') return had&&hit;
      return hit || ((add||combine==='union') && had);
    });
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,finishArea);
  for(const id of ['grow','shrink']) select('#'+id).onclick=()=>{
    if(!selected.size) return announce('先に面を選んでください。');
    const next=new Map();
    for(const [entry,faces] of selected) next.set(entry,resizeSelection(entry,faces,id==='grow'));
    choose((e,i)=>next.get(e)?.has(i));
  };
  select('#inspect').onclick=()=>{
    if(!root || busy) return;
    select('#diagnosis').textContent=inspect(entries,root);
  };
  select('#focus').onclick=()=>{
    if(!selected.size) return announce('先に面を選んでください。');
    if(selectionDirty) rebuildSelection();
    selectionOverlay.geometry.computeBoundingSphere();
    const {center,radius}=selectionOverlay.geometry.boundingSphere;
    const dir=camera.position.clone().sub(controls.target).normalize();
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(dir,Math.max(.15,3.6*radius/Math.min(1,camera.aspect)));
    controls.update();requestRender();
  };
  function paintPattern(stripes) {
    if(!selected.size || busy || stroke) return announce('模様を付ける面を選んでください。');
    if(denyPaint()) return lockedMessage();
    const height=heightFunction(wrapper,select('#axis').value.toLowerCase());
    const start=new THREE.Color(color.value), end=new THREE.Color(select('#second').value);
    const steps=Number(select('#bands').value);
    const colors=Array.from({length:steps},(_,j)=>({
      hex:'#'+start.clone().lerp(end,stripes?j%2:j/(steps-1)).getHexString(),finish:finishId()
    }));
    const changes=[];
    for(const [entry,faces] of selected) for(const i of faces){
      applyColor(changes,entry,i,colors[Math.min(steps-1,Math.floor(height(entry,i)*steps))]);
    }
    record(changes); selectionOverlay.visible=false; requestRender();
    announce(changes.length.toLocaleString()+' 面に模様を適用しました。');
  }
  select('#gradient').onclick=()=>paintPattern(false);
  select('#stripes').onclick=()=>paintPattern(true);
  select('#bands').oninput=event=>select('#band-count').textContent=event.target.value;
  select('#rgb-apply').onclick=()=>{
    const rgb=['r','g','b'].map(id=>select('#rgb-'+id).valueAsNumber);
    if(!rgb.every(x=>Number.isInteger(x)&&x>=0&&x<=255)) return announce('RGBはそれぞれ0〜255の整数で指定してください。',true);
    select('#hex-input').value='#'+rgb.map(x=>x.toString(16).padStart(2,'0')).join('');
    select('#apply-hex').click();
  };
  select('#palette-save').onclick=()=>downloadBlob(new Blob([JSON.stringify({colors:favorites})],{type:'application/json'}),'palette.json');
  select('#palette-load').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file) return;
    try {
      if(file.size>65536) throw Error();
      const data=JSON.parse(await file.text());
      if(!Array.isArray(data.colors)||!data.colors.every(validColor)) throw Error();
      favorites=[...new Set([...data.colors,...favorites])].slice(0,48);
      stars();
      try {localStorage.setItem(starKey,JSON.stringify(favorites));} catch {}
    } catch {announce('パレットJSONを確認してください。',true);}
  };
  const parts=select('#parts');
  function editShape(entry,positions){
    reshape(entry,positions);
    tools3d.clearEdges();selectionDirty=true;facePicker.invalidate();requestRender();
  }
  select('#strength').oninput=e=>select('#strength-out').textContent=e.target.value;
  for(const button of all('[data-sculpt]'))button.onclick=()=>{
    if(!stack||busy||stroke||drag)return;
    const entry=stack.parts[parts.selectedIndex];
    if(!entry)return announce('パーツを選択してください。');
    try{
      const before=entry.shape;
      const after=button.dataset.sculpt==='reset'?undefined:sculpt(entry,selected.get(entry),button.dataset.sculpt,Number(select('#strength').value));
      if(before===after)return;
      editShape(entry,after);
      record({label:'形状変更',shape:true,entry,before,after,length:1,weight:entry.count*6});
      announce('パーツの形状を変更しました。');
    }catch(e){announce(e.message,true);}
  };
  const redrawUV=setupUV(select,()=>({entry:stack?.parts[parts.selectedIndex],selected,busy:busy||!!stroke}),change=>{
    putUV(change.entry,change.after);record(change);requestRender();announce('UVを更新しました。');
  },announce,(entry,faces,tool,shift,uv)=>{
    if(tool==='island'||tool==='select'){
      const prior=new Map(selected),add=shift||extend.getAttribute('aria-pressed')==='true';
      choose((e,i)=>(e===entry&&faces.has(i))||(add&&prior.get(e)?.has(i)));
      return;
    }
    if(denyPaint())return lockedMessage();
    const changes=[],value=tool==='erase'?undefined:paintValue();
    for(const f of faces)if(!selectionOnly.checked||selected.get(entry)?.has(f))applyColor(changes,entry,f,value);
    if(changes.length&&!entry.mesh.geometry.attributes.uv){
      changes.autoUV={entry,values:uv.array};
      changes.weight=changes.length+entry.count*2;
      putUV(entry,uv.array);
    }
    changes.operation=tool==='erase'?'UV消去':tool==='fill'?'UVバケツ':'UV着色';
    record(changes);
    if(selectionDirty)rebuildSelection();
    selectionOverlay.visible=false;requestRender();
    announce(changes.length?changes.operation+'　'+changes.length+' 面':'変更なし。色と選択範囲の設定を確認してください。');
  },pickColor);
  function pickColor(entry,face,hit){
    color.value=sampleFace(entry,face,hit);
    showColor();
    announce(color.value.toUpperCase()+' を取得しました。');
  }
  const findButton=select('#uv-find');
  function findOnModel(active){
    findButton.setAttribute('aria-pressed',String(active));
    canvas.toggleAttribute('data-find',active);
    findButton.textContent=active?'中止':'3Dから探す';
    if(active)announce('3Dモデルで塗りたい面を押してください。');
  }
  document.addEventListener('pointerdown',event=>{
    if(canvas.hasAttribute('data-find')&&event.target!==canvas&&!findButton.contains(event.target))findOnModel(false);
  },true);
  findButton.onclick=()=>findOnModel(!canvas.hasAttribute('data-find'));
  select('#uv-panel').addEventListener('toggle',e=>{if(!e.target.open)findOnModel(false);});
  select('#uv-clear').onclick=()=>changeSelection(null,null,false);
  const live=collaboration(select,()=>({stack,busy:busy||!!stroke||!!drag,clean:true}),(layer,changes)=>{
    for(const {entry,face,value} of changes){
      stack.write(entry,face,value,layer);modified.add(entry);
    }
    redo.length=0;changed();selectionOverlay.visible=false;requestRender();updateButtons();
    announce(changes.length+' 面の共同編集を反映しました。');
  },announce);
  workspace(select,()=>stack&&!busy&&!stroke?projectFile():null,async file=>{
    const old=root;await load([file]);return root!==old;
  },announce,live,()=>revision);
  const planning=plan(select,refreshStock.data,()=>root?basename():'',announce);
  refreshStock.invalidate=planning.invalidate;
  palettes(select,swatch,refreshStock.colors,announce,(colors,rule,indices)=>{
    if(!stack||busy||stroke)return announce('モデルを読み込んでください。');
    if(denyPaint())return lockedMessage();
    const changes=[],values=colors.map(hex=>({hex,finish:finishId()})),refs=colors.map(lab);
    const height=heightFunction(wrapper,'y'),lookup=new Map();
    const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),normal=a.clone(),base=new THREE.Color();
    stack.parts.forEach((e,k)=>{
      const only=selected.get(e);
      if(selected.size&&!only)return;
      for(let i=0;i<e.count;i++){
        if(only&&!only.has(i))continue;
        let index=indices?.[k]??k%colors.length;
        if(rule==='height')index=Math.min(values.length-1,Math.floor(height(e,i)*values.length));
        if(rule==='original'){
          const m=e.materials[e.base[i]];
          base.set(m.color??0xffffff);
          if(m.vertexColors)base.multiply(new THREE.Color().fromArray(e.colors,i*3*e.stride));
          const hex='#'+base.getHexString();
          if(!lookup.has(hex))lookup.set(hex,nearest(lab(hex),refs));
          index=lookup.get(hex);
        }
        if(rule==='facing'){
          e.mesh.getVertexPosition(3*i,a).applyMatrix4(e.mesh.matrixWorld);
          e.mesh.getVertexPosition(3*i+1,b).applyMatrix4(e.mesh.matrixWorld);
          e.mesh.getVertexPosition(3*i+2,c).applyMatrix4(e.mesh.matrixWorld);
          THREE.Triangle.getNormal(a,b,c,normal);
          const axes=[normal.y,-normal.y,normal.x,-normal.x,normal.z,-normal.z];
          index=axes.indexOf(Math.max(...axes))%values.length;
        }
        applyColor(changes,e,i,values[index]);
      }
    });
    record(changes);selectionOverlay.visible=false;requestRender();announce(changes.length.toLocaleString()+' 面を自動配色しました。');
  },()=>{
    if(!stack||busy||stroke)return;
    const token=revision,layer=stack.current;
    const span=new THREE.Vector3(),center=span.clone();
    const snapshot=[...selected].map(([e,faces])=>[e,Array.from(faces)]);
    return {
      parts:stack.parts.map(({mesh,count})=>{
        const box=new THREE.Box3().setFromObject(mesh);
        return {name:mesh.name.slice(0,64),count,size:box.getSize(span).toArray().map(x=>+x.toFixed(3)),position:box.getCenter(center).toArray().map(x=>+x.toFixed(3))};
      }),
      current:()=>revision===token&&stack.current===layer&&snapshot.length===selected.size&&snapshot.every(([e,faces])=>selected.get(e)?.size===faces.length&&faces.every(i=>selected.get(e).has(i)))
    };
  });

  for(const action of ['choose-part','zoom-part']) select('#'+action).onclick=()=>{
    if(!stack || parts.selectedIndex<0) return;
    choose(entry=>entry===stack.parts[parts.selectedIndex]);
    if(action==='zoom-part') select('#focus').click();
  };
  for(const button of all('[data-exchange]')) button.onclick=async()=>{
    if(!stack||busy||stroke) return;
    const type=button.dataset.exchange;
    try {
      flushFaces();scene.updateMatrixWorld(true);
      const blob=exchange(stack,type,['3mf','bambu'].includes(type)?Number(select('#unit').value):1,wrapper,colors=>{
        const order=select('#slot-order');
        const prior=new Map([...order.querySelectorAll('select')].map(item=>[item.dataset.hex,Number(item.value)]));
        const occupied=new Set(colors.map(hex=>prior.get(hex)).filter(Boolean));
        const numbers=colors.map(hex=>{
          if(prior.has(hex))return prior.get(hex);
          let n=1;while(occupied.has(n))n++;occupied.add(n);return n;
        });
        order.replaceChildren();
        colors.forEach((hex,i)=>{
          const label=document.createElement('label'),input=document.createElement('select');
          input.dataset.hex=hex;
          for(let n=1;n<=16;n++)input.add(new Option(String(n),String(n)));
          input.value=String(numbers[i]);
          label.textContent=hex.toUpperCase()+'　';label.append(input);order.append(label);
        });
        if(new Set(numbers).size!==numbers.length)select('#slots').textContent='番号が重複しています。';
        else select('#slots').textContent=colors.map((hex,i)=>numbers[i]+' '+hex.toUpperCase()).join(' ／ ');
        return numbers;
      });
      downloadBlob(blob,basename()+'-painted.'+(type==='obj'?'zip':type==='bambu'?'bambu.3mf':type));
      announce('書き出しました。読み込み先で色と寸法を確認してください。');
    } catch(error) {announce(error.message||'変換できませんでした。GLB形式をお試しください。',true);}
  };
  const stamps=stampTools(select,announce);
  function reduceColors(useFavorites) {
    if(!stack || busy || stroke) return;
    if(denyPaint()) return lockedMessage();
    const counts=new Map();
    for(const map of stack.current.maps) for(const code of map) if(code){
      const rgb=code&0xffffff;
      counts.set(rgb,(counts.get(rgb)||0)+1);
    }
    const max=+select('#limit').value;
    const order=[...counts].sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
    const toHex=n=>'#'+n.toString(16).padStart(6,'0');
    const palette=useFavorites?favorites.slice(0,max):order.slice(0,max).map(([code])=>toHex(code));
    if(!palette.length) return announce('編集レイヤーの塗色またはお気に入りを確認してください。');
    const refs=palette.map(lab);
    const map=new Map();
    for(const [rgb] of order){
      const [l,a,b]=lab(toHex(rgb));
      let best=Infinity,nearest;
      refs.forEach(([x,y,z],i)=>{
        const distance=(l-x)**2+(a-y)**2+(b-z)**2;
        if(distance<best) {best=distance;nearest=palette[i];}
      });
      map.set(rgb,nearest);
    }
    const changes=[];
    stack.current.maps.forEach((data,k)=>data.forEach((code,i)=>{
      if(!code) return;
      const hex=map.get(code&0xffffff);
      if((code&0xffffff)!==parseInt(hex.slice(1),16)) applyColor(changes,stack.parts[k],i,{hex,finish:plainFinish(decode(code).finish)},true);
    }));
    record(changes);selectionOverlay.visible=false;requestRender();
    announce(changes.length+' 面の色を変更しました。元に戻す操作で取り消せます。');
  }
  select('#limit').oninput=event=>select('#limit-value').textContent=event.target.value;
  select('#simplify').onclick=()=>reduceColors(false);
  select('#map-palette').onclick=()=>reduceColors(true);
  const penOnly=select('#pen-only');
  penOnly.onchange=()=>setMode(mode);
  function brushSize(event) {
    const n=Number(diameter.value);
    return event.pointerType==='pen' && event.pressure && select('#pressure').checked ? Math.max(1,Math.round(n*event.pressure)):n;
  }
  const inspector=select('.inspector');
  const guide=select('#guide'), search=select('#guide-search'), topics=all('#guide-list details');
  topics.at(-1).append(select('.shortcuts dl').cloneNode(true));
  const normalizeHelp=s=>s.normalize('NFKC').toLowerCase().trim();
  function filterHelp(){
    const query=normalizeHelp(search.value);
    for(const topic of topics){
      const content=normalizeHelp(topic.dataset.terms+' '+topic.textContent);
      topic.hidden=!query.split(/\s+/).every(word=>content.includes(word));
      topic.open=query?!topic.hidden:topic===topics[0]&&!root;
    }
    select('#guide-none').hidden=topics.some(t=>!t.hidden);
    select('#guide-list').scrollTop=0;
  }
  search.oninput=filterHelp;
  select('#guide-open').onclick=()=>{
    for(const b of all('[data-guide]'))b.hidden=!root||busy||!!stroke;
    search.value='';
    guide.showModal();
    filterHelp();
  };
  for(const b of all('[data-guide]'))b.onclick=()=>{
    const target=select('#'+b.dataset.guide);
    guide.close();
    navigate(target.id);
    const focus=target.matches('details')?target.querySelector('summary'):target;
    if(!focus.matches('summary,select'))focus.tabIndex=-1;
    focus.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  };
  function navigate(id){
    if(id==='uv-panel'&&selected.size===1){
      const index=stack.parts.indexOf(selected.keys().next().value);
      if(index>=0&&index!==parts.selectedIndex){
        parts.selectedIndex=index;
        parts.dispatchEvent(new Event('change'));
      }
    }
    const target=select('#'+id);
    if(target.tagName==='DETAILS') target.open=true;
    const anchor=target.closest('details') || target.closest('.panel');
    inspector.scrollTop+=anchor.getBoundingClientRect().top-inspector.getBoundingClientRect().top;
  }
  for(const button of all('[data-jump]')) button.onclick=()=>navigate(button.dataset.jump);
  select('#jump-selection').onclick=()=>navigate('advanced');
  const links=all('[data-jump]');
  function markSection(){
    const y=inspector.getBoundingClientRect().top+24;
    const current=[...links].reverse().find(link=>select('#'+link.dataset.jump).closest('.panel').getBoundingClientRect().top<=y) || links[0];
    if(current?.dataset.jump!=='uv-panel')findOnModel(false);
    for(const link of links) link.toggleAttribute('data-current',link===current);
  }
  inspector.addEventListener('scroll',markSection,{passive:true});
  const theme=select('#dark');
  try {theme.checked=localStorage.getItem('spool-dark')==='1';} catch {}
  document.body.classList.toggle('dark',theme.checked);
  theme.onchange=()=>{
    document.body.classList.toggle('dark',theme.checked);
    try{localStorage.setItem('spool-dark',theme.checked?'1':'0');} catch {}
  };
  select('#fullscreen').onclick=async()=>{
    try{
      if(document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch {announce('この端末では全画面切り替えが使えません。');}
  };
  for(const button of all('[data-present]')) button.onclick=async()=>{
    if(!root || stroke || busy) return;
    const clip=button.dataset.present.startsWith('clip-');
    const type=button.dataset.present.replace('clip-','');
    const capture=clip?motion.capture():null;
    const controller=new AbortController();
    const stop=select('#stop-video');
    const panel=select('aside');
    stop.onclick=()=>controller.abort();
    busy=true;panel.inert=true;stop.hidden=!['video','gif'].includes(type);
    stage.classList.add('recording');
    stage.scrollIntoView({block:'nearest'});
    updateButtons();flushFaces();
    try {
      announce(clip?'アニメーションを保存中…':['video','gif'].includes(type)?'回転動画を作成中…':'六面図を作成中…');
      const blob=await present({motion:capture,type,camera,renderer,controls,render:renderView,overlay:selectionOverlay,bg:select('#background').value,signal:controller.signal,title:basename(),report:report()});
      if(controller.signal.aborted) return announce('録画を中止しました。');
      if(!blob?.size) throw Error('書き出しに失敗しました。');
      downloadBlob(blob,basename()+(clip?(type==='gif'?'-motion.gif':'-motion.webm'):({video:'-360.webm',six:'-six.png',pdf:'-colors.pdf',gif:'-360.gif'})[type]));
      announce('書き出しました。');
    }catch(error){announce(error.message,true);}
    finally {
      capture?.restore();panel.inert=false;stop.hidden=true;busy=false;stage.classList.remove('recording');
      facePicker.invalidate();updateButtons();requestRender();
    }
  };
  const motion=setupMotion(select,playing=>{
    facePicker.invalidate();
    if(playing)selectionOverlay.visible=false;
    else if(selected.size)selectionDirty=true;
    for(const mesh of paintMeshes)if(mesh.isSkinnedMesh){
      mesh.boundingSphere=null;
      mesh.boundingBox=null;
    }
    requestRender();
  });
  const tools3d=studio(select,()=>({stack,scene,renderer,selected,overlay:selectionOverlay,canvas,render:renderView,flush:flushFaces}),
    ()=>{facePicker.invalidate();requestRender();},announce);
  const pickStroke=facePicker.readStroke;
  facePicker.readStroke=(...args)=>tools3d.view(()=>pickStroke(...args));
  const isBrush = () => mode === 'paint' || mode === 'erase';
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    motion.pause();graphicsLost=true;
    if(pendingFrame)cancelAnimationFrame(pendingFrame);
    pendingFrame=null;
    if(stroke){
      const changes=stroke.changes;
      stroke=null;
      record(changes);
    }
    drag=null;
    marquee.hidden=trace.hidden=brushOutline.hidden=true;
    stamps.hide();
    if(stage.classList.contains('recording'))select('#stop-video').click();
    updateButtons();
    announce('3D表示が一時停止しました。復旧を待つ間も「作業を保存」が使えます。',true);
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    graphicsLost=false;
    if(viewport.clientWidth && viewport.clientHeight)
      renderer.setSize(viewport.clientWidth,viewport.clientHeight,false);
    facePicker.invalidate();
    updateButtons();
    requestRender();
    announce('3D表示が復旧しました。');
  });
  function requestRender() {
    if (graphicsLost || pendingFrame) return;
    pendingFrame = requestAnimationFrame(now => {
      pendingFrame = null;
      motion.tick(now);
      if (stroke?.next) drawStroke();
      flushFaces();
      if (selectionDirty&&!motion.playing) rebuildSelection();
      if(motion.playing)selectionOverlay.visible=false;
      renderView();
    });
  }
  function flushFaces() {
    if(modified.size&&!stroke)tools3d.clearEdges();
    for (const entry of modified) groupFaces(entry);
    modified.clear();
  }
  function fit() {
    controls.target.set(0, 0, 0);
    const distance = Math.min(controls.maxDistance, Math.max(viewport.clientHeight<420?6.6:5.9, 5.9 / camera.aspect));
    camera.position.copy(new THREE.Vector3(1.25, 1, 1.55).normalize().multiplyScalar(distance));
    controls.update();
    requestRender();
  }
  function updateButtons() {
    facePicker.invalidate();
    if(busy)motion.pause();
    for(const id of ['studio-view','studio-brush'])select('#'+id).hidden=!root;
    select("#motion").inert=busy;
    for (const button of all('[data-present],[data-format],[data-exchange],#choose-part,#zoom-part')) button.disabled = busy || !root;
    for (const button of all('[data-open], button[data-mode]')) button.disabled = busy;
    for(const id of ['map-open','store-work','save-project','png','recipe','checkpoint','range-select','store-selection']) select('#'+id).disabled=busy || !root;
    if(graphicsLost)for(const button of all('[data-present],#png,#store-work'))button.disabled=true;
    if(select('#change-log').open)refreshHistory();
    usage(); showLayers(); redrawUV();
    select('#undo').disabled = busy || !undo.length;
    select('#redo').disabled = busy || !redo.length;
    for (const id of ['select-all','invert-selection','unpainted']) select('#' + id).disabled = busy || !root;
    select('#erase-selection').disabled = busy || !selected.size;
    const count = [...selected.values()].reduce((sum, faces) => sum + faces.size, 0);
    select('#clear-selection').disabled = !count;
    paintSelected.hidden = !count;
    paintSelected.disabled = busy || !count;
    select('#finish-only').disabled=busy||!count;
    select('#finish-all').disabled=busy||!root;
    paintSelected.textContent = '選択した ' + count.toLocaleString('ja-JP') + ' 面を塗る';
    selectionCount.hidden = !count;
    selectionCount.textContent = count.toLocaleString('ja-JP') + ' 面を選択中';
    selectionCount.setAttribute('aria-label',selectionCount.textContent+'、選択を解除');
  }
  function rebuildSelection() {
    selectionDirty = false;
    selectionOverlay.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    const count = [...selected.values()].reduce((sum, faces) => sum + faces.size, 0);
    const points = new Float32Array(count * 9);
    let offset = 0;
    scene.updateMatrixWorld(true);
    for (const [entry, faces] of selected) {
      for (const face of faces) {
        for (let i = 0; i < 3; i++) {
          entry.mesh.getVertexPosition(face * 3 + i, vertex).applyMatrix4(entry.mesh.matrixWorld);
          vertex.toArray(points, offset);
          offset += 3;
        }
      }
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
    selectionOverlay.geometry = geometry;
    selectionOverlay.visible = highlightSelection && points.length > 0 && (mode === 'select' || mode === 'bucket');
  }
  function changeSelection(entry, face, additive) {
    if (!additive) selected.clear();
    if (entry) {
      const faces = selected.get(entry) ?? new Set();
      if (faces.has(face)) faces.delete(face);
      else faces.add(face);
      if (faces.size) selected.set(entry, faces);
      else selected.delete(entry);
    }
    highlightSelection = true; selectionDirty = true;
    updateButtons();
    announce(selected.size ? selectionCount.textContent : '選択を解除しました。');
    requestRender();
  }
  function selectFaces(kind = 'all') {
    if (!root || busy || stroke) return;
    const previous = new Map(selected);
    selected.clear();
    for (const entry of entries.values()) {
      const faces = new Set();
      for (let face = 0; face < entry.count; face++) {
        if (kind === 'invert' && previous.get(entry)?.has(face)) continue;
        if (kind === 'unpainted' && entry.paint.has(face)) continue;
        faces.add(face);
      }
      if (faces.size) selected.set(entry, faces);
    }
    highlightSelection = true; selectionDirty = true;
    setMode('select');
    updateButtons();
    announce(selected.size ? selectionCount.textContent + '。色を選ぶと塗れます。' :
      kind === 'unpainted' ? 'すべての面が着色済みです。' : '選択を解除しました。');
  }
  const hints = {
    stamp: 'モデルをクリックしてスタンプを配置。右ドラッグで回転。',
    rotate: 'ドラッグで回転。ホイールやピンチで拡大・縮小。',
    paint: 'クリック、またはなぞって着色。右ドラッグで回転。',
    erase: '面をなぞって元の色と質感に戻します。',
    select: '面を選んで色を選ぶと塗れます。Shift＋クリックで面を追加。',
    bucket: '選択した面を一括で着色します。未選択なら、クリックした面とつながる平面を塗ります。',
    pick: '面をクリックして、その面の色を取得します。',
  };
  function refreshHint(){
    let hint=hints[mode];
    if(mode==='select'){
      const gesture=region.value==='rect'?'四角で囲み':region.value==='lasso'?'なぞって囲み':'面を選び';
      hint=gesture+'、色見本を押すとその色で塗れます。';
    }
    select('#mode-hint').textContent=hint;
  }
  region.addEventListener('change',refreshHint);
  function setMode(value) {
    stamps.hide();
    mode = value;
    canvas.dataset.mode = value;
    controls.mouseButtons.LEFT = value === 'rotate' ? THREE.MOUSE.ROTATE : null;
    controls.mouseButtons.RIGHT = value === 'rotate' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = value === 'rotate' || penOnly.checked ? THREE.TOUCH.ROTATE : null;
    for (const button of all('button[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === value));
    refreshHint();
    select('#selection-tools').hidden = value !== 'select' && value !== 'bucket';
    select('.select-options').hidden = value !== 'select';
    for (const id of ['invert-selection','unpainted','erase-selection']) select('#' + id).hidden = value !== 'select';
    selectionOverlay.visible = highlightSelection && selected.size > 0 && (value === 'select' || value === 'bucket');
    brushOutline.hidden = true;
    requestRender();
  }
  function showColor() {
    if(color.value!==shownColor){
      previousColor=shownColor;
      shownColor=color.value;
      for(const b of all('[data-swap]')){
        b.disabled=false;
        b.style.setProperty('--previous',previousColor);
        b.title='前の色 '+previousColor.toUpperCase()+' と切り替え (X)';
        b.setAttribute('aria-label',b.title);
      }
    }
    refreshStock();
    select('#uv-color').style.setProperty('--uv-color',color.value);
    select('#hex-input').value=color.value.toUpperCase();
    ['r','g','b'].forEach((id,i)=>select('#rgb-'+id).value=parseInt(color.value.slice(1+i*2,3+i*2),16));
    select('#hex').textContent = color.value.toUpperCase();
    select('.current-swatch').style.setProperty('--swatch', color.value);
    for (const button of all('.palettes button')) button.setAttribute('aria-pressed', String(button.dataset.color === color.value));
  }
  const palette = [
    ['緑','#1c795d'],['赤','#cd3b40'],['オレンジ','#e57b38'],['黄色','#efc33d'],
    ['ライム','#9abd51'],['水色','#60b5d3'],['青','#285ac9'],['紫','#8054bd'],
    ['ピンク','#de6ea1'],['白','#ffffff'],['グレー','#85939a'],['黒','#202629'],
  ];
  function applyChosenColor() {
    if (!busy && !stroke && selected.size && (mode === 'select' || mode === 'bucket')) fillSelection();
  }

  function swatch(name, value) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.color = value;
    button.title = name;
    button.setAttribute('aria-label', name);
    button.style.setProperty('--swatch', value);
    button.addEventListener('click', () => {
      color.value = value;
      applyChosenColor();
      showColor();
      if (mode !== 'select' && mode !== 'bucket') setMode('paint');
    });
    return button;
  }
  select('#palettes').append(...palette.map(([name, value]) => swatch(name, value)));
  function chooseUV(value){
    color.value=value;showColor();
    if(redrawUV.chooseColor())applyChosenColor();
  }
  function swapColor(uv){
    if(!previousColor||busy||stroke)return;
    if(uv)return chooseUV(previousColor);
    color.value=previousColor;
    showColor();
    if(mode!=='select'&&mode!=='bucket')setMode('paint');
    applyChosenColor();
  }
  for(const button of all('[data-swap]'))button.onclick=()=>swapColor(button.dataset.swap==='uv');
  function uvSwatch([name,value]){
    const b=document.createElement('button');b.dataset.color=value;b.style.setProperty('--swatch',value);
    b.setAttribute('aria-label','UV用 '+name);
    b.title=name;
    b.onclick=()=>chooseUV(value);return b;
  }
  select('#uv-swatches').append(...palette.map(uvSwatch));
  let pickerAnchor=openPicker;
  openPicker.addEventListener('click',()=>{pickerAnchor=openPicker;});
  select('#uv-color').onclick=e=>{pickerAnchor=e.currentTarget;colorPicker.showPopover();};
  function renderRecentColors() {
    recentPalette.replaceChildren(...recentColors.map(value => swatch(value.toUpperCase(), value)));
    const custom=recentColors.filter(hex=>!palette.some(([,v])=>v===hex));
    const row=select('#uv-recent');
    row.replaceChildren(...custom.map(hex=>uvSwatch([hex.toUpperCase(),hex])));
    row.hidden=!custom.length;
    row.scrollLeft=0;
    recentPalette.hidden = !recentColors.length;
    select('#recent-colors-empty').hidden = !!recentColors.length;
    showColor();
  }
  function rememberColor(value) {
    if (!value || recentColors[0] === value) return;
    recentColors = [value, ...recentColors.filter(color => color !== value)].slice(0, 12);
    try { localStorage.setItem(recentKey, JSON.stringify(recentColors)); } catch {}
    renderRecentColors();
  }
  const spectrum=select('#spectrum'),hue=select('#picker-hue'),hexField=select('#picker-hex');
  let saturation=0,brightness=1;
  function previewHex(hex,typing=false){
    const [r,g,b]=hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)/255);
    brightness=Math.max(r,g,b);
    const delta=brightness-Math.min(r,g,b);
    saturation=brightness?delta/brightness:0;
    if(delta){
      const h=brightness===r?(g-b)/delta:brightness===g?2+(b-r)/delta:4+(r-g)/delta;
      hue.value=String(Math.round((h*60+360)%360));
    }
    paintSpectrum(hex,typing);
  }
  function paintSpectrum(hex,typing=false){
    const h=+hue.value;
    if(!hex){
      const channel=n=>{
        const k=(n+h/60)%6;
        const v=brightness*(1-saturation*Math.max(0,Math.min(k,4-k,1)));
        return Math.round(255*v).toString(16).padStart(2,'0');
      };
      hex='#'+[5,3,1].map(channel).join('');
    }
    spectrum.style.setProperty('--hue','hsl('+h+' 100% 50%)');
    spectrum.firstElementChild.style.left=saturation*100+'%';
    spectrum.firstElementChild.style.top=(1-brightness)*100+'%';
    select('#picker-sample').style.backgroundColor=hex;
    select('#picker-error').hidden=true;
    if(!typing)hexField.value=hex.toUpperCase();
  }
  const clampUnit=n=>Math.min(1,Math.max(0,n));
  function pickAt(event){
    const rect=spectrum.getBoundingClientRect();
    saturation=clampUnit((event.clientX-rect.left)/rect.width);
    brightness=clampUnit(1-(event.clientY-rect.top)/rect.height);
    paintSpectrum();
  }
  spectrum.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    spectrum.setPointerCapture(e.pointerId);
    pickAt(e);
  };
  spectrum.onpointermove=e=>{if(spectrum.hasPointerCapture(e.pointerId))pickAt(e);};
  spectrum.onkeydown=e=>{
    if(!e.key.startsWith('Arrow'))return;
    e.preventDefault();
    const step=e.shiftKey ? .1 : .01;
    saturation=clampUnit(saturation+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0));
    brightness=clampUnit(brightness+(e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0));
    paintSpectrum();
  };
  hue.oninput=()=>paintSpectrum();
  hexField.oninput=()=>{
    const hex=parseHex(hexField.value);
    if(hex)previewHex(hex,true);
  };
  function commitPicker(){
    const hex=parseHex(hexField.value);
    if(!hex){select('#picker-error').hidden=false;hexField.focus();positionColorPicker();return;}
    colorPicker.hidePopover();
    color.value=hex;
    showColor();
    if(mode!=='select'&&mode!=='bucket')setMode('paint');
    if(pickerAnchor===openPicker||redrawUV.chooseColor())applyChosenColor();
  }
  select('#picker-apply').onclick=commitPicker;
  hexField.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();commitPicker();}};
  colorPicker.addEventListener('beforetoggle',e=>{
    if(e.newState==='open')previewHex(color.value);
  });
  function positionColorPicker() {
    if (!colorPicker.matches(':popover-open')) return;
    const anchor = pickerAnchor.getBoundingClientRect();
    const {offsetWidth: width, offsetHeight: height} = colorPicker;
    const below = anchor.bottom + height + 16 <= innerHeight;
    colorPicker.style.left = Math.max(8, Math.min(anchor.left, innerWidth - width - 8)) + 'px';
    colorPicker.style.top = Math.max(8, below ? anchor.bottom + 8 : anchor.top - height - 8) + 'px';
  }
  colorPicker.addEventListener('toggle', positionColorPicker);
  window.addEventListener('resize', positionColorPicker);
  window.addEventListener('scroll', positionColorPicker, {passive: true});
  inspector.addEventListener('scroll',positionColorPicker,{passive:true});
  select('#picker-eyedropper').addEventListener('click', () => {
    colorPicker.hidePopover();
    setMode('pick');
  });
  function activateTool(value) {
    setMode(value);
    if (mode === 'bucket' && selected.size) announce('選択中の面をクリックして着色します。');
  }
  for (const button of all('button[data-mode]')) button.addEventListener('click', () => activateTool(button.dataset.mode));
  extend.addEventListener('click', () => extend.setAttribute('aria-pressed', String(extend.getAttribute('aria-pressed') !== 'true')));
  select('#clear-selection').addEventListener('click', () => changeSelection(null, null, false));
  select('#select-all').addEventListener('click', () => {selectFaces();navigate('edit-tools');});
  select('#invert-selection').addEventListener('click', () => selectFaces('invert'));
  select('#unpainted').addEventListener('click', () => selectFaces('unpainted'));
  select('#erase-selection').addEventListener('click', () => {
    if (!busy && !stroke && selected.size) fillSelection(true);
  });
  paintSelected.addEventListener('click', () => {
    if (!busy && !stroke) fillSelection();
  });
  let customDiameter = false;
  diameter.addEventListener('input', () => {
    customDiameter = true;
    select('#diameter-value').textContent = diameter.value === '1' ? '1 面' : diameter.value + ' px';
    brushOutline.hidden = true;
  });
  diameter.ondblclick=()=>{
    diameter.value='1';diameter.dispatchEvent(new Event('input'));
  };
  select('#fit').addEventListener('click', fit);
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  async function load(files) {
    if (busy || stroke || drag || !files.length) return;
    if (dirty &&
        !confirm('作業ファイルに保存していない編集があります。現在のモデルを閉じて次のモデルを開きますか？')) return;
    busy = true;
    updateButtons();
    announce('モデルを読み込んでいます…');
    let candidate;
    try {
      let saved;
      if(files.length===1 && /\.spoolpaint$/i.test(files[0].name)) ({files,saved}=await unpack(files[0]));
      const model = await readModel(files);
      candidate = model.root;
      const detail=saved?.detail??Number(select('#detail').value);
      const fix=saved?.fix??Number(select('#repair').value);
      const painted = prepareFaces(candidate,detail,fix);
      const nextStack=new PaintStack(painted.entries,saved);
      const timeline=restoreHistory(nextStack,saved);
      nextStack.detail=detail;nextStack.fix=fix;
      saved?.shape?.forEach((v,i)=>{if(v)reshape(nextStack.parts[i],v);});
      saved?.uv?.forEach((values,i)=>{if(values)putUV(nextStack.parts[i],values);});
      if(saved) for(const entry of painted.entries.values()) groupFaces(entry);
      const bounds = new THREE.Box3().setFromObject(candidate);
      const size = bounds.getSize(new THREE.Vector3());
      const length = Math.max(size.x, size.y, size.z);
      if (!Number.isFinite(length) || length <= 0) throw Error('モデルの寸法を読み取れませんでした。');
      const center = bounds.getCenter(new THREE.Vector3());
      live.end();clearTimeout(timer); revision++; draftPending=false; dirty=false;syncSaveStatus(); sources=model.sources;
      storedSelection=savedPaint=savedView=null;
      for(const id of ['work-title','work-notes','work-tags']) select('#'+id).value='';
      select('#diagnosis').textContent=select('#slots').textContent='';
      select('#slot-order').replaceChildren();
      select('#repair').value='0';
      if(fix){
        const {duplicates,degenerate,flipped,holes}=painted.fixes;
        select('#diagnosis').textContent='除去した重複面 '+duplicates+' ／ 面積ゼロ '+degenerate+' ／ 方向補正 '+flipped+' ／ 穴埋め '+holes;
      }
      planning.reset();
      draftStatus.textContent=auto.checked?(restore.disabled?'端末内に最新の作業を自動保存':'復元できる下書きがあります'):'自動保存オフ';
      region.value='one'; select('#detail').value='0';
      select('#combine').value='replace';
      select('#through').checked=false;
      for(const id of ['recall','recall-selection','revert']) select('#'+id).disabled=true;
      select('#blank').checked=select('#lock').checked=false;
      for(const copy of wireCopies.values()) copy.dispose();
      wireCopies.clear();
      wrapper.clear();
      facePicker.reset(painted.entries.values());
      motion.dispose();
      disposeModel(root);
      root = candidate;
      candidate = null;
      fileName = model.name;
      entries = painted.entries; stack=nextStack;
      paintMeshes = [...entries.keys()];
      parts.replaceChildren();
      stack.parts.forEach(({mesh,count},index)=>parts.add(new Option((mesh.name||mesh.parent?.name||'パーツ '+(index+1))+'　'+count+' 面',String(index))));
      parts.selectedIndex=0;
      select('#unit').value=/\.gl(b|tf)$/i.test(fileName)?'1000':'1';
      undo.length = redo.length = 0;
      undo.push(...timeline.undo);redo.push(...timeline.redo);
      modified.clear();
      extend.setAttribute('aria-pressed', 'false');
      selected.clear();
      highlightSelection = true; selectionDirty = true;
      const scale = 2 / length;
      wrapper.scale.setScalar(scale);
      wrapper.position.copy(center.multiplyScalar(-scale));
      wrapper.add(root);
      motion.attach(root);tools3d.reset();
      select('#empty').hidden = true;
      select('.quick').hidden=false;
      inspector.scrollTop=0;markSection();
      select('#view-actions').hidden = false;
      select('#model-name').textContent = fileName;
      select('#face-count').textContent = painted.total.toLocaleString('ja-JP') + ' 面';
      select('#face-count').hidden = false;
      setMode('paint');
      if (!customDiameter) {
        diameter.value = painted.total >= 10000 ? '28' : '1';
        select('#diameter-value').textContent = diameter.value === '1' ? '1 面' : diameter.value + ' px';
      }
      fit();resumeSession(saved?.session);
      let approximate=false;
      root.traverse(node=>{if(node.userData.approximateColors) approximate=true;});
      announce(approximate?'未対応の3MF配色があり、一部を代替色で表示しています。':undo.length+redo.length?'読み込み完了。履歴を復元しました（元に戻す '+undo.length+' 件・やり直す '+redo.length+' 件）。':'読み込み完了。面をクリック、またはなぞって着色できます。',approximate);
    } catch (error) {
      disposeModel(candidate);
      announce('読み込めませんでした。' + (error.message || 'ファイルの形式を確認してください。'), true);
    } finally {
      busy = false;
      updateButtons();
    }
  }
  const picker = select('#files');
  for (const button of all('[data-open]')) button.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    const files = [...picker.files];
    picker.value = '';
    load(files);
  });
  window.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
    stage.classList.toggle('dragging', stage.contains(event.target) && !busy);
  });
  window.addEventListener('dragleave', event => {
    if (!event.relatedTarget || !stage.contains(event.relatedTarget)) stage.classList.remove('dragging');
  });
  window.addEventListener('drop', event => {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    stage.classList.remove('dragging');
    load([...event.dataTransfer.files]);
  });

  function faceAt(x, y) {
    const bounds = canvas.getBoundingClientRect();
    cursor.set((x - bounds.left) / bounds.width * 2 - 1, -(y - bounds.top) / bounds.height * 2 + 1);
    if (Math.abs(cursor.x) > 1 || Math.abs(cursor.y) > 1) return null;
    scene.updateMatrixWorld(true);
    ray.setFromCamera(cursor, camera);
    const plane=tools3d.plane();
    const hit=tools3d.view(()=>ray.intersectObjects(paintMeshes,false).find(h=>!plane||plane.distanceToPoint(h.point)>=0));
    if (!hit?.face) return null;
    return {entry: entries.get(hit.object), face: Math.floor(hit.face.a / 3), hit};
  }
  function paintValue() {
    return {hex: color.value, finish: finishId()};
  }
  const blankOnly=select('#blank'), selectionOnly=select('#lock');
  function applyColor(changes, entry, face, value, force=false) {
    if(!force && value && blankOnly.checked && entry.paint.has(face)) return;
    if(!force && stroke && selectionOnly.checked && !selected.get(entry)?.has(face)) return;
    if(stroke&&!tools3d.visible(entry,face))return;
    if(denyPaint()) return;
    const before = stack.read(entry,face);
    if (before?.hex === value?.hex && before?.finish === value?.finish) return;
    const edit={entry,face,before,after:value,layer:stack.current};
    if(stroke&&stroke.changes===changes&&select('#fade-brush').checked){
      stroke.edits??=new Map();
      const key=stack.indices.get(entry)*500000+face;
      const prior=stroke.edits.get(key);
      if(prior)prior.after=value;
      else {stroke.edits.set(key,edit);changes.push(edit);}
    }else changes.push(edit);
    stack.write(entry,face,value);
    modified.add(entry);
    requestRender();
  }
  function record(changes) {
    if (!changes.length) return;
    if(Array.isArray(changes))tools3d.clearEdges();
    if(Array.isArray(changes)){highlightSelection=false;selectionOverlay.visible=false;}
    live.send(changes);
    if(!graphicsLost){
      try{
        const thumb=document.createElement('canvas');
        tools3d.snapshot(thumb,72,48);
        changes.thumb=thumb.toDataURL('image/jpeg',.65);
      }catch{/* A missing thumbnail must not prevent undo. */}
    }
    changes.time=new Date().toLocaleTimeString('ja-JP');
    undo.push(changes);
    let weight=changes.weight||changes.length;
    for(let i=undo.length-2;i>=0;i--){
      weight+=undo[i].weight||undo[i].length;
      if(weight>2500000 || undo.length-i>100){undo.splice(0,i+1);break;}
    }
    changed();
    redo.length = 0;
    if(!changes.label) rememberColor(changes[0].after?.hex);
    updateButtons();
  }
  let copiedFinish;
  select('#copy-finish').onclick=()=>{
    const [entry,faces]=selected.entries().next().value??[];
    const paint=entry?.paint.get(faces.values().next().value);
    if(entry&&!paint)return announce('塗った面を選ぶか、選択を解除して現在の質感をコピーしてください。');
    copiedFinish=paint?plainFinish(paint.finish):finishId();
    select('#paste-finish').disabled=false;
    select('#finish-note').textContent='コピーしました。貼り付け先の面を選んでください。';
  };
  select('#paste-finish').onclick=()=>{
    setFinish(copiedFinish);
    if(selected.size)applyFinish(false);
    else announce('筆に質感を設定しました。');
  };
  function applyFinish(whole){
    if(!root||busy||stroke||drag||(!whole&&!selected.size))return;
    const changes=[],id=finishId();
    let protectedFaces=0;
    for(const [k,entry] of stack.parts.entries()){
      const faces=whole?null:selected.get(entry);
      if(!whole&&!faces)continue;
      for(let face=0;face<entry.count;face++){
        if(faces&&!faces.has(face))continue;
        let layer=stack.current;
        for(let n=stack.layers.length-1;n>=0;n--){
          const candidate=stack.layers[n];
          if(candidate.visible&&candidate.maps[k][face]){layer=candidate;break;}
        }
        if(!layer.visible||layer.locked){protectedFaces++;continue;}
        const before=entry.paint.get(face);
        const original=!before||usesSource(before.finish);
        const after={hex:before?.hex??sampleFace(entry,face),finish:original?sourceFinish(id):id};
        if(before?.finish===after.finish)continue;
        changes.push({entry,face,before,after,layer});
        stack.write(entry,face,after,layer);modified.add(entry);
      }
    }
    changes.operation=whole?'全体の質感':'選択面の質感';
    if(changes.length)record(changes);
    if(selectionDirty)rebuildSelection();
    selectionOverlay.visible=false;
    select('#flat').checked=false;select('#surface').value='normal';
    requestRender();
    announce(changes.length.toLocaleString()+' 面の質感を変更しました。'+(protectedFaces?protectedFaces+' 面は非表示・ロックのため対象外です。':''));
  }
  select('#finish-only').onclick=()=>applyFinish(false);
  select('#finish-all').onclick=()=>applyFinish(true);
  function fillSelection(erase = false) {
    if(denyPaint()) return lockedMessage();
    const changes = [];
    const value = erase ? undefined : paintValue();
    for (const [entry, faces] of selected) {
      for (const face of faces) applyColor(changes, entry, face, value);
    }
    record(changes);
    if (selectionDirty) rebuildSelection();
    highlightSelection = false; selectionOverlay.visible = false;
    requestRender();
    if (erase) announce(changes.length ? changes.length.toLocaleString('ja-JP') + ' 面を読み込み時の状態に戻しました。' : '選択した面に塗りはありません。');
    else if (changes.length) announce(changes.length.toLocaleString('ja-JP') + ' 面を塗りました。');
    else announce('変更なし。現在の色・質感と未着色限定の設定を確認してください。');
    return changes.length > 0;
  }
  function paintFaceAt(active, x, y) {
    const hit = faceAt(x, y);
    if (hit) applyColor(active.changes, hit.entry, hit.face, active.value);
  }
  function paintWithRays(active, x0, y0, x1, y1) {
    const {radius} = active;
    const distance = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.min(8, Math.ceil(distance / Math.max(3, radius / 2))));
    for (let step = 1; step <= steps; step++) {
      const x = THREE.MathUtils.lerp(x0, x1, step / steps);
      const y = THREE.MathUtils.lerp(y0, y1, step / steps);
      paintFaceAt(active, x, y);
      if (radius <= .5) continue;
      for (let sample = 0; sample < 8; sample++) {
        const angle = sample * Math.PI / 4;
        const reach = radius * (sample % 2 ? .5 : .85);
        paintFaceAt(active, x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
      }
    }
  }
  function drawStroke() {
    const active = stroke;
    const [x, y] = active.next;
    const [previousX, previousY] = active.last;
    active.next = null;
    active.last = [x, y];
    if(active.value&&select('#fade-brush').checked){
      active.distance=(active.distance||0)+Math.hypot(x-previousX,y-previousY);
      const t=Math.min(1,active.distance/Math.max(1,+select('#fade-length').value));
      active.value={...active.value,hex:'#'+new THREE.Color(color.value).lerp(new THREE.Color(select('#fade-color').value),t).getHexString()};
    }
    segment(active,previousX,previousY,x,y);
    if(select('#mirror').checked){
      const bounds=canvas.getBoundingClientRect();
      const sum=bounds.left+bounds.right;
      segment(active,sum-previousX,previousY,sum-x,y);
    }
  }
  function segment(active,previousX,previousY,x,y){
    if (x === previousX && y === previousY && active.radius <= .5) {
      paintFaceAt(active, x, y);
      return;
    }
    if (!active.useRays) {
      try {
        const found = facePicker.readStroke(previousX, previousY, x, y, active.radius, (entry, face) => {
          applyColor(active.changes, entry, face, active.value);
        });
        if (found) return;
      } catch {
        // Some rendering contexts cannot read back the offscreen buffer.
        // Keep the rest of this stroke usable with CPU face picking.
        active.useRays = true;
      }
    }
    paintWithRays(active, previousX, previousY, x, y);
  }
  canvas.addEventListener('pointerdown', event => {
    if(event.isPrimary&&event.button===0&&(mode!=='rotate'||canvas.hasAttribute('data-find')))motion.pause();
    if(canvas.hasAttribute('data-find')&&root&&!graphicsLost&&!busy&&event.isPrimary&&event.button===0){
      event.preventDefault();event.stopImmediatePropagation();
      const point=faceAt(event.clientX,event.clientY);
      if(!point)return announce('モデルの面を押してください。');
      findOnModel(false);
      parts.selectedIndex=stack.parts.indexOf(point.entry);
      parts.dispatchEvent(new Event('change'));
      redrawUV.focusFace(point.entry,point.face);
      return;
    }
    if(graphicsLost || (event.pointerType==='touch' && penOnly.checked)) return;
    if(root&&!busy&&!stroke&&!drag&&event.isPrimary&&event.button===0&&event.altKey){
      event.preventDefault();event.stopImmediatePropagation();
      const point=faceAt(event.clientX,event.clientY);
      if(point)pickColor(point.entry,point.face,point.hit);
      else announce('色を拾う面を押してください。');
      return;
    }
    if (!root || busy || stroke || mode === 'rotate' || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    if(mode==='stamp'){
      if(denyPaint()) return lockedMessage();
      const changes=[];
      try {
        stamps.stamp(event.clientX,event.clientY,color.value,facePicker,(entry,i,hex)=>{
          if(!selectionOnly.checked || selected.get(entry)?.has(i)) applyColor(changes,entry,i,{hex,finish:finishId()});
        });
        if(changes.length) announce(changes.length+' 面にスタンプを配置しました。');
      } catch {announce('スタンプの描画に失敗しました。',true);}
      finally {record(changes);}
      return;
    }
    if((isBrush() || mode==='bucket') && denyPaint()) return lockedMessage();
    if(mode==='select' && ['rect','lasso'].includes(region.value)){
      drag={id:event.pointerId,x:event.clientX,y:event.clientY,add:event.shiftKey||extend.getAttribute('aria-pressed')==='true'};
      if(region.value==='lasso') drag.path=[[drag.x,drag.y]];
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    if (!isBrush()) {
      const point = faceAt(event.clientX, event.clientY);
      if (mode === 'select') {
        const add=event.shiftKey || extend.getAttribute('aria-pressed')==='true';
        const type=select('#region').value;
        if(!point || type==='one') changeSelection(point?.entry,point?.face,add);
        else {
          const {entry,face}=point;
          const prior=new Map(selected);
          const faces=type==='plane'?new Set(coplanarFaces(entry,face,+angle.value)):null;
          const hex=entry.paint.get(face)?.hex;
          choose((e,i)=>(add && prior.get(e)?.has(i)) || (type==='same'?e.paint.get(i)?.hex===hex:e===entry && (!faces || faces.has(i))));
        }
      }
      if (mode === 'pick' && point) {
        const coat=point.entry.paint.get(point.face);
        if(coat){
          const [type,...values]=finishInfo(coat.finish);
          if(type===5)mixTypes.forEach((key,i)=>levels[key]=values[i]);
          else levels[type]=values[0];
          finish.value=String(type);showFinish();
        }
        setMode('paint');
        pickColor(point.entry,point.face,point.hit);
      }
      if (mode === 'bucket') {
        if (selected.size) {
          if(point && selected.get(point.entry)?.has(point.face)) fillSelection();
          else announce('選択範囲の外です。選択を解除するには面数表示を押してください。');
        }
        else if (point) {
          const changes = [];
          const value = paintValue();
          for (const face of coplanarFaces(point.entry, point.face,+angle.value)) applyColor(changes, point.entry, face, value);
          record(changes);
          if (changes.length) announce(changes.length.toLocaleString('ja-JP') + ' 面を塗りました。');
          else announce('変更なし。現在の色と未着色限定の設定を確認してください。');
        }
      }
      return;
    }
    if(select('#lock').checked && !selected.size) return announce('範囲限定がオンです。先に面を選択してください。');
    canvas.setPointerCapture(event.pointerId);
    stroke = {
      id: event.pointerId, value: mode === 'paint' ? paintValue() : undefined, changes: [],
      radius: brushSize(event) / 2, last: [event.clientX, event.clientY], next: [event.clientX, event.clientY],
    };
    facePicker.invalidate();
    drawStroke();
  }, true);
  canvas.addEventListener('pointermove', event => {
    if(mode==='stamp' && event.pointerType!=='touch' && !event.buttons){
      stamps.show(event.clientX,event.clientY,color.value);return;
    }
    stamps.hide();
    if(drag && drag.id===event.pointerId){
      const box=canvas.getBoundingClientRect();
      if(drag.path){
        drag.path.push([event.clientX,event.clientY]);
        traceMask(drag.path);
        return;
      }
      marquee.hidden=false;
      Object.assign(marquee.style,{left:Math.min(event.clientX,drag.x)-box.left+'px',top:Math.min(event.clientY,drag.y)-box.top+'px',width:Math.abs(event.clientX-drag.x)+'px',height:Math.abs(event.clientY-drag.y)+'px'});
      return;
    }
    const size = brushSize(event);
    brushOutline.hidden = !isBrush() || !root || size === 1 || event.pointerType === 'touch';
    if (!brushOutline.hidden) {
      const bounds = canvas.getBoundingClientRect();
      Object.assign(brushOutline.style, {
        left: (event.clientX - bounds.left) + 'px', top: (event.clientY - bounds.top) + 'px',
        width: size + 'px', height: size + 'px',
      });
    }
    if (stroke?.id !== event.pointerId) return;
    if(event.pointerType==='pen') stroke.radius=size/2;
    stroke.next = [event.clientX, event.clientY];
    requestRender();
  });
  canvas.addEventListener('pointerleave', () => { stamps.hide(); brushOutline.hidden = true; });
  function endStroke(event) {
    if (stroke?.id !== event.pointerId) return;
    try {
      if (stroke.next) drawStroke();
      record(stroke.changes);
      if (stroke.changes.length) announce(stroke.changes.length.toLocaleString('ja-JP') + (stroke.value ? ' 面を塗りました。' : ' 面を元に戻しました。'));
      else announce('変更はありません。モデル上で別の色や筆のサイズを試してください。');
    } finally {
      stroke = null;
    }
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(event, endStroke);
  function history(from, to, redoing) {
    if (busy || stroke || !from.length) return;
    seekHistory(undo.length+(redoing?1:-1));
  }
  function seekHistory(position){
    const delta=position-undo.length;
    if(!delta||position<0||position>undo.length+redo.length)return;
    const redoing=delta>0;
    let changes;
    while(undo.length!==position)changes=applyStep(redoing?redo:undo,redoing?undo:redo,redoing);
    highlightSelection=false;selectionOverlay.visible=false;
    changed();
    announce(Math.abs(delta)>1?'履歴を '+position+' / '+(undo.length+redo.length)+' に移動しました。':
      (changes.label||changes.length.toLocaleString()+' 面の変更')+'を'+(redoing?'やり直しました。':'取り消しました。'));
    requestRender();
    updateButtons();
  }
  function applyStep(from,to,redoing){
    const changes = from.pop();
    if(changes.autoUV)putUV(changes.autoUV.entry,redoing?changes.autoUV.values:undefined);
    if(changes.shape)editShape(changes.entry,redoing?changes.after:changes.before);
    else if(changes.uv){putUV(changes.entry,redoing?changes.after:changes.before);}
    else if(changes.label){
      stack.restore(redoing?changes.after:changes.before);refreshStack();
    } else for (const {entry,face,before,after,layer} of changes) {
      stack.write(entry,face,redoing?after:before,layer);
      modified.add(entry);
    }
    live.send(changes);
    to.push(changes);
    return changes;
  }
  select('#undo').addEventListener('click', () => history(undo, redo, false));
  select('#redo').addEventListener('click', () => history(redo, undo, true));
  for(const button of all('#versions,.open-log'))button.onclick=()=>{
    refreshHistory();select('#change-log').showModal();centerHistory();
  };
  select('#log-undo').onclick=()=>history(undo,redo,false);
  select('#log-redo').onclick=()=>history(redo,undo,true);
  let previousMode;
  function endRotate(){
    if(previousMode){setMode(previousMode);previousMode=null;}
  }
  window.addEventListener('blur',endRotate);
  window.addEventListener('keyup',event=>{if(event.code==='Space')endRotate();});
  const toolKeys = {h:'rotate', b:'paint', v:'select', g:'bucket', i:'pick', e:'erase'};
  window.addEventListener('keydown', event => {
    if(document.querySelector('dialog[open]'))return;
    if(event.key==='?'&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.isComposing&&
       !event.target.closest('input,textarea,select,[contenteditable]')&&!document.querySelector('dialog[open],:popover-open')){
      event.preventDefault();select('#guide-open').click();return;
    }
    if(event.key==='Escape'&&canvas.hasAttribute('data-find')){findOnModel(false);return;}
    if (!root || busy || stroke || event.defaultPrevented || event.isComposing || event.altKey ||
        event.target.closest?.('input:not([type=range]):not([type=checkbox]), textarea, [contenteditable]') ||
        colorPicker.matches(':popover-open')) return;
    if(event.code==='Space' && !event.repeat && !event.target.closest('button,summary,select,input')){
      event.preventDefault(); previousMode=mode;setMode('rotate');return;
    }
    const key = event.key.toLowerCase();
    let action;
    if(event.target.tagName==='SELECT' && !event.ctrlKey && !event.metaKey && key.length===1) return;
    if (event.ctrlKey || event.metaKey) {
      if (key === 's' && !event.shiftKey) action = () => select('#save-project').click();
      if (key === 'a' && !event.shiftKey) action = () => select('#select-all').click();
      if (key === 'z') action = event.shiftKey ? () => history(redo, undo, true) : () => history(undo, redo, false);
      if (key === 'y' && !event.shiftKey) action = () => history(redo, undo, true);
    } else if (!event.shiftKey) {
      if (key === 'escape' && selected.size) action = () => changeSelection(null, null, false);
      if (key === 'f') action = fit;
      if(key==='x'&&previousColor&&!document.querySelector('dialog[open]')&&!event.target.closest('input,select')&&!previousMode)
        action=()=>swapColor(!!select('[data-jump="uv-panel"]').hasAttribute('data-current')&&select('#uv-panel').open);
      if (key === '[' || key === ']') action=()=>{
        diameter.value=String(+diameter.value+(key==='['?-5:5));
        diameter.dispatchEvent(new Event('input'));
      };
      if (Object.hasOwn(toolKeys, key)) action = () => activateTool(toolKeys[key]);
    }
    if (!action) return;
    event.preventDefault();
    if (!event.repeat) action();
  });

  for (const button of all('[data-format]')) button.addEventListener('click', async () => {
    if (!root || busy || stroke) return;
    const format = button.dataset.format;
    const binary = format === 'glb';
    busy = true;
    updateButtons();
    announce('書き出しています…');
    try {
      flushFaces();
      // Export the original model hierarchy without the viewport's center and scale.
      const data = await motion.exportOriginal(()=>new GLTFExporter().parseAsync(root, {binary, animations: root.animations}));
      const blob = new Blob([binary ? data : JSON.stringify(data)], {type: binary ? 'model/gltf-binary' : 'model/gltf+json'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName.replace(/\.[^.]+$/, '') + '-painted.' + format;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      announce(link.download + ' を書き出しました。');
    } catch (error) {
      announce('書き出せませんでした。' + (error.message || '時間をおいて再試行してください。'), true);
    } finally {
      busy = false;
      updateButtons();
    }
  });
  setMode('rotate');
  renderRecentColors();
  fit();
  updateButtons();
}

try {
  start(new THREE.WebGLRenderer({antialias: true, alpha: true}));
} catch {
  for (const button of all('button')) button.disabled = true;
  announce('3D表示を開始できませんでした。WebGLが使えるブラウザーで開いてください。', true);
}
