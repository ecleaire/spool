import * as THREE from 'three';

// An offscreen pass stores one ID per visible pixel. Plotting a stroke against
// that pass keeps small triangles inside the brush and occluded triangles out.
export function createFacePicker(renderer, scene, camera, canvas) {
  const target = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: true});
  const materials = [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide].map(side => new THREE.MeshBasicMaterial({
    side, vertexColors: true, fog: false, toneMapped: false,
  }));
  let records = [];
  let ready = false;
  let pixels = new Uint8Array();

  function reset(entries) {
    for (const record of records) {
      // Keep the GPU buffer attached until the old geometry is disposed.
      if (record.encoded) record.entry.mesh.geometry.setAttribute('pickerDispose', record.encoded);
    }
    let start = 1;
    records = [...entries].map(entry => {
      const record = {entry, start, end: start + entry.count, encoded: null};
      start = record.end;
      return record;
    });
    ready = false;
  }

  function encodedColors(record) {
    if (record.encoded) return record.encoded;
    const values = new Uint8Array(record.entry.count * 9);
    for (let id = record.start; id < record.end; id++) {
      const offset = (id - record.start) * 9;
      for (let vertex = 0; vertex < 9; vertex += 3) {
        values[offset + vertex] = id & 255;
        values[offset + vertex + 1] = (id >> 8) & 255;
        values[offset + vertex + 2] = (id >> 16) & 255;
      }
    }
    record.encoded = new THREE.BufferAttribute(values, 3, true);
    return record.encoded;
  }

  function renderIDs(width, height) {
    target.setSize(width, height);
    const oldTarget = renderer.getRenderTarget();
    const hidden = [];
    const known = new Set(records.map(({entry}) => entry.mesh));
    const restore = [];
    scene.traverse(node => {
      if (node.visible && (node.isMesh || node.isLine || node.isPoints || node.isSprite) && !known.has(node)) {
        hidden.push(node);
        node.visible = false;
      }
    });
    try {
      for (const record of records) {
        const {mesh} = record.entry;
        restore.push([mesh, mesh.material, mesh.geometry.getAttribute('color')]);
        mesh.geometry.setAttribute('color', encodedColors(record));
        mesh.material = mesh.material.map(material => materials[material.side] || materials[THREE.FrontSide]);
      }
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      ready = true;
    } finally {
      renderer.setRenderTarget(oldTarget);
      for (const [mesh, material, color] of restore) {
        mesh.geometry.setAttribute('color', color);
        mesh.material = material;
      }
      for (const node of hidden) node.visible = true;
    }
  }

  function resolve(id) {
    let first = 0;
    let last = records.length - 1;
    while (first <= last) {
      const middle = (first + last) >> 1;
      const record = records[middle];
      if (id < record.start) last = middle - 1;
      else if (id >= record.end) first = middle + 1;
      else return record;
    }
    return null;
  }

  function readStroke(x0, y0, x1, y1, radius, visit, rectangle=false, sample) {
    const rect = canvas.getBoundingClientRect();
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return false;
    x0 -= rect.left;
    x1 -= rect.left;
    y0 = height - (y0 - rect.top);
    y1 = height - (y1 - rect.top);
    const left = Math.max(0, Math.floor(Math.min(x0, x1) - radius));
    const bottom = Math.max(0, Math.floor(Math.min(y0, y1) - radius));
    const areaWidth = Math.min(width, Math.ceil(Math.max(x0, x1) + radius)) - left;
    const areaHeight = Math.min(height, Math.ceil(Math.max(y0, y1) + radius)) - bottom;
    if (areaWidth <= 0 || areaHeight <= 0) return false;
    if (!ready || target.width !== width || target.height !== height) renderIDs(width, height);
    const size = areaWidth * areaHeight * 4;
    if (pixels.length < size) pixels = new Uint8Array(size);
    renderer.readRenderTargetPixels(target, left, bottom, areaWidth, areaHeight, pixels);
    const dx = x1 - x0, dy = y1 - y0;
    const lengthSquared = dx * dx + dy * dy;
    const radiusSquared = radius * radius;
    const ids = new Set(), colors=new Map();
    for (let row = 0, offset = 0; row < areaHeight; row++) {
      const y = bottom + row + .5 - y0;
      for (let col = 0; col < areaWidth; col++, offset += 4) {
        const id = pixels[offset] | pixels[offset + 1] << 8 | pixels[offset + 2] << 16;
        if (!id || ids.has(id)) continue;
        if(sample){
          const color=sample(rect.left+left+col+.5,rect.top+height-bottom-row-.5);
          if(!color) continue;
          colors.set(id,color);
        }
        const x = left + col + .5 - x0;
        const projection = lengthSquared ? THREE.MathUtils.clamp((x * dx + y * dy) / lengthSquared, 0, 1) : 0;
        if (rectangle || (x - projection * dx) ** 2 + (y - projection * dy) ** 2 <= radiusSquared) ids.add(id);
      }
    }
    let found = false;
    for (const id of ids) {
      const record = resolve(id);
      if (!record) continue;
      visit(record.entry, id - record.start,colors.get(id));
      found = true;
    }
    return found;
  }
  return {reset, readStroke, invalidate: () => { ready = false; }};
}
