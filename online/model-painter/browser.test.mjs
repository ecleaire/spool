import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';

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
  await page.getByRole('button', {name:'赤', exact:true}).click();
  const c = await page.locator('canvas').boundingBox();
  await page.mouse.click(c.x + c.width*.5, c.y + c.height*.5);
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
  await page.getByRole('button', {name:'元に戻す'}).click();
  assert.equal(paintId(await gltf()), -1);
  await page.getByRole('button', {name:'やり直す'}).click();
  assert.ok(paintId(await gltf()) >= 0);
  const binary = await download('GLB');
  assert.equal(binary.toString('ascii', 0, 4), 'glTF');
  assert.ok(paintId(JSON.parse(binary.toString('utf8', 20, 20 + binary.readUInt32LE(12)))) >= 0);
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
  await input.setInputFiles({name:'shape.stl', mimeType:'model/stl', buffer:Buffer.from(
    'solid test\nfacet normal 0 0 1\nouter loop\nvertex -1 -1 0\nvertex 1 -1 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid test\n'
  )});
  await opened('shape.stl');
  assert.equal(await page.locator('#face-count').innerText(), '1 面');
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal((await page.locator('canvas').boundingBox()).width > 300, true);
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  assert.doesNotMatch(await (await page.request.get(site + '/spool/index.html')).text(), /model-painter/);
  console.log('PASS model painter: STL, OBJ/MTL, GLB, glTF/BIN, face colors, undo/redo, both exports, mobile and no external requests.');
} finally {
  await browser?.close();
  server.close();
}
