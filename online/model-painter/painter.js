import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {readModel, disposeModel, prepareFaces, setFace, groupFaces, sampleFace, coplanarFaces} from './models.js';
import {createFacePicker} from './face-picker.js';

const select = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const status = select('#status');
function announce(message, error = false) {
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
    renderer.setSize(viewport.clientWidth, viewport.clientHeight, false);
    requestRender();
  }).observe(viewport);

  let root, fileName, entries, mode, pendingFrame, stroke;
  let paintMeshes = [];
  let selectionDirty = false;
  let busy = false;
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
  let recentColors = [];
  try {
    const stored = JSON.parse(localStorage.getItem(recentKey));
    if (Array.isArray(stored)) recentColors = [...new Set(stored.filter(validColor))].slice(0, 12);
  } catch {
    // The palette remains usable with storage blocked.
  }
  const diameter = select('#diameter');
  const finish = select('#finish');
  const extend = select('#extend-selection');
  const selectionCount = select('#selection-count');
  const paintSelected = select('#paint-selected');
  const isBrush = () => mode === 'paint' || mode === 'erase';
  function requestRender() {
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = null;
      if (stroke?.next) drawStroke();
      flushFaces();
      if (selectionDirty) rebuildSelection();
      renderer.render(scene, camera);
    });
  }
  function flushFaces() {
    for (const entry of modified) groupFaces(entry);
    modified.clear();
  }
  function fit() {
    controls.target.set(0, 0, 0);
    const distance = Math.min(controls.maxDistance, Math.max(5.4, 5.4 / camera.aspect));
    camera.position.copy(new THREE.Vector3(1.25, 1, 1.55).normalize().multiplyScalar(distance));
    controls.update();
    requestRender();
  }
  function updateButtons() {
    for (const button of all('[data-format]')) button.disabled = busy || !root;
    for (const button of all('[data-open], button[data-mode]')) button.disabled = busy;
    select('#undo').disabled = busy || !undo.length;
    select('#redo').disabled = busy || !redo.length;
    for (const id of ['select-all','invert-selection','unpainted']) select('#' + id).disabled = busy || !root;
    select('#erase-selection').disabled = busy || !selected.size;
    const count = [...selected.values()].reduce((sum, faces) => sum + faces.size, 0);
    select('#clear-selection').disabled = !count;
    paintSelected.hidden = !count;
    paintSelected.disabled = busy || !count;
    paintSelected.textContent = '選択した ' + count.toLocaleString('ja-JP') + ' 面を塗る';
    selectionCount.hidden = !count;
    selectionCount.textContent = count.toLocaleString('ja-JP') + ' 面を選択中';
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
    selectionOverlay.visible = points.length > 0 && (mode === 'select' || mode === 'bucket');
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
    selectionDirty = true;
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
    selectionDirty = true;
    setMode('select');
    updateButtons();
    announce(selected.size ? selectionCount.textContent + '。色を選ぶと塗れます。' :
      kind === 'unpainted' ? 'すべての面が着色済みです。' : '選択を解除しました。');
  }
  const hints = {
    rotate: 'ドラッグで回転。ホイールやピンチで拡大・縮小。',
    paint: 'クリック、またはなぞって着色。右ドラッグで回転。',
    erase: '面をなぞって元の色と質感に戻します。',
    select: '面を選んで色を選ぶと塗れます。Shift＋クリックで面を追加。',
    bucket: '選択した面を一括で着色します。未選択なら、クリックした面とつながる平面を塗ります。',
    pick: '面をクリックして、その面の色を取得します。',
  };
  function setMode(value) {
    mode = value;
    canvas.dataset.mode = value;
    controls.mouseButtons.LEFT = value === 'rotate' ? THREE.MOUSE.ROTATE : null;
    controls.mouseButtons.RIGHT = value === 'rotate' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = value === 'rotate' ? THREE.TOUCH.ROTATE : null;
    for (const button of all('button[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === value));
    select('#mode-hint').textContent = hints[value];
    select('#selection-tools').hidden = value !== 'select' && value !== 'bucket';
    extend.hidden = value !== 'select';
    for (const id of ['select-all','invert-selection','unpainted','erase-selection']) select('#' + id).hidden = value !== 'select';
    selectionOverlay.visible = selected.size > 0 && (value === 'select' || value === 'bucket');
    brushOutline.hidden = true;
    requestRender();
  }
  function showColor() {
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
  color.addEventListener('change', applyChosenColor);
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
  function renderRecentColors() {
    recentPalette.replaceChildren(...recentColors.map(value => swatch(value.toUpperCase(), value)));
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
  function positionColorPicker() {
    if (!colorPicker.matches(':popover-open')) return;
    const anchor = openPicker.getBoundingClientRect();
    const {offsetWidth: width, offsetHeight: height} = colorPicker;
    const below = anchor.bottom + height + 16 <= innerHeight;
    colorPicker.style.left = Math.max(8, Math.min(anchor.left, innerWidth - width - 8)) + 'px';
    colorPicker.style.top = Math.max(8, below ? anchor.bottom + 8 : anchor.top - height - 8) + 'px';
  }
  colorPicker.addEventListener('toggle', positionColorPicker);
  window.addEventListener('resize', positionColorPicker);
  window.addEventListener('scroll', positionColorPicker, {passive: true});
  select('#picker-eyedropper').addEventListener('click', () => {
    colorPicker.hidePopover();
    setMode('pick');
  });
  color.addEventListener('input', () => {
    showColor();
    if (mode !== 'select' && mode !== 'bucket') setMode('paint');
  });
  function activateTool(value) {
    setMode(value);
    if (mode === 'bucket' && selected.size) fillSelection();
  }
  for (const button of all('button[data-mode]')) button.addEventListener('click', () => activateTool(button.dataset.mode));
  extend.addEventListener('click', () => extend.setAttribute('aria-pressed', String(extend.getAttribute('aria-pressed') !== 'true')));
  select('#clear-selection').addEventListener('click', () => changeSelection(null, null, false));
  select('#select-all').addEventListener('click', () => selectFaces());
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
  select('#fit').addEventListener('click', fit);
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  async function load(files) {
    if (busy || !files.length) return;
    if (entries && [...entries.values()].some(entry => entry.paint.size) &&
        !confirm('着色中のモデルを閉じて、新しいモデルを読み込みますか？')) return;
    busy = true;
    updateButtons();
    announce('モデルを読み込んでいます…');
    let candidate;
    try {
      const model = await readModel(files);
      candidate = model.root;
      const painted = prepareFaces(candidate);
      const bounds = new THREE.Box3().setFromObject(candidate);
      const size = bounds.getSize(new THREE.Vector3());
      const length = Math.max(size.x, size.y, size.z);
      if (!Number.isFinite(length) || length <= 0) throw Error('モデルの寸法を読み取れませんでした。');
      const center = bounds.getCenter(new THREE.Vector3());
      wrapper.clear();
      facePicker.reset(painted.entries.values());
      disposeModel(root);
      root = candidate;
      candidate = null;
      fileName = model.name;
      entries = painted.entries;
      paintMeshes = [...entries.keys()];
      undo.length = redo.length = 0;
      modified.clear();
      extend.setAttribute('aria-pressed', 'false');
      selected.clear();
      selectionDirty = true;
      const scale = 2 / length;
      wrapper.scale.setScalar(scale);
      wrapper.position.copy(center.multiplyScalar(-scale));
      wrapper.add(root);
      select('#empty').hidden = true;
      select('#view-actions').hidden = false;
      select('#model-name').textContent = fileName;
      select('#face-count').textContent = painted.total.toLocaleString('ja-JP') + ' 面';
      select('#face-count').hidden = false;
      setMode('paint');
      if (!customDiameter) {
        diameter.value = painted.total >= 10000 ? '28' : '1';
        select('#diameter-value').textContent = diameter.value === '1' ? '1 面' : diameter.value + ' px';
      }
      fit();
      announce('読み込み完了。面をクリック、またはなぞって着色できます。');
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
    const hit = ray.intersectObjects(paintMeshes, false)[0];
    if (!hit?.face) return null;
    return {entry: entries.get(hit.object), face: Math.floor(hit.face.a / 3), hit};
  }
  function paintValue() {
    return {hex: color.value, finish: Number(finish.value)};
  }
  function applyColor(changes, entry, face, value) {
    const before = entry.paint.get(face);
    if (before?.hex === value?.hex && before?.finish === value?.finish) return;
    changes.push({entry, face, before, after: value});
    setFace(entry, face, value);
    modified.add(entry);
    requestRender();
  }
  function record(changes) {
    if (!changes.length) return;
    undo.push(changes);
    redo.length = 0;
    rememberColor(changes[0].after?.hex);
    updateButtons();
  }
  function fillSelection(erase = false) {
    const changes = [];
    const value = erase ? undefined : paintValue();
    for (const [entry, faces] of selected) {
      for (const face of faces) applyColor(changes, entry, face, value);
    }
    record(changes);
    if (selectionDirty) rebuildSelection();
    selectionOverlay.visible = false;
    requestRender();
    if (erase) announce(changes.length ? changes.length.toLocaleString('ja-JP') + ' 面を読み込み時の状態に戻しました。' : '選択した面に塗りはありません。');
    else if (changes.length) announce(changes.length.toLocaleString('ja-JP') + ' 面を塗りました。');
    else announce('選択した面には、この色と質感が適用済みです。');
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
    if (!root || busy || stroke || mode === 'rotate' || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    if (!isBrush()) {
      const point = faceAt(event.clientX, event.clientY);
      if (mode === 'select') changeSelection(point?.entry, point?.face, event.shiftKey || extend.getAttribute('aria-pressed') === 'true');
      if (mode === 'pick' && point) {
        color.value = sampleFace(point.entry, point.face, point.hit);
        showColor();
        setMode('paint');
        announce(color.value.toUpperCase() + ' を取得しました。');
      }
      if (mode === 'bucket') {
        if (selected.size) fillSelection();
        else if (point) {
          const changes = [];
          const value = paintValue();
          for (const face of coplanarFaces(point.entry, point.face)) applyColor(changes, point.entry, face, value);
          record(changes);
          if (changes.length) announce(changes.length.toLocaleString('ja-JP') + ' 面を塗りました。');
        }
      }
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    stroke = {
      id: event.pointerId, value: mode === 'paint' ? paintValue() : undefined, changes: [],
      radius: Number(diameter.value) / 2, last: [event.clientX, event.clientY], next: [event.clientX, event.clientY],
    };
    facePicker.invalidate();
    drawStroke();
  }, true);
  canvas.addEventListener('pointermove', event => {
    const size = Number(diameter.value);
    brushOutline.hidden = !isBrush() || !root || size === 1 || event.pointerType === 'touch';
    if (!brushOutline.hidden) {
      const bounds = canvas.getBoundingClientRect();
      Object.assign(brushOutline.style, {
        left: (event.clientX - bounds.left) + 'px', top: (event.clientY - bounds.top) + 'px',
        width: size + 'px', height: size + 'px',
      });
    }
    if (stroke?.id !== event.pointerId) return;
    stroke.next = [event.clientX, event.clientY];
    requestRender();
  });
  canvas.addEventListener('pointerleave', () => { brushOutline.hidden = true; });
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
    const changes = from.pop();
    for (const {entry, face, before, after} of changes) {
      setFace(entry, face, redoing ? after : before);
      modified.add(entry);
    }
    to.push(changes);
    requestRender();
    updateButtons();
  }
  select('#undo').addEventListener('click', () => history(undo, redo, false));
  select('#redo').addEventListener('click', () => history(redo, undo, true));
  const toolKeys = {h:'rotate', b:'paint', v:'select', g:'bucket', i:'pick', e:'erase'};
  window.addEventListener('keydown', event => {
    if (!root || busy || stroke || event.defaultPrevented || event.isComposing || event.altKey ||
        event.target.closest?.('input:not([type=range]), textarea, select, [contenteditable]') ||
        colorPicker.matches(':popover-open')) return;
    const key = event.key.toLowerCase();
    let action;
    if (event.ctrlKey || event.metaKey) {
      if (key === 'a' && !event.shiftKey) action = selectFaces;
      if (key === 'z') action = event.shiftKey ? () => history(redo, undo, true) : () => history(undo, redo, false);
      if (key === 'y' && !event.shiftKey) action = () => history(redo, undo, true);
    } else if (!event.shiftKey) {
      if (key === 'escape' && selected.size) action = () => changeSelection(null, null, false);
      if (key === 'f') action = fit;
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
      const data = await new GLTFExporter().parseAsync(root, {binary, animations: root.animations});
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
