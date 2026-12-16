import {readFileSync,writeFileSync,mkdirSync,readdirSync,lstatSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {build,transform} from 'esbuild';
import {PurgeCSS} from 'purgecss';
import postcss from 'postcss';

const source=new URL('./release/',import.meta.url);
const assets=['manifest.webmanifest','install.js','three-LICENSE.txt','app.js','model-package.js','stl.js','reaction-queue.js','prototype.css','assets/style.css','assets/studio.css','assets/event-christmas-2026.png','assets/event-christmas-2026.webp','assets/event-christmas-2026-720.webp','assets/event-christmas-2026-1200.webp','assets/ornament-tree.webp','assets/ornament-tree-hd.webp','assets/ornament-title.webp','assets/ornament-title-hd.webp','assets/ornament-title-hd.avif','assets/ornament-tree-hd.avif'];
function checkDirectory(dir,allowed){
  if(!existsSync(dir))return;
  if(!lstatSync(dir).isDirectory())throw Error('Unexpected event output '+dir);
  for(const entry of readdirSync(dir)){
    const file=path.join(dir,entry);
    if(allowed.includes(entry)&&lstatSync(file).isFile())continue;
    const children=allowed.filter(name=>name.startsWith(entry+'/')).map(name=>name.slice(entry.length+1));
    if(!children.length)throw Error('Unexpected event output '+file);
    checkDirectory(file,children);
  }
}
async function eventStyles(){
  // Only prune the imported workspace theme. The event stylesheet also covers
  // dynamically generated controls in dialogs, the 3D viewer and the admin UI.
  const theme=['assets/style.css','assets/studio.css'].map(file=>{
    const sheet=postcss.parse(readFileSync(new URL(file,source),'utf8'));
    // Pruning alternatives inside :is(), :not() or :has() can change specificity.
    sheet.walkRules(rule=>{
      if(/:(?:is|not|has|where)\(/i.test(rule.selector))rule.append(postcss.comment({text:'purgecss ignore current'}));
    });
    return {raw:sheet.toString()};
  });
  const content=['index.html','gallery.js','prototype.css','model-viewer.mjs','model-package.js']
    .map(file=>fileURLToPath(new URL(file,source)));
  content.push(fileURLToPath(new URL('./bootstrap.mjs',import.meta.url)),fileURLToPath(new URL('./announcement.js',import.meta.url)));
  const rules=await new PurgeCSS().purge({
    content, css:theme,
    safelist:{greedy:[/event-/i,/prototype/,/ornament-/,/dialog/,/modal/,/is-/]},
  });
  const css=[...rules.map(result=>result.css),readFileSync(new URL('prototype.css',source),'utf8')].join('\n');
  return (await transform(css,{loader:'css',minifyWhitespace:true,minifySyntax:true})).code;
}
export async function buildEvent(outputs,config,submissionsOpen,version){
  const css=await eventStyles();
  const styleVersion=createHash('sha256').update(css).digest('hex').slice(0,16);
  const viewer=await build({entryPoints:[fileURLToPath(new URL('model-viewer.mjs',source))],bundle:true,format:'esm',
    charset:'utf8',minify:true,write:false});
  const viewerVersion=createHash('sha256').update(viewer.outputFiles[0].contents).digest('hex').slice(0,16);
  const history=await build({entryPoints:[fileURLToPath(new URL('reaction-history.js',source))],bundle:true,format:'esm',charset:'utf8',minify:true,write:false});
  const historyURL='./reaction-history.js?v='+createHash('sha256').update(history.outputFiles[0].contents).digest('hex').slice(0,16);
  const qr=await build({entryPoints:[fileURLToPath(new URL('venue-qr.js',source))],bundle:true,format:'esm',minify:true,write:false});
  const qrURL='./venue-qr.js?v='+createHash('sha256').update(qr.outputFiles[0].contents).digest('hex').slice(0,16);
  const guest=await build({entryPoints:[fileURLToPath(new URL('venue-guest.js',source))],bundle:true,format:'esm',charset:'utf8',minify:true,write:false});
  const guestURL='./venue-guest.js?v='+createHash('sha256').update(guest.outputFiles[0].contents).digest('hex').slice(0,16);
  const gallery=await build({entryPoints:[fileURLToPath(new URL('gallery.js',source))],bundle:true,format:'esm',
    external:[qrURL,guestURL,historyURL,'./viewer.js','./edit-access.js','./stl.js'],charset:'utf8',minify:true,write:false,
    define:{__QR_URL__:JSON.stringify(qrURL),__VENUE_URL__:JSON.stringify(guestURL),__EVENT_HISTORY_URL__:JSON.stringify(historyURL),__EVENT_VIEWER_VERSION__:JSON.stringify(viewerVersion)}});
  const editAccess=await build({entryPoints:[fileURLToPath(new URL('edit-access.js',source))],bundle:true,format:'esm',charset:'utf8',minify:true,write:false});
  const stl=await build({entryPoints:[fileURLToPath(new URL('stl.js',source))],bundle:true,format:'esm',charset:'utf8',minify:true,write:false});
  const auth=await build({entryPoints:[fileURLToPath(new URL('./auth-client.mjs',import.meta.url))],bundle:true,format:'esm',minify:true,write:false});
  const galleryVersion=createHash('sha256').update(gallery.outputFiles[0].contents).digest('hex').slice(0,16);
  const galleryURL='./gallery.js?v='+galleryVersion;
  const boot=await build({entryPoints:[fileURLToPath(new URL('./bootstrap.mjs',import.meta.url))],external:[galleryURL,'./auth-client.js','./install.js'],bundle:true,format:'esm',minify:true,write:false,define:{__EVENT_CONFIG__:JSON.stringify(config),__EVENT_GALLERY_URL__:JSON.stringify(galleryURL)}});
  const bootVersion=createHash('sha256').update(boot.outputFiles[0].contents).digest('hex').slice(0,16);
  const worker=readFileSync(new URL('./event-worker.js',import.meta.url),'utf8').replace('__EVENT_CONFIG__',JSON.stringify(config));
  const policy="default-src 'none'; frame-src 'self'; manifest-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' "+config.url+" blob: data:; worker-src 'self' blob:; form-action 'none'; base-uri 'none'; object-src 'none'";
  const html=readFileSync(new URL('index.html',source),'utf8')
    .replace('<link rel="stylesheet" href="assets/style.css"><link rel="stylesheet" href="assets/studio.css">','')
    .replace('href="prototype.css"','href="prototype.css?v='+styleVersion+'"')
    .replace('<meta charset="utf-8">','<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">')
    .replace(/class="(test-badge|test-notice|local-data)"/g,'hidden class="$1"')
    .replace(/<footer class="prototype-footer">.*?<\/span>/,'<footer class="prototype-footer">SPOOL EVENT <span>v'+version+'</span>')
    .replace('src="app.js"','src="bootstrap.js"');
  const loading='<div id="event-loading"><span role="status">応募作品を読み込んでいます…</span><noscript>応募作品を見るにはJavaScriptを有効にしてください。</noscript><div><a href="">再読み込み</a> <a href="../">SPOOLに戻る</a></div></div>';
  const liveHtml=html
    .replace('<body ', '<body data-gallery-loading data-guest-navigation ')
    .replace('id="work-count"', 'id="work-count" hidden')
    .replace('<div id="gallery-error"', loading+'<div id="gallery-error"')
    .replaceAll(' data-open-submission>', ' data-open-submission hidden disabled>')
    .replace('<script type="module" src="bootstrap.js"></script>','')
    .replace('<link rel="stylesheet"', '<link rel="preconnect" href="'+new URL(config.url).origin+'" crossorigin><script type="module" async src="bootstrap.js?v='+bootVersion+'"></script><link rel="modulepreload" href="'+galleryURL+'"><link rel="stylesheet"');
  // Publish the release layout immediately; keep the authenticated form available for commissioning.
  const preview=html.slice(0,html.indexOf('<dialog id="work-detail"'))
    .replace('src="bootstrap.js"','src="announcement.js"')
    .replace('<div class="event-entry-action">','<p style="text-align:center;margin:1em 0 .25em">作品投稿は受付開始前です。</p><div class="event-entry-action">')
    .replace('<div class="gallery-controls">','<div class="gallery-controls" hidden>')
    .replace(/<h3>応募作品はまだありません<\/h3><p>.*?<\/p>/,'<h3>作品の公開をお待ちください</h3><p>受付開始後、投稿された作品をここで紹介します。</p>')
    .replace('id="post-button">','id="post-button" disabled>')
    .replace('<fieldset id="entry-fields">','<p class="form-intro">受付開始前のため、現在は入力項目を確認できます。</p><fieldset id="entry-fields" disabled>')
    +'</body></html>';
  const invitePage=liveHtml
    .replace('<title>SPOOL｜イベント</title>','<title>SPOOL｜イベント（リアクション無制限）</title>')
    .replace('<h2 id="works-heading">','<small>限定ページ · リアクション無制限</small><h2 id="works-heading">')
    .replace('<meta charset="utf-8">','<meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">')
    .replace('<script type="module" src="./install.js"></script>','')
    .replace(/(<body[^>]*>)/,'$1<p id="invite-gate" role="status">限定リンクを確認しています…</p><template id="invite-content">')
    .replace('</body>','</template></body>');
  for(const parent of outputs){
    const dir=path.join(parent,'event');
    checkDirectory(dir,[...assets,'venue-qr.js','venue-test.html','venue-test-wheel.html','venue-guest.js','wheel.html','venue.html','reaction-history.js','edit-access.js','gallery.js','auth-client.js','viewer.js','index.html','bootstrap.js','event-worker.js','submissions.html','reaction-invite.html','announcement.js']);
    mkdirSync(path.join(dir,'assets'),{recursive:true});
    for(const asset of assets)writeFileSync(path.join(dir,asset),asset==='prototype.css'?css:asset==='stl.js'?stl.outputFiles[0].contents:readFileSync(new URL(asset,source)));
    writeFileSync(path.join(dir,'reaction-history.js'),history.outputFiles[0].contents);
    writeFileSync(path.join(dir,'reaction-invite.html'),invitePage);
    writeFileSync(path.join(dir,'submissions.html'),liveHtml);
    writeFileSync(path.join(dir,'announcement.js'),readFileSync(new URL('./announcement.js',import.meta.url)));
    writeFileSync(path.join(dir,'index.html'),submissionsOpen?liveHtml:preview);
    const venue=readFileSync(new URL('venue.html',source),'utf8')
      .replace('<meta charset="utf-8">','<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">')
      .replace('src="bootstrap.js"','src="bootstrap.js?v='+bootVersion+'"');
    writeFileSync(path.join(dir,'wheel.html'),venue);
    const special=liveHtml
      .replace(/<title>.*?<\/title>/,'<title>SPOOL｜クリスマス会場限定イベント</title><meta name="robots" content="noindex">')
      .replace('<body ', '<body data-special-gallery ')
      .replace('<section id="eventAwards"', '<details class="venue-about"><summary>コンテストの各賞・詳細</summary><section id="eventAwards"')
      .replace(/<\/details>\s*<\/section>\s*<section id="works"/,'</details></details></section><section id="works"')
      .replace('<div class="event-entry-action">','<div class="venue-intro" id="venue-info"><strong>会場限定 プレゼントルーレット</strong><span>2作品以上に合計10回リアクションすると、抽選に参加できます。</span></div><div class="event-entry-action">');
    writeFileSync(path.join(dir,'venue-qr.js'),qr.outputFiles[0].contents);
    writeFileSync(path.join(dir,'venue.html'),special);
    writeFileSync(path.join(dir,'venue-test.html'),special
      .replace('<title>','<title>【テスト】')
      .replace('会場限定 プレゼントルーレット','テスト会場｜景品引換不可')
      .replace('2作品以上に合計10回リアクションすると、抽選に参加できます。','テストの票は本番に反映されません。'));
    writeFileSync(path.join(dir,'venue-test-wheel.html'),venue
      .replace('<title>','<meta name="robots" content="noindex"><title>【テスト】')
      .replace('近くの先生にこの画面を見せてね','本番の当選画面ではありません')
      .replace('当たりが出たら、<br class="lead-break">3Dプリンターでつくった<br><strong>特製キーホルダーをプレゼント！','<strong>テスト専用・景品引換不可')
      .replace('./venue.html#works','./venue-test.html#works'));
    writeFileSync(path.join(dir,'venue-guest.js'),guest.outputFiles[0].contents);
    writeFileSync(path.join(dir,'gallery.js'),gallery.outputFiles[0].contents);
    writeFileSync(path.join(dir,'edit-access.js'),editAccess.outputFiles[0].contents);
    writeFileSync(path.join(dir,'auth-client.js'),auth.outputFiles[0].contents);
    writeFileSync(path.join(dir,'viewer.js'),viewer.outputFiles[0].contents);
    writeFileSync(path.join(dir,'event-worker.js'),worker);
    writeFileSync(path.join(dir,'bootstrap.js'),boot.outputFiles[0].contents);
  }
}
