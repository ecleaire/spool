import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {readModel, disposeModel, prepareFaces, setFace, groupFaces} from './models.js';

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
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, .02, 100);
  const wrapper = new THREE.Group();
  const key = new THREE.DirectionalLight(0xfff7eb, 2.15);
  key.position.set(3, 5, 4);
  const fill = new THREE.DirectionalLight(0xe4ecff, 1.0);
  fill.position.set(-4, 2, -3);
  scene.add(wrapper, key, fill, new THREE.HemisphereLight(0xfffcf1, 0xd6e2d7, 1.7));
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = .15;
  controls.maxDistance = 24;
  controls.addEventListener('change', requestRender);
  new ResizeObserver(() => {
    if (!viewport.clientWidth || !viewport.clientHeight) return;
    camera.aspect = viewport.clientWidth / viewport.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(viewport.clientWidth, viewport.clientHeight, false);
    requestRender();
  }).observe(viewport);

  let root, fileName, entries, mode, pendingFrame, stroke;
  let busy = false;
  const undo = [], redo = [], modified = new Set();
  const cursor = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const color = select('#color');
  function requestRender() {
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = null;
      flushFaces();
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
    for (const button of all('[data-open], [data-mode]')) button.disabled = busy;
    select('#undo').disabled = busy || !undo.length;
    select('#redo').disabled = busy || !redo.length;
  }
  function setMode(value) {
    mode = value;
    canvas.dataset.mode = value;
    controls.mouseButtons.LEFT = value === 'rotate' ? THREE.MOUSE.ROTATE : null;
    controls.mouseButtons.RIGHT = value === 'rotate' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = value === 'rotate' ? THREE.TOUCH.ROTATE : null;
    for (const button of all('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === value));
    select('#mode-hint').textContent = value === 'rotate'
      ? 'ドラッグで回転。ホイールやピンチで拡大・縮小。'
      : value === 'paint'
        ? '面をクリック、またはなぞって塗ります。'
        : '面をクリック、またはなぞると元の色に戻ります。';
  }
  function showColor() {
    select('#hex').textContent = color.value.toUpperCase();
    for (const button of all('#palettes button')) button.setAttribute('aria-pressed', String(button.dataset.color === color.value));
  }
  const palette = [
    ['緑','#1c795d'],['赤','#cd3b40'],['オレンジ','#e57b38'],['黄色','#efc33d'],
    ['ライム','#9abd51'],['水色','#60b5d3'],['青','#285ac9'],['紫','#8054bd'],
    ['ピンク','#de6ea1'],['白','#ffffff'],['グレー','#85939a'],['黒','#202629'],
  ];
  for (const [name, value] of palette) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.color = value;
    button.title = name;
    button.setAttribute('aria-label', name);
    button.style.setProperty('--swatch', value);
    button.addEventListener('click', () => {
      color.value = value;
      showColor();
      setMode('paint');
    });
    select('#palettes').append(button);
  }
  color.addEventListener('input', () => { showColor(); setMode('paint'); });
  for (const button of all('[data-mode]')) button.addEventListener('click', () => setMode(button.dataset.mode));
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
      disposeModel(root);
      root = candidate;
      candidate = null;
      fileName = model.name;
      entries = painted.entries;
      undo.length = redo.length = 0;
      modified.clear();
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

  function applyColor(x, y) {
    const bounds = canvas.getBoundingClientRect();
    cursor.set((x - bounds.left) / bounds.width * 2 - 1, -(y - bounds.top) / bounds.height * 2 + 1);
    if (Math.abs(cursor.x) > 1 || Math.abs(cursor.y) > 1) return;
    scene.updateMatrixWorld(true);
    ray.setFromCamera(cursor, camera);
    const hit = ray.intersectObjects([...entries.keys()], false)[0];
    if (!hit?.face) return;
    const entry = entries.get(hit.object);
    const face = Math.floor(hit.face.a / 3);
    const before = entry.paint.get(face);
    if (before === stroke.value) return;
    stroke.changes.push({entry, face, before, after: stroke.value});
    setFace(entry, face, stroke.value);
    modified.add(entry);
    requestRender();
  }
  canvas.addEventListener('pointerdown', event => {
    if (!root || busy || stroke || mode === 'rotate' || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    stroke = {id: event.pointerId, value: mode === 'paint' ? color.value : undefined, changes: []};
    applyColor(event.clientX, event.clientY);
  }, true);
  canvas.addEventListener('pointermove', event => {
    if (stroke?.id === event.pointerId) applyColor(event.clientX, event.clientY);
  });
  function endStroke(event) {
    if (stroke?.id !== event.pointerId) return;
    if (stroke.changes.length) {
      undo.push(stroke.changes);
      redo.length = 0;
    }
    stroke = null;
    updateButtons();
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
  window.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.target.matches?.('input,textarea,[contenteditable]')) return;
    if (event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) history(redo, undo, true);
      else history(undo, redo, false);
    }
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
  showColor();
  fit();
  updateButtons();
}

try {
  start(new THREE.WebGLRenderer({antialias: true, alpha: true}));
} catch {
  for (const button of all('button')) button.disabled = true;
  announce('3D表示を開始できませんでした。WebGLが使えるブラウザーで開いてください。', true);
}
