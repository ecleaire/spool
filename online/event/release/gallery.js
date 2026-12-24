import {setupLotteryAdmin} from './lottery-admin.js';
import {eventTimeout,workFileURL} from './gallery-requests.js';
import {validEntryPhotoFile,prepareEntryPhoto,prepareGalleryThumbnail} from './entry-photo.js';
import {editOperations} from './operations.js';
import {renderWorkReport} from './work-report.js';

const loadEditAccess=()=>import('./edit-access.js');
let editingPassword=null;
import {eventRequest as Ge, eventSession, startGalleryReads} from './gallery-requests.js';
import {createReactionQueue} from './reaction-queue.js';
import {confirmStl} from './stl-confirm.js';
import {defaultBackground as ru, normalizeBackground as ps, combineModelSignals, checkModelAbort, checkModelSelection, packageModelFiles, downloadGalleryFile, loadGalleryFile, readModelBytes} from './model-package.js';
var Ie={mode:"local",canManage:!1,reactions:null};async function nd(){
  if (!location.pathname.endsWith("/preview.html"))
    Ie = await eventSession(document.body.dataset.environment === "production") || Ie;
  return Ie;
}
function initialData(result,path){
  if(!result)return Ge(path);
  if(result.status==="rejected")throw result.reason;
  return result.value;
}
async function id(works){
  const result=await initialData(works,"/works");
  Ie.demoVersions=result.demoVersions||{};
  Ie.hiddenDemos=result.hiddenDemos;
  Ie.removedDemos=result.removedDemos||[];
  const previous=new Map(Un.filter(work=>work.shared).map(work=>[work.id,work]));
  return result.works.map(record=>{
    const work=sharedWork(record);
    const existing=previous.get(work.id);
    if(existing && existing.version===work.version){
      const image=galleryThumbnails.get(existing);
      if(image)galleryThumbnails.set(work,image);
    }
    return work;
  });
}
function sharedWork(e){return {...e,shared:!0,realPhoto:new Blob([]),modelPhoto:new Blob([]),realPhotoURL:workFileURL(e,"real"),modelPhotoURL:workFileURL(e,"image")}}
let lastGalleryModel, previousGalleryModel;
const previousModelByteLimit=32*1024*1024;
function rememberGalleryModel(entry){
  if(!entry?.manifest)return null;
  const manifest=entry.manifest;
  const bytes=manifest.files.reduce((sum,file)=>sum+(file.blob?.size||0),0);
  if(bytes>previousModelByteLimit)return null;
  // Snapshot finished reads only. Late downloads must not grow the inactive cache.
  const files=manifest.files.map(({name,url,blob})=>({name,url,blob}));
  const snapshot={...manifest,files};
  return {work:entry.work,manifest:snapshot,read:Promise.resolve(snapshot)};
}
function galleryModel(work,signal) {
  if (work.model.files?.length) return work.model;
  if (lastGalleryModel?.work===work && (lastGalleryModel.manifest || !lastGalleryModel.signal?.aborted)) return lastGalleryModel.read;
  const returning=previousGalleryModel?.work===work ? previousGalleryModel : null;
  previousGalleryModel=rememberGalleryModel(lastGalleryModel);
  if(returning){
    lastGalleryModel=returning;
    return returning.read;
  }
  const entry={work,signal};
  const root=work.model.root;
  const manifestRead=work.model.singleFile || work.model.singleGlb
    ? Promise.resolve({root,files:[openedWarmFile?.url===workFileURL(work,"model-0") ? openedWarmFile : {name:root,url:workFileURL(work,"model-0")}]})
    : Ge("/works/"+work.id+"/model",{signal:combineModelSignals([signal,eventTimeout(12000)])}).catch(error=>{
      if(error.name==="TimeoutError")throw Error("3Dモデルのファイル一覧を取得できませんでした。もう一度お試しください。");
      throw error;
    });
  entry.read=manifestRead.then(manifest=>{
    entry.manifest={...manifest,remoteFiles:true};
    return entry.manifest;
  });
  lastGalleryModel=entry;
  entry.read.catch(()=>{if(lastGalleryModel===entry)lastGalleryModel=null});
  return entry.read;
}
async function editBlob(url,signal){
  const blob=await downloadGalleryFile({},url,false,signal,()=>{});
  if(!blob.size)throw Error("空のファイルを受信しました。もう一度お試しください。");
  return blob;
}
async function pl(work,signal=new AbortController().signal){
  if(work.model.files?.length)return work.model;
  const manifest=lastGalleryModel?.work===work&&lastGalleryModel.manifest
    ? await lastGalleryModel.read
    : await Ge("/works/"+work.id+"/model",{signal:combineModelSignals([signal,eventTimeout(12000)])});
  const files=await Promise.all(manifest.files.map(async file=>({
    name:file.name,blob:await editBlob(file.url,signal)
  })));
  return {root:manifest.root,files,total:files.reduce((sum,file)=>sum+file.blob.size,0)};
}
var Va=null;function sd(){Va?.abort()}function Sm(i,e,t,n){return new Promise((s,r)=>{let a=new XMLHttpRequest;a.open(e,"/api"+i),a.withCredentials=!0,a.upload.onprogress=l=>{l.lengthComputable&&(window.dispatchEvent(new CustomEvent("uploadprogress",{detail:Math.round(l.loaded/l.total*100)})),l.loaded===l.total&&window.dispatchEvent(new Event("uploadcommitting")))};let o=()=>a.abort();n.addEventListener("abort",o,{once:!0});let c=()=>n.removeEventListener("abort",o);if(a.onload=()=>{c();let l;try{l=JSON.parse(a.responseText)}catch{r(Object.assign(Error("\u30B5\u30FC\u30D0\u30FC\u306E\u5FDC\u7B54\u3092\u78BA\u8A8D\u3067\u304D\u307E\u305B\u3093\u3002"),{status:a.status}));return}if(a.status>=200&&a.status<300)s(l);else{let h=Error(l.error||"\u4FDD\u5B58\u3067\u304D\u307E\u305B\u3093\u3002");h.status=a.status,r(h)}},a.onerror=()=>{c(),r(Error("\u901A\u4FE1\u304C\u9014\u5207\u308C\u307E\u3057\u305F\u3002\u5165\u529B\u3092\u4FDD\u6301\u3057\u3066\u3044\u307E\u3059\u3002\u518D\u8A66\u884C\u3067\u304D\u307E\u3059\u3002"))},a.onabort=()=>{c(),r(new DOMException("\u30A2\u30C3\u30D7\u30ED\u30FC\u30C9\u3092\u4E2D\u65AD\u3057\u307E\u3057\u305F\u3002\u5165\u529B\u3092\u4FDD\u6301\u3057\u3066\u3044\u307E\u3059\u3002","AbortError"))},n.aborted){c(),r(new DOMException("\u4E2D\u65AD\u3057\u307E\u3057\u305F\u3002","AbortError"));return}a.send(t)})}async function saveGalleryWork(work,editing){
  if(editing && !Ie.canManage && !editingPassword){
    editingPassword=await (await loadEditAccess()).unlockEditing(work.id);
    if(!editingPassword)throw Error("編集用パスワードを入力してから保存してください。");
  }
  let result;
  try{result=await ml(work,editing)}
  catch(error){if(editing && (error.status===403||error.status===429))editingPassword=null;throw error}
  Un=[sharedWork(result.work),...Un.filter(other=>other.id!==result.work.id)];
  Bn();
}
async function ml(i,e=!1){let t=new AbortController;Va=t,window.dispatchEvent(new Event("uploadstart"));try{return await Mm(i,e,t.signal)}finally{Va===t&&(Va=null)}}async function Mm(i,e,t){
  // Earlier deployments expect both image slots, even when only one is displayed.
  const legacy=Ie.mode==="shared" && !Ie.operations;
  const real=i.realPhoto || (legacy?i.modelPhoto:null);
  const image=i.modelPhoto || (legacy?i.realPhoto:null);
  const cover=thumbnailSource(i)==="real" ? real || image : image || real;
  const thumb=Ie.galleryThumbnails && cover ? await thumbnailFor(cover) : null;
  let n={...(e&&editingPassword?{editPassword:editingPassword}:{}),id:i.id,version:i.version,title:i.title,comment:i.comment,author:i.author,backgroundColor:i.backgroundColor,modelView:i.modelView,root:i.model.root,files:i.model.files.map(o=>o.name)},s=[{key:"real",blob:real},{key:"image",blob:image},{key:"thumb",blob:thumb},...i.model.files.map((o,c)=>({key:"model-"+c,blob:o.blob}))].filter(part=>part.blob),r=e?"/works/"+i.id:"/works";if(s.reduce((o,c)=>o+c.blob.size,0)<=8*1024*1024){let o=new FormData;o.set("metadata",JSON.stringify(n));for(let c of s)o.set(c.key,c.blob,c.key);return Sm(r,e?"PUT":"POST",o,t)}let a=await Ge("/uploads",{method:"POST",signal:t,body:JSON.stringify({files:s.map(o=>({key:o.key,size:o.blob.size,type:o.blob.type||"application/octet-stream"}))})});try{let o={},c=0,l=s.reduce((h,u)=>h+u.blob.size,0);for(let h of s){o[h.key]=[];for(let u=0,d=1;u<h.blob.size;u+=a.partSize,d++){let f=h.blob.slice(u,u+a.partSize),g;for(let x=0;x<3;x++)try{g=await Ge("/uploads/"+a.id+"/parts/"+h.key+"/"+d,{method:"PUT",signal:t,body:f,headers:{"Content-Type":"application/octet-stream"}});break}catch(m){if(m.name==="AbortError"||m.status&&m.status<500||x===2)throw m;window.dispatchEvent(new CustomEvent("uploadretry",{detail:x+1})),await new Promise(p=>setTimeout(p,300*(x+1)))}o[h.key].push(g),c+=f.size,window.dispatchEvent(new CustomEvent("uploadprogress",{detail:Math.round(c/l*100)}))}}return checkModelAbort(t),await Ge("/uploads/"+a.id+"/finish",{method:"POST",signal:t,body:JSON.stringify({parts:o})}),window.dispatchEvent(new Event("uploadcommitting")),await Ge(r,{method:e?"PUT":"POST",body:JSON.stringify({metadata:n,uploadId:a.id})})}catch(o){throw await Ge("/uploads/"+a.id,{method:"DELETE"}).catch(()=>{}),o}}var wm={clean:"\u5909\u66F4\u306A\u3057",editing:"\u7DE8\u96C6\u4E2D\u30FB\u672A\u53CD\u6620",draft:"\u4E0B\u66F8\u304D\u4FDD\u5B58\u6E08\u307F\u30FB\u672A\u53CD\u6620",saving:"\u4FDD\u5B58\u4E2D\u2026",applied:"\u53CD\u6620\u6E08\u307F",error:"\u4FDD\u5B58\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F"};function ut(i,e,t){i.dataset.editPhase=e;for(let n of document.querySelectorAll('[data-edit-state-for="'+i.id+'"]'))n.dataset.phase=e,n.textContent=t||wm[e]||e;i.dispatchEvent(new CustomEvent("editstate",{detail:{phase:e}}))}var Ha=i=>i.map(({id:e,icon:t,label:n,enabled:s})=>({id:e,icon:t.trim(),label:n.trim(),enabled:!!s})),Ga=(i,e)=>JSON.stringify(i)===JSON.stringify(e);function rd({form:i,rows:e,renderRow:t,onSaved:n}){let s="",r=[],a=null,o=!1,c,l=null,h=!1,u=!1,d=!1,f=!1,g=!1,x=0,m=i.querySelector("#reaction-settings-error"),p=document.querySelector("#reaction-undo"),M=document.querySelector("#reaction-retry"),v=document.querySelector("#reaction-reload"),w=()=>Ha([...e.children].map(L=>({id:L.dataset.id,icon:L.querySelector(".config-icon").value,label:L.querySelector(".config-name").value,enabled:L.querySelector(".config-enabled").checked}))),I=()=>{for(let L of i.querySelectorAll(".config-icon,.config-name"))L.setCustomValidity(L.value.trim()?"":"\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044\u3002");return i.checkValidity()&&w().every(L=>L.icon&&L.label)};function E(){p.disabled=u||!h||!a||o||!!l,M.hidden=!o||!m.textContent,M.disabled=u||!!l||d,v.hidden=h&&!d,v.disabled=u||!!l}function P(){if(h){if(o=d||f||!Ga(w(),r),clearTimeout(c),x=Date.now()+1e3,!o){l||ut(i,"applied"),E();return}if(ut(i,"editing"),d){ut(i,"error","\u4ED6\u306E\u753B\u9762\u3067\u5909\u66F4\u3055\u308C\u3066\u3044\u307E\u3059"),E();return}if(!I()){m.textContent="\u30A2\u30A4\u30B3\u30F3\u3068\u8868\u793A\u540D\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044\u3002",E();return}d||(m.textContent="",g||(c=setTimeout(()=>S(),1e3))),E()}}function O(L,k,z,G){s=L.revision,r=Ha(L.types),a=G?null:structuredClone(z),d=!1,f=!1,n(L),o=!Ga(w(),r),o?ut(i,"editing"):(m.textContent="",ut(i,"applied"))}async function S(L=!1){if(clearTimeout(c),l)return l;if(!h)return!o;if(!o)return!0;if(g)return!1;if(!I())return m.textContent="\u30A2\u30A4\u30B3\u30F3\u3068\u8868\u793A\u540D\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044\u3002",ut(i,"editing"),E(),!1;if(d)return!1;let k=w(),z=structuredClone(r);return ut(i,"saving"),m.textContent="",l=(async()=>{try{let G=await Ge("/settings/reactions",{method:"PUT",body:JSON.stringify({types:k,revision:s}),keepalive:!0});return O(G,k,z,L),!0}catch(G){if(G.status===409){try{let X=(await Ge("/session")).reactions;if(Ga(Ha(X.types),k))return O(X,k,z,L),!0}catch{}d=!0,m.textContent="\u5225\u306E\u753B\u9762\u3067\u8A2D\u5B9A\u304C\u5909\u66F4\u3055\u308C\u307E\u3057\u305F\u3002\u5165\u529B\u306F\u4FDD\u6301\u3057\u3066\u3044\u307E\u3059\u3002\u300C\u6700\u65B0\u306E\u8A2D\u5B9A\u3092\u8AAD\u307F\u8FBC\u3080\u300D\u3067\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002"}else f=!0,m.textContent=G.message||"\u4FDD\u5B58\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u518D\u8A66\u884C\u3057\u3066\u304F\u3060\u3055\u3044\u3002";return o=!0,ut(i,"error"),!1}finally{l=null,E(),o&&!m.textContent&&!g&&(c=setTimeout(()=>S(),Math.max(0,x-Date.now())))}})(),E(),l}async function y(){for(clearTimeout(c);l||o;){if(l){if(!await l)return!1;continue}if(!I())return m.textContent="\u30A2\u30A4\u30B3\u30F3\u3068\u8868\u793A\u540D\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044\u3002",i.reportValidity(),E(),!1;if(!await S())return!1}return!0}i.addEventListener("input",P),i.addEventListener("change",P),i.addEventListener("compositionstart",()=>{g=!0,clearTimeout(c)}),i.addEventListener("compositionend",()=>{g=!1,P()}),i.addEventListener("submit",L=>{L.preventDefault(),y()}),M.addEventListener("click",()=>S()),p.addEventListener("click",async()=>{if(!a||o||l)return;let L=structuredClone(a);e.replaceChildren(...L.map(t)),o=!Ga(L,r),x=Date.now(),await S(!0)}),v.addEventListener("click",async()=>{if(!(o&&!confirm("\u5165\u529B\u4E2D\u306E\u5909\u66F4\u3092\u7F6E\u304D\u63DB\u3048\u3066\u3001\u6700\u65B0\u306E\u8A2D\u5B9A\u3092\u8AAD\u307F\u8FBC\u307F\u307E\u3059\u304B\uFF1F"))){v.disabled=!0,u=!0,i.inert=!0;try{let L=(await Ge("/session")).reactions;R(L),n(L)}catch(L){h=!1,m.textContent=L.message,ut(i,"error")}finally{u=!1,E()}}}),window.addEventListener("beforeunload",L=>{(o||l)&&(L.preventDefault(),L.returnValue="")}),document.addEventListener("visibilitychange",()=>{document.hidden&&o&&!d&&!g&&S()});function R(L){i.inert=!1,clearTimeout(c),s=L.revision,r=Ha(L.types),e.replaceChildren(...r.map(t)),o=!1,a=null,d=!1,f=!1,h=!0,m.textContent="",ut(i,"clean"),E()}return{load:R,flush:y,beginLoad(){u=!0,ut(i,"saving","\u8AAD\u307F\u8FBC\u307F\u4E2D\u2026"),E()},endLoad(L=!0){u=!1,L||(h=!1,i.inert=!0,m.textContent="\u8A2D\u5B9A\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u300C\u6700\u65B0\u306E\u8A2D\u5B9A\u3092\u8AAD\u307F\u8FBC\u3080\u300D\u3067\u518D\u8A66\u884C\u3057\u3066\u304F\u3060\u3055\u3044\u3002",ut(i,"error")),E()},get pending(){return o||!!l}}}function ad(i,{editing,files}){let s=document.createElement("details");s.id="entry-checklist",s.className="entry-checklist",s.open=!1;let r=document.createElement("summary"),a=document.createElement("ul");r.textContent="\u6295\u7A3F\u524D\u30C1\u30A7\u30C3\u30AF",s.append(r,a),i.querySelector(".dialog-footer").prepend(s);
const compactForm = matchMedia("(max-width: 640px), (orientation: landscape) and (max-height: 500px)");
const footer = i.querySelector(".dialog-footer");
const editStatus = footer.querySelector(".edit-state");
const postButton = i.querySelector("#post-button");
const closeButton = i.querySelector(".dialog-heading [data-close-submission]");
function positionSubmissionFeedback() {
  const drafts=i.querySelector(".draft-tools");
  if (compactForm.matches) {
    if (drafts) i.querySelector(".dialog-body").prepend(drafts);
    closeButton.before(postButton);
    i.querySelector(".dialog-body").append(s, editStatus);
  } else {
    if (drafts) i.prepend(drafts);
    footer.prepend(s);
    footer.append(editStatus, postButton);
  }
}
positionSubmissionFeedback();
compactForm.addEventListener("change", positionSubmissionFeedback);
let queued=false,showMissing=false;
function focusField(id){
  const field=document.getElementById(id);
  if(!field)return;
  const details=field.closest("details");
  if(details)details.open=true;
  (field.closest(".file-drop") || field).scrollIntoView({block:"center"});
  field.focus({preventScroll:true});
}
function update() {
  if(queued)return;
  queued=true;
  queueMicrotask(()=>{
    queued=false;
    renderChecks();
  });
}
function renderChecks(focusFirst=false){
  const work=editing();
  const modelInput=C("#model-files"),modelError=C("#entry-model-error");
  let modelReady=false,message="";
  try{
    const selected=editAssetLoad ? [] : files();
    if(!editAssetLoad && (selected.length || work)){
      checkModelSelection(selected);
      message=entryModelIssue;
      modelReady=!message;
    }
  }catch(error){message=error.message}
  modelInput.setCustomValidity(message);
  if(modelError.textContent!==message)modelError.textContent=message;
  modelError.hidden=!message;
  const real=entryPhoto(C("#real-photo").files[0],work?.realPhoto,work?.modelView?.hasRealImage);
  const image=entryPhoto(C("#model-photo").files[0],work?.modelPhoto,work?.modelView?.hasModelImage);
  const realInvalid=!C("#real-photo").validity.valid || (real && !validEntryPhotoFile(real));
  const modelInvalid=!C("#model-photo").validity.valid || (image && !validEntryPhotoFile(image));
  const photoTarget=realInvalid || (!modelInvalid && !image) ? "real-photo" : "model-photo";
  const title=i.elements.title.value.trim();
  const missingText=[!title && "作品名",!i.elements.comment.value.trim() && "作品への一言"].filter(Boolean);
  const photoProblems=[];
  for(const [invalid,id,label] of [[realInvalid,"real-photo","実物写真"],[modelInvalid,"model-photo","モデル画像"]]){
    if(invalid)photoProblems.push([id,label+"："+(document.getElementById(id).validationMessage || "JPEG・PNG・WebPの10MB以内の画像を選んでください。")]);
  }
  if(!real && !image)photoProblems.push(["real-photo","実物写真かモデル画像を1枚選んでください。モデル画像は3Dプレビューでも撮影できます。"]);
  const checks=[
    {text:"作品名・作品への一言",reason:missingText.join("と")+"を入力してください。",ok:!!title&&!!i.elements.comment.value.trim(),target:title?"work-comment":"work-title"},
    {text:"3Dモデルの選択・容量",reason:message || "GLB・glTF・STLのモデル本体を選んでください。",ok:modelReady,target:"model-files"},
    {text:"実物写真またはモデル画像",reason:photoProblems.map(([,reason])=>reason).join(" "),ok:!!(real||image)&&!realInvalid&&!modelInvalid,target:photoTarget}
  ];
  const invalidChecks=checks.filter(check=>!check.ok);
  const invalidSettings=[...i.querySelectorAll("#entry-settings input:invalid")];
  const firstInvalid=invalidChecks[0]?.target || invalidSettings[0]?.id;
  if(focusFirst && firstInvalid)s.open=true;
  if(showMissing){
    const issues=[];
    if(!title)issues.push(["work-title","作品名を入力してください。"]);
    if(!i.elements.comment.value.trim())issues.push(["work-comment","作品への一言を入力してください。"]);
    if(!modelReady)issues.push(["model-files",checks[1].reason]);
    issues.push(...photoProblems);
    for(const field of invalidSettings){
      const label=field.labels?.[0]?.textContent.trim() || "入力値";
      const hint=field.id==="background-hex"?"#EDF1E7 のように6桁の16進数で入力してください。":"0〜255の整数を入力してください。";
      issues.push([field.id,"背景色（"+label+"）："+hint]);
    }
    const notice=C("#entry-field-issues"),list=notice.querySelector("ul");
    const signature=JSON.stringify(issues);
    if(list.dataset.issues!==signature){
      list.dataset.issues=signature;
      list.replaceChildren(...issues.map(([id,text])=>{
        const item=document.createElement("li"),jump=document.createElement("button");
        jump.type="button";
        jump.textContent=text;
        jump.addEventListener("click",()=>focusField(id));
        item.append(jump);
        return item;
      }));
      C("#entry-issue-count").textContent=issues.length?"要確認 "+issues.length+"件 · 選ぶと入力欄に移動します":"";
    }
    notice.hidden=!issues.length;
    if(!real && !image){
      entryImageError.textContent="実物写真かモデル画像を選ぶか、3Dプレビューで撮影してください。";
      entryImageError.hidden=false;
    }
  }
  const ready=checks.filter(check=>check.ok).length;
  s.dataset.complete=String(!firstInvalid);
  r.textContent="投稿前チェック "+ready+"/"+checks.length+(invalidSettings.length?" · 詳細設定を確認":"");
  a.replaceChildren(...checks.map(check=>{
    const item=document.createElement("li"),button=document.createElement("button");
    button.type="button";
    button.textContent=(check.ok?"✓ ":"○ ")+check.text+(!check.ok && s.open?" — "+check.reason:"");
    button.dataset.ready=String(check.ok);
    button.addEventListener("click",()=>focusField(check.target));
    item.append(button);
    return item;
  }));
  s.dataset.ready=String(!firstInvalid);
  if(focusFirst && firstInvalid)focusField(firstInvalid);
  return !firstInvalid;
}
for(const event of ["input","change","draftchange","draftrestored"])i.addEventListener(event,update);
s.addEventListener("toggle",update);
function validate(){showMissing=true;return renderChecks(true)}
i.addEventListener("reset",()=>{showMissing=false;C("#entry-field-issues").hidden=true});

update();
return {update,validate};
}
var pn=null,od=new WeakSet;function gl(i){let e=i.closest("form");e?.dispatchEvent(new Event("input",{bubbles:!0})),e?.dispatchEvent(new Event("draftchange"))}function Wa(i,e){i.dataset.reorderItem="";let t=document.createElement("button");return t.type="button",t.className="reorder-handle",t.textContent="\u283F",t.draggable=!0,t.setAttribute("aria-label",e+"\u3092\u30C9\u30E9\u30C3\u30B0\u3057\u3066\u4E26\u3079\u66FF\u3048\u3002\u4E0A\u4E0B\u30AD\u30FC\u3067\u3082\u79FB\u52D5\u3067\u304D\u307E\u3059"),t.title="\u30C9\u30E9\u30C3\u30B0\u3067\u4E26\u3079\u66FF\u3048\uFF08\u4E0A\u4E0B\u30AD\u30FC\u3067\u3082\u79FB\u52D5\uFF09",t.addEventListener("click",n=>{n.preventDefault(),n.stopPropagation()}),t.addEventListener("keydown",n=>{if(!["ArrowUp","ArrowDown"].includes(n.key))return;n.preventDefault(),n.stopPropagation();let s=n.key==="ArrowUp"?i.previousElementSibling:i.nextElementSibling;s&&(n.key==="ArrowUp"?i.parentNode.insertBefore(i,s):i.parentNode.insertBefore(s,i),t.focus(),gl(i))}),t.addEventListener("dragstart",n=>{pn={row:i,parent:i.parentElement,order:[...i.parentElement.children]},i.classList.add("is-reordering"),n.dataTransfer.effectAllowed="move",n.dataTransfer.setData("text/plain","spool-reorder"),n.dataTransfer.setDragImage(i,16,16);let s=i.parentElement;od.has(s)||(od.add(s),s.addEventListener("dragover",r=>{if(!pn||pn.parent!==s)return;r.preventDefault(),r.dataTransfer.dropEffect="move";let a=r.target.closest("[data-reorder-item]");if(!a||a===pn.row||a.parentElement!==s)return;let o=a.getBoundingClientRect();s.insertBefore(pn.row,r.clientY<o.top+o.height/2?a:a.nextSibling)}),s.addEventListener("drop",r=>{!pn||pn.parent!==s||(r.preventDefault(),pn.dropped=!0,gl(pn.row))}))}),t.addEventListener("dragend",()=>{if(!pn)return;let n=pn;pn=null,n.dropped||n.order.forEach(s=>n.parent.append(s)),n.row.classList.remove("is-reordering"),t.focus({preventScroll:!0})}),Em(t,i),t}function Em(i,e){let t=null,n;function s(){let h=e.parentElement;for(;h;){if(/auto|scroll/.test(getComputedStyle(h).overflowY)&&h.scrollHeight>h.clientHeight)return h;h=h.parentElement}return document.scrollingElement}function r(){if(!t?.active)return;let h=document.elementFromPoint(t.x,t.y)?.closest("[data-reorder-item]");if(h&&h!==e&&h.parentElement===t.parent){let f=h.getBoundingClientRect();t.parent.insertBefore(e,t.y<f.top+f.height/2?h:h.nextSibling)}let u=s(),d=u===document.scrollingElement?{top:0,bottom:innerHeight}:u.getBoundingClientRect();t.y<d.top+48?u.scrollTop-=12:t.y>d.bottom-48&&(u.scrollTop+=12),n=requestAnimationFrame(r)}function a(h){if(!t)return;let u=t;t=null,cancelAnimationFrame(n),document.removeEventListener("pointermove",o,!0),document.removeEventListener("pointerup",c,!0),document.removeEventListener("pointercancel",l,!0),h?u.order.forEach(d=>u.parent.append(d)):u.active&&gl(e),e.classList.remove("is-reordering"),i.draggable=!0;try{i.releasePointerCapture(u.id)}catch{}i.focus({preventScroll:!0})}i.addEventListener("pointerdown",h=>{h.pointerType==="mouse"||h.button>0||(h.preventDefault(),i.draggable=!1,t={id:h.pointerId,parent:e.parentElement,order:[...e.parentElement.children],startX:h.clientX,startY:h.clientY,x:h.clientX,y:h.clientY,active:!1},document.addEventListener("pointermove",o,{capture:!0,passive:!1}),document.addEventListener("pointerup",c,!0),document.addEventListener("pointercancel",l,!0))});function o(h){!t||t.id!==h.pointerId||(h.preventDefault(),t.x=h.clientX,t.y=h.clientY,!t.active&&Math.hypot(t.x-t.startX,t.y-t.startY)>5&&(t.active=!0,e.classList.add("is-reordering"),r()))}function c(h){t?.id===h.pointerId&&(h.preventDefault(),a(!1))}function l(){a(!0)}}var Qn=[["awardsHeading","\u5404\u8CDE\u306E\u898B\u51FA\u3057","#eventAwardsHeading","text",80,"\u6848\u5185"],["awardsLabel","\u5404\u8CDE\u306E\u82F1\u5B57\u30E9\u30D9\u30EB","#eventAwards .event-section-label","text",30,"\u6848\u5185"],["detailHeading","\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30\u306E\u898B\u51FA\u3057","#eventOverviewHeading","text",80,"\u6848\u5185"],["detailLabel","\u8A73\u7D30\u306E\u82F1\u5B57\u30E9\u30D9\u30EB","#eventOverview .event-section-label","text",30,"\u6848\u5185"],["submitLabel","\u30E1\u30A4\u30F3\u306E\u6295\u7A3F\u30DC\u30BF\u30F3","#event-submit-text","text",30,"\u6848\u5185"],["galleryHeading","\u4F5C\u54C1\u4E00\u89A7\u306E\u898B\u51FA\u3057","#gallery-title-text","text",80,"\u6848\u5185"],["galleryLabel","\u4E00\u89A7\u306E\u82F1\u5B57\u30E9\u30D9\u30EB","#works .section-eyebrow","text",30,"\u6848\u5185"],["galleryDescription","\u4F5C\u54C1\u4E00\u89A7\u306E\u8AAC\u660E","#works .section-description","textarea",500,"\u6848\u5185"],["posterAlt","\u30DD\u30B9\u30BF\u30FC\u306E\u4EE3\u66FF\u30C6\u30AD\u30B9\u30C8","[data-event-banner]","alt",500,"\u6848\u5185"],["award1Name","\u512A\u79C0\u8CDE\u306E\u8CDE\u540D",".event-award-entry:nth-child(1)>dt","text",40,"\u5404\u8CDE"],["award1Lead","\u512A\u79C0\u8CDE\u306E\u8AAC\u660E",".event-award-entry:nth-child(1) .event-award-lead","text",80,"\u5404\u8CDE"],["award1Prize","\u512A\u79C0\u8CDE\u306E\u7279\u5178",".event-award-entry:nth-child(1) dd>strong","text",80,"\u5404\u8CDE"],["award1Note","\u512A\u79C0\u8CDE\u306E\u88DC\u8DB3",".event-award-entry:nth-child(1) small","textarea",300,"\u5404\u8CDE"],["award2Name","\u30C7\u30B6\u30A4\u30F3\u8CDE\u306E\u8CDE\u540D",".event-award-entry:nth-child(2)>dt","text",40,"\u5404\u8CDE"],["award2Prize","\u30C7\u30B6\u30A4\u30F3\u8CDE\u306E\u5185\u5BB9",".event-award-entry:nth-child(2) dd>strong","text",80,"\u5404\u8CDE"],["award3Name","\u30A2\u30A4\u30C7\u30A2\u8CDE\u306E\u8CDE\u540D",".event-award-entry:nth-child(3)>dt","text",40,"\u5404\u8CDE"],["award3Prize","\u30A2\u30A4\u30C7\u30A2\u8CDE\u306E\u5185\u5BB9",".event-award-entry:nth-child(3) dd>strong","text",80,"\u5404\u8CDE"],["award1Color","\u512A\u79C0\u8CDE\u306E\u80CC\u666F\u8272",".event-award-entry:nth-child(1)","color",7,"\u5404\u8CDE"],["award2Color","\u30C7\u30B6\u30A4\u30F3\u8CDE\u306E\u80CC\u666F\u8272",".event-award-entry:nth-child(2)","color",7,"\u5404\u8CDE"],["award3Color","\u30A2\u30A4\u30C7\u30A2\u8CDE\u306E\u80CC\u666F\u8272",".event-award-entry:nth-child(3)","color",7,"\u5404\u8CDE"],["deadline","\u5FDC\u52DF\u7DE0\u3081\u5207\u308A","#event-deadline","date",10,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["theme","\u5236\u4F5C\u30C6\u30FC\u30DE","#eventOverview .overview-content>.event-facts>div:nth-child(2)>dd","textarea",300,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["tipsHeading","\u5236\u4F5C\u306E\u30D2\u30F3\u30C8\u306E\u898B\u51FA\u3057","#eventIdeasHeading","text",80,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["examples","\u30AA\u30FC\u30CA\u30E1\u30F3\u30C8\u306E\u4F8B\uFF081\u884C\u306B1\u3064\uFF09",".event-examples","lines",300,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["tips","\u5236\u4F5C\u306E\u30D2\u30F3\u30C8\u306E\u672C\u6587","#eventIdeasHeading~p","textarea",500,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteriaHeading","\u5BE9\u67FB\u57FA\u6E96\u306E\u898B\u51FA\u3057","#eventCriteriaHeading","text",80,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteria1Name","\u5BE9\u67FB\u9805\u76EE1\u306E\u540D\u524D","#eventCriteria .event-facts>div:nth-child(1)>dt","text",40,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteria1Text","\u5BE9\u67FB\u9805\u76EE1\u306E\u8AAC\u660E","#eventCriteria .event-facts>div:nth-child(1)>dd","text",200,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteria2Name","\u5BE9\u67FB\u9805\u76EE2\u306E\u540D\u524D","#eventCriteria .event-facts>div:nth-child(2)>dt","text",40,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteria2Text","\u5BE9\u67FB\u9805\u76EE2\u306E\u8AAC\u660E","#eventCriteria .event-facts>div:nth-child(2)>dd","text",200,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteria3Name","\u5BE9\u67FB\u9805\u76EE3\u306E\u540D\u524D","#eventCriteria .event-facts>div:nth-child(3)>dt","text",40,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteria3Text","\u5BE9\u67FB\u9805\u76EE3\u306E\u8AAC\u660E","#eventCriteria .event-facts>div:nth-child(3)>dd","text",200,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteria4Name","\u5BE9\u67FB\u9805\u76EE4\u306E\u540D\u524D","#eventCriteria .event-facts>div:nth-child(4)>dt","text",40,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["criteria4Text","\u5BE9\u67FB\u9805\u76EE4\u306E\u8AAC\u660E","#eventCriteria .event-facts>div:nth-child(4)>dd","text",200,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["newsHeading","\u4ECA\u5F8C\u306E\u304A\u77E5\u3089\u305B\u306E\u898B\u51FA\u3057","#eventCriteria h4:nth-of-type(2)","text",80,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["news","\u4ECA\u5F8C\u306E\u304A\u77E5\u3089\u305B","#eventCriteria ul li","textarea",500,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"],["notice","\u6CE8\u610F\u66F8\u304D",".event-change-note","textarea",300,"\u30A4\u30D9\u30F3\u30C8\u8A73\u7D30"]];var Tm={title:"\u4F5C\u54C1\u540D",author:"\u4F5C\u8005\u540D",comment:"\u4F5C\u54C1\u3078\u306E\u4E00\u8A00",visibility:"\u516C\u958B\u72B6\u614B",deleted:"\u524A\u9664\u6E08\u307F",root:"\u8868\u793A\u3059\u308B\u30E2\u30C7\u30EB",assets:"\u30E2\u30C7\u30EB\u306E\u30D5\u30A1\u30A4\u30EB",backgroundColor:"\u30E2\u30C7\u30EB\u306E\u80CC\u666F\u8272",modelView:"\u30E2\u30C7\u30EB\u306E\u5411\u304D",createdAt:"\u6295\u7A3F\u65E5\u6642"},Xa=i=>i?.uploadPrefix||"files/"+i?.id+"/"+(i?.assetRevision?i.assetRevision+"/":""),Am=(i,e)=>i?e?.(i)||"/api/admin/media?key="+encodeURIComponent(i):null,Cm=i=>i==null?"\u2014":typeof i=="boolean"?i?"\u306F\u3044":"\u3044\u3044\u3048":Array.isArray(i)?i.join(`
`):typeof i=="object"?i.position?"\u30AB\u30E1\u30E9 "+i.position.map(e=>Math.round(e*100)/100).join(", ")+" \uFF0F \u4E2D\u5FC3 "+(i.target||[]).map(e=>Math.round(e*100)/100).join(", "):"\u8A2D\u5B9A\u3042\u308A":String(i);function Rm(i,e){let t=i||{},n=e||{},s=[],r=(a,o,c,l)=>s.push({name:a,a:o,b:c,type:l});if(t.fields||n.fields){let a=Qn.filter(l=>l[5]!=="\u5404\u8CDE");for(let[l,h]of a)(l in(t.fields||{})||l in(n.fields||{}))&&r(h,t.fields?.[l],n.fields?.[l]);let o=t.awards||[],c=n.awards||[];r("\u5404\u8CDE\u306E\u4E26\u3073\u9806",o.map(l=>l.name),c.map(l=>l.name));for(let l of new Set([...o,...c].map(h=>h.id))){let h=o.find(d=>d.id===l)||{},u=c.find(d=>d.id===l)||{};for(let[d,f]of[["name","\u8CDE\u540D"],["lead","\u8AAC\u660E"],["prize","\u7279\u5178"],["note","\u88DC\u8DB3"],["color","\u80CC\u666F\u8272"],["featured","\u5F37\u8ABF\u8868\u793A"]])r((u.name||h.name||"\u8CDE")+" / "+f,h[d],u[d])}(t.poster||n.poster)&&r("\u30DD\u30B9\u30BF\u30FC",t.poster?t.posterKey||"posters/"+t.poster:null,n.poster?n.posterKey||"posters/"+n.poster:null,"image")}else if(t.types||n.types){let a=t.types||[],o=n.types||[];r("\u8868\u793A\u3059\u308B\u9806\u756A",a.map(c=>c.label),o.map(c=>c.label));for(let c of new Set([...a,...o].map(l=>l.id))){let l=a.find(u=>u.id===c)||{},h=o.find(u=>u.id===c)||{};for(let[u,d]of[["icon","\u30A2\u30A4\u30B3\u30F3"],["label","\u8868\u793A\u540D"],["enabled","\u8868\u793A\u3059\u308B"]])r((h.label||l.label)+" / "+d,l[u],h[u])}}else if(t.counts||n.counts)for(let a of new Set([...Object.keys(t.counts||{}),...Object.keys(n.counts||{})]))r((Ie.reactions?.types.find(o=>o.id===a)?.label||"\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3")+"\u306E\u5408\u8A08",t.counts?.[a]||0,n.counts?.[a]||0);else{for(let[a,o]of Object.entries(Tm)){if(!(a in t)&&!(a in n))continue;let c=l=>a==="visibility"?l==="hidden"?"\u975E\u516C\u958B":"\u516C\u958B\u4E2D":a==="createdAt"&&l?new Date(l).toLocaleString("ja-JP"):l;r(o,c(t[a]),c(n[a]))}(t.assets||n.assets)&&(r("\u5B9F\u7269\u5199\u771F",t.assets?Xa(t)+"real":null,n.assets?Xa(n)+"real":null,"image"),r("\u30E2\u30C7\u30EB\u753B\u50CF",t.assets?Xa(t)+"image":null,n.assets?Xa(n)+"image":null,"image"))}return s}function cd(i,e,t){let n=document.createElement("table");n.className="restore-table";let s=n.createTHead().insertRow();for(let a of["\u9805\u76EE","\u73FE\u5728","\u5FA9\u5143\u5F8C"]){let o=document.createElement("th");o.scope="col",o.textContent=a,s.append(o)}let r=n.createTBody();for(let a of Rm(i,e)){let o=r.insertRow();JSON.stringify(a.a)!==JSON.stringify(a.b)&&(o.className="is-different");let c=document.createElement("th");c.scope="row",c.textContent=a.name,o.append(c);for(let[l,h]of[[a.a,t.currentMedia],[a.b,t.nextMedia]]){let u=o.insertCell();if(a.type==="image"&&l){let d=document.createElement("img");d.src=Am(l,h),d.alt=a.name,d.loading="lazy",d.addEventListener("error",()=>{d.remove(),u.textContent="\u753B\u50CF\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093"},{once:!0}),u.append(d)}else u.textContent=Cm(l)}}return n}function ld(i,e,t={}){let n=document.createElement("div");if(n.className="comparison-scroll",![...Object.keys(i||{}),...Object.keys(e||{})].some(r=>/^(works|visibility|settings|reactions)\//.test(r)))return n.append(cd(i,e,t)),n;for(let r of new Set([...Object.keys(i||{}),...Object.keys(e||{})])){let a=i?.[r],o=e?.[r],c=document.createElement("details");c.className="comparison-record";let l=document.createElement("summary"),h=r==="settings/content.json"?"\u30A4\u30D9\u30F3\u30C8\u5185\u5BB9":r==="settings/reactions.json"?"\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u8A2D\u5B9A":r.startsWith("works/")?o?.title||a?.title||"\u4F5C\u54C1":r.startsWith("visibility/")?"\u4F5C\u54C1\u306E\u516C\u958B\u72B6\u614B":"\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u6570";l.textContent=h+(JSON.stringify(a)!==JSON.stringify(o)?" \u30FB\u5909\u66F4\u3042\u308A":" \u30FB\u5909\u66F4\u306A\u3057"),c.append(l,cd(a,o,t)),n.append(c)}return n}var Ib=new TextEncoder,Im=new TextDecoder;async function hd(i){let e=[],t=new Set,n=0;for(;n+512<=i.size;){let s=new Uint8Array(await i.slice(n,n+512).arrayBuffer());if(s.every(u=>u===0))return e;let r=(u,d)=>Im.decode(s.slice(u,u+d)).split("\0")[0].trim(),a=parseInt(r(148,8),8),o=s.slice();if(o.fill(32,148,156),!Number.isFinite(a)||o.reduce((u,d)=>u+d,0)!==a||r(257,5)!=="ustar"||![0,48].includes(s[156]))throw Error("\u5BFE\u5FDC\u3059\u308B\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u30D5\u30A1\u30A4\u30EB\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002");let c=r(0,100),l=r(124,12);if(!/^[0-7]+$/.test(l))throw Error("\u30D5\u30A1\u30A4\u30EB\u30B5\u30A4\u30BA\u304C\u6B63\u3057\u304F\u3042\u308A\u307E\u305B\u3093\u3002");let h=parseInt(l,8);if(!/^(manifest\.json|media\/\d{6}\.bin)$/.test(c)||t.has(c)||!Number.isSafeInteger(h)||n+512+h>i.size)throw Error("\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u306E\u69CB\u6210\u304C\u6B63\u3057\u304F\u3042\u308A\u307E\u305B\u3093\u3002");if(t.add(c),e.push({name:c,size:h,offset:n+512}),e.length>5001)throw Error("\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u306E\u30D5\u30A1\u30A4\u30EB\u6570\u304C\u4E0A\u9650\u3092\u8D85\u3048\u3066\u3044\u307E\u3059\u3002");n+=512+Math.ceil(h/512)*512}throw Error("\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u304C\u9014\u4E2D\u3067\u5207\u308C\u3066\u3044\u307E\u3059\u3002")}async function ud(i){if(!i||!i.size)throw Error("\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u30D5\u30A1\u30A4\u30EB\u3092\u9078\u3093\u3067\u304F\u3060\u3055\u3044\u3002");let e=await hd(i),t=e.find(r=>r.name==="manifest.json");if(!t||t.size>3*1024*1024)throw Error("\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u306E\u8A18\u9332\u304C\u3042\u308A\u307E\u305B\u3093\u3002");let n;try{n=JSON.parse(await i.slice(t.offset,t.offset+t.size).text())}catch{throw Error("\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u306E\u8A18\u9332\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3002")}if(n.format!=="spool-event-backup-v1"||!n.records||typeof n.records!="object"||!Array.isArray(n.media))throw Error("\u5BFE\u5FDC\u3059\u308B\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002");let s=new Map(e.map(r=>[r.name,r]));if(e.length!==n.media.length+1)throw Error("\u6DFB\u4ED8\u30D5\u30A1\u30A4\u30EB\u306E\u6570\u304C\u4E00\u81F4\u3057\u307E\u305B\u3093\u3002");for(let r of n.media){let a=s.get(r.name);if(!a||a.size!==r.size)throw Error("\u6DFB\u4ED8\u30D5\u30A1\u30A4\u30EB\u304C\u4E0D\u8DB3\u3057\u3066\u3044\u308B\u304B\u3001\u30B5\u30A4\u30BA\u304C\u4E00\u81F4\u3057\u307E\u305B\u3093\u3002")}return{file:i,manifest:n,byName:s}}async function dd(i,e,t){let{file:n,manifest:s,byName:r}=i,a=await Ge("/admin/portable/imports",{method:"POST",body:JSON.stringify(s),signal:t}),o=0,c=!1,l=s.media.reduce((h,u)=>h+u.size,0);try{for(let h=0;h<s.media.length;h++){let u=s.media[h],d=r.get(u.name),f=[];for(let g=0,x=1;g<d.size;g+=a.partSize,x++){let m=n.slice(d.offset+g,d.offset+Math.min(d.size,g+a.partSize)),p;for(let M=0;M<3;M++)try{p=await Ge("/admin/portable/imports/"+a.id+"/files/"+h+"/parts/"+x,{method:"PUT",body:m,signal:t,headers:{"Content-Type":"application/octet-stream"}});break}catch(v){if(v.name==="AbortError"||v.status&&v.status<500||M===2)throw v}f.push(p),o+=m.size,e("\u30D5\u30A1\u30A4\u30EB\u3092\u9001\u4FE1\u4E2D "+Math.round(o/Math.max(1,l)*100)+"%\uFF08"+(h+1)+"/"+s.media.length+"\uFF09")}await Ge("/admin/portable/imports/"+a.id+"/files/"+h+"/finish",{method:"POST",body:JSON.stringify({parts:f}),signal:t})}return checkModelAbort(t),e({text:"\u5FA9\u5143\u3092\u78BA\u5B9A\u3057\u3066\u3044\u307E\u3059\u2026",canCancel:!1}),c=!0,await Ge("/admin/portable/imports/"+a.id+"/commit",{method:"POST",body:"{}"})}catch(h){throw c||await Ge("/admin/portable/imports/"+a.id,{method:"DELETE"}).catch(()=>{}),h.name==="AbortError"?Error("\u5FA9\u5143\u3092\u4E2D\u65AD\u3057\u307E\u3057\u305F\u3002\u5143\u306E\u5185\u5BB9\u306F\u5909\u66F4\u3057\u3066\u3044\u307E\u305B\u3093\u3002"):h}}function fd(i){let e=new Map;return{url(t){let n=i.manifest.media.find(s=>s.key===t);if(!n?.type.startsWith("image/"))return null;if(!e.has(t)){let s=i.byName.get(n.name);e.set(t,URL.createObjectURL(i.file.slice(s.offset,s.offset+s.size,n.type)))}return e.get(t)},dispose(){for(let t of e.values())URL.revokeObjectURL(t)}}}function xl(i){let e=document.createElement("a");e.href="/api/admin/portable/export"+(i?"/"+i:""),e.download="",document.body.append(e),e.click(),e.remove()}var Uv=[{id:"demo-tree",title:"\u3010\u30C7\u30E2\u3011\u91CD\u306D\u3066\u98FE\u308B\u30DF\u30CB\u30C4\u30EA\u30FC",author:"SPOOL\u30C7\u30E2",comment:"\u5C0F\u3055\u306A\u673A\u306B\u3082\u98FE\u308C\u308B\u3088\u3046\u306B\u3001\u5927\u304D\u3055\u306E\u9055\u3046\u7DD1\u306E\u5186\u3059\u3044\u30923\u6BB5\u306B\u91CD\u306D\u307E\u3057\u305F\u3002",color:"#40866b",kind:"tree"},{id:"demo-star",title:"\u3010\u30C7\u30E2\u3011\u661F\u306E\u30AA\u30FC\u30CA\u30E1\u30F3\u30C8",author:"SPOOL\u30C7\u30E2",comment:"\u7A93\u8FBA\u306B\u98FE\u308B\u661F\u3092\u30A4\u30E1\u30FC\u30B8\u3057\u307E\u3057\u305F\u3002\u5C11\u3057\u539A\u307F\u3092\u3064\u3051\u3066\u3001\u6A2A\u304B\u3089\u3082\u5F62\u3092\u697D\u3057\u3081\u308B\u3088\u3046\u306B\u3057\u3066\u3044\u307E\u3059\u3002",color:"#d8a946",kind:"star"},{id:"demo-gift",title:"\u3010\u30C7\u30E2\u3011\u30D7\u30EC\u30BC\u30F3\u30C8\u306E\u5C0F\u7269\u30B1\u30FC\u30B9",author:"SPOOL\u30C7\u30E2",comment:"\u8D64\u3044\u7BB1\u306B\u91D1\u8272\u306E\u30EA\u30DC\u30F3\u3092\u5341\u5B57\u306B\u304B\u3051\u307E\u3057\u305F\u3002\u4ECA\u56DE\u306F\u30D7\u30EC\u30BC\u30F3\u30C8\u7BB1\u306E\u5916\u89B3\u3092\u5F62\u306B\u3057\u3066\u3044\u307E\u3059\u3002",color:"#bf655c",kind:"gift"},{id:"demo-tree-snow",title:"\u3010\u30C7\u30E2\u3011\u96EA\u8272\u306E\u30DF\u30CB\u30C4\u30EA\u30FC",author:"SPOOL\u30C7\u30E2",comment:"\u96EA\u304C\u679D\u306B\u7A4D\u3082\u3063\u305F\u671D\u3092\u601D\u3044\u6D6E\u304B\u3079\u3066\u3001\u30C4\u30EA\u30FC\u5168\u4F53\u3092\u307B\u3093\u306E\u308A\u7DD1\u304C\u304B\u3063\u305F\u767D\u306B\u3057\u307E\u3057\u305F\u3002",color:"#dde7e2",kind:"tree"},{id:"demo-star-red",title:"\u3010\u30C7\u30E2\u3011\u8D64\u3044\u661F\u306E\u30AA\u30FC\u30CA\u30E1\u30F3\u30C8",author:"SPOOL\u30C7\u30E2",comment:"\u30C4\u30EA\u30FC\u306E\u7DD1\u306B\u6620\u3048\u308B\u3088\u3046\u306B\u3001\u661F\u3092\u6E29\u304B\u307F\u306E\u3042\u308B\u8D64\u306B\u3057\u307E\u3057\u305F\u3002",color:"#c85650",kind:"star"},{id:"demo-gift-blue",title:"\u3010\u30C7\u30E2\u3011\u9752\u3044\u30D7\u30EC\u30BC\u30F3\u30C8\u30B1\u30FC\u30B9",author:"SPOOL\u30C7\u30E2",comment:"\u51AC\u306E\u7A7A\u3092\u601D\u308F\u305B\u308B\u9752\u3044\u7BB1\u306B\u3001\u6DE1\u3044\u91D1\u8272\u306E\u30EA\u30DC\u30F3\u3092\u5408\u308F\u305B\u307E\u3057\u305F\u3002",color:"#5b8eb6",kind:"gift"},{id:"demo-tree-mint",title:"\u3010\u30C7\u30E2\u3011\u30DF\u30F3\u30C8\u8272\u306E\u30DF\u30CB\u30C4\u30EA\u30FC",author:"SPOOL\u30C7\u30E2",comment:"\u30DF\u30F3\u30C8\u8272\u306E\u679D\u306E\u4E0B\u304B\u3089\u3001\u8336\u8272\u3044\u5E79\u304C\u5C11\u3057\u3060\u3051\u306E\u305E\u304F\u5F62\u306B\u3057\u307E\u3057\u305F\u3002",color:"#7ebaa3",kind:"tree"},{id:"demo-star-silver",title:"\u3010\u30C7\u30E2\u3011\u30B7\u30EB\u30D0\u30FC\u306E\u661F\u98FE\u308A",author:"SPOOL\u30C7\u30E2",comment:"\u661F\u306E\u89D2\u3092\u5C11\u3057\u4E38\u3081\u307E\u3057\u305F\u3002\u5411\u304D\u3092\u5909\u3048\u308B\u3068\u3001\u9280\u8272\u306E\u7E01\u306B\u6CBF\u3063\u3066\u660E\u308B\u3044\u9762\u304C\u79FB\u308A\u307E\u3059\u3002",color:"#9caebb",kind:"star"},{id:"demo-gift-lavender",title:"\u3010\u30C7\u30E2\u3011\u30E9\u30D9\u30F3\u30C0\u30FC\u306E\u5C0F\u7269\u30B1\u30FC\u30B9",author:"SPOOL\u30C7\u30E2",comment:"\u3084\u308F\u3089\u304B\u306A\u7D2B\u8272\u306E\u7BB1\u306B\u3001\u3075\u305F\u3092\u5C11\u3057\u5F35\u308A\u51FA\u3055\u305B\u3066\u30D7\u30EC\u30BC\u30F3\u30C8\u3089\u3057\u3044\u8F2A\u90ED\u3092\u3064\u3051\u307E\u3057\u305F\u3002",color:"#9c86b8",kind:"gift"},{id:"demo-star-copper",title:"\u3010\u30C7\u30E2\u3011\u9285\u8272\u306E\u661F\u98FE\u308A",author:"SPOOL\u30C7\u30E2",comment:"\u843D\u3061\u7740\u3044\u305F\u9285\u8272\u3092\u9078\u3073\u307E\u3057\u305F\u3002\u6B63\u9762\u304B\u3089\u898B\u308B\u3068\u3001\u4E94\u3064\u306E\u3068\u304C\u3063\u305F\u5148\u304C\u304F\u3063\u304D\u308A\u898B\u3048\u307E\u3059\u3002",color:"#b47c4c",kind:"star"}];async function Ap(i,e){let t=document.createElement("canvas");t.width=t.height=720;let n=t.getContext("2d");if(n.fillStyle=e?"#e8e1d4":"#e9eee8",n.fillRect(0,0,720,720),n.fillStyle="#00000015",n.beginPath(),n.ellipse(360,540,155,25,0,0,Math.PI*2),n.fill(),n.fillStyle=i.color,n.strokeStyle="#f1d690",n.lineWidth=18,i.kind==="tree"){n.fillStyle="#8a6345",n.fillRect(338,445,44,95),n.fillStyle=i.color;for(let s=0;s<3;s++){let r=455-s*100,a=170-s*38;n.beginPath(),n.moveTo(360,r-190),n.lineTo(360+a,r+20),n.lineTo(360-a,r+20),n.closePath(),n.fill(),n.strokeStyle="#ffffff20",n.lineWidth=3,n.stroke()}}else if(i.kind==="star"){n.beginPath();for(let s=0;s<10;s++){let r=-Math.PI/2+s*Math.PI/5,a=s%2?90:195,o=360+Math.cos(r)*a,c=345+Math.sin(r)*a;s?n.lineTo(o,c):n.moveTo(o,c)}n.closePath(),n.fill(),n.stroke()}else n.fillRect(210,270,300,265),n.fillStyle="#d88980",n.fillRect(195,245,330,45),n.fillStyle="#edcf86",n.fillRect(336,245,48,290),n.fillRect(210,360,300,40),n.strokeStyle="#edcf86",n.lineWidth=17,n.beginPath(),n.ellipse(316,216,46,24,-.5,0,Math.PI*2),n.ellipse(404,216,46,24,.5,0,Math.PI*2),n.stroke();return n.fillStyle="#284b3b",n.font="bold 22px sans-serif",n.textAlign="center",n.fillText("SPOOL / DEMO",360,70),n.font="19px sans-serif",n.fillText(e?"\u30C7\u30E2\u7528\u30A4\u30E1\u30FC\u30B8 \xB7 \u5B9F\u7269\u5199\u771F\u3067\u306F\u3042\u308A\u307E\u305B\u3093":"\u30E2\u30C7\u30EB\u306E\u30A4\u30E1\u30FC\u30B8",360,640),new Promise(s=>t.toBlob(s,"image/png"))}let viewerModule, viewerAttempt = 0;
function loadViewer() {
  if (!viewerModule) {
    const url = new URL("./viewer.js", import.meta.url);
    if(typeof __EVENT_VIEWER_VERSION__==="string")url.searchParams.set("v",__EVENT_VIEWER_VERSION__);
    // A failed dynamic import stays cached for the same URL in some browsers.
    if (viewerAttempt) url.searchParams.set("retry", String(viewerAttempt));
    viewerModule = import(url.href).catch(() => {
      viewerAttempt++;
      viewerModule = null;
      throw Error("3D表示を読み込めませんでした。通信状態を確認して、もう一度お試しください。");
    });
  }
  return viewerModule;
}
async function localModel(work) {
  if (!work.isDemo || work.model?.files) return work.model;
  const {createDemoModel} = await loadViewer();
  if (!work.model?.files) work.model = createDemoModel(Uv.find(demo => demo.id === work.id));
  return work.model;
}
const demoPhotos=new Map();
function demoPhotoPair(demo){
  if(!demoPhotos.has(demo.id)){
    const pair=Promise.all([Ap(demo,true),Ap(demo,false)]).catch(error=>{
      demoPhotos.delete(demo.id);
      throw error;
    });
    demoPhotos.set(demo.id,pair);
  }
  return demoPhotos.get(demo.id);
}
async function Ta(include=()=>true){
  return Promise.all(Uv.flatMap((demo,index)=>include(demo) ? [demoPhotoPair(demo).then(([realPhoto,modelPhoto])=>({
    id:demo.id,title:demo.title,author:demo.author,comment:demo.comment,
    createdAt:Date.UTC(2026,10,15,0,0,index),realPhoto,modelPhoto,
    model:{root:demo.id+".gltf"},isDemo:true,version:1
  }))] : []));
}
var mi=i=>document.querySelector(i),ds=(i,e)=>{let t=document.createElement("button");return t.type="button",t.className="secondary",t.textContent=i,t.addEventListener("click",async()=>{t.disabled=!0;try{await e()}catch(n){mi("#admin-error").textContent=n.message}finally{t.disabled=!1}}),t},Ni=i=>{let e=document.createElement("p");return e.textContent=i,e};function qh(i,e,t,n,s={}){let r=document.createElement("dialog");r.className="compare-dialog";let a=document.createElement("h2");a.textContent=i;let o=structuredClone(t||{});(o.assets||o.isDemo)&&(o.visibility="hidden");for(let[p,M]of Object.entries(o))/^(works|visibility)\//.test(p)&&M&&typeof M=="object"&&(M.visibility="hidden");let c=ld(e,o,s),l=Ni("\u8272\u306E\u4ED8\u3044\u305F\u884C\u304C\u5909\u66F4\u7B87\u6240\u3067\u3059\u3002\u4F5C\u54C1\u306F\u975E\u516C\u958B\u3067\u5FA9\u5143\u3057\u307E\u3059\u3002");l.setAttribute("role","status");let h=!1,u,d=!1,f=ds("\u9589\u3058\u308B",()=>{if(h){d&&u.abort();return}r.close()}),g=p=>{let M=typeof p=="string"?{text:p}:p;l.textContent=M.text,M.canCancel===!1&&(d=!1,f.disabled=!0)},x=ds("\u3053\u306E\u5185\u5BB9\u3067\u5FA9\u5143",async()=>{if(confirm("\u6BD4\u8F03\u3057\u305F\u5185\u5BB9\u3067\u5FA9\u5143\u3057\u307E\u3059\u304B\uFF1F")){h=!0,u=new AbortController,d=!!s.cancellable,f.textContent=d?"\u5FA9\u5143\u3092\u4E2D\u65AD":"\u5FA9\u5143\u4E2D\u2026",f.disabled=!d;try{let p=await n(g,u.signal);l.textContent=p?.conflicts?.length?"\u4E00\u90E8\u306E\u9805\u76EE\u306F\u540C\u6642\u66F4\u65B0\u306E\u305F\u3081\u5FA9\u5143\u3057\u3066\u3044\u307E\u305B\u3093\u3002\u5185\u5BB9\u3092\u518D\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002":"\u5FA9\u5143\u3057\u307E\u3057\u305F\u3002",x.hidden=!0}catch(p){throw l.textContent=p.message,p}finally{h=!1,f.disabled=!1,f.textContent="\u9589\u3058\u308B"}}}),m=document.createElement("div");return m.className="dialog-footer",m.append(f,x),r.append(a,c,l,m),document.body.append(r),r.addEventListener("cancel",p=>{h&&(p.preventDefault(),d&&u.abort())}),r.addEventListener("close",()=>{s.dispose?.(),r.remove()},{once:!0}),r.showModal(),r}async function Yh(i){let e=mi("#admin-trash-list"),{items:t}=await Ge("/admin/trash");e.replaceChildren(),t.length||e.append(Ni("\u524A\u9664\u3057\u305F\u4F5C\u54C1\u306F\u3042\u308A\u307E\u305B\u3093\u3002"));let n=await Ta();for(let s of t){let r={...n.find(o=>o.id===s.id),...s},a=document.createElement("article");a.className="admin-work-row",a.append(Ni((r.title||r.id)+" \uFF0F \u4F5C\u8005\uFF1A"+(r.author||"\u672A\u767B\u9332")),Ni(r.deletedAt?new Date(r.deletedAt).toLocaleString("ja-JP"):""),ds("\u975E\u516C\u958B\u3067\u5FA9\u5143",async()=>{await Ge("/admin/trash/"+r.id+"/restore",{method:"POST",body:"{}"}),await i(),await Yh(i)})),e.append(a)}}var Bv={work_create:"\u4F5C\u54C1\u6295\u7A3F",work_edit:"\u4F5C\u54C1\u7DE8\u96C6",work_delete:"\u4F5C\u54C1\u524A\u9664",work_restore:"\u4F5C\u54C1\u5FA9\u5143",history_restore:"\u5C65\u6B74\u304B\u3089\u5FA9\u5143",visibility:"\u516C\u958B\u72B6\u614B\u306E\u5909\u66F4",reaction_settings:"\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u8A2D\u5B9A",event_content:"\u30A4\u30D9\u30F3\u30C8\u5185\u5BB9",backup_create:"\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u4F5C\u6210",backup_restore:"\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u5FA9\u5143",portable_restore:"\u30D5\u30A1\u30A4\u30EB\u304B\u3089\u5FA9\u5143"};async function Cp(i){if(!i?.isDemo||i.assets)return{value:i,urls:[]};let e=(await Ta()).find(r=>r.id===i.id);if(!e)return{value:i,urls:[]};await localModel(e);let t="demo-original/"+i.id+"/",n=URL.createObjectURL(e.realPhoto),s=URL.createObjectURL(e.modelPhoto);return{value:{...e,...i,assets:e.model.files.map(r=>r.name),root:e.model.root,uploadPrefix:t},urls:[n,s],resolve:r=>r===t+"real"?n:r===t+"image"?s:null}}async function Rp(i,cursor=""){let{events:e,next}=await Ge("/admin/audit"+(cursor?"?before="+encodeURIComponent(cursor):"")),t=mi("#admin-audit-list");if(cursor)t.querySelector(".older-events")?.remove();else t.replaceChildren();void 0,e.length||t.append(Ni("\u5909\u66F4\u5C65\u6B74\u306F\u307E\u3060\u3042\u308A\u307E\u305B\u3093\u3002"));for(let n of e){let s=document.createElement("details");s.className="audit-row admin-fold";let r=document.createElement("summary");r.textContent=(Bv[n.action]||n.action)+" \uFF0F "+new Date(n.at).toLocaleString("ja-JP"),s.append(r,Ni(n.role+" \uFF0F "+n.actor),Ni(n.details.title||n.target)),n.details.before&&s.append(ds("\u6BD4\u8F03\u30FB\u5FA9\u5143",async()=>{let a=await Ge("/admin/history/"+n.id),o=await Cp(a.current),c=await Cp(a.event.details.before);qh("\u5909\u66F4\u524D\u306E\u5185\u5BB9\u3068\u6BD4\u8F03",o.value,c.value,async()=>{let l=await Ge("/admin/history/"+n.id+"/restore",{method:"POST",body:JSON.stringify({expectedRevision:a.expectedRevision})});return await i(),l},{currentMedia:o.resolve,nextMedia:c.resolve,dispose:()=>[...o.urls,...c.urls].forEach(l=>URL.revokeObjectURL(l))})})),t.append(s)}if(next){const more=ds("以前の100件を表示",()=>Rp(i,next));more.classList.add("older-events");t.append(more)}}async function Gc(i){let e=mi("#admin-backup-list"),{items:t}=await Ge("/admin/backups");e.replaceChildren();for(let n of t){let s=document.createElement("details");s.className="audit-row admin-fold";let r=document.createElement("summary");r.textContent=new Date(n.at).toLocaleString("ja-JP")+" \uFF0F "+n.count+"\u9805\u76EE",s.append(r,ds("\u5185\u5BB9\u3092\u6BD4\u8F03\u30FB\u5FA9\u5143",async()=>{let[a,o]=await Promise.all([Ge("/admin/backups/"+n.id),Ge("/admin/backup-current")]);qh("\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u3092\u5FA9\u5143",o.records,a.records,async()=>{let c=await Ge("/admin/backups/"+n.id+"/restore",{method:"POST",body:JSON.stringify({expected:o.records})});return await i(),c})}),ds("\u30D5\u30A1\u30A4\u30EB\u8FBC\u307F\u3067\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9",()=>xl(n.id)),ds("\u8A18\u9332\u306E\u307F\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9",async()=>{let a=await Ge("/admin/backups/"+n.id),o=URL.createObjectURL(new Blob([JSON.stringify(a,null,2)],{type:"application/json"})),c=document.createElement("a");c.href=o,c.download="spool-backup-"+n.id+".json",c.click(),setTimeout(()=>URL.revokeObjectURL(o),1e3)})),e.append(s)}t.length||e.append(Ni("\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u306F\u307E\u3060\u3042\u308A\u307E\u305B\u3093\u3002"))}function Ip(i){mi("#portable-export").addEventListener("click",()=>xl()),mi("#portable-file").addEventListener("change",async e=>{let t=mi("#portable-progress"),n=e.currentTarget;n.disabled=!0;try{t.textContent="\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u3092\u78BA\u8A8D\u3057\u3066\u3044\u307E\u3059\u2026";const file=n.files[0];
if(file && /\.json$/i.test(file.name)){
  if(file.size>3*1024*1024)throw Error("JSONは3MB以内で選んでください。");
  const backup=JSON.parse(await file.text());
  if(backup?.scope!=="same-site"||!backup.records||typeof backup.records!=="object")throw Error("SPOOLの記録バックアップを選んでください。");
  const current=await Ge("/admin/backup-current");
  qh("JSONから復元",current.records,backup.records,async()=>{
    const result=await Ge("/admin/restore-json",{method:"POST",body:JSON.stringify({backup,expected:current.records})});
    await i();await Gc(i);return result;
  });
  t.textContent="差分を確認してください。";return;
}
let s=await ud(n.files[0]),r=fd(s),a=await Ge("/admin/backup-current");t.textContent=s.manifest.media.length+"\u30D5\u30A1\u30A4\u30EB\u306E\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7\u3092\u9078\u629E\u3057\u307E\u3057\u305F\u3002\u6BD4\u8F03\u753B\u9762\u3067\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002",qh("\u30D5\u30A1\u30A4\u30EB\u304B\u3089\u5FA9\u5143",a.records,s.manifest.records,async(o,c)=>{let l=await dd(s,o,c);return await i(),await Gc(i),t.textContent=l.conflicts?.length?"\u4E00\u90E8\u306E\u9805\u76EE\u306B\u7AF6\u5408\u304C\u3042\u308A\u307E\u3059\u3002\u5FA9\u5143\u7D50\u679C\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002":"\u30D5\u30A1\u30A4\u30EB\u304B\u3089\u5FA9\u5143\u3057\u307E\u3057\u305F\u3002",l},{cancellable:!0,nextMedia:o=>r.url(o),dispose:()=>r.dispose()})}catch(s){t.textContent=s.message}finally{n.disabled=!1,n.value=""}}),mi("#backup-create").addEventListener("click",async e=>{let t=e.currentTarget;t.disabled=!0;try{await Ge("/admin/backups",{method:"POST",body:"{}"}),await Gc(i)}catch(n){mi("#admin-error").textContent=n.message}finally{t.disabled=!1}})}var lr;function kv(){return lr||(lr=new Promise((i,e)=>{let t=indexedDB.open("spool-editor-drafts",1);t.onupgradeneeded=()=>t.result.createObjectStore("drafts"),t.onsuccess=()=>{let n=t.result;n.onversionchange=()=>{n.close(),lr=null},i(n)},t.onerror=()=>e(t.error),t.onblocked=()=>e(Error("\u5225\u306E\u30BF\u30D6\u3092\u9589\u3058\u3066\u304B\u3089\u518D\u8A66\u884C\u3057\u3066\u304F\u3060\u3055\u3044\u3002"))}).catch(i=>{throw lr=null,i}),lr)}async function Wc(i,e,t){let n=await kv();return new Promise((s,r)=>{let a=n.transaction("drafts",i==="get"?"readonly":"readwrite"),o=a.objectStore("drafts"),c=i==="get"?o.get(e):i==="delete"?o.delete(e):o.put(t,e);a.oncomplete=()=>s(c.result),a.onerror=a.onabort=()=>r(a.error||Error("\u4E0B\u66F8\u304D\u306E\u4FDD\u5B58\u51E6\u7406\u3092\u5B8C\u4E86\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002"))})}var zv=()=>Ie.user?.id||"local";function Xc(i,{key:e,extra:t,restoreExtra:n}={}){let s="",r=!1,a,o=Promise.resolve(),c=0,l=!1,h=!1,u=!1,d=()=>zv()+":"+i.id+":"+(e?.()||"new"),f=()=>({values:[...i.elements].filter(y=>y.id&&!["button","submit","file"].includes(y.type)).map(y=>({id:y.id,value:y.type==="checkbox"?y.checked:y.value})),files:[...i.querySelectorAll("input[type=file]")].map(y=>({id:y.id,files:[...y.files]})),extra:t?.()}),g=()=>{let y=f();return JSON.stringify({...y,files:y.files.map(R=>({id:R.id,files:R.files.map(L=>[L.name,L.size,L.lastModified])}))})},x=document.createElement("p");x.className="draft-status",x.setAttribute("role","status");let m=document.createElement("div");m.className="draft-tools";let p=document.createElement("button");p.type="button",p.className="secondary",p.textContent="\u4E0B\u66F8\u304D\u3092\u5FA9\u5143",p.hidden=!0;let M=document.createElement("button");M.type="button",M.className="secondary",M.textContent="\u4E0B\u66F8\u304D\u3092\u524A\u9664",M.hidden=!0,m.append(p,M,x),i.prepend(m);let v=(y,R)=>y===c&&R===d(),w=y=>o=o.catch(()=>{}).then(y);function I(){p.disabled=M.disabled=h||i.dataset.editPhase==="saving"}i.addEventListener("editstate",I);function E(y){u=!0,x.textContent=y,i.dataset.editPhase!=="saving"&&ut(i,"error",y)}function P(y=!1){let R=c,L=d(),k=f();return w(async()=>{if(!(!y&&!v(R,L)))try{if(await Wc("put",L,k),!v(R,L))return;u=!1,x.textContent="\u4E0B\u66F8\u304D\u3092\u3053\u306E\u30D6\u30E9\u30A6\u30B6\u30FC\u306B\u4FDD\u5B58\u3057\u307E\u3057\u305F",i.dataset.editPhase!=="saving"&&ut(i,"draft"),p.hidden=M.hidden=!1}catch{v(R,L)&&E("\u4E0B\u66F8\u304D\u3092\u4FDD\u5B58\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u5165\u529B\u5185\u5BB9\u3092\u30B3\u30D4\u30FC\u3057\u3066\u304B\u3089\u9589\u3058\u3066\u304F\u3060\u3055\u3044\u3002")}})}function O(y,R,{applied:L=!1}={}){return w(async()=>{let k=!1;try{await Wc("delete",R),u=!1}catch{k=!0}if(v(y,R)){if(k){L?(x.textContent="\u4FDD\u5B58\u306F\u5B8C\u4E86\u3057\u307E\u3057\u305F\u304C\u3001\u4E0B\u66F8\u304D\u3092\u524A\u9664\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002",ut(i,"applied")):E("\u4E0B\u66F8\u304D\u3092\u524A\u9664\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u518D\u8A66\u884C\u3057\u3066\u304F\u3060\u3055\u3044\u3002");return}p.hidden=M.hidden=!0,x.textContent="",(L||i.dataset.editPhase!=="saving")&&ut(i,L?"applied":r?"editing":"clean")}})}function S(){if(l)return;let y=++c,R=d();r=g()!==s,clearTimeout(a),r?(ut(i,"editing"),x.textContent="\u672A\u4FDD\u5B58\u306E\u5909\u66F4\u304C\u3042\u308A\u307E\u3059",a=setTimeout(()=>P(),400)):(ut(i,"clean"),x.textContent="",O(y,R))}for(let y of["input","change","draftchange"])i.addEventListener(y,S);return p.addEventListener("click",async()=>{if(h||i.dataset.editPhase==="saving"||r&&!confirm("\u73FE\u5728\u306E\u5165\u529B\u3092\u4E0B\u66F8\u304D\u3067\u7F6E\u304D\u63DB\u3048\u307E\u3059\u304B\uFF1F"))return;h=!0,p.disabled=M.disabled=!0,clearTimeout(a);let y=++c,R=d();try{await o.catch(()=>{});let L=await Wc("get",R);if(!v(y,R)||i.dataset.editPhase==="saving")return;if(!L){p.hidden=M.hidden=!0,x.textContent="\u4FDD\u5B58\u3055\u308C\u305F\u4E0B\u66F8\u304D\u306F\u3042\u308A\u307E\u305B\u3093\u3002";return}l=!0;for(let k of L.values){let z=document.getElementById(k.id);z&&i.contains(z)&&(z.type==="checkbox"?z.checked=k.value:z.value=k.value)}for(let k of L.files){let z=document.getElementById(k.id);if(!z||!i.contains(z))continue;let G=new DataTransfer;k.files.forEach(X=>G.items.add(X)),z.files=G.files,z.dispatchEvent(new Event("change",{bubbles:!0}))}n?.(L.extra),l=!1,S(),i.dispatchEvent(new Event("draftrestored")),x.textContent="\u4E0B\u66F8\u304D\u3092\u5FA9\u5143\u3057\u307E\u3057\u305F\u3002\u6DFB\u4ED8\u30D5\u30A1\u30A4\u30EB\u3068\u30D7\u30EC\u30D3\u30E5\u30FC\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002"}catch{v(y,R)&&E("\u4E0B\u66F8\u304D\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u518D\u8A66\u884C\u3057\u3066\u304F\u3060\u3055\u3044\u3002")}finally{l=!1,h=!1,I()}}),M.addEventListener("click",async()=>{if(h||i.dataset.editPhase==="saving"||!confirm("\u4FDD\u5B58\u3057\u305F\u4E0B\u66F8\u304D\u3092\u524A\u9664\u3057\u307E\u3059\u304B\uFF1F"))return;h=!0,p.disabled=M.disabled=!0,clearTimeout(a);let y=++c,R=d();try{await O(y,R),v(y,R)&&!u&&(x.textContent="\u4E0B\u66F8\u304D\u3092\u524A\u9664\u3057\u307E\u3057\u305F")}finally{h=!1,I()}}),{get dirty(){return r},async reset(){let y=++c,R=d();clearTimeout(a),s=g(),r=!1,x.textContent="",ut(i,"clean");try{await o.catch(()=>{});let L=await Wc("get",R);if(!v(y,R))return;p.hidden=M.hidden=!L,L&&(x.textContent="\u4FDD\u5B58\u3055\u308C\u305F\u4E0B\u66F8\u304D\u304C\u3042\u308A\u307E\u3059")}catch{}},async clear(){let y=++c,R=d();clearTimeout(a),r=!1,s=g(),await O(y,R,{applied:!0})},confirmClose(){return r?confirm(u?"\u4E0B\u66F8\u304D\u3092\u4FDD\u5B58\u3067\u304D\u3066\u3044\u307E\u305B\u3093\u3002\u5165\u529B\u5185\u5BB9\u304C\u5931\u308F\u308C\u308B\u53EF\u80FD\u6027\u304C\u3042\u308A\u307E\u3059\u3002\u3053\u306E\u307E\u307E\u9589\u3058\u307E\u3059\u304B\uFF1F":"\u672A\u4FDD\u5B58\u306E\u5909\u66F4\u304C\u3042\u308A\u307E\u3059\u3002\u4E0B\u66F8\u304D\u3092\u6B8B\u3057\u3066\u9589\u3058\u307E\u3059\u304B\uFF1F")?(clearTimeout(a),P(!0),!0):!1:!0}}}var Pp=new Set;function qc(i){return Pp.add(i),i}window.addEventListener("beforeunload",i=>{[...Pp].some(e=>e.dirty)&&(i.preventDefault(),i.returnValue="")});var Aa=null,st=null,hr=null,Ui,Jn=null,Dp,Vv={award1Color:"#f7e6b9",award2Color:"#f4ded8",award3Color:"#deefdf"};function Yc(){return Object.fromEntries(Qn.map(([i,,e,t])=>{let n=document.querySelector(e);return[i,t==="color"?Vv[i]:t==="date"?n?.getAttribute("datetime")||"2026-12-13":t==="alt"?n?.getAttribute("alt")||"":t==="lines"?[...n.children].map(s=>s.textContent).join(`
`):n?.textContent||""]}))}function Ca(i){if(Array.isArray(i?.awards))return i.awards;let e={...Aa,...i?.fields};return[1,2,3].map(t=>({id:"award-"+t,name:e["award"+t+"Name"],lead:e["award"+t+"Lead"]||"",prize:e["award"+t+"Prize"]||"",note:e["award"+t+"Note"]||"",color:e["award"+t+"Color"],featured:t===1}))}function Op(i){document.querySelector(".event-award-grid").replaceChildren(...i.map(t=>{let n=document.createElement("div");n.className="event-award-entry"+(t.featured?" is-featured":""),n.dataset.awardId=t.id,n.style.background="linear-gradient(135deg,#ffffff77,transparent),"+t.color,n.style.borderColor="color-mix(in srgb,"+t.color+",#173f32 28%)";let s=document.createElement("dt");s.textContent=t.name;let r=document.createElement("dd");if(t.lead){let o=document.createElement("span");o.className="event-award-lead",o.textContent=t.lead,r.append(o)}let a=document.createElement("strong");if(a.textContent=t.prize,r.append(a),t.note){let o=document.createElement("small");o.textContent=t.note,r.append(o)}return n.append(s,r),n})),document.querySelector("#eventAwards").hidden=!i.length,document.querySelector("[data-event-jump=eventAwards]").hidden=!i.length}const defaultPoster=document.querySelector("[data-event-banner]");
const defaultPosterSrc=defaultPoster.src;
const defaultPosterSet=defaultPoster.srcset;
const defaultPosterAlt=defaultPoster.alt;
defaultPoster.addEventListener("load",()=>defaultPoster.parentElement.removeAttribute("data-poster-fallback"));
defaultPoster.addEventListener("error",()=>{
  if(defaultPoster.src!==defaultPosterSrc){
    defaultPoster.alt=defaultPosterAlt;
    displayPoster(defaultPosterSrc);
  }else{
    defaultPoster.parentElement.setAttribute("data-poster-fallback","");
  }
});
function displayPoster(url){
  const target=new URL(url,document.baseURI).href;
  const isDefault=target===defaultPosterSrc;
  defaultPoster.parentElement.toggleAttribute("data-custom-poster",!isDefault);
  const deadline=C("#event-deadline"),posterDeadline=C("[data-poster-deadline]");
  const hero=defaultPoster.parentElement;
  hero.toggleAttribute('data-updated-deadline',deadline.dateTime!=="2026-12-13");
  let stamp=hero.querySelector(".custom-deadline");
  if(!stamp){stamp=document.createElement("time");stamp.className="custom-deadline ornament-member";hero.append(stamp)}
  stamp.hidden=isDefault;stamp.dateTime=deadline.dateTime;stamp.textContent="締め切り："+deadline.textContent;
  const award=C(".event-award-entry"),prize=C("[data-poster-prize]");
  prize.hidden=!award;
  if(award)prize.textContent=award.querySelector("dt").textContent+"："+(award.querySelector(".event-award-lead")?.textContent||"")+award.querySelector("dd>strong").textContent;
  posterDeadline.dateTime=deadline.dateTime;
  posterDeadline.textContent=deadline.textContent.replace(/^\d{4}年/,"");
  if(!isDefault && defaultPoster.hasAttribute("srcset"))defaultPoster.removeAttribute("srcset");
  if(isDefault && defaultPoster.srcset!==defaultPosterSet)defaultPoster.srcset=defaultPosterSet;
  if(defaultPoster.src!==target)defaultPoster.src=target;
  if(isDefault){defaultPoster.width=2172;defaultPoster.height=724;}
  else{defaultPoster.removeAttribute("width");defaultPoster.removeAttribute("height");}
}
function updateEventPoster(poster){
  if(!poster){
    displayPoster(defaultPosterSrc);
    return;
  }
  const show=()=>{
    if(Ie.content.poster===poster)displayPoster("/api/event/poster?v="+encodeURIComponent(poster));
  };
  if(pendingGalleryMedia)pendingGalleryMedia.then(show,()=>{});
  else show();
}
function dr(i){Aa||=Yc();let e={...Aa,...i?.fields};for(let[t,,n,s,,r]of Qn){if(!(t in e)||r==="\u5404\u8CDE"&&Array.isArray(i?.awards))continue;let a=document.querySelector(n),o=e[t];
if(t==="galleryDescription" && o==="気になる作品を選ぶと、写真や3Dモデルを見られます。")o="";
if(a)if(s==="color")a.style.background="linear-gradient(135deg,#ffffff70,transparent),"+o;else if(s==="alt")a.setAttribute("alt",o);else if(s==="lines")a.replaceChildren(...o.split(`
`).filter(Boolean).map(c=>{let l=document.createElement("span");return l.textContent=c,l}));else if(s==="date"){a.dateTime=o;let[c,l,h]=o.split("-").map(Number),u=new Date(Date.UTC(c,l-1,h));a.textContent=c+"\u5E74"+l+"\u6708"+h+"\u65E5\uFF08"+["\u65E5","\u6708","\u706B","\u6C34","\u6728","\u91D1","\u571F"][u.getUTCDay()]+"\uFF09"}else a.textContent=o}Op(Ca(i));Ie.content=i||{fields:{},revision:""};updateEventPoster(Ie.content.poster)}function Kh(i){let e=document.createElement("details");e.className="award-edit-card",e.open=!1,e.dataset.awardId=i.id;let t=document.createElement("summary"),n=document.createElement("span");n.textContent=i.name,t.append(Wa(e,i.name),n),e.append(t);for(let[o,c,l]of[["name","\u8CDE\u540D",40],["lead","\u8AAC\u660E\uFF08\u4EFB\u610F\uFF09",80],["prize","\u7279\u5178\u30FB\u5185\u5BB9",80],["note","\u88DC\u8DB3\uFF08\u4EFB\u610F\uFF09",300],["color","\u80CC\u666F\u8272",7]]){let h=document.createElement("label");h.className="content-field";let u=document.createElement("span");u.textContent=c;let d=document.createElement(o==="note"?"textarea":"input");d.tagName==="INPUT"&&(d.type=o==="color"?"color":"text"),d.dataset.awardKey=o,d.value=i[o]||"",d.maxLength=l,d.required=o==="name"||o==="color",d.setAttribute("aria-label",c),o==="name"&&d.addEventListener("input",()=>n.textContent=d.value||"\u65B0\u3057\u3044\u8CDE"),h.append(u,d),e.append(h)}let s=document.createElement("label");s.className="award-featured";let r=document.createElement("input");r.type="checkbox",r.dataset.awardKey="featured",r.checked=!!i.featured,s.append(r,document.createTextNode("\u7279\u5178\u306E\u6587\u5B57\u3092\u5927\u304D\u304F\u5F37\u8ABF\u3059\u308B")),e.append(s);let a=document.createElement("div");a.className="award-editor-actions";for(let[o,c]of[["\u3053\u306E\u8CDE\u3092\u524A\u9664",()=>e.remove()]]){let l=document.createElement("button");l.type="button",l.className="secondary",l.textContent=o,l.addEventListener("click",c),a.append(l)}return e.append(a),e}function Fp(){Aa||=Yc();let i=document.querySelector("#event-content-form"),e=i.querySelector("#event-content-fields");e.replaceChildren();for(let t of[...new Set(Qn.map(n=>n[5]))]){let n=document.createElement("details");n.className="content-group",n.open=!1;let s=document.createElement("summary");if(s.textContent=t==="\u6848\u5185"?"\u57FA\u672C\u60C5\u5831":t,n.append(s),t==="\u5404\u8CDE"){let r=document.createElement("div");r.id="award-editor-list",r.replaceChildren(...Ca(Ie.content).map(Kh));let a=document.createElement("button");a.type="button",a.className="secondary",a.textContent="\u8CDE\u3092\u8FFD\u52A0",a.id="award-add",a.addEventListener("click",()=>{if(r.children.length>=20){i.querySelector("#event-content-error").textContent="\u8CDE\u306F\u6700\u592720\u4EF6\u3067\u3059\u3002";return}r.append(Kh({id:"award-"+crypto.randomUUID(),name:"\u65B0\u3057\u3044\u8CDE",lead:"",prize:"\u8FD1\u65E5\u516C\u958B",note:"",color:"#e7eee1",featured:!1}))}),n.append(r,a)}else for(let[r,a,,o,c]of Qn.filter(l=>l[5]===t)){let l=document.createElement("label");l.className="content-field";let h=document.createElement("span");h.textContent=a;let u=document.createElement(["textarea","lines"].includes(o)?"textarea":"input");u.tagName==="INPUT"&&(u.type=o==="alt"?"text":o),u.dataset.contentKey=r,u.value=Ie.content?.fields?.[r]??Aa[r],u.required=["date","color"].includes(o),u.maxLength=c,u.setAttribute("aria-label",a),l.append(h,u),n.append(l)}e.append(n)}i.querySelector("#event-poster-file").value="",i.querySelector("#event-content-error").textContent="",Ui?.reset()}function Zh(){let i=document.querySelector("#event-content-form"),e=Object.fromEntries([...i.querySelectorAll("[data-content-key]")].map(n=>[n.dataset.contentKey,n.value.trim()])),t=[...i.querySelectorAll(".award-edit-card")].map(n=>({id:n.dataset.awardId,...Object.fromEntries([...n.querySelectorAll("[data-award-key]")].map(s=>[s.dataset.awardKey,s.type==="checkbox"?s.checked:s.value.trim()]))}));return{fields:e,awards:t,revision:Ie.content?.revision||""}}function Hv(){if(!Jn)return null;if(Jn.award){let i=[...document.querySelectorAll(".event-award-entry")].find(e=>e.dataset.awardId===Jn.award);return i?.querySelector({name:"dt",lead:".event-award-lead",prize:"dd>strong",note:"small"}[Jn.key]||"dt")||i}return Jn.poster?document.querySelector("[data-event-banner]"):document.querySelector(Qn.find(i=>i[0]===Jn.key)?.[2]||"#main")}function Jh(i=!0){let e=Hv();if(e){for(let t=e.parentElement;t;t=t.parentElement)t.tagName==="DETAILS"&&(t.open=!0);document.querySelectorAll("[data-preview-changed]").forEach(t=>t.removeAttribute("data-preview-changed")),e.setAttribute("data-preview-changed",""),clearTimeout(Dp),Dp=setTimeout(()=>e.removeAttribute("data-preview-changed"),3500),i&&e.scrollIntoView({block:"center",behavior:"smooth"})}}function ur(){if(!st||!document.querySelector("#event-content-form").checkValidity())return;let e=Zh(),t=Ie.content;dr({...e,poster:t?.poster}),Ie.content=t;let n=document.querySelector("#event-poster-file").files[0];n?(n!==st.posterFile&&(st.posterURL&&URL.revokeObjectURL(st.posterURL),st.posterFile=n,st.posterURL=URL.createObjectURL(n)),displayPoster(st.posterURL)):displayPoster(st.savedPoster),document.querySelector("#live-editor-status").textContent="\u5909\u66F4\u7B87\u6240\u3092\u30D7\u30EC\u30D3\u30E5\u30FC\u3057\u3066\u3044\u307E\u3059",Jn&&!document.body.classList.contains("preview-only")&&Jh(!1)}function Gv(i=!0){if(!st||(clearTimeout(hr),!Ui?.confirmClose()))return;let e=st;st=null,e.anchor.replaceWith(e.form),document.body.classList.remove("live-editing","preview-only"),document.querySelector("#live-editor").hidden=!0,document.querySelector("#start-live-edit").hidden=!1,i&&(dr(e.saved),displayPoster(e.savedPoster)),e.posterURL&&URL.revokeObjectURL(e.posterURL),window.scrollTo(0,e.originalScroll),document.querySelectorAll("[data-live-selected]").forEach(t=>t.removeAttribute("data-live-selected"))}function Np(){if(st||!document.querySelector("#event-content-form").reportValidity())return;let i=document.querySelector("#event-content-form"),e=document.createComment("event editor form");i.before(e);let t=Ie.content;st={form:i,anchor:e,originalScroll:scrollY,previewScroll:scrollY,editScroll:scrollY,editorScroll:0,saved:{...t,fields:{...Yc()},awards:Ca(t).map(n=>({...n}))},savedPoster:document.querySelector("[data-event-banner]").src,posterURL:null,posterFile:null},Op(Ca(t)),ut(i,i.dataset.editPhase||"clean"),document.querySelector("#live-editor-cancel").textContent="\u53D6\u308A\u6D88\u3057\u3066\u7D42\u4E86",document.querySelector("#admin-panel").close(),document.querySelector("#live-editor-body").append(i),document.querySelector("#start-live-edit").hidden=!0,document.body.classList.add("live-editing","preview-only"),document.querySelector("#live-editor-toggle").textContent="\u7DE8\u96C6\u306B\u623B\u308B",document.querySelector("#live-editor").hidden=!1,ur(),requestAnimationFrame(()=>Jh()),document.querySelector("#live-editor-status").textContent="\u5185\u5BB9\u3092\u78BA\u8A8D\u3057\u3001\u300C\u4FDD\u5B58\u3057\u3066\u53CD\u6620\u300D\u3092\u62BC\u3057\u3066\u304F\u3060\u3055\u3044\u3002"}function Up(i,e){if(i){document.body.classList.remove("preview-only"),document.querySelector("#live-editor-toggle").textContent="\u5168\u753B\u9762\u3067\u30D7\u30EC\u30D3\u30E5\u30FC";for(let t=i;t;t=t.parentElement)t.tagName==="DETAILS"&&(t.open=!0);document.querySelectorAll("[data-live-selected]").forEach(t=>t.removeAttribute("data-live-selected")),e?.setAttribute("data-live-selected",""),i.focus({preventScroll:!0}),i.scrollIntoView({block:"center",behavior:"smooth"})}}function Bp(i){let e=document.querySelector("#event-content-form");new ResizeObserver(()=>document.body.style.setProperty("--preview-footer-height",document.querySelector("#live-editor").getBoundingClientRect().height+"px")).observe(document.querySelector("#live-editor")),Ui=qc(Xc(e,{extra:()=>Zh(),restoreExtra:t=>{if(t){for(let n of e.querySelectorAll("[data-content-key]"))n.value=t.fields?.[n.dataset.contentKey]??n.value;e.querySelector("#award-editor-list").replaceChildren(...(t.awards||[]).map(Kh))}}})),e.addEventListener("draftrestored",()=>ur()),document.querySelector("#admin-close").addEventListener("click",t=>{Ui.confirmClose()||t.stopImmediatePropagation()},!0),document.querySelector("#admin-panel").addEventListener("cancel",t=>{Ui.confirmClose()||t.preventDefault()}),document.querySelector("#live-editor-toggle").addEventListener("click",()=>{if(!document.body.classList.contains("preview-only")&&!e.reportValidity())return;st&&(document.body.classList.contains("preview-only")?st.previewScroll=scrollY:(st.editScroll=scrollY,st.editorScroll=document.querySelector("#live-editor-body").scrollTop));let t=document.body.classList.toggle("preview-only");document.querySelector("#live-editor-toggle").textContent=t?"\u7DE8\u96C6\u306B\u623B\u308B":"\u5168\u753B\u9762\u3067\u30D7\u30EC\u30D3\u30E5\u30FC",t&&ur(),st&&(window.scrollTo(0,t?st.previewScroll:st.editScroll),document.querySelector("#live-editor-body").scrollTop=st.editorScroll,t&&requestAnimationFrame(()=>Jh()))}),e.addEventListener("input",t=>{let n=t.target;n.dataset?.contentKey?Jn={key:n.dataset.contentKey}:n.closest?.(".award-edit-card")?Jn={award:n.closest(".award-edit-card").dataset.awardId,key:n.dataset.awardKey}:n.id==="event-poster-file"&&(Jn={poster:!0}),st&&(document.querySelector("#live-editor-cancel").textContent="\u53D6\u308A\u6D88\u3057\u3066\u7D42\u4E86",document.querySelector("#live-editor-status").textContent="\u672A\u4FDD\u5B58\u306E\u5909\u66F4\u304C\u3042\u308A\u307E\u3059",clearTimeout(hr),hr=setTimeout(ur,120))}),e.addEventListener("click",t=>{if(t.target.closest(".award-editor-actions,#award-add")){if(e.dispatchEvent(new Event("draftchange")),!st)return;clearTimeout(hr),hr=setTimeout(ur,0)}}),document.querySelector("#start-live-edit").addEventListener("click",Np);for(let t of["live-editor-close","live-editor-cancel"])document.querySelector("#"+t).addEventListener("click",()=>Gv(!0));document.addEventListener("click",t=>{if(!st||document.body.classList.contains("preview-only")||t.target.closest("#live-editor"))return;let n=t.target.closest(".event-award-entry");if(n){t.preventDefault(),t.stopPropagation();let s=[...e.querySelectorAll(".award-edit-card")].find(a=>a.dataset.awardId===n.dataset.awardId),r=t.target.closest("dt")?"name":t.target.closest(".event-award-lead")?"lead":t.target.closest("dd>strong")?"prize":t.target.closest("small")?"note":"name";Up(s?.querySelector("[data-award-key="+r+"]"),n);return}for(let[s,,r]of Qn.filter(a=>a[5]!=="\u5404\u8CDE")){let a=document.querySelector(r);if(a&&(a===t.target||a.contains(t.target))){t.preventDefault(),t.stopPropagation(),Up(s==="posterAlt"?e.querySelector("#event-poster-file"):e.querySelector("[data-content-key="+s+"]"),a);return}}},!0),e.addEventListener("submit",async t=>{if(t.preventDefault(),clearTimeout(hr),!st){Np();return}ur();let n=[t.submitter,document.querySelector("#event-content-save"),document.querySelector("#live-editor-save"),document.querySelector("#live-editor-close"),document.querySelector("#live-editor-cancel"),document.querySelector("#live-editor-toggle")].filter(Boolean);n.forEach(s=>s.disabled=!0),e.inert=!0,e.setAttribute("aria-busy","true"),ut(e,"saving");try{let s=Zh(),r=e.querySelector("#event-poster-file").files[0],a=JSON.stringify(s);if(r){let c=new FormData;c.set("metadata",a),c.set("poster",r),a=c}let o=await Ge("/settings/content",{method:"PUT",body:a});dr(o),e.querySelector("#event-poster-file").value="",st&&(st.posterURL&&URL.revokeObjectURL(st.posterURL),st.posterURL=null,st.posterFile=null,st.saved={...o,fields:{...Yc()},awards:Ca(o).map(c=>({...c}))},st.savedPoster=document.querySelector("[data-event-banner]").src,document.querySelector("#live-editor-status").textContent="\u4FDD\u5B58\u3057\u307E\u3057\u305F",document.querySelector("#live-editor-feedback").textContent="\u4FDD\u5B58\u3057\u307E\u3057\u305F",document.querySelector("#live-editor-cancel").textContent="\u7DE8\u96C6\u3092\u7D42\u4E86"),await Ui.clear(),i("\u30A4\u30D9\u30F3\u30C8\u5185\u5BB9\u3092\u4FDD\u5B58\u3057\u307E\u3057\u305F\u3002")}catch(s){e.querySelector("#event-content-error").textContent=s.message,ut(e,"error",s.message)}finally{e.inert=!1,e.removeAttribute("aria-busy"),n.forEach(s=>s.disabled=!1)}})}function kp(){return!Ui||Ui.confirmClose()}var Qh="spool-event-reactions-v2",Wv="spool-event-reactions-v1",Xv=Infinity,$h=0,fs=[{id:"like",icon:"\u2764\uFE0F",label:"\u3044\u3044\u306D",enabled:!0},{id:"idea",icon:"\u{1F4A1}",label:"\u30A2\u30A4\u30C7\u30A2\u304C\u7D20\u6575",enabled:!0},{id:"make",icon:"\u{1F381}",label:"\u307B\u3057\u3044\uFF01",enabled:!0}],gi={},Jc={},jh=new Map;
let reactionInvite=null;
const reactionIssues=new Map();
const reactionQueue=createReactionQueue({
 limit:()=>reactionInvite?Infinity:Xv,state:work=>reactionInvite||Xv===Infinity?{}:eu(work),
 send:(work,type)=>Ge("/works/"+work+"/reactions",{method:"POST",keepalive:true,signal:eventTimeout(20000),body:JSON.stringify(reactionInvite?{type,invite:reactionInvite}:{type})}),
 acknowledge:(work,result)=>{window.dispatchEvent(new CustomEvent("spool-reaction-saved",{detail:work}));reactionIssues.delete(work);Jc[work]=result.counts;gi[work]={until:result.until,batch:result.batch}},
 changed:Zc,
 failed:async(work,error,unsent)=>{
  window.dispatchEvent(new Event("spool-reaction-uncertain"));
  if(error.status===429)gi[work]={until:Date.now()+$h};
  const reason=error.name==='TimeoutError'||error instanceof TypeError?'保存結果を確認できませんでした。通信状態をご確認ください。':error.message;
  const message=reason+(unsent?' 残り'+unsent+'回は未送信です。':'');
  reactionIssues.set(work,message);Xt(message);
  const previous=Jc[work];
  try{
   const {counts}=await Ge("/reactions",{signal:eventTimeout(12000)});
   if(Jc[work]===previous){Jc[work]=counts[work]||{};Zc()}
  }catch{if(reactionIssues.get(work)===message){reactionIssues.set(work,message+' 最新件数を確認できませんでした。');Zc()}}
 }
});
window.addEventListener("beforeunload",event=>{if(reactionQueue.saving()){event.preventDefault();event.returnValue=""}});
const recoveryKey='spool-reaction-reload-v1';
window.addEventListener('pagehide',event=>{
  if(event.persisted||reactionInvite||Ie.mode!=='shared'||!Ie.user?.id||Xv!==Infinity)return;
  reactionQueue.handoff(rows=>{
    try{
      sessionStorage.setItem(recoveryKey,JSON.stringify({rows,actor:Ie.user.id,path:location.pathname,at:Date.now()}));
      return true;
    }catch{return false}
  });
});
function resumeReactions(){
  if(reactionInvite)return;
  let saved;
  try{
    saved=JSON.parse(sessionStorage.getItem(recoveryKey));
    sessionStorage.removeItem(recoveryKey);
  }catch{return}
  if(!saved||performance.getEntriesByType('navigation')[0]?.type!=='reload'||
     saved.path!==location.pathname||saved.actor!==Ie.user?.id||!Number.isFinite(saved.at)||
     Date.now()-saved.at>120000||Date.now()<saved.at||!Array.isArray(saved.rows))return;
  const enabled=new Set(fs.filter(t=>t.enabled).map(t=>t.id));
  let resumed=0,skipped=0;
  for(const row of saved.rows){
    if(!Array.isArray(row)||!Array.isArray(row[1]))continue;
    const [id,types]=row;
    const allowed=Xv===Infinity&&Un.some(w=>w.id===id&&w.visibility!=='hidden');
    const valid=allowed?types.filter(type=>enabled.has(type)):[];
    skipped+=types.length-valid.length;
    resumed+=valid.length;
    reactionQueue.resume(id,valid);
  }
  if(skipped)Xt(skipped+' 件は設定変更などにより再送できませんでした。');
  else if(resumed)Xt('未送信の '+resumed+' 件を保存しています。');
  // A keepalive request can finish after the initial snapshot.
  setTimeout(async()=>{
    const previous=Jc;
    const known=new Map(Object.entries(previous));
    try{
      const {counts}=await Ge('/reactions');
      if(previous!==Jc)return;
      for(const row of saved.rows){
        const id=Array.isArray(row)&&row[0];
        if(counts[id]&&Un.some(w=>w.id===id)&&!reactionQueue.remaining(id)&&Jc[id]===known.get(id))Jc[id]=counts[id];
      }
      Zc();
    }catch{/* Retain confirmed totals if the additional read is offline. */}
  },1500);
}
function reactionDisabled(work){return Ie.mode==="shared"?reactionQueue.full(work):Kc(work)>0}
function Ia(){if(Ie.mode!=="shared")try{let i=localStorage.getItem(Qh);if(i!==null){let e=JSON.parse(i);gi=e&&typeof e=="object"&&!Array.isArray(e)?e:{}}else{let e=JSON.parse(localStorage.getItem(Wv)||"{}");gi={};for(let[t,n]of Object.entries(e||{}))Array.isArray(n)&&(gi[t]={counts:Object.fromEntries(fs.map(s=>[s.id,n.includes(s.id)?1:0])),batch:0,until:0})}}catch{gi={}}}function eu(i){let e=gi[i];return e&&typeof e=="object"&&!Array.isArray(e)?e:{counts:{},batch:0,until:0}}function fr(i,e){let t=Ie.mode==="shared"?Jc[i]?.[e]:eu(i).counts?.[e];return (Number.isSafeInteger(t)&&t>=0?t:0)+(Ie.mode==="shared"?reactionQueue.pending(i,e):0)}function tu(i){return fs.filter(e=>e.enabled).reduce((e,t)=>e+fr(i,t.id),0)}function Kc(i){return reactionInvite?0:Math.max(0,Math.min($h,(eu(i).until||0)-Date.now()))}function reactionDisplay(node,label,work,type){
  const visible=Ie.canManage===true && !reactionInvite;
  const count=visible?fr(work,type):0;
  node.setAttribute("aria-label",visible?label+" "+count:label);
  let badge=node.querySelector(".reaction-count");
  if(visible){
    if(!badge){badge=document.createElement("span");badge.className="reaction-count";node.append(badge)}
    badge.textContent=String(count);
  }else badge?.remove();
  if(node.tagName==="BUTTON"){
    node.disabled=reactionDisabled(work);
    node.dataset.reacted=String(count>0);
  }
}
function pr(){document.querySelectorAll("[data-reaction-work]").forEach(i=>{let e=i.dataset.reactionWork,t=i.dataset.reaction,n=fs.find(r=>r.id===t);if(!n)return;reactionDisplay(i,n.label,e,t)}),document.querySelectorAll("[data-reaction-status]").forEach(i=>{let e=i.dataset.reactionStatus,t=Kc(e);const remaining=reactionQueue.remaining(e);const issue=remaining?"保存中 ・ 残り "+remaining+" 件":reactionIssues.get(e)||"";if(i.textContent!==issue)i.textContent=issue;t>0&&!jh.has(e)&&jh.set(e,setTimeout(()=>{jh.delete(e),Ia(),pr()},t+10))})}function Zc(){pr(),window.dispatchEvent(new Event("reactionschange"))}
function applyReactionCounts(counts,before){
  // A tap may have been confirmed after this read started. Never roll it back.
  const next={...counts};
  for(const [id,current] of Object.entries(Jc)){
    if(current!==before[id]||reactionQueue.remaining(id))next[id]=current;
  }
  Jc=next;
}
async function nu(reactions,before={...Jc}){
  if(Ie.mode!=="shared")return Ia();
  fs=Ie.reactions.types;
  applyReactionCounts((await initialData(reactions,"/reactions")).counts,before);
}
async function iu(){if(Ie.mode==="shared"){const before={...Jc};let[i,e]=await Promise.all([Ge("/session"),Ge("/reactions")]),t=JSON.stringify(fs)!==JSON.stringify(i.reactions.types);syncEventAdmin(i),Ie.reactions=i.reactions,applyReactionCounts(e.counts,before),t&&su(i.reactions.types),Zc()}}function su(i){fs=i,window.dispatchEvent(new Event("reactiontypeschange"))}Ia();function jc(i,e,t=!1){let n=document.createElement(t?"span":"div");n.className=t?"work-reactions reaction-summary":"work-reactions",n.setAttribute("role","group"),n.setAttribute("aria-label","\u4F5C\u54C1\u3078\u306E\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3");for(let s of fs.filter(r=>r.enabled)){let r=document.createElement(t?"span":"button");t||(r.type="button"),r.className=t?"reaction-total":"reaction-button",r.dataset.reactionWork=i,r.dataset.reaction=s.id;let a=document.createElement("span");a.textContent=s.icon,a.setAttribute("aria-hidden","true");let o=document.createElement("span");o.textContent=s.label;r.append(a);if(!t)r.append(o);reactionDisplay(r,s.label,i,s.id);t||r.addEventListener("click",async()=>{if(Ia(),reactionDisabled(i)){pr();return}if(Ie.mode==="shared"){reactionQueue.tap(i,s.id);return}let l=eu(i),h=l.until?0:l.batch||0,u={...l.counts||{},[s.id]:fr(i,s.id)+1},d={...gi,[i]:{counts:u,batch:h+1,until:h+1===Xv?Date.now()+$h:0}};try{localStorage.setItem(Qh,JSON.stringify(d)),gi=d,Zc()}catch{e("\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u3092\u4FDD\u5B58\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002")}}),n.append(r)}if(!t){let s=document.createElement("p");s.className="reaction-status",s.setAttribute("role","status"),s.dataset.reactionStatus=i;const group=document.createDocumentFragment();group.append(n,s);queueMicrotask(pr);return group}return n}window.addEventListener("storage",i=>{(i.key===Qh||i.key===null)&&(Ia(),Zc())});function zp(i){let e=i.querySelector("#background-picker"),t=i.querySelector("#background-hex"),n=["r","g","b"].map(c=>i.querySelector("#background-"+c)),s=i.querySelector("#background-swatch"),r=ru,a=0;function o(c,l){a++,r=ps(c),e.value=r,l!==t&&(t.value=r);let h=[1,3,5].map(u=>parseInt(r.slice(u,u+2),16));n.forEach((u,d)=>{l!==u&&(u.value=h[d]),u.setCustomValidity("")}),t.setCustomValidity(""),i.dispatchEvent(new CustomEvent("backgroundchange",{detail:r})),s.style.backgroundColor=r,s.textContent=r.toUpperCase(),s.style.color=h[0]*.299+h[1]*.587+h[2]*.114>150?"#173f32":"#ffffff"}return e.addEventListener("input",()=>o(e.value)),t.addEventListener("input",()=>{let c=t.value.trim().replace(/^#?/,"#");/^#[0-9a-f]{6}$/i.test(c)?o(c,t):t.setCustomValidity("16\u9032\u6570\u306F6\u6841\u3067\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044\uFF08\u4F8B\uFF1A#123ABC\uFF09\u3002")}),t.addEventListener("change",()=>{t.validity.valid&&o(r)}),n.forEach(c=>c.addEventListener("input",()=>{n.every(l=>l.value!==""&&l.validity.valid)&&o("#"+n.map(l=>Number(l.value).toString(16).padStart(2,"0")).join(""))})),i.addEventListener("reset",()=>{let c=a;queueMicrotask(()=>{a===c&&o(ru)})}),o(r),()=>r}var C=i=>document.querySelector(i),dn=i=>[...document.querySelectorAll(i)],Ut=C("#entry-form"),_r=C("#submission"),Fn=C("#work-detail"),rl=!1,Na=null,al=crypto.randomUUID(),Un=[],xs=!1,Vu,ku,$n=null,On=0,wt=null,Ua=null,Da=new Map,zu=[],ol=[],em,gr=!1,bt=null,xi=0,Wt=null,Ye=null,nm=zp(Ut),hl=qc(Xc(Ut,{key:()=>Ye?.id||"new",extra:()=>({pendingId:al,kept:Ye?.model.files.map(i=>i.name),view:bt?.getView()||Wt}),restoreExtra:i=>{!Ye&&i?.pendingId&&(al=i.pendingId),Ye&&i?.kept&&(Ye.model={...Ye.model,files:Ye.model.files.filter(e=>i.kept.includes(e.name))},ul()),Wt=i?.view||Wt}}));function Xt(i){C("#toast").textContent=i,C("#toast").hidden=!1,clearTimeout(em),em=setTimeout(()=>C("#toast").hidden=!0,4500)}let localDatabase;
function openLocalDatabase(){return localDatabase??=new Promise((i,e)=>{try{let t=indexedDB.open("spool-event-prototype-v1",1);t.onupgradeneeded=()=>t.result.createObjectStore("works",{keyPath:"id"}),t.onsuccess=()=>{let n=t.result;n.onversionchange=()=>n.close(),i(n)},t.onerror=()=>e(Error("\u30C6\u30B9\u30C8\u6295\u7A3F\u306E\u4FDD\u5B58\u5148\u3092\u958B\u3051\u307E\u305B\u3093\u3002\u30D6\u30E9\u30A6\u30B6\u30FC\u306E\u4FDD\u5B58\u8A2D\u5B9A\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002")),t.onblocked=()=>e(Error("\u5225\u306E\u30BF\u30D6\u3092\u9589\u3058\u3066\u304B\u3089\u518D\u8AAD\u307F\u8FBC\u307F\u3057\u3066\u304F\u3060\u3055\u3044\u3002"))}catch{e(Error("\u3053\u306E\u30D6\u30E9\u30A6\u30B6\u30FC\u3067\u306F\u6295\u7A3F\u3092\u4FDD\u5B58\u3067\u304D\u307E\u305B\u3093\u3002\u4FDD\u5B58\u8A2D\u5B9A\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002"))}});}
async function Gu(i,e){let t=await openLocalDatabase();return new Promise((n,s)=>{let r=t.transaction("works",i),a=e(r.objectStore("works")),o;a.onsuccess=()=>o=a.result,r.oncomplete=()=>n(o),r.onerror=r.onabort=()=>s(Error("\u6295\u7A3F\u306E\u4FDD\u5B58\u30FB\u8AAD\u307F\u8FBC\u307F\u306B\u5931\u6557\u3057\u307E\u3057\u305F\u3002\u7AEF\u672B\u306E\u7A7A\u304D\u5BB9\u91CF\u3084\u30D6\u30E9\u30A6\u30B6\u30FC\u306E\u4FDD\u5B58\u8A2D\u5B9A\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002\u5165\u529B\u5185\u5BB9\u306F\u4FDD\u6301\u3055\u308C\u3066\u3044\u307E\u3059\u3002"))})}function xr(i){i.splice(0).forEach(e=>URL.revokeObjectURL(e))}function Wu(i,e){let t=URL.createObjectURL(i);return e.push(t),t}function Xu(){
 const now=Date.now(),velocity=w=>tu(w.id)/Math.max(1,(now-new Date(w.createdAt).getTime())/3600000);
 let i=C("#work-search").value.normalize("NFKC").toLocaleLowerCase().trim();return Un.filter(e=>(C("#show-hidden").checked||e.visibility!=="hidden")&&(!i||[e.title,e.author,e.comment].some(t=>(t||"").normalize("NFKC").toLocaleLowerCase().includes(i)))).sort((e,t)=>{let n=C("#sort-by").value==="velocity"?velocity(e)-velocity(t):C("#sort-by").value==="reactions"?tu(e.id)-tu(t.id):e.createdAt-t.createdAt;return(gr?1:-1)*n||e.id.localeCompare(t.id)})}function thumbnailSource(work){return work.modelView?.thumbnailSource==="real"?"real":"model"}
function photoAsset(work, kind) {
  if (kind === "real" && work.modelView?.hasRealImage === false)return null;
  if (kind === "model" && work.modelView?.hasModelImage === false) return null;
  const asset = kind === "real" ? work.realPhotoURL || work.realPhoto : work.modelPhotoURL || work.modelPhoto;
  return typeof asset === "string" || (asset instanceof Blob && asset.size) ? asset : null;
}
function photoURL(asset, urls) {
  return asset instanceof Blob ? Wu(asset, urls) : asset;
}
// Sample only the two sides touching the padding around a contained image.
function colorThumbnailPadding(image) {
  const w=image.naturalWidth, h=image.naturalHeight;
  if (!w || !h || w===h) return;
  const wide=w>h, canvas=document.createElement("canvas");
  canvas.width=wide?16:2;
  canvas.height=wide?2:16;
  const ctx=canvas.getContext("2d");
  if (!ctx) return;
  for (let side=0;side<2;side++) {
    if (wide) ctx.drawImage(image,0,side*(h-1),w,1,0,side,16,1);
    else ctx.drawImage(image,side*(w-1),0,1,h,side,0,1,16);
  }
  let pixels;
  try { pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data; }
  catch { return; }
  const colors=[];
  for (let i=0;i<pixels.length;i+=4) {
    if (pixels[i+3]>=192) colors.push([pixels[i],pixels[i+1],pixels[i+2]]);
  }
  if (!colors.length) return;
  const brightness=([r,g,b])=>0.2126*r+0.7152*g+0.0722*b;
  colors.sort((a,b)=>brightness(a)-brightness(b));
  image.style.backgroundColor="rgb("+colors[Math.floor(colors.length/2)].join(",")+")";
}
// A filtered-out tile can return before the next gallery refresh. Keep its
// decoded remote image for the lifetime of that work record (never a blob URL).
const galleryThumbnails = new WeakMap();
let initialThumbnails;
let pendingGalleryMedia;
function workThumbnail(work, urls, {previous, priority = false, decorative = false, retryThumbnails = false} = {}) {
  const preferred = thumbnailSource(work);
  const other = preferred === "real" ? "model" : "real";
  const primary = photoAsset(work, preferred);
  const kind = primary ? preferred : other;
  const fullURL = photoURL(primary || photoAsset(work, other), urls);
  const url = work.shared && work.photoSlots?.includes("thumb") ? workFileURL(work,"thumb") : fullURL;
  let cached = previous?.get(url);
  if (!cached && previous) {
    const remembered = galleryThumbnails.get(work);
    if (remembered && !remembered.hidden && remembered.dataset.primaryUrl === url &&
      (!remembered.complete || remembered.naturalWidth > 0) &&
      (!retryThumbnails || remembered.earlyCover || remembered.getAttribute("src") === url)) cached = remembered;
  }
  const preload = previous && initialThumbnails?.get(url);
  const image = cached || preload || new Image();
  if(preload)initialThumbnails.delete(url);
  image.fetchPriority = priority ? "high" : "auto";
  image.loading = priority ? "eager" : "lazy";
  if (previous && work.shared && url && !url.startsWith("blob:")) galleryThumbnails.set(work, image);
  if (cached) return image;
  image.decoding = "async";
  if (!decorative) image.addEventListener("load",()=>colorThumbnailPadding(image));
  function show(source, src) {
    image.dataset.photoKind = source;
    image.alt = decorative ? "" : work.title + (source === "real" ? "の実物写真" : "のモデル画像");
    if(image.getAttribute("src")!==src)image.src = src;
  }
  if (!url) {
    image.hidden = true;
    return image;
  }
  image.dataset.primaryUrl = url;
  const fallback = primary && photoAsset(work, other);
  const alternatives = [];
  if (fullURL && url !== fullURL) alternatives.push([kind,fullURL]);
  if (fallback) alternatives.push([other,photoURL(fallback,urls)]);
  image.onerror = () => {
    const next = alternatives.shift();
    if (next) show(...next);
    else image.hidden = true;
  };
  const showCover=()=>{
    show(kind,url);
    if(preload?.complete){
      if(image.naturalWidth)colorThumbnailPadding(image);
      else image.onerror();
    }
  };
  if(preload?.earlyCover){
    const ready=pendingGalleryMedia;
    const fallbackCover=async()=>{
      delete image.earlyCover;
      try{await ready;show(kind,url)}catch{image.hidden=true}
    };
    const onFailure=image.onerror;
    image.onerror=()=>{image.onerror=onFailure;void fallbackCover()};
    preload.earlyCover.then(src=>{
      if(src)show(kind,src);
      else{image.onerror=onFailure;void fallbackCover()}
    });
  }else if(!preload && pendingGalleryMedia && url.startsWith("/api/")){
    pendingGalleryMedia.then(()=>{
      if(image.isConnected)showCover();
    },()=>{image.hidden=true});
  }else showCover();
  return image;
}
function galleryCard(workId) {
  return workId ? C('#gallery .work-card[data-work-id="' + CSS.escape(workId) + '"]') : null;
}
const workOpenWait=C("#work-open-wait");
const workOpenStatus=C("#work-open-status");
let pendingWorkOpen;
function finishWorkWait(request,restoreFocus=false){
  if(!request || pendingWorkOpen!==request)return;
  pendingWorkOpen=null;
  const {trigger,workId}=request;
  trigger.removeAttribute("aria-busy");
  if(restoreFocus && workOpenWait.contains(document.activeElement)){
    const opener=trigger.isConnected?trigger:galleryCard(workId);
    opener?.focus({preventScroll:true});
  }
  workOpenStatus.textContent="";
  workOpenWait.hidden=true;
}
C("#work-open-cancel").addEventListener("click",()=>finishWorkWait(pendingWorkOpen,true));
document.addEventListener("keydown",event=>{
  if(event.key!=="Escape" || event.isComposing || !pendingWorkOpen)return;
  event.preventDefault();
  event.stopPropagation();
  finishWorkWait(pendingWorkOpen,true);
},true);
async function openGalleryWork(work,trigger){
  if(pendingGalleryMedia){
    if(pendingWorkOpen?.workId===work.id)return;
    finishWorkWait(pendingWorkOpen);
    const request={trigger,workId:work.id};
    pendingWorkOpen=request;
    trigger.setAttribute("aria-busy","true");
    workOpenWait.hidden=false;
    workOpenStatus.textContent="作品を読み込んでいます…";
    try{
      await pendingGalleryMedia;
      if(pendingWorkOpen!==request)return;
    }catch{
      if(pendingWorkOpen===request)Xt("作品画像に接続できませんでした。ページを再読み込みしてください。");
      return;
    }finally{
      finishWorkWait(request);
    }
    work=Un.find(item=>item.id===request.workId);
    if(!work)return;
  }
  const opener=trigger.isConnected?trigger:galleryCard(work.id);
  if(opener)sm(work,opener);
}
const workPageSize=12;
const moreWorks=C("#work-list-more");
let visibleWorkLimit=workPageSize;
moreWorks.addEventListener("click",()=>{
  const firstNewCard=visibleWorkLimit;
  visibleWorkLimit+=workPageSize;
  Bn();
  C("#gallery").children[firstNewCard]?.focus();
});
function Bn({retryThumbnails = false} = {}){
  const gallery = C("#gallery");
  const galleryTop = gallery.getBoundingClientRect().top;
  const approaching = (galleryAnchorWatch && !galleryAnchorWatch.signal.aborted && (reactionInvite || location.hash==="#works")) ||
    (galleryTop > -innerHeight && galleryTop < innerHeight);
  const columns = approaching
    ? getComputedStyle(gallery).gridTemplateColumns.split(" ").filter(track=>track.endsWith("px")).length : 0;
  const priorityCount = approaching ? Math.max(2,columns) : 0;
  const focusedWork = gallery.querySelector(".work-card:focus")?.dataset.workId;
  const thumbnails = new Map();
  for (const image of gallery.querySelectorAll("img[data-primary-url]")) {
    const url = image.dataset.primaryUrl;
    if (!retryThumbnails || (!image.hidden && (image.earlyCover || image.getAttribute("src") === url))) thumbnails.set(url, image);
  }
  C("#sort-by option[value=date]").textContent=gr?"古い順":"新着順";
  xr(zu);
  const works=Xu();
  const guest=document.body.hasAttribute("data-guest-navigation") && Ie.user?.role==="guest";
  const visibleWorks=guest?works.slice(0,visibleWorkLimit):works;
  const cards=visibleWorks.map((work,index)=>{
    const card=document.createElement("button");
    card.type="button";
    card.className="work-card";
    card.dataset.workId=work.id;
    const image=workThumbnail(work,zu,{previous:thumbnails,priority:index<priorityCount,retryThumbnails});
    const title=document.createElement("strong");
    title.textContent=work.title+(work.visibility==="hidden"?"（非公開）":"");
    const author=document.createElement("small");
    author.textContent=work.author||"作者名なし";
    const placeholder=document.createElement("span");
    placeholder.className="work-image-placeholder";
    placeholder.textContent="画像を表示できません";
    card.append(image,placeholder,title,author,jc(work.id,Xt,true));
    card.addEventListener("pointerenter",event=>{
      if(!pendingGalleryMedia && event.pointerType==="mouse")scheduleModelWarmup(work,card);
    });
    card.addEventListener("pointerdown",event=>{
      if(!pendingGalleryMedia && event.isPrimary && event.pointerType==="touch")scheduleModelWarmup(work,card,0);
    });
    card.addEventListener("pointerleave",event=>{
      if(event.pointerType==="mouse" && warmingModel?.work===work)cancelModelWarmup();
    });
    card.addEventListener("pointercancel",()=>{
      if(warmingModel?.work===work)cancelModelWarmup();
    });
    card.addEventListener("click",()=>openGalleryWork(work,card));
    return card;
  });
  gallery.replaceChildren(...cards);
  if(guest&&!navigator.connection?.saveData&&!/2g/.test(navigator.connection?.effectiveType||'')){
    const warm=()=>{for(const card of cards.slice(priorityCount,priorityCount+3)){
      if(!card.isConnected)continue;
      const img=card.querySelector('img');
      if(img?.loading==='lazy'){img.fetchPriority='low';img.loading='eager'}
    }};
    if(window.requestIdleCallback)window.requestIdleCallback(warm);else setTimeout(warm,350);
  }
  if (focusedWork) galleryCard(focusedWork)?.focus({preventScroll:true});
  const remaining=works.length-visibleWorks.length;
  moreWorks.hidden=remaining===0;
  if(remaining>0)moreWorks.textContent="さらに表示（残り"+remaining+"件）";
  C("#empty-gallery").hidden=Un.length>0,C("#search-empty").hidden=cards.length>0||!Un.length,C("#work-count").textContent=works.length+"\u4EF6",am()}async function Oa(works){try{let i=[];try{if(Ie.environment!=="production")i=await Gu("readonly",n=>n.getAll())}catch(n){if(Ie.mode!=="shared")throw n}let e=Ie.mode==="shared"?await id(works):[],t=Ie.demoEnabled===!1||new URLSearchParams(location.search).has("qa-empty")?[]:await Ta(n=>!Ie.removedDemos?.includes(n.id)&&!e.some(s=>s.id===n.id));t.forEach(n=>{n.visibility=Ie.hiddenDemos?.includes(n.id)?"hidden":"public",n.version=Ie.demoVersions?.[n.id]||1}),Un=[...i,...e,...t],renderWinners(),C("#work-count").hidden=false,C("#gallery-error").hidden=!0,C("#gallery-error-message").textContent="",Bn({retryThumbnails:true}),C("#admin-panel").open&&!C("#admin-works").hidden&&await _i();return true}catch(i){C("#gallery-error-message").textContent=i.message,C("#gallery-error").hidden=!1,C("#empty-gallery").hidden=!0}}function setSubmissionVisibility(guest) {
  dn("[data-open-submission]").forEach(button=>{button.hidden=button.disabled=guest||Ie.canSubmit===false});
  if(guest){
    C("#empty-gallery h3").textContent="公開中の作品はまだありません";
    C("#empty-gallery p").textContent="作品が公開されると、ここで写真や3Dモデルを見られます。";
  }
}
let hasReactionSnapshot = false, recoveryReady=false;
let galleryAnchorWatch;
function revealGallery({settingsPending=false}={}) {
  document.body.removeAttribute("data-gallery-loading");
  const loading=C("#event-loading");
  if (loading) loading.hidden=true;
  if (galleryAnchorWatch && !galleryAnchorWatch.signal.aborted && (reactionInvite || location.hash==="#works")) {
    C("#works").scrollIntoView({block:"start",behavior:"instant"});
  }
  if(!settingsPending)galleryAnchorWatch?.abort();
}

async function gb(reads,initialLoad=false){try{
  const countsBefore={...Jc};
  let worksReady=false;
  const live=document.body.dataset.environment==="production" && !location.pathname.endsWith("/preview.html");
  if(live){
    reads ??= startGalleryReads();
    if(initialLoad){
      let first=await Promise.race([reads.session,reads.works]);
      if(first.status==="rejected" && (first.reason.status>=500 ||
        first.reason.name==="TimeoutError" || first.reason instanceof TypeError)){
        first=await reads.works;
      }
      const records=first.status==="fulfilled" && first.value?.works;
      if(Array.isArray(records)){
        const published=records.filter(work=>work.visibility!=="hidden" && !work.isDemo);
        if(published.length){
          Ie={mode:"shared",environment:"production",user:{role:"guest"},canManage:false,canSubmit:false};
          setSubmissionVisibility(document.body.hasAttribute("data-guest-navigation"));
          document.body.setAttribute("data-reactions-loading","");
          Un=published.map(sharedWork);
          Bn();
          C("#work-count").hidden=false;
          revealGallery({settingsPending:true});
        }
      }
    }
    Ie=initialData(await reads.session,"/session");
  }else{
    await nd();
  }
  if(live&&document.body.hasAttribute('data-special-gallery')&&Ie.user?.role==='guest'){
    import(__VENUE_URL__).then(m=>m.setupVenue(reactionQueue)).catch(()=>{
      document.querySelector('.venue-intro span').textContent='抽選を読み込めません。ページを再読み込みしてください。';
    });
  }
  syncEventAdmin(Ie),rl=!0,setSubmissionVisibility(Ie.user?.role==="guest"),dr(Ie.content),Ie.environment==="production"&&(document.body.dataset.environment="production",C(".test-badge").hidden=!0,C(".test-notice").hidden=!0,C(".local-data").hidden=!0);
  if (live) {
    if (!hasReactionSnapshot) document.body.setAttribute("data-reactions-loading","");
    fs=Ie.reactions.types;
    if(wt){
      updateDetailManagement(wt,Ie.canManage);
      C("#detail-reactions").replaceChildren(jc(wt.id,Xt));
    }
    worksReady=await Oa(await reads.works);
    revealGallery();
  }
  try {
    await nu(await reads?.reactions,countsBefore);
    if (live) {
        recoveryReady=!!worksReady;
      hasReactionSnapshot = true;
      Zc();
      document.body.removeAttribute("data-reactions-loading");
      if(recoveryReady&&!initialLoad&&Ie.mode==="shared")resumeReactions();
    }
  } catch(error) {
    if (!live) throw error;
    const issue=C("#gallery-error-message");
    const message=hasReactionSnapshot
      ? "リアクションの最新件数を取得できませんでした。最後に取得した件数を表示しています。"
      : "リアクションを読み込めませんでした。";
    issue.textContent=[issue.textContent,message].filter(Boolean).join(" ");
    C("#gallery-error").hidden=false;
  }
  C("#storage-state").textContent=Ie.mode==="shared"?Ie.environment==="production"?"\u6295\u7A3F\u3068\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u306F\u30B5\u30FC\u30D0\u30FC\u306B\u4FDD\u5B58\u3055\u308C\u3001\u5229\u7528\u8005\u9593\u3067\u5171\u6709\u3055\u308C\u307E\u3059\u3002":"\u6295\u7A3F\u3068\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u306F\u30C6\u30B9\u30C8\u7528\u30B5\u30FC\u30D0\u30FC\u306B\u4FDD\u5B58\u3055\u308C\u3001\u95B2\u89A7\u3067\u304D\u308B\u5229\u7528\u8005\u9593\u3067\u5171\u6709\u3055\u308C\u307E\u3059\u3002":"\u3053\u306E\u30D6\u30E9\u30A6\u30B6\u30FC\u5185\u306E\u30C6\u30B9\u30C8\u7248\u3067\u3059\u3002",Ie.mode==="shared"&&(C(".test-notice span").textContent="\u30C6\u30B9\u30C8\u5C02\u7528\u306E\u5171\u6709\u4FDD\u5B58\u3067\u3059\u3002\u672C\u756A\u306E\u5728\u5EAB\u30FB\u4E88\u7D04\u306B\u306F\u63A5\u7D9A\u3057\u307E\u305B\u3093\u3002",C(".local-data p").textContent="\u65B0\u3057\u3044\u6295\u7A3F\u306F\u30C6\u30B9\u30C8\u5C02\u7528\u30B5\u30FC\u30D0\u30FC\u3078\u4FDD\u5B58\u3055\u308C\u307E\u3059\u3002\u4EE5\u524D\u306E\u30D6\u30E9\u30A6\u30B6\u30FC\u5185\u6295\u7A3F\u306F\u81EA\u52D5\u9001\u4FE1\u3057\u307E\u305B\u3093\u3002\u5FC5\u8981\u306A\u4F5C\u54C1\u306E\u307F\u8A73\u7D30\u304B\u3089\u5171\u6709\u3078\u79FB\u305B\u307E\u3059\u3002"),C("#reaction-settings-open").hidden=!Ie.canManage,C("#hidden-filter-label").hidden=!Ie.canManage; if (!live) await Oa(await reads?.works)}catch(i){rl=!1,dn("[data-open-submission]").forEach(e=>{e.hidden=e.disabled=!0}),C("#empty-gallery").hidden=!0,C("#gallery-error").hidden=!1,C("#gallery-error-message").textContent=i.message}}const workSearch=C("#work-search"), clearWorkSearch=C("#work-search-clear");
function updateWorkSearch() {
  visibleWorkLimit=workPageSize; clearWorkSearch.hidden=workSearch.value.length===0;
  Bn();
}
function resetWorkSearch() {
  workSearch.value="";
  updateWorkSearch();
  workSearch.focus({preventScroll:true});
}
workSearch.addEventListener("input",updateWorkSearch);
workSearch.addEventListener("keydown",event=>{
  if(event.key==="Escape" && !event.isComposing && workSearch.value){
    event.preventDefault();
    resetWorkSearch();
  }
});
clearWorkSearch.addEventListener("click",resetWorkSearch);
window.addEventListener("pageshow",()=>{clearWorkSearch.hidden=workSearch.value.length===0;});
C("#sort-by").addEventListener("change",()=>{visibleWorkLimit=workPageSize;Bn()});C("#sort-direction").addEventListener("click",event=>{
  visibleWorkLimit=workPageSize;
  gr=!gr;
  const button=event.currentTarget;
  const label=gr?"現在は昇順。降順に切り替え":"現在は降順。昇順に切り替え";
  button.dataset.ascending=String(gr);
  button.title=label;
  button.setAttribute("aria-label",label);
  Bn();
});C("#show-hidden").addEventListener("change",Bn);window.addEventListener("reactionschange",()=>{C("#sort-by").value!=="date"&&Bn()});window.addEventListener("reactiontypeschange",()=>{Bn(),wt&&C("#detail-reactions").replaceChildren(jc(wt.id,Xt))});function xb(i){if(Ie.canSubmit===false && Ie.user?.role!=="guest"){Xt("現在は投稿できません。");return}if(Ie.user?.role==="guest"){location.assign("../");return}if(!rl){Xt("\u30ED\u30B0\u30A4\u30F3\u72B6\u614B\u3084\u901A\u4FE1\u74B0\u5883\u3092\u78BA\u8A8D\u3057\u3001\u30DA\u30FC\u30B8\u3092\u518D\u8AAD\u307F\u8FBC\u307F\u3057\u3066\u304F\u3060\u3055\u3044\u3002");return}Ye&&(Ut.reset(),Ye=null,Wt=null,Object.keys(Fa).forEach(e=>gs(document.getElementById(e)))),Ku(),hl.reset(),Vu=i,C("#submission-error").hidden=!0,_r.showModal(),C("#work-title").focus();
  if(C("#model-files").files.length && !bt)void Yu();
}function qu(){if(!(xs||!hl.confirmClose())){if(editAssetLoad?.abort(),setEditAssetLoad(null),Wt=bt?.getView()||Wt,invalidateEntryPreview(),bt?.dispose(),bt=null,C("#submission-viewer").hidden=!0,C("#preview-tools").hidden=!0,C("#preview-model").disabled=!1,_r.close(),Na){let i=Na;return Na=null,C("#admin-panel").showModal(),_i().then(()=>{C(".admin-main").scrollTop=i.scroll,[...dn("#admin-work-list .admin-work-row")].find(t=>t.dataset.id===i.id)?.querySelector(".admin-edit")?.focus({preventScroll:!0})}),!0}return Vu?.focus(),!1}}dn("[data-open-submission]").forEach(i=>{i.hidden=true;i.disabled=true});dn("[data-open-submission]").forEach(i=>i.addEventListener("click",()=>xb(i)));dn("[data-close-submission]").forEach(i=>i.addEventListener("click",qu));_r.addEventListener("cancel",i=>{i.preventDefault(),qu()});dn("[data-event-jump]").forEach(i=>i.addEventListener("click",()=>{let e=document.getElementById(i.dataset.eventJump);if(e){for(let t=e;t;t=t.parentElement)t.tagName==="DETAILS"&&(t.open=!0);e.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth",block:"start"}),e.focus({preventScroll:!0})}}));var Fa={"real-photo":{feedback:"real-feedback"},"model-photo":{feedback:"model-feedback"},"model-files":{feedback:"model-files-feedback"}};let capturedModelPhoto;
function forgetModelSnapshot(){clearTimeout(shotTimer);autoShot=null;const input=C("#model-photo");if(capturedModelPhoto && input.files[0]===capturedModelPhoto){input.value="";gs(input)}capturedModelPhoto=null}
function gs(i){if(i.id==="model-files")forgetModelSnapshot();i.id==="model-files"&&(Wt=null,C("#preview-model-select").replaceChildren(),C("#preview-model-select-label").hidden=!0,invalidateEntryPreview(),bt?.dispose(),bt=null,C("#preview-model").disabled=!1,C("#submission-viewer").hidden=!0,C("#preview-tools").hidden=!0,C("#preview-status").textContent="");let e=i.id==="model-files",t=[...i.files],n=i.closest(".file-drop"),s=document.getElementById(Fa[i.id].feedback);Da.has(i.id)&&(URL.revokeObjectURL(Da.get(i.id)),Da.delete(i.id));let r=n.querySelector("img");if(r){r.hidden=!0,r.removeAttribute("src"),n.classList.remove("has-preview");let a=i.id==="real-photo"?entryPhoto(t[0],Ye?.realPhoto,Ye?.modelView?.hasRealImage):entryPhoto(t[0],Ye?.modelPhoto,Ye?.modelView?.hasModelImage);if(a&&validEntryPhotoFile(a)){let o=URL.createObjectURL(a);Da.set(i.id,o),r.src=o,r.hidden=!1,n.classList.add("has-preview")}}s.textContent=t.length?(e?t.length+`\u30D5\u30A1\u30A4\u30EB\u9078\u629E\uFF1A
`:"\u9078\u629E\u6E08\u307F\uFF1A")+t.map(a=>a.name).join(`
`):"",document.querySelector('[data-clear="'+i.id+'"]').hidden=!t.length,i.setCustomValidity(""),e&&Ye&&ul();if(e)updateEntryMetadata();
if(!e&&t[0]&&!validEntryPhotoFile(t[0])){
  const file=t[0];
  const issue=!file.size?"空のファイルです。画像を選び直してください。":file.size>10*1024*1024?"10MBを超えています。画像を縮小して選び直してください。":"JPEG・PNG・WebPの画像を選んでください。";
  const message=file.name+"："+issue;
  s.textContent=message;i.setCustomValidity(message);
}}Object.keys(Fa).forEach(i=>{let e=document.getElementById(i),t=e.closest(".file-drop");e.addEventListener("change",()=>gs(e)),t.addEventListener("dragover",n=>{n.preventDefault(),xs||t.classList.add("is-over")}),t.addEventListener("dragleave",()=>t.classList.remove("is-over")),t.addEventListener("drop",n=>{if(n.preventDefault(),t.classList.remove("is-over"),xs)return;let s=[...n.dataTransfer.files];if(!s.length)return;if(!e.multiple&&s.length>1){Xt("\u5199\u771F\u306F1\u679A\u305A\u3064\u9078\u3093\u3067\u304F\u3060\u3055\u3044\u3002");return}let r=new DataTransfer;s.forEach(a=>r.items.add(a)),e.files=r.files,e.dispatchEvent(new Event("change",{bubbles:!0}))})});dn("[data-clear]").forEach(i=>i.addEventListener("click",()=>{let e=document.getElementById(i.dataset.clear);e.value="",e.dispatchEvent(new Event("change",{bubbles:!0}))}));const preparedPhotos=new WeakMap();
const preparedThumbnails=new WeakMap();
function thumbnailFor(photo){
  if(!preparedThumbnails.has(photo)){
    preparedThumbnails.set(photo,prepareGalleryThumbnail(photo).catch(()=>null));
  }
  return preparedThumbnails.get(photo);
}
function preparePhoto(file,label){
  if(!preparedPhotos.has(file)){
    const conversion=prepareEntryPhoto(file,label);
    preparedPhotos.set(file,conversion);
    conversion.then(photo=>{
      if(Ie.galleryThumbnails)void thumbnailFor(photo);
    },()=>preparedPhotos.delete(file));
  }
  return preparedPhotos.get(file);
}
for(const [id,label] of [["#real-photo","実物写真"],["#model-photo","モデル画像"]]){
  const input=C(id);
  input.addEventListener("change",()=>{
    const file=input.files[0];
    if(!file||!validEntryPhotoFile(file))return;
    preparePhoto(file,label).catch(error=>{
      if(input.files[0]!==file)return;
      const message=error.message||label+"を読み込めません。画像を選び直してください。";
      input.setCustomValidity(message);
      document.getElementById(Fa[input.id].feedback).textContent=message;
      input.dispatchEvent(new Event("input",{bubbles:true}));
    });
  });
}
_r.addEventListener("close",()=>{if(!_r.open){entryPackage=null;renderedEntry=null}});
function Bu(i){
  for (const panel of Ut.querySelectorAll("#entry-fields, .draft-tools, .entry-checklist")) panel.inert=i;
  xs=i,i&&ut(Ut,"saving"),C("#entry-fields").disabled=i,dn("[data-close-submission]").forEach(e=>e.disabled=i),syncEntrySubmit(),C("#post-button").textContent=i?"\u4FDD\u5B58\u4E2D\u2026":Ye?"\u5909\u66F4\u3092\u4FDD\u5B58":Ie.environment==="production"?"\u6295\u7A3F\u3059\u308B":"\u30C6\u30B9\u30C8\u6295\u7A3F\u3059\u308B",C("#save-progress").hidden=!i,C("#upload-meter").hidden=!i,C("#upload-cancel").hidden=!0,C("#upload-cancel").disabled=!1,i&&(C("#upload-meter").value=0,C("#upload-cancel").textContent="\u30A2\u30C3\u30D7\u30ED\u30FC\u30C9\u3092\u4E2D\u65AD"),_r.setAttribute("aria-busy",String(i))}
function entrySaveError(error){
  const advice={
    401:"ログインの有効期限やアカウントの状態を確認してください。",
    403:"投稿受付と、このアカウントの操作権限を確認してください。",
    409:"最新の作品情報を確認してから編集してください。",
    413:"投稿データがサーバーの容量上限を超えました。添付ファイルの容量を小さくして、もう一度選んでください。",
    429:"少し待ってからもう一度お試しください。"
  };
  const reason=error.message || "保存処理の詳細を取得できませんでした。";
  if(error instanceof TypeError && /fetch|network|load failed/i.test(reason))return "通信が途切れ、保存結果を確認できませんでした。接続が戻ったら作品一覧で投稿結果を確認してください。";
  const guide=advice[error.status] || (error.status>=500?"サーバーの応答を確認できません。時間をおいて再度お試しください。":"");
  if(guide && reason==="サーバーの応答を確認できません。")return guide;
  return [reason,guide].filter(Boolean).join(" ");
}
function entryPhoto(file, storedPhoto, available) {
  return file || (available===false ? null : storedPhoto || null);
}
const entryImageError=C("#entry-image-error");
function clearEntryImageError(){entryImageError.hidden=true;entryImageError.textContent="";}
for(const id of ["real-photo","model-photo"]) C("#"+id).addEventListener("change",clearEntryImageError);
Ut.addEventListener("reset",clearEntryImageError);
Ut.addEventListener("submit",async i=>{if(i.preventDefault(),xs||editAssetLoad||previewPending)return;if(Ie.mode==="shared"&&navigator.onLine===false){
  const error=C("#submission-error");
  error.textContent="オフラインです。入力内容はそのままで、接続が戻ったらもう一度保存してください。";
  error.hidden=false;
  error.scrollIntoView({block:"nearest"});
  return;
}
if(!rl){C("#submission-error").hidden=!1,C("#submission-error").textContent="\u30ED\u30B0\u30A4\u30F3\u72B6\u614B\u3084\u901A\u4FE1\u74B0\u5883\u3092\u78BA\u8A8D\u3057\u3001\u30DA\u30FC\u30B8\u3092\u518D\u8AAD\u307F\u8FBC\u307F\u3057\u3066\u304F\u3060\u3055\u3044\u3002";return}C("#submission-error").hidden=true;
if(!pm.validate() || !confirmStl([...C("#model-files").files]))return;
const e=Ut.elements.title.value.trim(),t=Ut.elements.comment.value.trim(),n=Ut.elements.author.value.trim();
const realFile=C("#real-photo").files[0],modelFile=C("#model-photo").files[0];
const realPhoto=entryPhoto(realFile,Ye?.realPhoto,Ye?.modelView?.hasRealImage);
const modelPhoto=entryPhoto(modelFile,Ye?.modelPhoto,Ye?.modelView?.hasModelImage);
Bu(!0);try{(Ie.mode!=="shared"||Ye&&!Ye.shared&&!Ye.isDemo)&&await openLocalDatabase(),C("#save-progress").textContent="\u5199\u771F\u3092\u78BA\u8A8D\u3057\u3066\u3044\u307E\u3059\u2026";let[s,r]=await Promise.all([realFile?preparePhoto(realFile,"実物写真"):realPhoto,modelFile?preparePhoto(modelFile,"モデル画像"):modelPhoto]);C("#save-progress").textContent="3D\u30E2\u30C7\u30EB\u3092\u78BA\u8A8D\u3057\u3066\u3044\u307E\u3059\u2026";let a=await fm(C("#preview-model-select").value),o=C("#preview-model-select").value;a.files.some(h=>h.name===o&&/\.(gltf|glb)$/i.test(h.name))&&(a.root=o);const viewer=await loadViewer();
const surfaceFinish=C("#entry-finish").value;
const finishChanged=surfaceFinish!==(Ye?.modelView?.surfaceFinish||"original");
const automatic=!!modelFile&&modelFile===autoShot;
const refreshImage=!r || (automatic&&(autoFinish!==surfaceFinish||autoBackground!==nm())) || (Ye && !C("#model-photo").files.length &&
  (((finishChanged||nm()!==Ye.backgroundColor)&&Ye.modelView?.generatedImage) || C("#model-files").files.length || a.files.length!==originalModelFileCount || a.root!==Ye.model.root));
for(const root of ll(a)){
  if(!(refreshImage && root===a.root) && bt && renderedEntry?.viewer===bt &&
     renderedEntry.files===a.files && renderedEntry.root===root)continue;
  const parsed=await viewer.parseModel({...a,root});
  if(refreshImage && root===a.root){
    try {
      r=await renderModelImage(viewer,parsed,nm(),bt?.getView()||Wt,surfaceFinish);
    } catch(error) {
      if(!s)throw Error("モデル画像を作成できません。画像を選ぶか、サムネイルに実物写真を指定してください。",{cause:error});
      r=null;
    }
  }else parsed.dispose();
}
let c={...Ye,id:Ye?.id||al,title:e,comment:t,author:n,realPhoto:s,modelPhoto:r,model:a,backgroundColor:nm(),modelView:{
  ...(bt?.getView()||Wt||{position:[0,0,0],target:[0,0,0]}),
  thumbnailSource:s&&r?C("#entry-thumbnail").value:s?"real":"model",hasModelImage:!!r,hasRealImage:!!s,
  surfaceFinish,generatedImage:!!r&&(automatic||refreshImage||(!modelFile&&!!Ye?.modelView?.generatedImage)),
  shadowStrength:C("#entry-shadow").value
},createdAt:Ye?.createdAt||Date.now()};C("#save-progress").textContent=Ie.mode==="shared"?"\u5171\u6709\u30B5\u30FC\u30D0\u30FC\u306B\u4FDD\u5B58\u3057\u3066\u3044\u307E\u3059\u2026":"\u3053\u306E\u30D6\u30E9\u30A6\u30B6\u30FC\u306B\u4FDD\u5B58\u3057\u3066\u3044\u307E\u3059\u2026",Ie.mode==="shared"&&(!Ye||Ye.shared||Ye.isDemo)?(await saveGalleryWork(c,!!Ye)):(await Gu("readwrite",h=>Ye?h.put(c):h.add(c)),Un=Un.filter(h=>h.id!==c.id),Un.unshift(c),Bn()),await hl.clear(),al=crypto.randomUUID(),Ut.reset(),Ye=null,Ku(),Wt=null,C("#preview-model-select").replaceChildren(),C("#preview-model-select-label").hidden=!0,invalidateEntryPreview(),bt?.dispose(),bt=null,C("#submission-viewer").hidden=!0,C("#preview-tools").hidden=!0,Object.keys(Fa).forEach(h=>gs(document.getElementById(h))),Bu(!1),qu()||(C("#works").scrollIntoView({block:"start"}),C("#works").focus({preventScroll:!0})),Xt(Ie.mode==="shared"?"\u4F5C\u54C1\u3092\u30B5\u30FC\u30D0\u30FC\u306B\u4FDD\u5B58\u3057\u307E\u3057\u305F\u3002":"\u30C6\u30B9\u30C8\u6295\u7A3F\u3092\u4FDD\u5B58\u3057\u307E\u3057\u305F\u3002")}catch(s){ut(Ut,"error"),C("#submission-error").textContent=entrySaveError(s),C("#submission-error").hidden=!1,C("#submission-error").scrollIntoView({block:"nearest"})}finally{Bu(!1)}});const detailPhotos = new Map();
function updateDetailPhotoState(image) {
  if (image !== C("#detail-photo-img") || !wt) return;
  const finished=image.complete || !image.hasAttribute("src");
  const failed=finished && !image.naturalWidth;
  image.hidden=!finished || failed;
  if(finished)C("#detail-photo-poster").hidden=true;
  C("#detail-photo-loading").hidden=finished;
  C("#detail-photo-error").hidden=!failed;
}
C("#retry-detail-photo").addEventListener("click",()=>{
  const tab=C('[data-media][aria-pressed="true"]');
  if(wt && tab && tab.dataset.media!=="model")im(tab.dataset.media);
});
function detailPhoto(media) {
  if (!wt) return;
  let image = detailPhotos.get(media)?.image;
  if (!image || !image.hasAttribute("src") || (image.complete && !image.naturalWidth)) {
    image = new Image();
    image.decoding = "async";
    const current = image;
    const finish = () => {
      clearTimeout(timer);
      updateDetailPhotoState(current);
    };
    const cancel = () => {
      clearTimeout(timer);
      if (!current.complete) current.removeAttribute("src");
    };
    const timer = setTimeout(() => {
      cancel();
      updateDetailPhotoState(current);
    }, 45000);
    image.addEventListener("load",finish,{once:true});
    image.addEventListener("error",finish,{once:true});
    const url = photoURL(photoAsset(wt, media === "real" ? "real" : "model"), ol);
    if (url) image.src = url;
    else clearTimeout(timer);
    detailPhotos.set(media, {image,cancel});
  }
  return image;
}
function clearDetailPhotos() {
  for (const {cancel} of detailPhotos.values()) cancel();
  detailPhotos.clear();
}
function limitMediaDownloads() {
  const network = navigator.connection;
  return network?.saveData || ["slow-2g", "2g", "3g"].includes(network?.effectiveType);
}
let warmingModel, openedWarmFile;
function cancelModelWarmup(){
  if(!warmingModel)return;
  clearTimeout(warmingModel.timer);
  clearTimeout(warmingModel.expiry);
  warmingModel.controller.abort();
  warmingModel=null;
}
function scheduleModelWarmup(work,card,delay=160){
  const index=work.model.singleFile || work.model.singleGlb?0:work.model.rootIndex;
  if(limitMediaDownloads() || !work.shared || work.visibility==="hidden" ||
    !Number.isInteger(index) || index<0 ||
    lastGalleryModel?.work===work || previousGalleryModel?.work===work || parkedDetails.has(work))return;
  cancelModelWarmup();
  const controller=new AbortController();
  const file={name:work.model.root,url:workFileURL(work,"model-"+index),prefetchController:controller,speculative:true};
  const timer=setTimeout(()=>{
    if(!card.isConnected || document.hidden){cancelModelWarmup();return}
    loadViewer().catch(()=>{});
    loadGalleryFile(file).catch(()=>{
      if(warmingModel?.file===file)cancelModelWarmup();
    });
  },delay);
  warmingModel={work,target:card,controller,file,timer,expiry:setTimeout(cancelModelWarmup,4000)};
}
function useModelWarmup(work){
  if(warmingModel?.work!==work || warmingModel.controller.signal.aborted){
    cancelModelWarmup();
    return null;
  }
  const {file,timer,expiry}=warmingModel;
  clearTimeout(timer);
  clearTimeout(expiry);
  warmingModel=null;
  file.speculative=false;
  return file;
}
let detailModelDeferred = false;
let detailFastRoot;
for (const tab of dn("[data-media=real],[data-media=image]")) {
  for (const type of ["pointerenter","focus","pointerdown"])
    tab.addEventListener(type, () => { if (!limitMediaDownloads()) detailPhoto(tab.dataset.media); });
}
function showDetailPhoto(media) {
  const current = C("#detail-photo-img");
  const image = detailPhoto(media);
  if (image !== current) {
    current.removeAttribute("id");
    image.id = "detail-photo-img";
    current.replaceWith(image);
  }
  const cover = (galleryCard(wt?.id) || ku)?.querySelector("img");
  drawDetailPoster(C("#detail-photo-poster"),cover?.dataset.photoKind === (media === "real" ? "real" : "model") ? cover : null);
  updateDetailPhotoState(image);
}
function detailModelIsSelected(){return C('[data-media="model"]').getAttribute("aria-pressed")==="true"}
function im(i){dn("[data-media]").forEach(e=>e.setAttribute("aria-pressed",String(e.dataset.media===i))),C("#viewer-panel").hidden=i!=="model",C("#detail-photo").hidden=i==="model",C("#reset-view").hidden=i!=="model",C("#viewer-help").hidden=i!=="model",C("#detail-photo-caption").hidden=i==="model",i!=="model"&&wt&&(showDetailPhoto(i),C("#detail-photo-img").alt=wt.title+(i==="real"?"\u306E\u5B9F\u7269\u5199\u771F":"\u306E\u30E2\u30C7\u30EB\u753B\u50CF"),C("#detail-photo-caption").textContent=i==="real"?wt.isDemo?"\u30C7\u30E2\u7528\u30A4\u30E1\u30FC\u30B8\uFF08\u5B9F\u7269\u5199\u771F\u3067\u306F\u3042\u308A\u307E\u305B\u3093\uFF09":"\u5B9F\u7269\u5199\u771F":"\u30E2\u30C7\u30EB\u753B\u50CF")}dn("[data-media]").forEach(tab=>tab.addEventListener("click",()=>{
  const wasModel=detailModelIsSelected();
  im(tab.dataset.media);
  if (tab.dataset.media === "model" && detailModelDeferred) loadDetailViewer();
  else if (wasModel!==detailModelIsSelected()) {
    if(detailModelIsSelected())$n?.resume();
    else $n?.pause();
  }
  const body=Fn.querySelector(".dialog-body");
  if(body.querySelector(".media-stage").getBoundingClientRect().top<body.getBoundingClientRect().top){
    body.scrollTop=0;
  }
}));async function prepareDetailModel(work, request, signal,onProgress) {
  if (!Ua) {
    const manifestRead = work.shared ? galleryModel(work,signal) : localModel(work);
    // Multi-file works can download the default model while its file list is in flight.
    const rootIndex = work.model.rootIndex;
    let root = null;
    if (work.shared && Number.isInteger(rootIndex) && !work.model.singleFile && !work.model.singleGlb) {
      const url = workFileURL(work,`model-${rootIndex}`);
      detailFastRoot = detailFastRoot?.url===url ? detailFastRoot :
        openedWarmFile?.url===url ? openedWarmFile : {name:work.model.root,url};
      root = detailFastRoot;
    }
    const rootRead = root && !lastGalleryModel?.manifest ? loadGalleryFile(root,{signal,onProgress}) : null;
    rootRead?.catch(()=>{});
    const manifest = await manifestRead;
    if (request !== On) return;
    if (rootRead && manifest.files[rootIndex]?.name===root.name && manifest.files[rootIndex].url===root.url) {
      manifest.files[rootIndex]=root;
    }
    Ua = manifest;
    um(C("#detail-model-select"), manifest, manifest.root, Ie.canManage);
    C("#detail-model-select-label").hidden = ll(manifest).length < 2;
  }
  const root = C("#detail-model-select").value || Ua.root;
  const model = {...Ua, root};
  C("#detail-model-name").textContent = Ie.canManage ? root : "";
  return {model, source: await readModelBytes(model, {parsedGltf:true,signal,onProgress})};
}
async function renderModelImage(viewer,parsed,background,view,surfaceFinish=view?.surfaceFinish){
  const host=document.createElement("div");
  host.className="model-thumbnail-render";
  host.setAttribute("aria-hidden","true");
  document.body.append(host);
  let thumbnail;
  try{
    thumbnail=viewer.renderModel(host,parsed,background,view,{surfaceFinish});
    return await thumbnail.snapshot({framed:true});
  }finally{
    if(thumbnail)thumbnail.dispose();else parsed.dispose();
    host.remove();
  }
}

// Only the authenticated administrator scans existing records. The regular
// version-checked update also preserves ownership, reactions and visibility.
let scannedImages=false;
async function repairMissingModelImages(){
  const button=C("#repair-model-images"),status=C("#repair-images-status");
  if(!Ie.canManage || button.disabled)return;
  button.disabled=true;
  status.hidden=false;
  let repaired=0;
  const failures=[];
  try{
    const works=Un.filter(work=>work.shared && !work.isDemo);
    for(const [index,work] of works.entries()){
      if(!Ie.canManage)break;
      status.textContent="モデル画像を確認中（"+(index+1)+" / "+works.length+"）";
      try{
        if(work.modelView?.hasModelImage!==false){
          const image=await fetch(work.modelPhotoURL,{method:"HEAD"});
          if(image.ok)continue;
          if(image.status!==404)throw Error("モデル画像を確認できません。");
        }
        const [model,viewer,photo]=await Promise.all([pl(work),loadViewer(),work.modelView?.hasRealImage===false?null:fetch(work.realPhotoURL)]);
        if(photo&&!photo.ok)throw Error("実物写真を読み込めません。");
        const realPhoto=photo?await photo.blob():null;
        const parsed=await viewer.parseModel(model);
        const modelPhoto=await renderModelImage(viewer,parsed,work.backgroundColor,work.modelView);
        const modelView={...(work.modelView||{position:[0,0,0],target:[0,0,0]}),hasModelImage:true};
        if(!Ie.canManage)break;
        await Mm({...work,realPhoto,modelPhoto,model,modelView},true,new AbortController().signal);
        repaired++;
      }catch(error){failures.push(work.title+"（"+error.message+"）")}
    }
    if(repaired)await Oa();
    status.textContent="確認完了 · 補完 "+repaired+"件"+(failures.length?" · 要再試行 "+failures.join("、"):"");
  }finally{button.disabled=false}
}
C("#repair-model-images").addEventListener("click",repairMissingModelImages);
const workDate = new Intl.DateTimeFormat("ja-JP",{dateStyle:"medium",timeStyle:"short"});
function updateDetailManagement(work, allowed, session=Ie) {
  const editable=allowed || (session.user?.role==="member" && work.shared && work.canEdit===true);
  const management=C("#detail-actions");
  const visibility=C("#work-visibility");
  const share=C("#share-local-work");
  C("#work-metadata").hidden=!allowed;
  C("#detail-model-name").textContent=allowed?work.model.root:"";
  C("#detail-date").textContent=allowed?workDate.format(work.createdAt):"";
  C("#edit-work").hidden=!editable;
  visibility.hidden=!allowed || (!work.shared && !work.isDemo);
  visibility.textContent=work.visibility==="hidden"?"公開する":"非公開にする";
  share.hidden=Ie.mode!=="shared" || !!work.shared || !!work.isDemo;
  management.hidden=!editable && share.hidden;
  management.open=false;
}
function drawDetailPoster(canvas,image){
  canvas.hidden=true;
  if(!image?.naturalWidth)return;
  const scale=Math.min(1,600/Math.max(image.naturalWidth,image.naturalHeight));
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const context=canvas.getContext("2d");
  if(context){context.drawImage(image,0,0,canvas.width,canvas.height);canvas.hidden=false}
}
function showLoadingPoster(card){
  drawDetailPoster(C("#detail-poster"),card?.querySelector("img"));
}
let detailOrigin;
const parkedDetails=new Map();
const parkedViewLifetime=30000;
// iPadOS can identify as a desktop Mac. Release old GPU contexts on touch Apple devices.
const touchApple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
const parkedViewLimit=2;
let warmDetailRenderer, detailTransfer, detailCacheBytes=0;
let detailAutoRecovery=false, detailRecoveryTimer;
function clearDetailRecovery(){
  clearTimeout(detailRecoveryTimer);
  detailRecoveryTimer=null;
}
function cancelDetailTransfer(){
  detailTransfer?.abort();
  detailTransfer=null;
}
function resumeDetailView(){
  if(!Fn.open || !detailModelIsSelected())return;
  if(document.hidden){
    $n?.pause();
    return;
  }
  if(detailModelDeferred)loadDetailViewer();
  else $n?.resume();
}
document.addEventListener("visibilitychange",resumeDetailView);
window.addEventListener("pageshow",event=>{if(event.persisted)resumeDetailView()});
function takeParkedDetail(work){
  const entry=parkedDetails.get(work);
  if(!entry)return null;
  parkedDetails.delete(work);
  clearTimeout(entry.timer);
  return entry;
}
function clearParkedDetail(work){
  takeParkedDetail(work)?.viewer.dispose();
}
function parkActiveDetail(){
  if(!$n)return;
  if(!touchApple && wt && detailCacheBytes && wt.visibility!=="hidden" && C("#viewer-status").hidden){
    clearParkedDetail(wt);
    const work=wt;
    $n.detach();
    parkedDetails.set(work,{
      viewer:$n,manifest:Ua,bytes:detailCacheBytes,
      timer:setTimeout(()=>clearParkedDetail(work),parkedViewLifetime)
    });
    let bytes=[...parkedDetails.values()].reduce((sum,entry)=>sum+entry.bytes,0);
    for(const [older,entry] of parkedDetails){
      if(parkedDetails.size<=parkedViewLimit && bytes<=previousModelByteLimit)break;
      clearParkedDetail(older);
      bytes-=entry.bytes;
    }
  }else $n.dispose();
  $n=null;
  detailCacheBytes=0;
}
function clearWarmDetailRenderer(){
  if(!warmDetailRenderer)return;
  const {renderer}=warmDetailRenderer;
  warmDetailRenderer=null;
  renderer.dispose();
  renderer.forceContextLoss();
}
function cacheableDetailBytes(work,manifest,estimatedBytes){
  if(!work?.shared || work.visibility==="hidden" || !estimatedBytes || !manifest)return 0;
  const memory=navigator.deviceMemory;
  if(memory>0 && memory<=2)return 0;
  const bytes=estimatedBytes + manifest.files.reduce((sum,file)=>sum+(file.blob?.size||0),0);
  return bytes<=previousModelByteLimit?bytes:0;
}
function sm(i,e,preferredMedia){
  clearDetailRecovery();
  detailAutoRecovery=false;
  cancelDetailTransfer();
  openedWarmFile=useModelWarmup(i);
  parkActiveDetail();
  clearWarmDetailRenderer();
  if(!Fn.open)detailOrigin={trigger:e,workId:e?.dataset.workId,x:scrollX,y:scrollY};
  On++;detailFastRoot=null;C("#viewer-help").open=false;clearDetailPhotos();xr(ol);$n?.dispose(),$n=null,Ua=null,C("#detail-model-select-label").hidden=!0,C("#detail-model-select").replaceChildren(),ku=e,wt=i;am(),C("#detail-title").textContent=i.title,C("#detail-author").textContent=i.author?"作者："+i.author:"",C("#detail-comment").textContent=i.comment,C("#detail-reactions").replaceChildren(jc(i.id,Xt)),updateDetailManagement(i,Ie.canManage),C("[data-media=image]").hidden=!photoAsset(i,"model"),C(".local-only").hidden=!!(i.shared&&!i.isDemo&&Ie.environment==="production"),C(".local-only").textContent=i.isDemo?"\u30C7\u30E2\u4F5C\u54C1\uFF08\u5B9F\u969B\u306E\u5FDC\u52DF\u3067\u306F\u3042\u308A\u307E\u305B\u3093\uFF09":i.shared?Ie.environment==="production"?"\u6295\u7A3F\u4F5C\u54C1":"\u5171\u6709\u30C6\u30B9\u30C8\u6295\u7A3F":"\u3053\u306E\u30D6\u30E9\u30A6\u30B6\u30FC\u5185\u306E\u30C6\u30B9\u30C8\u6295\u7A3F",document.querySelector("[data-media=real]").textContent=i.isDemo?"\u30C7\u30E2\u753B\u50CF":"\u5B9F\u7269\u5199\u771F";
  C("#viewer").style.backgroundColor=ps(i.backgroundColor);
  if (!Fn.open) Fn.showModal();
  for (const pane of Fn.querySelectorAll(".dialog-body, .detail-information, .detail-notes")) pane.scrollTop = 0;
  const real = photoAsset(i, "real"), modelImage = photoAsset(i, "model");
  C('[data-media="real"]').hidden=!real;
  C('[data-media="image"]').hidden=!modelImage;
  const media=(preferredMedia==="real" && real) || (preferredMedia==="image" && modelImage)
    ? preferredMedia : "model";
  detailModelDeferred=true;
  C("#viewer-status").hidden=true;
  C("#viewer-progress").hidden=true;
  C("#reset-view").disabled=true;
  const start=C("#retry-detail-model");
  start.textContent="3Dモデルを表示";
  start.hidden=false;
  im(media);
  if(media==="model")loadDetailViewer();
}
async function loadDetailViewer() {
  const work = wt;
  if (!work) return;
  if(document.hidden){detailModelDeferred=true;return}
  const request = ++On;
  clearDetailRecovery();
  cancelDetailTransfer();
  const status = C("#viewer-status"), retry = C("#retry-detail-model");
  const progress=C("#viewer-progress");
  progress.hidden=true;
  detailModelDeferred=false;
  const parked=takeParkedDetail(work);
  if(parked){
    const {viewer,manifest,bytes}=parked;
    Ua=manifest;
    um(C("#detail-model-select"),manifest,manifest.root,Ie.canManage);
    C("#detail-model-select-label").hidden=ll(manifest).length<2;
    C("#detail-model-name").textContent=Ie.canManage?manifest.root:"";
    $n=viewer;
    detailCacheBytes=bytes;
    C("#detail-poster").hidden=true;
    status.hidden=true;
    retry.hidden=true;
    im("model");
    viewer.resume();
    C("#reset-view").disabled=false;
    return;
  }
  clearWarmDetailRenderer();
  detailCacheBytes=0;
  showLoadingPoster(ku);
  const poster=C("#detail-poster");
  if(poster.hidden){
    const image=detailPhoto(photoAsset(work,"model") ? "image" : "real");
    const draw=()=>{if(request===On && !$n)drawDetailPoster(poster,image)};
    if(image.complete)draw();
    else image.addEventListener("load",draw,{once:true});
  }
  retry.textContent="3Dモデルを再読み込み";
  $n?.dispose();
  $n = null;
  retry.hidden = true;
  C("#reset-view").disabled = true;
  status.textContent = "3Dモデルを読み込み中…";
  status.hidden = false;
  const transfer=new AbortController();
  detailTransfer=transfer;
  let loading=true;
  const received=new Map();
  let lastProgress=-Infinity;
  const updateProgress=(file,bytes)=>{
    if(request!==On)return;
    received.set(file,bytes);
    const total=[...received.values()].reduce((sum,value)=>sum+value,0);
    if(!total){progress.hidden=true;return}
    const now=performance.now();
    if(now-lastProgress<180)return;
    lastProgress=now;
    progress.textContent="受信済み "+(total<1024?total+" B":total<1024*1024?Math.round(total/1024)+" KB":(total/(1024*1024)).toFixed(1)+" MB");
    progress.hidden=false;
  };
  try {
    const viewerRead=loadViewer().then(viewer=>{
      if(loading && request===On && !document.hidden && !touchApple)warmDetailRenderer={request,renderer:viewer.createModelRenderer(detailAutoRecovery)};
      return viewer;
    });
    const [prepared, viewer] = await Promise.all([prepareDetailModel(work, request,transfer.signal,updateProgress), viewerRead]);
    if (request !== On) return;
    progress.hidden=true;
    status.textContent="3D表示を準備中…";
    const parsed = await viewer.parseModel(prepared.model, prepared.source,{detailPreview:true});
    if (request !== On) {
      parsed.dispose();
      return;
    }
    if(document.hidden){
      parsed.dispose();
      detailModelDeferred=true;
      return;
    }
    const view = prepared.model.root === Ua.root ? work.modelView : null;
    const host = C("#viewer");
    // GPU suspension can precede canvas attachment during a slow download.
    if(warmDetailRenderer?.request===request && warmDetailRenderer.renderer.getContext().isContextLost()){
      clearWarmDetailRenderer();
    }
    const renderer=warmDetailRenderer?.request===request?warmDetailRenderer.renderer:undefined;
    const activeViewer = viewer.renderModel(host, parsed, work.backgroundColor, view, {
      renderer,lightweight:detailAutoRecovery,compactGPU:touchApple,
      surfaceFinish:work.modelView?.surfaceFinish,contactShadow:true,shadowStrength:work.modelView?.shadowStrength,gestureHint:true,
      onFirstFrame(){
        if(request!==On)return;
        poster.hidden=true;
        status.hidden=true;
      }
    });
    if(warmDetailRenderer?.request===request)warmDetailRenderer=null;
    $n = activeViewer;
    detailCacheBytes=prepared.model.root===Ua.root?cacheableDetailBytes(work,Ua,parsed.estimatedBytes):0;
    if(!detailModelIsSelected())activeViewer.pause();
    const canvas = host.querySelector("canvas");
    function recoverViewer(){
      if(parkedDetails.get(work)?.viewer===activeViewer){clearParkedDetail(work);return}
      if ($n !== activeViewer || !canvas.isConnected) return;
      $n = null;
      detailCacheBytes=0;
      activeViewer.dispose();
      showLoadingPoster(ku);
      C("#reset-view").disabled = true;
      status.textContent = "3D表示が中断されました。モデルを再読み込みできます。";
      status.hidden = false;
      if(document.hidden || !detailModelIsSelected()){
        detailAutoRecovery=true;
        detailModelDeferred=true;
        status.textContent="3D表示の再開を待っています…";
        return;
      }
      if(!detailAutoRecovery){
        detailAutoRecovery=true;
        const interruptedRequest=On;
        status.textContent="3D表示を復旧中…";
        detailRecoveryTimer=setTimeout(()=>{
          if(interruptedRequest!==On || !Fn.open)return;
          if(detailModelIsSelected())loadDetailViewer();
          else detailModelDeferred=true;
        },250);
        return;
      }
      retry.hidden = false;
    }
    canvas.addEventListener("webglcontextlost",recoverViewer,{once:true});
    canvas.addEventListener("spool-render-failed",recoverViewer,{once:true});
    C("#reset-view").disabled = false;
  } catch (error) {
    if (request !== On) return;
    status.textContent = error.message;
    retry.hidden = false;
  } finally {
    loading=false;
    if(request===On)progress.hidden=true;
    if(detailTransfer===transfer)cancelDetailTransfer();
    if(warmDetailRenderer?.request===request)clearWarmDetailRenderer();
  }
}
function Ba(){
  clearDetailRecovery();
  const origin=detailOrigin;
  detailOrigin=null;
  clearDetailPhotos();
  detailFastRoot=null;
  openedWarmFile=null;
  On++;
  cancelDetailTransfer();
  clearWarmDetailRenderer();
  parkActiveDetail();
  wt=null;
  Ua=null;
  xr(ol);
  C("#detail-photo-img").removeAttribute("src");
  Fn.close();
  const trigger=origin?.trigger?.isConnected ? origin.trigger : galleryCard(origin?.workId);
  (trigger || C("#works")).focus({preventScroll:true});
  if(origin && (scrollX!==origin.x || scrollY!==origin.y)){
    window.scrollTo({left:origin.x,top:origin.y,behavior:"instant"});
  }
}
C("#close-detail").addEventListener("click",Ba);var cl=null;function rm(i){let e=Fn.getBoundingClientRect();return i.clientX<e.left||i.clientX>e.right||i.clientY<e.top||i.clientY>e.bottom}Fn.addEventListener("pointerdown",i=>{cl=i.target===Fn&&rm(i)?i.pointerId:null});Fn.addEventListener("click",i=>{let e=cl!==null&&i.target===Fn&&rm(i);cl=null,e&&Ba()});Fn.addEventListener("pointercancel",()=>{cl=null});Fn.addEventListener("cancel",i=>{i.preventDefault(),Ba()});C("#reset-view").addEventListener("click",()=>$n?.reset());window.addEventListener("pagehide",event=>{
  // A suspended history entry still owns its canvases and blob URLs.
  if(event.persisted)return;
  cancelModelWarmup();
  clearDetailRecovery();
  cancelDetailTransfer();
  clearWarmDetailRenderer();
  for(const work of parkedDetails.keys())clearParkedDetail(work);
  bt?.dispose();
  $n?.dispose();
  xr(zu);
  xr(ol);
  Da.forEach(url=>URL.revokeObjectURL(url));
});
function am(){let i=Xu();C(".detail-navigation").hidden=i.length<2;let e=i.findIndex(t=>t.id===wt?.id);C("#previous-work").disabled=e<=0,C("#next-work").disabled=e<0||e>=i.length-1,C("#work-position").textContent=e>=0?e+1+" / "+i.length:""}
function detailNeighbor(direction) {
  const works = Xu();
  const index = works.findIndex(work => work.id === wt?.id);
  return index<0?null:works[index + direction];
}
function om(direction) {
  const neighbor=detailNeighbor(direction);
  if(!neighbor)return;
  const activeMedia=C('[data-media][aria-pressed="true"]')?.dataset.media;
  sm(neighbor, galleryCard(neighbor.id),activeMedia==="model" && detailModelDeferred ? null : activeMedia);
  C('[data-media][aria-pressed="true"]').focus({preventScroll:true});
}
for(const [id,direction] of [["#previous-work",-1],["#next-work",1]]){
  const button=C(id);
  button.addEventListener("click",()=>om(direction));
  button.addEventListener("pointerenter",event=>{
    const neighbor=detailNeighbor(direction);
    if(event.pointerType==="mouse" && detailModelIsSelected() && neighbor)scheduleModelWarmup(neighbor,button);
  });
  button.addEventListener("pointerdown",event=>{
    const neighbor=detailNeighbor(direction);
    if(event.isPrimary && event.pointerType==="touch" && detailModelIsSelected() && neighbor)scheduleModelWarmup(neighbor,button,0);
  });
  button.addEventListener("pointerleave",event=>{
    if(event.pointerType==="mouse" && warmingModel?.target===button)cancelModelWarmup();
  });
  button.addEventListener("pointercancel",()=>{
    if(warmingModel?.target===button)cancelModelWarmup();
  });
}
let autoShot=null,autoFinish,autoBackground,shotTimer;
function scheduleModelShot(){
  clearTimeout(shotTimer);
  const input=C("#model-photo"),previous=autoShot,viewer=bt,revision=xi;
  if(!viewer||!previous||input.files[0]!==previous)return;
  shotTimer=setTimeout(async()=>{
    const finish=entryFinish.value,background=nm();
    const current=()=>viewer===bt&&revision===xi&&_r.open&&!xs&&input.files[0]===previous;
    if(!current()||(autoFinish===finish&&autoBackground===background))return;
    try{
      const blob=await viewer.snapshot({photo:true});
      if(!current()||finish!==entryFinish.value||background!==nm())return;
      setCapturedPhoto(blob,true);
      autoFinish=finish;
      autoBackground=background;
    }catch{
      if(current())C("#model-feedback").textContent="モデル画像を更新できませんでした。保存時に再撮影します。";
    }
  },300);
}
function setCapturedPhoto(blob,automatic=false){
  const input=C("#model-photo"),transfer=new DataTransfer();
  transfer.items.add(new File([blob],"model-view.png",{type:"image/png"}));
  input.files=transfer.files;
  capturedModelPhoto=input.files[0];
  autoShot=automatic?capturedModelPhoto:null;
  input.dispatchEvent(new Event("change",{bubbles:true}));
}
async function showModelPhotoPreview(viewer,revision){
  const input=C("#model-photo");
  if(!C("#model-files").files.length || input.files.length)return;
  try{
    const finish=entryFinish.value,background=nm();
    const blob=await viewer.snapshot({photo:true});
    if(revision!==xi || input.files.length || !_r.open)return;
    autoFinish=finish;
    autoBackground=background;
    setCapturedPhoto(blob,true);
    if(finish!==entryFinish.value||background!==nm())scheduleModelShot();
    C("#model-feedback").textContent="モデル画像を自動撮影しました。";
  }catch{
    if(revision===xi)C("#model-feedback").textContent="自動撮影できませんでした。モデル画像を選ぶか、撮影をお試しください。";
  }
}
let entryModelIssue="";
let previewPending=false;
function syncEntrySubmit(){
  C("#post-button").disabled=Boolean(xs || editAssetLoad || previewPending);
}
function invalidateEntryPreview(){
  entryModelIssue="";
  xi++;
  previewPending=false;
  syncEntrySubmit();
}
async function Yu(){
  const revision=++xi;
  entryModelIssue="";
  previewPending=true;
  syncEntrySubmit();
  Wt=bt?.getView()||Wt;
  bt?.dispose();
  bt=null;
  const status=C("#preview-status"), button=C("#preview-model"), select=C("#preview-model-select");
  status.textContent="モデルを確認しています…";
  button.disabled=true;
  try{
    const model=await fm(select.value);
    if(revision!==xi)return;
    const roots=ll(model);
    um(select,model,roots.includes(select.value)?select.value:model.root);
    C("#preview-model-select-label").hidden=roots.length<2;
    updateEntryMetadata();
    const root=select.value;
    const viewer=await loadViewer();
    let parsed;
    try{
      parsed=await viewer.parseModel({...model,root});
    }catch(error){
      if(revision===xi)entryModelIssue=error.message;
      throw error;
    }
    if(revision!==xi){parsed.dispose();return}
    C("#submission-viewer").hidden=false;
    C("#preview-tools").hidden=false;
    bt=viewer.renderModel(C("#submission-viewer"),parsed,nm(),Wt,{
      surfaceFinish:C("#entry-finish").value,contactShadow:true,shadowStrength:C("#entry-shadow").value,gestureHint:true
    });
    renderedEntry={files:model.files,root,viewer:bt};
    status.textContent="モデル画像を準備中…";
    await showModelPhotoPreview(bt,revision);
    if(revision===xi)status.textContent="";
  }catch(error){
    if(revision===xi){
      if(error.code==="missing-model-resource")entryModelIssue=error.message;
      status.textContent=error.message;
      C("#submission-viewer").hidden=true;
      C("#preview-tools").hidden=true;
    }
  }finally{
    if(revision===xi){
      previewPending=false;
      syncEntrySubmit();
      button.disabled=false;
    }
    pm.update();
  }
}
C("#preview-model").addEventListener("click",Yu);C("#preview-reset").addEventListener("click",()=>{bt?.reset(),Wt=null});Ut.addEventListener("backgroundchange",i=>{bt?.setBackground(i.detail);scheduleModelShot()});C("#model-files").addEventListener("change", () => {
  const selected=C("#model-files").files;
  if(!selected.length && Ye)Wt=Ye.modelView||null;
  if(selected.length || Ye?.model.files.some(file=>/\.(glb|gltf)$/i.test(file.name)))void Yu();
});
C("#work-visibility").addEventListener("click",async event=>{
  const work=wt, button=event.currentTarget;
  if(!work || button.disabled)return;
  const visibility=work.visibility==="hidden"?"public":"hidden";
  button.disabled=true;
  try{
    await Ge("/works/"+work.id+"/visibility",{method:"PUT",body:JSON.stringify({visibility})});
    const listedWork=Un.find(entry=>entry.id===work.id);
    if(listedWork)listedWork.visibility=visibility;
    if(wt?.id===work.id){
      wt.visibility=visibility;
      button.textContent=visibility==="hidden"?"公開する":"非公開にする";
    }
    Bn();
    Xt(visibility==="hidden"?"作品を非公開にしました。":"作品を公開しました。");
  }catch(error){Xt(error.message)}
  finally{button.disabled=false}
});
C("#share-local-work").addEventListener("click",async()=>{if(!wt||!confirm("\u3053\u306E\u4F5C\u54C1\u306E\u5199\u771F\u30683D\u30E2\u30C7\u30EB\u3092\u3001\u30C6\u30B9\u30C8\u7528\u306E\u5171\u6709\u4FDD\u5B58\u3078\u9001\u4FE1\u3057\u307E\u3059\u304B\uFF1F"))return;let i=wt;C("#share-local-work").disabled=!0;try{await ml(i),await Gu("readwrite",e=>e.delete(i.id)),Ba(),await Oa(),Xt("\u4F5C\u54C1\u3092\u5171\u6709\u4FDD\u5B58\u3078\u79FB\u3057\u307E\u3057\u305F\u3002")}catch(e){Xt(e.message)}finally{C("#share-local-work").disabled=!1}});function cm(i){let e=document.createElement("div");e.className="config-row",e.dataset.id=i.id;let t=document.createElement("input");t.value=i.icon,t.maxLength=12,t.required=!0,t.setAttribute("aria-label","\u30A2\u30A4\u30B3\u30F3"),t.className="config-icon";let n=document.createElement("input");n.value=i.label,n.maxLength=30,n.required=!0,n.setAttribute("aria-label","\u8868\u793A\u540D"),n.className="config-name";let s=document.createElement("input");s.type="checkbox",s.checked=i.enabled,s.className="config-enabled";let r=document.createElement("label");r.append(s,document.createTextNode("\u8868\u793A\u3059\u308B"));let a=document.createElement("button");a.type="button",a.className="danger config-remove",a.textContent="\u524A\u9664",a.setAttribute("aria-label","\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u3092\u524A\u9664"),a.addEventListener("click",()=>{if(confirm("\u3053\u306E\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u3092\u524A\u9664\u3057\u307E\u3059\u304B\uFF1F\u4F5C\u54C1\u4E00\u89A7\u30FB\u4F5C\u54C1\u8A73\u7D30\u306B\u8868\u793A\u3055\u308C\u306A\u304F\u306A\u308A\u307E\u3059\u3002\u540C\u3058\u540D\u524D\u3067\u4F5C\u308A\u76F4\u3057\u3066\u3082\u3001\u4EE5\u524D\u306E\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u6570\u306F\u5F15\u304D\u7D99\u304C\u308C\u307E\u305B\u3093\u3002")){let u=e.closest("form");e.remove(),u?.dispatchEvent(new Event("input",{bubbles:!0}))}});let o=document.createElement("label");o.className="reaction-icon-field";let c=document.createElement("span");c.textContent="\u30A2\u30A4\u30B3\u30F3",o.append(c,t);let l=document.createElement("label");l.className="reaction-name-field";let h=document.createElement("span");return h.textContent="\u8868\u793A\u540D",l.append(h,n),e.append(Wa(e,i.label),o,l,r,a),e}C("#reaction-settings-add").addEventListener("click",()=>{if(C("#reaction-settings-rows").children.length>=8){C("#reaction-settings-error").textContent="\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3\u306F\u6700\u59278\u7A2E\u985E\u307E\u3067\u8FFD\u52A0\u3067\u304D\u307E\u3059\u3002";return}C("#reaction-settings-rows").append(cm({id:"reaction-"+crypto.randomUUID(),icon:"\u2728",label:"\u65B0\u3057\u3044\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3",enabled:!0})),C("#reaction-settings-form").dispatchEvent(new Event("input",{bubbles:!0}))});var Fi=rd({form:C("#reaction-settings-form"),rows:C("#reaction-settings-rows"),renderRow:cm,onSaved:i=>{Ie.reactions=i,C("#admin-error").textContent="",su(i.types)}}),Bi=C("#gallery-refresh");async function retryGallery(event){
      if(Bi.disabled)return;
      const retry=C("#gallery-retry"),fromError=event.currentTarget===retry;
      Bi.disabled=retry.disabled=true;
      try{if(!rl||document.body.dataset.environment==="production"){await gb()}else{await iu();await Oa()}}
      catch(error){Xt(error.message)}
      finally{
        Bi.disabled=retry.disabled=false;
        if(fromError)(C("#gallery-error").hidden?Bi:retry).focus();
      }
    }
    Bi.addEventListener("click",retryGallery);
    C("#gallery-retry").addEventListener("click",retryGallery);function updateEntryMetadata(){
  const selected=C("#model-files").files;
  const next=[...selected].find(file=>/\.(gltf|glb|stl)$/i.test(file.name));
  const saved=Ye?.model.files.filter(file=>/\.(glb|gltf)$/i.test(file.name));
  const root=saved?.find(file=>file.name===Ye.model.root)||saved?.[0];
  C("#entry-model-name").textContent=C("#preview-model-select").value||next?.name||root?.name||(editAssetLoad && Ye?.model.root)||"未選択";
  C("#entry-created-at").textContent=Ye?workDate.format(Ye.createdAt):"投稿時に記録されます";
}
function Ku(){updateEntryMetadata();let i=!!Ye;C("#existing-assets").hidden=!i,C("#submission-title").textContent=i?"\u4F5C\u54C1\u3092\u7DE8\u96C6":"\u4F5C\u54C1\u3092\u6295\u7A3F",C("#post-button").textContent=i?"\u5909\u66F4\u3092\u4FDD\u5B58":Ie.environment==="production"?"\u6295\u7A3F\u3059\u308B":"\u30C6\u30B9\u30C8\u6295\u7A3F\u3059\u308B";for(let e of["model-files"])document.getElementById(e).required=!i}let editAssetLoad=null;
function setEditAssetLoad(controller){
  editAssetLoad=controller;
  for(const node of Ut.querySelectorAll(".upload-grid,.model-drop,#existing-assets,.submission-preview,.draft-tools"))
    node.inert=!!controller;
  syncEntrySubmit();
  C("#edit-assets-loading").hidden=!controller;
}
_r.addEventListener("close",()=>{
  if(_r.open)return;
  editAssetLoad?.abort();
  setEditAssetLoad(null);
});
async function loadEditAssets(work){
  editAssetLoad?.abort();
  const controller=new AbortController(),signal=controller.signal;
  const notice=C("#edit-assets-loading"),retry=notice.querySelector("button");
  const active=()=>editAssetLoad===controller && _r.open && Ye?.id===work.id;
  setEditAssetLoad(controller);
  notice.querySelector("span").textContent="登録済みの写真とモデルを読み込み中…";
  retry.hidden=true;
  async function photo(url,optional=false){
    try{return await editBlob(url,signal)}
    catch(error){
      if(optional&&error.status===404)return null;
      if(signal.aborted||error.code==="model-idle-timeout")throw error;
      throw Error("登録済みの画像を読み込めませんでした。再試行してください。");
    }
  }
  try{
    const [realPhoto,modelPhoto,model]=await Promise.all([
      work.modelView?.hasRealImage===false?null:work.realPhotoURL?photo(work.realPhotoURL):work.realPhoto,
      work.modelView?.hasModelImage===false?null:work.modelPhotoURL?photo(work.modelPhotoURL,work.modelView?.hasModelImage!==true):work.modelPhoto,
      work.shared?pl(work,signal):localModel(work)
    ]);
    if(!active())return;
    Object.assign(Ye,{realPhoto,modelPhoto,model});
    originalModelFileCount=model.files.length;
    ul();updateEntryMetadata();
    C("#real-feedback").textContent=realPhoto?"登録済みの写真を使用します。":"";
    C("#model-feedback").textContent=modelPhoto?"登録済みのモデル画像を使用します。":"モデル画像を省略すると、3Dモデルから作成します。";
    C("#model-files-feedback").textContent="現在のモデル："+model.root;
    setEditAssetLoad(null);
    pm.update();
    await Yu();
  }catch(error){
    if(!active())return;
    controller.abort();
    notice.querySelector("span").textContent=error.code==="model-idle-timeout"||error.name==="TimeoutError"
      ?"写真・モデルの受信が止まりました。通信状態を確認して再試行してください。":error.message;
    retry.hidden=false;
    retry.onclick=()=>loadEditAssets(work);
  }
}
async function lm(work){
  const edit=C("#edit-work");
  if(!work||edit.disabled)return;
  const revision=On;
  if(C("#admin-panel").open)Na={scroll:C(".admin-main").scrollTop,id:work.id};
  edit.disabled=true;
  try{
    editingPassword=null;
    if(!Ie.canManage && Ie.mode==="shared"){
      editingPassword=await (await loadEditAccess()).unlockEditing(work.id);
      if(!editingPassword||On!==revision||wt?.id!==work.id)return;
    }
    Ba();C("#admin-panel").close();Ut.reset();
    Ye={...work,model:{...work.model,files:[]}};
    originalModelFileCount=0;
    C("#preview-model-select").replaceChildren();
    for(const id of Object.keys(Fa))gs(document.getElementById(id));
    Wt=work.modelView||null;
    C("#entry-thumbnail").value=thumbnailSource(work);
    entryFinish.value=work.modelView?.surfaceFinish||"original";
    if(!entryFinish.value)entryFinish.value="original";
    const shadowInput=C("#entry-shadow");
    shadowInput.value=work.modelView?.shadowStrength ?? "soft";
    if(!shadowInput.value)shadowInput.value="soft";
    Ut.elements.title.value=work.title;
    Ut.elements.comment.value=work.comment;
    Ut.elements.author.value=work.author||"";
    C("#background-hex").value=ps(work.backgroundColor);
    C("#background-hex").dispatchEvent(new Event("input",{bubbles:true}));
    Ku();hl.reset();ul();
    C("#submission-error").hidden=true;
    Vu=C("#works [data-open-submission]");
    _r.showModal();
    void loadEditAssets(work);
    updateEntryMetadata();
  }catch(error){Na=null;Xt(error.message)}
  finally{edit.disabled=false}
}
C("#edit-work").addEventListener("click",()=>lm(wt));
const cameraDialog=C("#entry-camera");
const previewViewer=C("#submission-viewer");
const cameraHome=previewViewer.parentElement;
const shootButton=C("#entry-camera-shoot");
let cameraOpener=null,formScroll=0;
function openEntryCamera(event){
  if(!bt || xs || cameraDialog.open)return;
  cameraOpener=event.currentTarget;
  formScroll=_r.querySelector(".dialog-body").scrollTop;
  C("#entry-camera-error").hidden=true;
  cameraDialog.showModal();
  C("#entry-camera-stage").append(previewViewer);
  shootButton.focus({preventScroll:true});
}
C("#expand-entry-preview").addEventListener("click",openEntryCamera);
C("#use-model-thumbnail").addEventListener("click",openEntryCamera);
C("#entry-camera-close").addEventListener("click",()=>cameraDialog.close());
cameraDialog.addEventListener("cancel",event=>{if(shootButton.disabled)event.preventDefault()});
cameraDialog.addEventListener("close",()=>{
  if(cameraDialog.open)return;
  cameraHome.prepend(previewViewer);
  cameraOpener?.focus({preventScroll:true});
  _r.querySelector(".dialog-body").scrollTop=formScroll;
});
shootButton.addEventListener("click",async()=>{
  if(!bt || shootButton.disabled)return;
  shootButton.disabled=true;
  C("#entry-camera-close").disabled=true;
  try{
    const blob=await bt.snapshot({framed:true});
    setCapturedPhoto(blob);
    C("#model-feedback").textContent="3Dプレビューからモデル画像を設定しました。";
    cameraDialog.close();
    Xt("モデル画像を設定しました。");
  }catch(error){
    const issue=C("#entry-camera-error");
    issue.textContent=error.message;
    issue.hidden=false;
  }finally{
    shootButton.disabled=false;
    C("#entry-camera-close").disabled=false;
  }
});
var ki=document.createElement("button");ki.type="button";ki.className="secondary";ki.textContent="\u7BA1\u7406\u753B\u9762";let submissionSchedule;
function syncEventAdmin(session){
 clearTimeout(submissionSchedule);
 const now=Date.now();
 const next=[session.operations?.startsAt,session.operations?.closesAt].filter(time=>time>now).sort((a,b)=>a-b)[0];
 if(next && session.user?.role!=="guest")submissionSchedule=setTimeout(()=>{iu().catch(()=>{})},Math.min(next-now+50,2147483647));
 Ie.operations=session.operations;Ie.canSubmit=session.canSubmit;
 const limited=session.operations?.reactionLimited===true;
 Xv=limited?session.operations.limit:Infinity;
 $h=limited?session.operations.seconds*1000:0;
 if(!limited)reactionIssues.clear();
 setSubmissionVisibility(session.user?.role==="guest");
 const allowed=session?.canManage===true && session?.user?.role==="admin";
 const showTotals=allowed&&!reactionInvite;
 const sort=C("#sort-by");
 for(const option of sort.options)if(option.value==="reactions"||option.value==="velocity")option.disabled=option.hidden=!showTotals;
 if(!showTotals){
   Jc={};
   sort.value="date";
   for(const badge of document.querySelectorAll(".reaction-count"))badge.remove();
 }
 const venueOpen=C('#admin-venue-open');
 venueOpen.hidden=!allowed||!!reactionInvite;
 if(!allowed){
   C('#lottery-admin')?.close();
   C('#lottery-admin')?.remove();
   C('#lottery-entry.secondary')?.remove();
 }
 if(Ie.canManage===true && !allowed && ki.isConnected){ki.remove();C("#admin-panel").close();location.reload();return}
 if(wt && (Ie.user?.role!==session?.user?.role || C("#work-metadata").hidden===allowed))updateDetailManagement(wt,allowed,session);
 Ie.canManage=allowed;
 pr();
 C("#admin-panel").inert=!allowed;
 C("#reaction-settings-open").hidden=!allowed;
 C("#hidden-filter-label").hidden=!allowed;
 if(allowed&&!reactionInvite){
   setupLotteryAdmin();
   venueOpen.onclick=()=>{if(Ie.canManage)C('#lottery-entry')?.click()};
 }
 C('#admin-operations-open').onclick=async()=>{
   if(!Ie.canManage)return;
   if(C('#admin-content').hidden)await hm('content');
   if(!Ie.canManage||C('#admin-content').hidden)return;
   const fold=C('#operations-form').closest('details');
   fold.open=true;
   fold.querySelector('summary').focus();
   fold.scrollIntoView({block:'nearest'});
 };
 if(allowed){if(!Ui)Bp(Xt);if(!ki.isConnected)C(".gallery-heading-actions").prepend(ki)}else ki.remove();
}
function openRules(){
 editOperations(Ie,Ca(Ie.content),Un,async()=>{
   await iu();openRules();renderWinners();
 });
}
function renderWinners(){
 for(const row of document.querySelectorAll(".event-award-entry")){
   row.querySelector(".award-winner")?.remove();
   const id=Ie.operations?.winners?.[row.dataset.awardId];
   const work=id && Un.find(item=>item.id===id && item.visibility!=="hidden" && !item.isDemo);
   if(work){
     const button=document.createElement("button");
     button.className="secondary award-winner";button.textContent="受賞作品："+work.title;
     button.type="button";button.onclick=()=>openGalleryWork(work,button);
     row.querySelector("dd").append(button);
   }
 }
}
let historyLoader;
async function openReactionHistory(){
  const panel=C("#admin-reaction-history");
  const status=C("#reaction-history-status");
  status.textContent="記録を読み込んでいます…";
  try{
    historyLoader??=import(__EVENT_HISTORY_URL__).then(module=>module.initReactionHistory(panel));
    const refresh=await historyLoader;
    if(!panel.hidden&&C("#admin-panel").open)await refresh();
  }catch{
    historyLoader=null;
    status.textContent="分析画面を読み込めませんでした。もう一度タブを開いてください。";
  }
}
function matchesAdminWorkKind(work,kind){
  if(kind==="demo")return !!work.isDemo;
  if(kind==="submitted")return !work.isDemo;
  if(kind==="missing-image")return !work.isDemo && work.modelView?.hasModelImage===false;
  return true;
}
var tm=[];async function _i(){if(!scannedImages && Ie.canManage && C("#admin-panel").open && !C("#admin-works").hidden){scannedImages=true;void repairMissingModelImages()}xr(tm);let i=C("#admin-work-list");i.replaceChildren();let e=C("#admin-search").value.normalize("NFKC").toLocaleLowerCase(),t=C("#admin-sort").value,kind=C("#admin-work-kind").value,n=Un.filter(r=>(r.shared||r.isDemo)&&matchesAdminWorkKind(r,kind)&&(C("#admin-filter").value==="all"||(r.visibility||"public")===C("#admin-filter").value)&&(!e||(r.title+" "+(r.author||"")).normalize("NFKC").toLocaleLowerCase().includes(e))).sort((r,a)=>t==="updated"?(a.updatedAt||a.createdAt)-(r.updatedAt||r.createdAt):t==="reactions"?tu(a.id)-tu(r.id)||a.createdAt-r.createdAt:t==="title"?r.title.localeCompare(a.title,"ja"):t==="author"?(r.author||"").localeCompare(a.author||"","ja"):t==="old"?r.createdAt-a.createdAt:a.createdAt-r.createdAt),s=Un.filter(r=>r.shared||r.isDemo);if(Ie.canManage)renderWorkReport(n,fs.filter(type=>type.enabled),fr);C("#admin-work-result").textContent=n.length+"\u4EF6\u3092\u8868\u793A \uFF0F \u5168"+s.length+"\u4EF6",C("#admin-work-summary").replaceChildren(...[["\u3059\u3079\u3066",s.length,"all"],["\u516C\u958B\u4E2D",s.filter(r=>r.visibility!=="hidden").length,"public"],["\u975E\u516C\u958B",s.filter(r=>r.visibility==="hidden").length,"hidden"]].map(([r,a,o])=>{let c=document.createElement("button");c.type="button",c.className="admin-stat",c.setAttribute("aria-pressed",String(C("#admin-filter").value===o));let l=document.createElement("span"),h=document.createElement("strong");return l.textContent=r,h.textContent=a,c.append(l,h),c.addEventListener("click",()=>{C("#admin-filter").value=o,_i()}),c})),n.length||(i.textContent="\u8A72\u5F53\u3059\u308B\u4F5C\u54C1\u306F\u3042\u308A\u307E\u305B\u3093\u3002");for(let r of n){let a=document.createElement("div");a.className="admin-work-row",a.dataset.id=r.id;let o=document.createElement("strong");o.textContent=r.title;let c=document.createElement("span");c.className="admin-work-author",c.textContent="\u4F5C\u8005\uFF1A"+(r.author||"\u672A\u767B\u9332");let l=document.createElement("div");l.className="admin-work-info";let h=workThumbnail(r,tm,{decorative:true});h.className="admin-work-thumbnail";let u=document.createElement("small");u.className="admin-work-date",u.textContent="投稿 "+new Date(r.createdAt).toLocaleDateString("ja-JP")+
  (r.updatedAt>r.createdAt?" · 更新 "+new Date(r.updatedAt).toLocaleDateString("ja-JP"):"")+
  " · リアクション "+tu(r.id)+"件",l.append(h,o,c,u);let d=document.createElement("span");d.className="admin-status "+(r.visibility==="hidden"?"is-hidden":"is-public"),d.textContent=r.visibility==="hidden"?"\u975E\u516C\u958B":"\u516C\u958B\u4E2D";let f=document.createElement("button");f.type="button",f.className="secondary",f.textContent=r.visibility==="hidden"?"\u516C\u958B\u3059\u308B":"\u975E\u516C\u958B\u306B\u3059\u308B",f.addEventListener("click",async()=>{f.disabled=!0;try{let p=r.visibility==="hidden"?"public":"hidden";await Ge("/works/"+r.id+"/visibility",{method:"PUT",body:JSON.stringify({visibility:p})}),r.visibility=p,Bn(),await _i()}catch(p){C("#admin-error").textContent=p.message}finally{f.disabled=!1}});let g=document.createElement("button");g.type="button",g.className="primary admin-edit",g.textContent="\u5185\u5BB9\u3092\u7DE8\u96C6",g.addEventListener("click",async()=>{g.disabled=!0,wt=r,On++;try{await lm(r)}finally{g.disabled=!1}});let x=document.createElement("button");x.type="button",x.className="danger",x.textContent="\u524A\u9664",x.addEventListener("click",async()=>{if(confirm("\u300C"+r.title+"\u300D\u3092\u524A\u9664\u3057\u307E\u3059\u304B\uFF1F\u7BA1\u7406\u753B\u9762\u306E\u300C\u524A\u9664\u6E08\u307F\u300D\u304B\u3089\u5FA9\u5143\u3067\u304D\u307E\u3059\u3002")){x.disabled=!0;try{await Ge("/works/"+r.id,{method:"DELETE"}),Un=Un.filter(p=>p.id!==r.id),Bn(),await _i(),Xt("\u4F5C\u54C1\u3092\u524A\u9664\u3057\u307E\u3057\u305F\u3002")}catch(p){C("#admin-error").textContent=p.message,x.disabled=!1}}});let m=document.createElement("div");m.className="admin-work-actions",m.append(g,f,x),a.append(l,d,m),i.append(a)}}async function hm(i){if(!Ie.canManage)return;if(Fi.pending&&!await Fi.flush()||i!=="content"&&!C("#admin-content").hidden&&!kp())return;C("#reaction-settings-footer").hidden=i!=="reactions",C("#event-content-footer").hidden=i!=="content";for(let t of["content","works","reactions","reaction-history","history","trash","backups","access"])C("#admin-"+t).hidden=t!==i;dn("[data-admin-tab]").forEach(t=>t.setAttribute("aria-pressed",String(t.dataset.adminTab===i)));let e={"reaction-history":["リアクション記録","作品ごとの開始時点・増加数・終了時点を確認できます。"],access:["作品の編集権限","公開作品を編集できるアカウントと編集用パスワードを設定します。"],works:["\u4F5C\u54C1","\u6295\u7A3F\u306E\u78BA\u8A8D\u30FB\u7DE8\u96C6\u3001\u516C\u958B\u72B6\u614B\u306E\u5909\u66F4\u3092\u884C\u3044\u307E\u3059\u3002"],content:["\u30A4\u30D9\u30F3\u30C8\u5185\u5BB9","\u5909\u66F4\u3057\u305F\u5185\u5BB9\u3092\u30D7\u30EC\u30D3\u30E5\u30FC\u3067\u78BA\u8A8D\u3057\u3066\u304B\u3089\u53CD\u6620\u3057\u307E\u3059\u3002"],reactions:["\u30EA\u30A2\u30AF\u30B7\u30E7\u30F3","\u7A2E\u985E\u3092\u7DE8\u96C6\u3067\u304D\u307E\u3059\u3002\u4E26\u3079\u66FF\u3048\u30CF\u30F3\u30C9\u30EB\u3092\u30C9\u30E9\u30C3\u30B0\u3059\u308B\u3068\u8868\u793A\u9806\u3092\u5909\u66F4\u3067\u304D\u307E\u3059\u3002"],trash:["\u524A\u9664\u6E08\u307F","\u524A\u9664\u3057\u305F\u4F5C\u54C1\u3092\u975E\u516C\u958B\u3067\u5FA9\u5143\u3067\u304D\u307E\u3059\u3002"],history:["\u5909\u66F4\u5C65\u6B74","\u5909\u66F4\u5185\u5BB9\u3092\u6BD4\u8F03\u3057\u3001\u4EE5\u524D\u306E\u72B6\u614B\u306B\u623B\u305B\u307E\u3059\u3002"],backups:["\u30D0\u30C3\u30AF\u30A2\u30C3\u30D7","\u73FE\u5728\u306E\u5185\u5BB9\u3092\u4FDD\u5B58\u3057\u3001\u5FC5\u8981\u306A\u3068\u304D\u306B\u5FA9\u5143\u3067\u304D\u307E\u3059\u3002"]};C("#admin-screen-title").textContent=e[i][0],C("#admin-screen-description").textContent=e[i][1],C(".admin-main").scrollTop=0,C("#admin-error").textContent="";try{if(i==="reactions"){let t=C("#reaction-settings-form");t.inert=!0,Fi.beginLoad();let n=!1;try{await iu(),Fi.load(Ie.reactions),n=!0}finally{Fi.endLoad(n)}}if(i==="content"){C("#event-content-fields").replaceChildren(),C("#event-content-save").disabled=!0,C("#start-live-edit").disabled=!0;try{let t=await Ge("/session");Ie.operations=t.operations,Ie.content=t.content,Fp()}finally{C("#event-content-save").disabled=!1,C("#start-live-edit").disabled=!1}}i==="reaction-history"&&openReactionHistory(),i==="content"&&openRules(),i==="access"&&await (await loadEditAccess()).loadEditAccounts(),i==="works"&&await _i(),i==="history"&&await Rp(sl),i==="trash"&&await Yh(sl),i==="backups"&&await Gc(sl)}catch(t){C("#admin-error").textContent=t.message}}ki.addEventListener("click",async()=>{if(Ie.canManage){if(document.body.classList.contains("live-editing")){C("#live-editor-save").focus();return}C("#admin-panel").showModal(),await hm("works")}});C("#admin-close").addEventListener("click",async()=>{await Fi.flush()&&C("#admin-panel").close()});C("#admin-panel").addEventListener("cancel",async i=>{Fi.pending&&(i.preventDefault(),await Fi.flush()&&C("#admin-panel").close())});dn("[data-admin-tab]").forEach(i=>i.addEventListener("click",()=>hm(i.dataset.adminTab)));C("#admin-filter").addEventListener("change",_i);function ll(i){return i.files.filter(e=>/\.(gltf|glb)$/i.test(e.name)).map(e=>e.name)}function um(i,e,t,showNames=true){i.replaceChildren(...ll(e).map((n,index)=>{let s=document.createElement("option");return s.value=n,s.textContent=showNames?n:"モデル "+(index+1),s})),i.value=t}C("#preview-model-select").addEventListener("change",()=>{forgetModelSnapshot();bt?.dispose(),bt=null,Wt=null,Yu()});C("#detail-model-select").addEventListener("change", () => {
  loadDetailViewer();
});
C("#retry-detail-model").addEventListener("click",()=>{
  detailAutoRecovery=false;
  loadDetailViewer();
});
window.addEventListener("uploadprogress",i=>{xs&&(C("#save-progress").textContent="\u5171\u6709\u30B5\u30FC\u30D0\u30FC\u3078\u30A2\u30C3\u30D7\u30ED\u30FC\u30C9\u4E2D\u2026 "+i.detail+"%",C("#upload-meter").value=i.detail)});function dm(){let i=new Map((Ye?.model.files||[]).map(t=>[t.name,new File([t.blob],t.name,{type:t.blob.type})])),e=new Set;for(let t of C("#model-files").files){let n=t.webkitRelativePath||t.name;if(e.has(n))throw Error("\u8FFD\u52A0\u3057\u305F\u30E2\u30C7\u30EB\u95A2\u9023\u30D5\u30A1\u30A4\u30EB\u306B\u540C\u3058\u540D\u524D\u304C\u3042\u308A\u307E\u3059\u3002\u540D\u524D\u3092\u5909\u3048\u3066\u9078\u3073\u76F4\u3057\u3066\u304F\u3060\u3055\u3044\u3002");e.add(n),i.set(n,t)}return[...i.values()]}let originalModelFileCount=0;
let entryPackage=null;
let renderedEntry=null;
async function fm(preferred){
  const added=[...C("#model-files").files],existing=Ye?.model;
  const sameSelection=entryPackage && entryPackage.existing===existing &&
    added.length===entryPackage.added.length && added.every((file,index)=>file===entryPackage.added[index]);
  if(!sameSelection){
    const files=existing?dm():added;
    const read=packageModelFiles(files,existing?.root);
    const replacement=existing && added.find(file=>/\.(gltf|glb|stl)$/i.test(file.name));
    const entry={added,existing,read,replacementIndex:replacement?files.indexOf(replacement):-1};
    entryPackage=entry;
    read.catch(()=>{if(entryPackage===entry)entryPackage=null});
  }
  const entry=entryPackage,model=await entry.read;
  const root=model.roots.includes(preferred)?preferred:
    !preferred && entry.replacementIndex>=0?model.files[entry.replacementIndex].name:model.root;
  return {...model,root};
}function ul(){
  C("#existing-assets").hidden=!Ye;
  if(!Ye)return;
  const input=C("#model-files");
  const original=new Map(Ye.model.files.map(file=>[file.name,file.blob]));
  const added=new Map([...input.files].map(file=>[file.webkitRelativePath||file.name,file]));
  const files=new Map([...original,...added]);
  C("#existing-model-files").replaceChildren(...Array.from(files,([name,blob])=>{
    const item=document.createElement("li"),label=document.createElement("span"),action=document.createElement("button");
    const replacement=original.has(name)&&added.has(name);
    const suffix=replacement?"（差し替え中）":added.has(name)?"（追加）":"";
    label.textContent=name+" · "+(blob.size/1024/1024).toFixed(2)+"MB"+suffix;
    action.type="button";
    action.className="text-button";
    action.textContent=replacement?"元に戻す":"削除";
    action.setAttribute("aria-label",name+"を"+action.textContent);
    action.addEventListener("click",()=>{
      if(!added.has(name))Ye.model={...Ye.model,files:Ye.model.files.filter(file=>file.name!==name)};
      const remaining=new DataTransfer();
      for(const file of input.files)if((file.webkitRelativePath||file.name)!==name)remaining.items.add(file);
      input.files=remaining.files;
      input.dispatchEvent(new Event("change",{bubbles:true}));
      Ut.dispatchEvent(new Event("draftchange"));
    });
    item.append(label,action);
    return item;
  }));
}
C("#upload-cancel").addEventListener("click",()=>{sd(),C("#upload-cancel").disabled=!0,C("#upload-cancel").textContent="\u4E2D\u65AD\u4E2D\u2026"});window.addEventListener("uploadcommitting",()=>{C("#upload-cancel").disabled=!0,C("#save-progress").textContent="\u4FDD\u5B58\u3092\u78BA\u5B9A\u3057\u3066\u3044\u307E\u3059\u2026"});window.addEventListener("uploadretry",i=>{C("#save-progress").textContent="\u901A\u4FE1\u3092\u518D\u8A66\u884C\u3057\u3066\u3044\u307E\u3059\u2026 "+i.detail+"/2"});C("#admin-search").addEventListener("input",_i);C("#admin-sort").addEventListener("change",_i);C("#admin-work-kind").addEventListener("change",_i);Ip(sl);window.addEventListener("uploadstart",()=>{C("#upload-cancel").hidden=!1});Ut.addEventListener("draftrestored",()=>{C("#background-hex").dispatchEvent(new Event("input",{bubbles:!0})),Ye&&ul()});const entrySettings = C("#entry-settings");
const entryFinish=C("#entry-finish");
const updateFinish=()=>{bt?.setFinish(entryFinish.value);scheduleModelShot()};
entryFinish.addEventListener("change",updateFinish);
Ut.addEventListener("draftrestored",updateFinish);
const entryShadow=C("#entry-shadow");
const updateEntryShadow=()=>bt?.setShadow?.(entryShadow.value);
entryShadow.addEventListener("change",updateEntryShadow);
Ut.addEventListener("draftrestored",updateEntryShadow);
entrySettings.addEventListener("invalid", () => { entrySettings.open = true; }, true);
_r.addEventListener("close", () => { if (!_r.open) { entrySettings.open = false;clearEntryImageError();editingPassword=null; } });
var pm=ad(Ut,{editing:()=>Ye,files:dm});_r.addEventListener("toggle",()=>pm.update());async function sl(){let i=await Ge("/session");syncEventAdmin(i),Object.assign(Ie,i,{canManage:Ie.canManage}),dr(i.content),await nu(),await Oa()}
// Keep a single set of interactive controls when switching between layouts.
const wideDetail = matchMedia("(min-width: 1101px) and (min-height: 501px), (min-width: 961px) and (orientation: landscape) and (min-height: 501px)");
const portraitDetail = matchMedia("(max-width: 700px) and (orientation: portrait)");
function arrangeDetailControls() {
  const dialog = document.querySelector("#work-detail");
  const navigation = dialog.querySelector(".detail-navigation");
  const reactions = dialog.querySelector("#detail-reactions");
  const description = dialog.querySelector(".work-description");
  const descriptionPanel = dialog.querySelector(portraitDetail.matches ? ".detail-media" : ".detail-information");
  if (description.parentElement !== descriptionPanel) descriptionPanel.prepend(description);
  const focused = document.activeElement;
  const restoreFocus = navigation.contains(focused) || reactions.contains(focused);
  if (wideDetail.matches) {
    dialog.querySelector("#close-detail").before(navigation);
    dialog.querySelector(".detail-reaction-slot").append(reactions);
  } else {
    dialog.querySelector("#detail-comment").after(navigation);
    dialog.append(reactions);
  }
  if (restoreFocus) focused.focus({preventScroll: true});
}
wideDetail.addEventListener("change", arrangeDetailControls);
portraitDetail.addEventListener("change", arrangeDetailControls);
arrangeDetailControls();
export async function startGallery(reads,invite=null,mediaReady) {
  initialThumbnails=reads?.initialThumbnails;
  if(mediaReady){
    pendingGalleryMedia=mediaReady;
    mediaReady.then(()=>{pendingGalleryMedia=null},()=>{});
  }
  reactionInvite=invite;
  Bi.disabled=true;
  const returnFromInviteViewer=invite && history.state?.returnToEventWorks===true;
  if(returnFromInviteViewer){
    const state={...history.state};
    delete state.returnToEventWorks;
    history.replaceState(state,"");
  }
  if (location.hash==="#works" || returnFromInviteViewer) {
    galleryAnchorWatch=new AbortController();
    for (const type of ["wheel","touchmove","pointerdown","keydown"]) {
      window.addEventListener(type,()=>galleryAnchorWatch.abort(),{passive:true,signal:galleryAnchorWatch.signal});
    }
  }
  try { await gb(reads,true); }
  finally {
    initialThumbnails=null;
    Bi.disabled=false;
    if(mediaReady){
      try{await mediaReady}catch(error){
        if(!C("#gallery .work-card"))throw error;
        C("#gallery-error-message").textContent="作品画像に接続できませんでした。ページを再読み込みしてください。";
        C("#gallery-error").hidden=false;
      }
    }
    revealGallery();
  }
  if(Ie.mode==='shared'&&recoveryReady)resumeReactions();
}
