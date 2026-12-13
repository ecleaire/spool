import {unzipSync,strFromU8} from 'three/addons/libs/fflate.module.js';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {IcosahedronGeometry} from 'three';
import path from 'node:path';

const output = new URL('../../out/', import.meta.url);
const server = createServer(async (request, response) => {
  const {pathname} = new URL(request.url, 'http://localhost');
  const relative = pathname === '/spool/model-painter/' ? 'model-painter/index.html' : pathname.slice('/spool/'.length);
  const mime = {html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml'};
  try {
    assert.match(relative, /^(model-painter\/(index\.html|painter\.js|painter\.css)|favicon\.svg|index\.html)$/);
    const bytes = await readFile(new URL(relative, output));
    response.writeHead(200, {'Content-Type': mime[relative.split('.').at(-1)]}).end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.SPOOL_CHROMIUM_PATH || '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({viewport: {width: 1200, height: 900}});
  const errors = [];
  const remote = [];
  const site = 'http://127.0.0.1:' + server.address().port;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (!request.url().startsWith(site) && !/^(data|blob):/.test(request.url())) remote.push(request.url());
  });
  await page.goto(site + '/spool/model-painter/');
  assert.equal(await page.title(), 'モデル着色 | SPOOL');
  assert.equal(await page.locator('meta[name=robots]').getAttribute('content'), 'noindex, nofollow');
  const input = page.locator('#files');
  const download = async format => {
    const response = page.waitForEvent('download');
    await page.getByRole('button', {name: format, exact: true}).click();
    const result = await response;
    return readFile(await result.path());
  };
  const opened = name => page.waitForFunction(name => document.querySelector('#model-name').textContent === name, name);
  await input.setInputFiles([
    {name:'sample.obj', mimeType:'text/plain', buffer:Buffer.from('mtllib 色.mtl\nv -1 -1 0\nv 1 -1 0\nv 0 1 0\nv 1 1 0\nusemtl copper\nf 1 2 3\nf 2 4 3\n')},
    {name:'色.mtl', mimeType:'text/plain', buffer:Buffer.from('newmtl copper\nKd 0.3 0.6 0.2\n')},
  ]);
  await opened('sample.obj');
  assert.equal(await page.locator('#face-count').innerText(), '2 面');
  assert.equal(await page.locator('#recent-colors-empty').isVisible(), true);
  await page.getByRole('button', {name:'赤', exact:true}).click();
  assert.equal(await page.locator('#recent-colors button').count(), 0);
  const c = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.click(c.x + c.width*.5, c.y + c.height*.5);
  assert.equal(await page.locator('#recent-colors button').first().getAttribute('aria-label'), '#CD3B40');
  const paintId = json => json.materials.findIndex(material => material.name === 'SPOOL face paint');
  const gltf = async () => JSON.parse(await download('glTF'));
  const painted = await gltf();
  const id = paintId(painted);
  assert.ok(id >= 0, 'one triangle has the painted material');
  const primitive = painted.meshes.flatMap(m => m.primitives).find(p => p.material === id);
  assert.equal(painted.accessors[primitive.indices].count, 3);
  assert.ok(painted.materials.some(material => material.name === 'copper'), 'the other triangle retains its original material');
  const colors = painted.accessors[primitive.attributes.COLOR_0];
  assert.ok(colors.min[1] < .1 && colors.max[1] === 1, 'red vertices coexist with original vertices');
  await page.locator('#undo').click();
  assert.equal(paintId(await gltf()), -1);
  await page.locator('#redo').click();
  assert.ok(paintId(await gltf()) >= 0);
  await page.keyboard.press('v');
  await page.locator('#unpainted').click();
  assert.equal(await page.locator('#selection-count').innerText(), '1 面を選択中');
  await page.locator('#invert-selection').click();
  await page.locator('#erase-selection').click();
  assert.equal(paintId(await gltf()), -1);
  await page.locator('#undo').click();
  assert.ok(paintId(await gltf()) >= 0);
  await page.locator('#select-all').click();
  await page.locator('#invert-selection').click();
  assert.equal(await page.locator('#selection-count').isVisible(), false);
  await page.keyboard.press('b');
  const binary = await download('GLB');
  assert.equal(binary.toString('ascii', 0, 4), 'glTF');
  assert.ok(paintId(JSON.parse(binary.toString('utf8', 20, 20 + binary.readUInt32LE(12)))) >= 0);
  await page.locator('#open-color-picker').click();
  await page.locator('#color-picker:popover-open').waitFor();
  await page.locator('#picker-eyedropper').click();
  assert.equal(await page.locator('#color-picker:popover-open').count(), 0);
  await page.locator('#viewport canvas').scrollIntoViewIfNeeded();
  await page.mouse.click(c.x + c.width*.5, c.y + c.height*.5);
  assert.equal(await page.locator('#color').inputValue(), '#cd3b40');
  await page.keyboard.press('Control+a');
  assert.equal(await page.locator('button[data-mode=select]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#selection-count').innerText(), '2 面を選択中');
  await page.locator('#open-color-picker').click();
  await page.locator('#color').fill('#cd3b40');
  await page.keyboard.press('Escape');
  assert.match(await page.locator('#status').innerText(), /1 面を塗りました/);
  const applySelected = page.getByRole('button', {name: '選択した 2 面を塗る'});
  await applySelected.click();
  assert.equal(await page.locator('#selection-count').innerText(), '2 面を選択中');
  const allPainted = await gltf();
  const allPaintedPrimitive = allPainted.meshes[0].primitives.find(p => p.material === paintId(allPainted));
  assert.equal(allPainted.accessors[allPaintedPrimitive.indices].count, 6);
  await page.locator('#undo').click();
  assert.ok((await gltf()).materials.some(material => material.name === 'copper'));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#selection-count').isVisible(), false);
  assert.equal(await page.locator('#paint-selected').isVisible(), false);
  await page.locator('#diameter').focus();
  await page.keyboard.press('Meta+a');
  assert.equal(await page.locator('#selection-count').innerText(), '2 面を選択中');
  await page.keyboard.press('Escape');
  await page.keyboard.press('i');
  assert.equal(await page.locator('button[data-mode=pick]').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('b');
  assert.equal(await page.locator('button[data-mode=paint]').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('v');
  await page.getByRole('button', {name:'面選択', exact:true}).click();
  await page.locator('#viewport canvas').scrollIntoViewIfNeeded();
  const selectionCanvas = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.click(selectionCanvas.x + selectionCanvas.width*.5, selectionCanvas.y + selectionCanvas.height*.5);
  assert.equal(await page.locator('#selection-count').innerText(), '1 面を選択中');
  await page.keyboard.down('Shift');
  await page.mouse.click(selectionCanvas.x + selectionCanvas.width*.64, selectionCanvas.y + selectionCanvas.height*.47);
  await page.keyboard.up('Shift');
  assert.equal(await page.locator('#selection-count').innerText(), '2 面を選択中');
  await page.getByRole('button', {name:'青', exact:true}).click();
  assert.match(await page.locator('#status').innerText(), /2 面を塗りました/);
  await page.locator('#finish').selectOption('2');
  await page.keyboard.press('g');
  assert.ok(!(await gltf()).materials.some(m => m.name === 'SPOOL glossy paint'), 'switching tools does not paint');
  await page.locator('#paint-selected').click();
  const glossy = await gltf();
  await page.locator('#clear-selection').click({timeout:3000});
  assert.equal(await page.locator('#selection-count').isVisible(), false);
  assert.equal(await page.locator('button[data-mode=bucket]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await page.locator('#recent-colors button').evaluateAll(buttons => buttons.map(button => button.title)), ['#285AC9', '#CD3B40']);
  const gloss = glossy.materials.findIndex(m => m.name === 'SPOOL glossy paint');
  const glossIndices = glossy.meshes[0].primitives.find(p => p.material === gloss).indices;
  assert.equal(glossy.accessors[glossIndices].count, 6);
  assert.equal(glossy.materials[gloss].pbrMetallicRoughness.roughnessFactor, .22);
  await page.keyboard.press('Control+z');
  assert.ok(paintId(await gltf()) >= 0);
  await page.keyboard.press('Control+Shift+Z');
  assert.ok((await gltf()).materials.some(m => m.name === 'SPOOL glossy paint'));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  assert.ok((await gltf()).materials.some(m => m.name === 'SPOOL glossy paint'));
  await page.getByRole('button', {name:'消しゴム', exact:true}).click();
  await page.locator('#diameter').fill('360');
  assert.equal(await page.locator('#diameter-value').innerText(), '360 px');
  await page.locator('#viewport canvas').scrollIntoViewIfNeeded();
  const eraserCanvas = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.click(eraserCanvas.x + eraserCanvas.width*.55, eraserCanvas.y + eraserCanvas.height*.47);
  const erased = await gltf();
  assert.ok(erased.materials.some(m => m.name === 'copper'), 'wide eraser restores base material');
  assert.ok(!erased.materials.some(m => m.name === 'SPOOL glossy paint'), 'wide footprint reaches both visible faces');
  page.on('dialog', dialog => dialog.accept());
  await input.setInputFiles({name:'roundtrip.glb', mimeType:'model/gltf-binary', buffer:binary});
  await opened('roundtrip.glb');
  assert.equal(await page.locator('#face-count').innerText(), '2 面');
  const [buffer] = painted.buffers;
  const payload = Buffer.from(buffer.uri.split(',')[1], 'base64');
  buffer.uri = '形状.bin';
  await input.setInputFiles([
    {name:'roundtrip.gltf', mimeType:'model/gltf+json', buffer:Buffer.from(JSON.stringify(painted))},
    {name:'形状.bin', mimeType:'application/octet-stream', buffer:payload},
  ]);
  await opened('roundtrip.gltf');
  await input.setInputFiles({name:'bucket.obj', mimeType:'text/plain', buffer:Buffer.from(
    'v -1 -1 0\nv 1 -1 0\nv 0 1 0\nv 1 1 0\nv -1 1 .5\nf 1 2 3\nf 2 4 3\nf 1 3 5\n'
  )});
  await opened('bucket.obj');
  await page.locator('#finish').selectOption('0');
  await page.getByRole('button', {name:'バケツ', exact:true}).click();
  await page.locator('#viewport canvas').scrollIntoViewIfNeeded();
  const bucketCanvas = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.click(bucketCanvas.x + bucketCanvas.width * .52, bucketCanvas.y + bucketCanvas.height * .56);
  const bucket = await gltf();
  const bucketPrimitive = bucket.meshes[0].primitives.find(p => p.material === paintId(bucket));
  assert.equal(bucket.accessors[bucketPrimitive.indices].count, 6, 'bucket skips the folded face');
  await input.setInputFiles({name:'covered.obj', mimeType:'text/plain', buffer:Buffer.from(
    'v -1 -1 .3\nv 1 -1 .3\nv 1 1 .3\nv -1 1 .3\nv -.7 -.55 -.3\nv -.35 -.55 -.3\nv -.55 -.25 -.3\nf 1 2 3\nf 1 3 4\nf 5 6 7\n'
  )});
  await opened('covered.obj');
  await page.locator('#viewport canvas').scrollIntoViewIfNeeded();
  const brushCanvas = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.move(brushCanvas.x + brushCanvas.width * .44, brushCanvas.y + brushCanvas.height * .5);
  await page.mouse.down();
  await page.mouse.move(brushCanvas.x + brushCanvas.width * .56, brushCanvas.y + brushCanvas.height * .5, {steps: 4});
  await page.mouse.up();
  const brush = await gltf();
  const brushPrimitive = brush.meshes[0].primitives.find(p => p.material === paintId(brush));
  assert.equal(brush.accessors[brushPrimitive.indices].count, 6, 'the brush paints visible faces and leaves the covered triangle unchanged');
  for (const [failure, name, expected] of [['empty', '黄色', '#EFC33D'], ['throw', '紫', '#8054BD']]) {
    await page.getByRole('button', {name, exact:true}).click();
    await page.locator('#viewport canvas').scrollIntoViewIfNeeded();
    const area = await page.locator('#viewport canvas').boundingBox();
    await page.evaluate(mode => {
      const prototype = WebGL2RenderingContext.prototype;
      const original = prototype.readPixels;
      window.restorePainterRead = () => { prototype.readPixels = original; };
      window.painterTestReads = 0;
      prototype.readPixels = function(...args) {
        window.painterTestReads++;
        if (mode === 'throw') throw new Error('Test readback failure');
        args.at(-1).fill(0);
      };
    }, failure);
    try {
      await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
      assert.ok(await page.evaluate(() => window.painterTestReads > 0));
      assert.equal(await page.locator('#recent-colors button').first().getAttribute('aria-label'), expected);
      assert.equal(await page.locator('#undo').isEnabled(), true);
    } finally {
      await page.evaluate(() => window.restorePainterRead());
    }
  }
  await input.setInputFiles({name:'shape.stl', mimeType:'model/stl', buffer:Buffer.from(
    'solid test\nfacet normal 0 0 1\nouter loop\nvertex -1 -1 0\nvertex 1 -1 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid test\n'
  )});
  await opened('shape.stl');
  assert.equal(await page.locator('#face-count').innerText(), '1 面');
  await page.setViewportSize({width:390,height:844});
  assert.match(await page.locator('header .version').innerText(), /^v\d+\.\d+\.\d+$/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal((await page.locator('#viewport canvas').boundingBox()).width > 300, true);
  if (process.env.SPOOL_PAINTER_SCREENSHOTS) {
    const positions = new IcosahedronGeometry(1, 1).getAttribute('position');
    const obj = ['mtllib sample.mtl'];
    for (let i = 0; i < positions.count; i++) obj.push('v ' + [...positions.array.slice(i * 3, i * 3 + 3)].join(' '));
    for (let i = 0; i < positions.count / 3; i++) {
      obj.push('usemtl ' + (i % 7 === 0 ? 'gold' : i % 4 === 0 ? 'jade' : 'stone'));
      obj.push('f ' + [i * 3 + 1, i * 3 + 2, i * 3 + 3].join(' '));
    }
    await page.setViewportSize({width:1440,height:980});
    await input.setInputFiles([
      {name:'サンプル・オーナメント.obj', mimeType:'text/plain', buffer:Buffer.from(obj.join('\n'))},
      {name:'sample.mtl', mimeType:'text/plain', buffer:Buffer.from('newmtl gold\nKd 0.9 0.48 0.1\nnewmtl jade\nKd 0.06 0.51 0.35\nnewmtl stone\nKd 0.25 0.35 0.41\n')},
    ]);
    await opened('サンプル・オーナメント.obj');
    await page.getByRole('button', {name:'青', exact:true}).click();
    const demo = await page.locator('#viewport canvas').boundingBox();
    await page.mouse.click(demo.x + demo.width / 2 - 60, demo.y + demo.height / 2 - 25);
    await page.mouse.click(demo.x + demo.width / 2 + 45, demo.y + demo.height / 2 + 15);
    await page.locator('#undo').click();
    await page.locator('#diameter').fill('30');
    await page.locator('#finish').selectOption('2');
    await page.getByRole('button', {name:'面選択', exact:true}).click();
    const box = await page.locator('#viewport canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down('Shift');
    await page.mouse.click(box.x + box.width / 2 + 25, box.y + box.height / 2 + 30);
    await page.keyboard.up('Shift');
    await page.screenshot({path:path.join(process.env.SPOOL_PAINTER_SCREENSHOTS, 'SPOOL-model-painter-PC.png'), fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(() => document.querySelector('#viewport canvas').clientWidth < 390);
    await page.screenshot({path:path.join(process.env.SPOOL_PAINTER_SCREENSHOTS, 'SPOOL-model-painter-mobile.png'), fullPage:true});
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  assert.doesNotMatch(await (await page.request.get(site + '/spool/index.html')).text(), /model-painter/);
  await page.reload();
  await page.locator('#recent-colors button').first().waitFor();
  const recentRed = page.locator('#recent-colors').getByRole('button', {name:'#CD3B40'});
  await recentRed.click();
  assert.equal(await page.locator('#color').inputValue(), '#cd3b40');
  assert.equal(await recentRed.getAttribute('aria-pressed'), 'true');
  const dense = new IcosahedronGeometry(1, 29).getAttribute('position');
  const lines = [];
  for (let i = 0; i < dense.count; i++) lines.push('v ' + [dense.getX(i), dense.getY(i), dense.getZ(i)].join(' '));
  for (let i = 1; i <= dense.count; i += 3) lines.push('f ' + [i, i+1, i+2].join(' '));
  await input.setInputFiles({name:'dense.obj', mimeType:'text/plain', buffer:Buffer.from(lines.join('\n'))});
  await opened('dense.obj');
  assert.equal(await page.locator('#diameter').inputValue(), '28');
  await page.locator('#viewport canvas').click();
  await page.locator('#status').filter({hasText:'面を塗りました'}).waitFor();
  assert.ok(parseInt((await page.locator('#status').innerText()).replaceAll(',', '')) > 1);
  assert.deepEqual(errors, []);
  const centerRGB = async () => {
    const canvas = page.locator('#viewport canvas');
    await canvas.scrollIntoViewIfNeeded();
    const png = await canvas.screenshot();
    return page.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img, -Math.floor(img.width/2), -Math.floor(img.height/2));
      return [...ctx.getImageData(0,0,1,1).data].slice(0,3);
    }, png.toString('base64'));
  };
  const expectRed = async label => {
    const [r,g,b] = await centerRGB();
    console.log(label, r,g,b);
    assert.ok(r > 90 && r > g*1.5 && r > b*1.5, label);
  };
  await expectRed('dense OBJ');
  await input.setInputFiles({name:'zero.stl', mimeType:'model/stl', buffer:Buffer.from(
    'solid test\nfacet normal 0 0 0\nouter loop\nvertex -1 -1 0\nvertex 1 -1 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid test\n'
  )});
  await opened('zero.stl');
  await page.keyboard.press('Control+a');
  for (const finish of ['0','1','2']) {
    await page.locator('#finish').selectOption(finish);
    await page.getByRole('button', {name:'赤', exact:true}).click();
    await expectRed('STL finish ' + finish);
    const saved = await download('GLB');
    await input.setInputFiles({name:'check'+finish+'.glb', mimeType:'model/gltf-binary', buffer:saved});
    await opened('check'+finish+'.glb');
    await expectRed('GLB finish ' + finish);
    await page.keyboard.press('Control+a');
  }
  await page.locator('#selection-count').click();
  await page.locator('#colors summary').click();
  await page.locator('#hex-input').fill('2468df');
  await page.locator('#apply-hex').click();
  assert.equal(await page.locator('#color').inputValue(),'#2468df');
  await page.locator('#star').click();
  assert.equal(await page.locator('#favorites button').count(),1);
  await page.locator('#stock-file').setInputFiles({name:'stock.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:2,items:[
    {name:'red',color:'#ff0000',remaining:100},{name:'match',color:'#2468df',remaining:25},{name:'planned',inventoryStatus:'planned',remaining:100,color:'#2468df'}
  ]}))});
  await page.waitForFunction(()=>document.querySelectorAll('#stock button').length===2);
  assert.match(await page.locator('#stock button').first().textContent(),/match.*ΔE 0.0/);
  await page.locator('#usage summary').click();
  await page.keyboard.press('Control+a');
  await page.locator('#apply-hex').click();
  await page.locator('#usage').getByRole('button',{name:/2468DF/}).click();
  assert.equal(await page.locator('#selection-count').innerText(),'1 面を選択中');
  await page.locator('#views summary').click();
  await page.locator('#flat').check();
  const rgb=await centerRGB();
  assert.ok(rgb.every((n,i)=>Math.abs(n-[36,104,223][i])<4), 'flat preview preserves sRGB '+rgb);
  const png=await download('画像 PNG');
  assert.equal(png.toString('ascii',1,4),'PNG');
  assert.match((await download('配色 CSV')).toString(),/#2468df,1,100/);
  const project=await download('作業を保存');
  await page.waitForFunction(()=>document.querySelector('#draft-status').textContent.includes('保存済み'));
  await input.setInputFiles({name:'edit.spoolpaint',mimeType:'application/octet-stream',buffer:project});
  await page.waitForFunction(()=>document.querySelector('#selection-count').hidden && !document.querySelector('#save-project').disabled);
  await page.locator('#usage').getByRole('button',{name:/2468DF/}).click();
  await page.locator('#erase-selection').click();
  await page.locator('#undo').click();
  assert.match(await page.locator('#status').textContent(),/取り消し/);
  await page.waitForFunction(()=>document.querySelector('#draft-status').textContent.includes('保存済み'));
  await page.reload();
  await page.locator('#restore').click();
  await opened('check2.glb');
  await page.locator('#usage summary').click();
  await page.locator('#used button').first().waitFor();
  assert.match(await page.locator('#used').textContent(),/2468DF/);
  assert.deepEqual(errors,[]);
  await input.setInputFiles({name:'square.obj',mimeType:'text/plain',buffer:Buffer.from(
    'v -1 -1 0\nv 1 -1 0\nv 1 1 0\nv -1 1 0\nf 1 2 3\nf 1 3 4\n'
  )});
  await opened('square.obj');
  assert.equal(await page.locator('#restore').isEnabled(),true);
  await page.locator('details:has(#inspect) > summary').click();
  await page.locator('#inspect').click();
  assert.match(await page.locator('#diagnosis').innerText(),/開いた辺　4/);
  assert.match(await page.locator('#diagnosis').innerText(),/表面積　4/);
  await page.locator('#advanced > summary').click();
  await page.locator('#axis').selectOption({label:'X'});
  await page.locator('#range-select').click();
  assert.equal(await page.locator('#selection-count').innerText(),'1 面を選択中');
  await page.locator('#store-selection').click();
  await page.locator('#grow').click();
  assert.equal(await page.locator('#selection-count').innerText(),'2 面を選択中');
  await page.locator('#shrink').click();
  assert.equal(await page.locator('#selection-count').isVisible(),false);
  await page.locator('#recall-selection').click();
  assert.equal(await page.locator('#selection-count').innerText(),'1 面を選択中');
  await page.locator('#region').selectOption('rect');
  for(const through of [false,true]){
    await page.locator('#through').setChecked(through);
    await page.locator('#viewport canvas').scrollIntoViewIfNeeded();
    const box=await page.locator('#viewport canvas').boundingBox();
    await page.mouse.move(box.x+box.width*.08,box.y+box.height*.13);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.9,box.y+box.height*.85,{steps:4});
    await page.mouse.up();
    assert.equal(await page.locator('#selection-count').innerText(),'2 面を選択中');
  }
  await page.locator('#advanced details summary').click();
  await page.locator('#gradient').click();
  assert.match(await page.locator('#used').textContent(),/2 色/);
  await page.locator('#undo').click();
  assert.match(await page.locator('#used').textContent(),/未着色 2 面/);
  await page.locator('#redo').click();
  assert.match(await page.locator('#used').textContent(),/2 色/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  await page.locator('#layers summary').click();
  const layer=action=>page.locator('[data-layer='+action+']').click();
  await layer('add');
  assert.equal(await page.locator('#layer-list option').count(),2);
  await page.locator('#layer-name').fill('上塗り');
  await layer('rename');
  await page.getByRole('button',{name:'赤',exact:true}).click();
  assert.match(await page.locator('#used').textContent(),/1 色.*CD3B40/);
  await layer('locked');
  await page.getByRole('button',{name:'青',exact:true}).click();
  assert.match(await page.locator('#used').textContent(),/CD3B40/);
  await layer('locked');
  await layer('visible');
  assert.match(await page.locator('#used').textContent(),/2 色/);
  const multi=await download('作業を保存');
  await input.setInputFiles({name:'layers.spoolpaint',mimeType:'application/octet-stream',buffer:multi});
  await page.waitForFunction(()=>document.querySelector('#selection-count').hidden && !document.querySelector('#save-project').disabled);
  assert.match(await page.locator('#layer-list').textContent(),/○ 上塗り/);
  await layer('visible');
  assert.match(await page.locator('#used').textContent(),/CD3B40/);
  await layer('merge');
  assert.equal(await page.locator('#layer-list option').count(),1);
  await page.locator('#undo').click();
  assert.equal(await page.locator('#layer-list option').count(),2);
  await layer('down');
  assert.match(await page.locator('#used').textContent(),/2 色/);
  await layer('up');
  await layer('copy');
  assert.equal(await page.locator('#layer-list option').count(),3);
  await layer('delete');
  assert.equal(await page.locator('#layer-list option').count(),2);
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
  await page.locator('#exchange summary').click();
  const ply=await download('PLY');
  assert.match(ply.toString('ascii',0,250),/element vertex 6/);
  const plyStart=ply.indexOf('end_header\n')+11;
  assert.deepEqual([...ply.slice(plyStart+12,plyStart+15)],[205,59,64]);
  const zipped=unzipSync(await download('OBJ＋MTL'));
  assert.match(strFromU8(zipped['model.obj']),/usemtl paint_0/);
  assert.match(strFromU8(zipped['colors.mtl']),/newmtl paint_0/);
  const xml=strFromU8(unzipSync(await download('3MF'))['3D/3dmodel.model']);
  assert.match(xml,/displaycolor="#CD3B40"/);
  assert.equal(await page.evaluate(source=>new DOMParser().parseFromString(source,'application/xml').getElementsByTagName('triangle').length,xml),2);
  const bambu=await download('Bambu向け');
  assert.match(strFromU8(unzipSync(bambu)['3D/3dmodel.model']),/paint_color="4"/);
  assert.match(await page.locator('#slots').innerText(),/1 #CD3B40/);
  for(const [name,buffer] of [['return.3mf',bambu],['return.ply',ply]]) {
    await input.setInputFiles({name,mimeType:'application/octet-stream',buffer});
    await opened(name);
    assert.equal(await page.locator('#face-count').innerText(),'2 面');
    await expectRed(name);
  }
  const objects=['left.obj','right.obj'].map(name=>({name,mimeType:'text/plain',buffer:Buffer.from('v -1 -1 0\nv 1 -1 0\nv 0 1 0\nf 1 2 3\n')}));
  await input.setInputFiles(objects);
  await opened('models-2');
  await page.locator('details:has(#parts) > summary').click();
  assert.equal(await page.locator('#parts option').count(),2);
  await page.locator('#parts').selectOption('1');
  await page.locator('#choose-part').click();
  assert.equal(await page.locator('#selection-count').innerText(),'1 面を選択中');
  await page.getByRole('button',{name:'青',exact:true}).click();
  assert.match(await page.locator('#used').textContent(),/未着色 1 面/);
  assert.equal((await gltf()).meshes.length,2);
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
  await page.locator('details:has(#detail) > summary').click();
  await page.locator('#detail').selectOption('5');
  await input.setInputFiles({...objects[0],name:'fine.obj'});
  await opened('fine.obj');
  assert.equal(await page.locator('#face-count').innerText(),'1,024 面');
  await page.locator('#stamps summary').click();
  const viewport=page.locator('#viewport canvas');
  for(const kind of ['star','text','image']){
    if(kind==='image') await page.locator('#picture').setInputFiles({name:'stamp.png',mimeType:'image/png',buffer:png});
    if(kind==='image') await page.waitForFunction(()=>document.querySelector('#stamp-kind').value==='image');
    await page.locator('#stamp-kind').selectOption(kind);
    await page.locator('button[data-mode=stamp]').click();
    await viewport.click();
    assert.match(await page.locator('#status').innerText(),/面にスタンプ/);
    const n=Number((await page.locator('#status').innerText()).split(' ')[0]);
    assert.ok(n>0 && n<1024);
    if(kind!=='image') await page.locator('#undo').click();
  }
  const fine=await download('作業を保存');
  const paintedCount=await page.locator('#used').textContent();
  await input.setInputFiles(objects[1]);
  await opened('right.obj');
  await input.setInputFiles({name:'fine.spoolpaint',mimeType:'application/octet-stream',buffer:fine});
  await opened('fine.obj');
  assert.equal(await page.locator('#face-count').innerText(),'1,024 面');
  assert.equal(await page.locator('#used').textContent(),paintedCount);
  assert.deepEqual(errors,[]);
  await page.locator('#limit').fill('1');
  await page.locator('#simplify').click();
  assert.match(await page.locator('#used').textContent(),/^1 色/);
  await page.locator('#back-step').click();
  assert.equal(await page.locator('#used').textContent(),paintedCount);
  await page.locator('#dark').check();
  await page.keyboard.press('Control+a');
  assert.equal(await page.locator('#selection-count').innerText(),'1,024 面を選択中');
  assert.deepEqual(errors,[]);
  await page.locator('#presentation summary').click();
  const six=await download('六面図 PNG');
  assert.equal(six.readUInt32BE(16),2304);
  assert.equal(six.readUInt32BE(20),1536);
  if(process.env.SPOOL_VIDEO_TEST){
    const video=await download('回転 WebM');
    assert.equal(video.readUInt32BE(0),0x1a45dfa3);
    assert.ok(video.length>1000);
  }
  assert.deepEqual(errors,[]);
  await page.locator('#advanced > summary').evaluate(el=>el.parentElement.open=true);
  await page.locator('#region').selectOption('lasso');
  await page.locator('#through').uncheck();
  await page.locator('#combine').selectOption('remove');
  await viewport.scrollIntoViewIfNeeded();
  const v=await viewport.boundingBox();
  const move=(x,y)=>page.mouse.move(v.x+v.width*x,v.y+v.height*y);
  await move(.35,.36);await page.mouse.down();
  await move(.65,.36);await move(.65,.64);await move(.35,.64);await move(.35,.36);
  await page.mouse.up();
  const left=Number((await page.locator('#selection-count').textContent()).replaceAll(',','').split(' ')[0]);
  assert.ok(left>0 && left<1024,'lasso subtracts only the central area');
  await page.locator('#selection-count').click();
  await page.locator('button[data-mode=paint]').click();
  await page.locator('details:has(#mirror) > summary').click();
  await page.locator('#mirror').check();
  await page.locator('#diameter').fill('1');
  await page.getByRole('button',{name:'黄色',exact:true}).click();
  await viewport.scrollIntoViewIfNeeded();
  const brushBox=await viewport.boundingBox();
  await page.mouse.click(brushBox.x+.47*brushBox.width,brushBox.y+.53*brushBox.height);
  assert.match(await page.locator('#status').innerText(),/^2 面/);
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
  await page.locator('#library summary').click();
  await page.locator('#work-title').fill('比較 A');
  await page.locator('#work-tags').fill('春');
  await page.locator('#store-work').click();
  await page.locator('#works article').first().waitFor({timeout:4000});
  await page.locator('#work-title').fill('比較 B');
  await page.locator('#store-work').click();
  await page.locator('#works article').nth(1).waitFor({timeout:4000});
  await page.locator('#search').fill('比較 A');
  assert.equal(await page.locator('#works article').count(),1);
  await page.locator('#search').fill('');
  await page.locator('#works').getByText('比較に追加',{exact:true}).first().click();
  await page.locator('#works').getByText('比較に追加',{exact:true}).first().click();
  await page.locator('#compare').click();
  assert.equal(await page.locator('#comparison img').count(),2);
  await page.locator('#compare-dialog button').click();
  await page.locator('#works').getByText('ゴミ箱へ',{exact:true}).first().click();
  await page.waitForFunction(()=>document.querySelectorAll('#works article').length===1);
  await page.locator('#trash').check();
  await page.locator('#works').getByText('元に戻す',{exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('#works article').length===0);
  await page.reload();
  await page.locator('#library summary').click();
  await page.locator('#works article').nth(1).waitFor({timeout:5000});
  await page.locator('#works').getByText('開く',{exact:true}).first().click();
  await opened('fine.obj');
  assert.equal(await page.locator('#face-count').innerText(),'1,024 面');
  assert.deepEqual(errors,[]);
  console.log('PASS model painter: STL, OBJ/MTL, GLB, glTF/BIN, face colors, undo/redo, both exports, mobile and no external requests.');
} finally {
  await browser?.close();
  server.close();
}
