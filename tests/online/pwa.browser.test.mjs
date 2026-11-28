import assert from 'node:assert/strict';import fs from 'node:fs';import http from 'node:http';import path from 'node:path';import {chromium} from '../../online/node_modules/playwright-core/index.mjs';
const output=path.resolve('online-dist'),project=JSON.parse(fs.readFileSync('online/config.json')).url;let generation=0,networkFailure=false,styleRequests=0;
let catalogRequests=0;
const server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://local'),name=u.pathname.replace(/^\/spool\//,'')||'index.html';if(!u.pathname.startsWith('/spool/')||!fs.readdirSync(output).includes(name)){res.writeHead(404).end();return;}if(networkFailure&&name==='index.html'){req.socket.destroy();return;}if(name==='online.css')styleRequests++;res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.json')?'application/json':name.endsWith('.webmanifest')?'application/manifest+json':name.endsWith('.png')?'image/png':name.endsWith('.svg')?'image/svg+xml':name.endsWith('.ico')?'image/x-icon':name.endsWith('.xml')?'application/xml':'text/html;charset=utf-8');let data=fs.readFileSync(path.join(output,name));
 if(name.startsWith('catalog-images-')){
  catalogRequests++;
  const step=Math.ceil(data.length/8);
  for(let pos=0;pos<data.length;pos+=step){
   if(res.destroyed)return;
   res.write(data.subarray(pos,pos+step));
   await new Promise(resolve=>setTimeout(resolve,175));
  }
  res.end();return;
 }
 if(name==='index.html'&&generation)data=Buffer.from(data.toString().replace(/(name="spool-build" content="[a-f0-9]+)/,'$1-qa'+generation));if(name==='sw.js'&&generation)data=Buffer.from(data.toString().replace(/CACHE=PREFIX\+'([a-f0-9]+)'/,"CACHE=PREFIX+'$1-qa"+generation+"'"));res.end(data)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{const context=await browser.newContext({viewport:{width:390,height:844}});await context.route(project+'/**',route=>route.fulfill({status:200,contentType:'application/json',body:'[]'}));const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/spool/');await page.locator('[data-pwa-install]').waitFor();await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.reload();
 await page.locator('#cloud-login').waitFor();
 const warmedStyleRequests=styleRequests;
 assert.ok(warmedStyleRequests>0);
 await page.reload();
 await page.locator('#cloud-login').waitFor();
 assert.equal(styleRequests,warmedStyleRequests,'Reload should reuse the versioned stylesheet');
 // A slow, progressing transfer must reach the page before the worker finishes caching it.
 await page.evaluate(async()=>{
  const original=window.setTimeout;
  window.setTimeout=(fn,delay,...args)=>original(fn,delay===20000?850:delay,...args);
  try{await window.spoolEnsureCatalog()}finally{window.setTimeout=original}
 });
 assert.ok(await page.evaluate(()=>window.spoolCatalogReady));
 assert.equal(catalogRequests,1,'A progressing catalog download should finish without restarting');

 assert.equal(await page.locator('[data-pwa-update]').count(),0);
 const manifest=await page.evaluate(async()=>await (await fetch(document.querySelector('[rel=manifest]').href)).json());assert.equal(manifest.display,'standalone');assert.equal(new URL(manifest.scope,origin+'/spool/').pathname,'/spool/');assert.equal(new URL(manifest.start_url,origin+'/spool/').pathname,'/spool/');assert.equal(manifest.icons.filter(i=>i.purpose==='maskable').length,2);
 for(const icon of manifest.icons){const png=fs.readFileSync(path.join(output,icon.src.slice(2)));assert.equal(png.readUInt32BE(16),Number(icon.sizes.split('x')[0]));assert.equal(png.readUInt32BE(20),Number(icon.sizes.split('x')[1]));}
 assert.equal(await page.locator('[rel=apple-touch-icon]').count(),3);assert.equal(await page.locator('[rel=mask-icon]').count(),1);assert.equal(fs.readFileSync(path.join(output,'favicon.ico')).readUInt16LE(4),3);
 await page.evaluate(()=>{window.dispatchEvent(new Event('appinstalled'));document.querySelector('[data-pwa-install]').click()});await page.locator('.pwa-guide').waitFor();assert.match(await page.locator('.pwa-guide').innerText(),/iPhone・iPad/);assert.match(await page.locator('.pwa-guide').innerText(),/Android/);await page.locator('[data-pwa-close]').click();
 await page.evaluate(()=>{const event=new Event('beforeinstallprompt',{cancelable:true});event.prompt=async()=>{window.promptCalls=(window.promptCalls||0)+1};event.userChoice=Promise.resolve({outcome:'dismissed'});window.dispatchEvent(event)});await page.locator('[data-pwa-install]').click();assert.equal(await page.evaluate(()=>window.promptCalls),1);assert.match(await page.locator('.pwa-notice').innerText(),/キャンセル/);
 // Activate an update only on request, after protecting an open editor.
 generation=1;await page.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration();await registration.update()});await page.locator('[data-pwa-update]').waitFor();await page.evaluate(()=>document.querySelector('#bookingDialog').setAttribute('open',''));await page.locator('[data-pwa-update]').evaluate(button=>button.click());assert.match(await page.locator('.pwa-notice').innerText(),/保存/);assert.equal(await page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting),true);await page.evaluate(()=>document.querySelector('#bookingDialog').removeAttribute('open'));await Promise.all([page.waitForNavigation(),page.locator('[data-pwa-update]').click()]);await page.locator('#cloud-login').waitFor();
 assert.equal(await page.locator('[data-pwa-update]').count(),0);
 generation=2;await page.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration();await registration.update()});await page.locator('[data-pwa-update]').waitFor();await page.evaluate(async()=>{window.keepDocument='unsaved-document';const registration=await navigator.serviceWorker.getRegistration();registration.waiting.postMessage({type:'SPOOL_ACTIVATE_UPDATE'})});await page.locator('.pwa-notice').filter({hasText:'新しいバージョンを利用できます'}).waitFor();assert.equal(await page.evaluate(()=>window.keepDocument),'unsaved-document');await Promise.all([page.waitForNavigation(),page.locator('[data-pwa-update]').click()]);await page.locator('#cloud-login').waitFor();
 networkFailure=true;await context.setOffline(true);await page.goto(origin+'/spool/?code=private-code');assert.match(await page.locator('h1').innerText(),/接続/);assert.equal(await page.locator('a').getAttribute('href'),'./');const cached=await page.evaluate(async()=>{const result=[];for(const key of await caches.keys())for(const request of await (await caches.open(key)).keys())result.push(request.url);return result});for(const file of ['app-offline.html','icon-192.png','favicon.svg','manifest.webmanifest'])assert.ok(cached.includes(origin+'/spool/'+file));await page.locator('main img').evaluate(img=>img.decode());assert.equal(cached.some(url=>/private-code|config\.json|supabase|library|auth|token/.test(url)),false);assert.equal(cached.some(url=>url.includes('index.html')),false);
 networkFailure=false;await context.setOffline(false);await page.locator('a').click();await page.locator('#cloud-login').waitFor();assert.deepEqual(errors,[]);await context.close();const installed=await browser.newContext();await installed.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));const installedPage=await installed.newPage();await installedPage.goto(origin+'/spool/?source=pwa');await installedPage.locator('.pwa-installed').waitFor();assert.equal(await installedPage.locator('[data-pwa-install]').count(),0);await installed.close();console.log('PASS: subpath manifest, browser/Apple/maskable icons, install guidance, explicit install, safe update, offline recovery and public-only cache.');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r))}
