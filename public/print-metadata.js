// Read slicer metadata only. Uploaded machine instructions are never executed.
const PRINT_METADATA_LIMIT=16*1024*1024;
function slicerSeconds(value){
 const text=String(value??'').trim();
 if(/^\d+(?:\.\d+)?$/.test(text))return Number(text);
 const clock=/^(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)$/.exec(text);
 if(clock)return Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]);
 const units={d:86400,h:3600,m:60,s:1,ms:0.001};
 const term=/(\d+(?:\.\d+)?)\s*(milliseconds?|ms|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\s*/giy;
 let seconds=0;
 while(term.lastIndex<text.length){
  const match=term.exec(text);if(!match)return null;
  const unit=match[2].toLowerCase();
  seconds+=Number(match[1])*units[unit==='ms'||unit.startsWith('milli')?'ms':unit[0]];
 }
 return text?seconds:null;
}
function printUsageNumber(value,scale=1){
 if(!['string','number'].includes(typeof value)||!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(String(value).trim()))return null;
 const number=Number(value)*scale;
 return Number.isFinite(number)&&number>=0&&number<=1000000000?Math.round(number*1000)/1000:null;
}
// Hashes identify identical print files, regardless of their names. They contain no file contents.
const printFileDigests=new WeakMap();
async function printFileFingerprint(file){if(!globalThis.crypto?.subtle)return '';if(!printFileDigests.has(file))printFileDigests.set(file,(async()=>{const bytes=await file.arrayBuffer();return 'sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')})());return printFileDigests.get(file)}
function duplicatePrintFiles(rows){const seen=new Map(),duplicates=new Map();for(const row of rows){if(!row.fingerprint)continue;const prior=seen.get(row.fingerprint);if(prior&&prior.attachmentId!==row.attachmentId)duplicates.set(row.attachmentId,{id:prior.attachmentId,name:prior.file?.name||prior.name});else seen.set(row.fingerprint,prior||row);}return duplicates;}
function printProgressSummary(booking){const groups=bookingPrintGroups(booking),units=groups.flatMap(g=>g.units),done=units.filter(u=>u.status==='印刷済み').length;return {groups:groups.length,total:units.length,done,status:!units.length?'未着手':done===units.length?'完了':units.some(u=>u.status==='印刷途中'||u.status==='印刷済み')?'印刷途中':'未着手'};}
function validPrintProgress(rows){return Array.isArray(rows)&&rows.length<=128&&new Set(rows.map(x=>JSON.stringify([x?.kind,x?.id,x?.plate,x?.object||'']))).size===rows.length&&rows.every(x=>x&&['attachment','reference'].includes(x.kind)&&typeof x.id==='string'&&x.id.length>0&&x.id.length<=(x.kind==='attachment'?120:2048)&&typeof x.plate==='string'&&x.plate.length<=40&&(x.object===undefined||typeof x.object==='string'&&x.object.length<=120)&&['印刷予定','印刷途中','印刷済み','未定'].includes(x.status))}
function bookingPrintGroups(booking){const records=booking.filamentUsage?.progress||[],plates=booking.filamentUsage?.plates||[],groups=[];const add=(kind,id,name,plate='',metadata=null)=>{const objects=metadata?.objects?.length?metadata.objects:[{id:'',name:plate?'プレート '+plate:name}];const units=objects.map(o=>{const saved=records.find(p=>p.kind===kind&&p.id===id&&p.plate===plate&&(p.object||'')===o.id)||records.find(p=>p.kind===kind&&p.id===id&&p.plate===plate&&!p.object)||records.find(p=>p.kind===kind&&p.id===id&&!p.plate&&!p.object);return {kind,id,plate,object:o.id,name:o.name,status:booking.printStatus==='印刷済み'?'印刷済み':saved?.status||'印刷予定'}});groups.push({kind,id,name,plate,metadata,units});};for(const f of booking.attachments||[]){const selected=plates.filter(p=>p.attachmentId===f.id);if(selected.length)for(const p of selected)add('attachment',f.id,f.name,p.plate,p);else add('attachment',f.id,f.name);}for(const f of booking.files||[])if(validBookingFile(f))add('reference',f,bookingModelReferenceName(f));return groups;}
function bookingPrintUnits(booking){return bookingPrintGroups(booking).flatMap(g=>g.units)}
function printGroupStatus(group){const values=group.units.map(u=>u.status);return values.every(x=>x==='印刷済み')?'印刷済み':values.some(x=>x==='印刷途中'||x==='印刷済み')?'印刷途中':values.every(x=>x==='未定')?'未定':'印刷予定'}
function prunePrintProgress(usage,booking){if(!usage?.progress)return usage;const units=bookingPrintUnits({...booking,filamentUsage:usage});return {...usage,progress:usage.progress.filter(p=>units.some(u=>u.kind===p.kind&&u.id===p.id&&(u.plate===p.plate||!p.plate&&!p.object)&&(!p.object||u.object===p.object)))}}
function removePrintAttachments(usage,ids,booking){if(!usage)return usage;const next={...usage};if(next.fileQuantities)next.fileQuantities=next.fileQuantities.filter(q=>q.kind!=='attachment'||!ids.includes(q.id));if(usage.plates?.some(p=>ids.includes(p.attachmentId))){const plates=usage.plates.filter(p=>!ids.includes(p.attachmentId));if(plates.length){next.plates=plates;for(const key of ['grams','millimeters'])next[key]=plates.every(p=>p[key]!==null)?Number(plates.reduce((n,p)=>n+p[key],0).toFixed(3)):null;const values=plates.flatMap(p=>p.filaments||[]),map=new Map();for(const f of values){const key=f.type+':'+f.color,previous=map.get(key);map.set(key,previous?{...f,grams:previous.grams!==null&&f.grams!==null?Number((previous.grams+f.grams).toFixed(3)):null,millimeters:previous.millimeters!==null&&f.millimeters!==null?Number((previous.millimeters+f.millimeters).toFixed(3)):null}:{...f})}next.filaments=plates.every(p=>p.filaments?.length)?[...map.values()]:[];}else{delete next.plates;next.grams=null;next.millimeters=null;next.filaments=[];next.missingPrintData=true;}}return prunePrintProgress(next,booking)}
function hasPrintEstimate(usage){return !!usage&&(usage.grams!==null||usage.millimeters!==null||usage.plates?.length||usage.filaments?.some(f=>f.grams!==null||f.millimeters!==null))}
function exactPrintDuration(seconds){if(seconds===null||seconds===undefined)return '時間未取得';const n=Math.round(seconds);return (Math.floor(n/3600)?Math.floor(n/3600)+'時間':'')+(Math.floor(n%3600/60)?Math.floor(n%3600/60)+'分':'')+(n%60?n%60+'秒':'')||'0分'}
function validFileQuantities(rows){
 return Array.isArray(rows)&&rows.every(row=>row&&['attachment','reference'].includes(row.kind)&&typeof row.id==='string'&&row.id.length>0&&row.id.length<=2048&&Number.isSafeInteger(row.quantity)&&row.quantity>0)&&new Set(rows.map(row=>row.kind+':'+row.id)).size===rows.length;
}
function validColorProgress(rows){
 return Array.isArray(rows)&&rows.length<=84&&new Set(rows.map(row=>row?.key)).size===rows.length&&rows.every(row=>row&&typeof row.key==='string'&&row.key.length>0&&['印刷予定','印刷途中','印刷済み','未定'].includes(row.status));
}
function validFilamentUsage(value){const number=x=>x===null||(typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1000000000);return value===null||!!value&&typeof value==='object'&&!Array.isArray(value)&&(value.memo===undefined||(typeof value.memo==='string'&&value.memo.length<=2000))&&(value.colorProgress===undefined||validColorProgress(value.colorProgress))&&(value.fileQuantities===undefined||validFileQuantities(value.fileQuantities))&&number(value.grams)&&number(value.millimeters)&&(value.plates===undefined||validPrintPlates(value.plates))&&(value.progress===undefined||validPrintProgress(value.progress))&&(value.missingPrintData===undefined||typeof value.missingPrintData==='boolean')&&Array.isArray(value.filaments)&&value.filaments.length<=64&&value.filaments.every(f=>f&&typeof f.type==='string'&&f.type.length<=40&&typeof f.color==='string'&&(f.color===''||/^#[0-9a-f]{6}$/i.test(f.color))&&number(f.grams)&&number(f.millimeters))}
function cleanPrintUsage(value){
 const filaments=(value.usageFilaments||value.filaments||[]).slice(0,64).map(f=>({color:/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(f.color||'')?f.color.slice(0,7).toUpperCase():'',type:String(f.type||'').replace(/[<>]/g,'').slice(0,40),grams:printUsageNumber(f.grams),millimeters:printUsageNumber(f.millimeters)}));
 const sum=key=>filaments.length&&filaments.every(f=>f[key]!==null)?printUsageNumber(filaments.reduce((n,f)=>n+f[key],0)):null;
 const grams=printUsageNumber(value.grams)??sum('grams'),millimeters=printUsageNumber(value.millimeters)??sum('millimeters');
 return grams!==null||millimeters!==null||filaments.some(f=>f.grams!==null||f.millimeters!==null)?{grams,millimeters,filaments}:null;
}
function cleanPrintMetadata(value){
 const seconds=Number(value.seconds),layer=Number(value.layerHeight),seen=new Set();
 return {...value,filamentUsage:validFilamentUsage(value.filamentUsage)&&value.filamentUsage?value.filamentUsage:cleanPrintUsage(value),seconds:Number.isFinite(seconds)&&seconds>0&&seconds<=3600000?seconds:null,layerHeight:Number.isFinite(layer)&&layer>=0.02&&layer<=2?layer:null,filaments:(value.filaments||[]).slice(0,64).map(x=>({color:/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(x.color||'')?x.color.slice(0,7).toUpperCase():'',type:String(x.type||'').replace(/[<>]/g,'').slice(0,40)})).filter(x=>{const k=x.color+x.type;if(!x.color||seen.has(k))return false;seen.add(k);return true})};
}
function parseGcodeMetadata(text){
 const field=key=>text.match(new RegExp('^[ \\t]*;[ \\t]*'+key+'[ \\t]*(?:=|:)[ \\t]*([^\\r\\n]+)','mi'))?.[1]||'';
 const values=value=>value?value.split(/[;,]/).map(x=>x.trim().replace(/^"|"$/g,'')):[];
 const colors=values(field('filament_colou?r')),types=values(field('filament_type'));
 const weights=values(field('filament used \\[g\\]')),lengths=values(field('filament used \\[mm\\]')),meters=values(field('filament used \\[m\\]'));
 // Keep the slicer's slot positions, including empty entries. Trim only
 // trailing empty slots that occur in every field.
 const slotCount=Math.min(64,Math.max(colors.length,weights.length,lengths.length,meters.length));
 const usage=Array.from({length:slotCount},(_,i)=>({
  color:colors[i]||'',type:types[i]||types[0],
  grams:printUsageNumber(weights[i]),
  millimeters:printUsageNumber(lengths[i])??printUsageNumber(meters[i],1000)
 }));
 while(usage.length&&!usage.at(-1).color&&usage.at(-1).grams===null&&usage.at(-1).millimeters===null)usage.pop();
 const count=usage.length;
 // An empty unused slot must not make an otherwise complete total unknown.
 const hasUsage=f=>f.color||f.grams!==null||f.millimeters!==null;
 const generic=unit=>text.match(new RegExp('^[ \\t]*;[ \\t]*filament used[ \\t]*:[ \\t]*(\\d+(?:\\.\\d+)?)[ \\t]*'+unit+'[ \\t]*\\r?$','mi'))?.[1];
 const totalGrams=field('total filament (?:used |weight )?\\[g\\]')||(weights.length===1?weights[0]:generic('g'));
 const totalMm=printUsageNumber(field('total filament (?:length|used) \\[mm\\]'))??printUsageNumber(field('total filament (?:length|used) \\[m\\]'),1000)??(lengths.length===1?printUsageNumber(lengths[0]):null)??(meters.length===1?printUsageNumber(meters[0],1000):null)??printUsageNumber(generic('mm'))??printUsageNumber(generic('m'),1000);
 if(count===1){usage[0].grams=usage[0].grams??totalGrams;usage[0].millimeters=usage[0].millimeters??printUsageNumber(totalMm);}
 const duration=text.match(/total estimated time\s*:\s*([^;\r\n]+)/i)?.[1]||text.match(/estimated printing time\s*\(normal mode\)\s*=\s*([^\r\n]+)/i)?.[1]||text.match(/estimated printing time\s*(?:\([^)]*\))?\s*=\s*([^\r\n]+)/i)?.[1]||field('TIME')||text.match(/model printing time\s*:\s*([^;\r\n]+)/i)?.[1];
 return cleanPrintMetadata({seconds:slicerSeconds(duration),layerHeight:field('layer[ _]height'),grams:totalGrams,millimeters:totalMm,usageFilaments:usage.filter(hasUsage),filaments:colors.map((color,i)=>({color,type:types[i]||types[0],usage:usage[i]})).filter(f=>!f.usage||!(printUsageNumber(f.usage.grams)===0&&(f.usage.millimeters===null||f.usage.millimeters===0)||f.usage.millimeters===0&&(printUsageNumber(f.usage.grams)===null||printUsageNumber(f.usage.grams)===0)))});
}
async function readZipMetadata(file){
 // Central directory inspection avoids reading or expanding model meshes/images.
 const tail=new Uint8Array(await file.slice(Math.max(0,file.size-65557)).arrayBuffer()),tv=new DataView(tail.buffer);let end=-1;
 for(let p=tail.length-22;p>=0;p--)if(tv.getUint32(p,true)===0x06054b50&&p+22+tv.getUint16(p+20,true)===tail.length){end=p;break}
 if(end<0)throw Error('3MFのZIP構造を読み取れません。');
 const count=tv.getUint16(end+10,true),size=tv.getUint32(end+12,true),offset=tv.getUint32(end+16,true);
 if(tv.getUint16(end+4,true)||tv.getUint16(end+6,true)||count>4096||size>2*1024*1024||offset+size>file.size)throw Error('この3MFのアーカイブ形式には対応していません。');
 const bytes=new Uint8Array(await file.slice(offset,offset+size).arrayBuffer()),v=new DataView(bytes.buffer),entries=[];let p=0,total=0;
 for(let i=0;i<count;i++){
  if(p+46>bytes.length||v.getUint32(p,true)!==0x02014b50)throw Error('3MFのファイル一覧が破損しています。');
  const n=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true);if(p+46+n+extra+comment>bytes.length)throw Error('3MFのファイル一覧が不完全です。');
  const name=new TextDecoder().decode(bytes.subarray(p+46,p+46+n)).toLowerCase();
  if(/^Metadata\/(?:slice_info\.config|project_settings\.config|plate_\d+\.(?:json|gcode))$/i.test(name))entries.push({name,flags:v.getUint16(p+8,true),method:v.getUint16(p+10,true),compressed:v.getUint32(p+20,true),size:v.getUint32(p+24,true),offset:v.getUint32(p+42,true)});
  p+=46+n+extra+comment;
 }
 if(new Set(entries.map(e=>e.name.match(/plate_(\d+)\./)?.[1]).filter(Boolean)).size>64)throw Error('プレート数が多すぎます。プレート単位で書き出してください。');
 const result=new Map();
 // Config/JSON first. G-code is supplementary and may be too large to inspect.
 entries.sort((a,b)=>Number(a.name.endsWith('.gcode'))-Number(b.name.endsWith('.gcode')));
 for(const e of entries){
  if(e.size>PRINT_METADATA_LIMIT||e.compressed>PRINT_METADATA_LIMIT||total+e.size>32*1024*1024){if(e.name.endsWith('.gcode'))continue;throw Error('3MF内の設定情報が大きすぎます。');}
  if(e.flags&1||![0,8].includes(e.method)||e.offset+30>file.size)throw Error('暗号化または非対応の圧縮形式です。');
  const head=new DataView(await file.slice(e.offset,e.offset+30).arrayBuffer());if(head.getUint32(0,true)!==0x04034b50)throw Error('3MFのヘッダーが破損しています。');
  const start=e.offset+30+head.getUint16(26,true)+head.getUint16(28,true);if(start+e.compressed>offset)throw Error('3MF内のデータ位置が不正です。');
  let stream=file.slice(start,start+e.compressed).stream();
  if(e.method===8){if(typeof DecompressionStream==='undefined')throw Error('このブラウザーでは3MFの展開に対応していません。G-codeを選択してください。');stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));}
  const reader=stream.getReader(),chunks=[];let length=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>e.size||length>PRINT_METADATA_LIMIT){await reader.cancel();throw Error('展開サイズが上限を超えています。');}chunks.push(value)}}finally{reader.releaseLock()}
  if(length!==e.size)throw Error('3MF内のデータが不完全です。');
  const data=new Uint8Array(length);let at=0;for(const chunk of chunks){data.set(chunk,at);at+=chunk.length}total+=length;result.set(e.name.toLowerCase(),new TextDecoder().decode(data));
 }
 return result;
}
function slicerXml(text){if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('3MFの設定XMLを読み取れません。');const xml=new DOMParser().parseFromString(text,'application/xml');if(xml.querySelector('parsererror'))throw Error('3MFの設定XMLが破損しています。');return xml}
async function extractPrintMetadata(file){
 if(/\.gcode$/i.test(file.name)){
  const windowSize=512*1024;
  if(file.size<=2*windowSize)return [{plate:'',...parseGcodeMetadata(await file.text())}];
  const [head,tail]=await Promise.all([file.slice(0,windowSize).text(),file.slice(-windowSize-1).text()]);
  return [{plate:'',...parseGcodeMetadata(head.replace(/[^\n]*$/,'')+'\n'+tail.replace(/^[^\n]*(?:\n|$)/,''))}];
 }
 if(!/\.3mf$/i.test(file.name))return [];
 const entries=await readZipMetadata(file);let settings={};
 if(entries.has('metadata/project_settings.config')){try{settings=JSON.parse(entries.get('metadata/project_settings.config'))}catch{throw Error('3MFの商品・カラー設定を読み取れません。');}}
 const array=value=>Array.isArray(value)?value:[value],colors=array(settings.filament_colour||[]),types=array(settings.filament_type||[]);
 const base={layerHeight:array(settings.layer_height)[0],filaments:colors.map((color,i)=>({color,type:types[i]||types[0]}))};
 const plates=new Map();const ensure=id=>{if(!plates.has(id)){if(plates.size>=64)throw Error('プレート数が多すぎます。');plates.set(id,{layerHeight:base.layerHeight,plate:id});}return plates.get(id)};
 let hasSlicedPlates=false;const slice=entries.get('metadata/slice_info.config');if(slice){const xml=slicerXml(slice);for(const plate of xml.querySelectorAll('plate')){
  const metadata=key=>[...plate.querySelectorAll('metadata')].find(x=>x.getAttribute('key')===key)?.getAttribute('value');
  hasSlicedPlates=true;const id=metadata('index')||String(plates.size+1),row=ensure(id);row.seconds=Number(metadata('prediction'));row.objects=[...plate.querySelectorAll('object')].filter(x=>!['true','1'].includes(x.getAttribute('skipped'))).map((x,i)=>({id:String(x.getAttribute('identify_id')||i+1),name:String(x.getAttribute('name')||'モデル '+(i+1)).slice(0,240)}));
  const used=[...plate.querySelectorAll('filament')].filter(x=>x.getAttribute('id')!=='255'&&!(x.hasAttribute('used_g')&&printUsageNumber(x.getAttribute('used_g'))===0&&!Number(x.getAttribute('used_m'))&&!Number(x.getAttribute('used_mm'))));
  if(used.length){row.filaments=used.map(x=>({color:x.getAttribute('color'),type:x.getAttribute('type')}));row.usageFilaments=used.map(x=>({color:x.getAttribute('color'),type:x.getAttribute('type'),grams:x.getAttribute('used_g'),millimeters:x.hasAttribute('used_mm')?printUsageNumber(x.getAttribute('used_mm')):printUsageNumber(x.getAttribute('used_m'),1000)}));}
 }}
 for(const [name,text] of entries){const match=name.match(/plate_(\d+)\.(json|gcode)$/);if(!match)continue;const [,id,extension]=match;
  // A sliced export can contain preview JSON for unexported plates.
  if(hasSlicedPlates&&!plates.has(id))continue;
  const row=ensure(id);
  if(extension==='json'){try{const data=JSON.parse(text);if(Array.isArray(data.filament_colors)&&data.filament_colors.length&&!row.filaments?.length)row.filaments=data.filament_colors.map((color,i)=>({color,type:types[data.filament_ids?.[i]]||types[i]||types[0]}));}catch{}}
  else{const data=parseGcodeMetadata(text);if(!row.seconds)row.seconds=data.seconds;if(data.layerHeight)row.layerHeight=data.layerHeight;if(!row.filaments?.length)row.filaments=data.filaments;if(!cleanPrintUsage(row))row.filamentUsage=data.filamentUsage;}
 }
 if(!plates.size)ensure('');return [...plates.values()].sort((a,b)=>Number(a.plate)-Number(b.plate)).map(row=>cleanPrintMetadata({...row,filaments:row.filaments?.length?row.filaments:base.filaments}));
}

// A reservation can contain several sliced plates. Unknown values never become partial totals.
function validPrintPlates(plates){
 if(!Array.isArray(plates)||!plates.length||plates.length>64||new Set(plates.map(p=>p?.attachmentId+':'+p?.plate)).size!==plates.length)return false;
 return plates.every(p=>{
  if(!p||typeof p.attachmentId!=='string'||!p.attachmentId.length||p.attachmentId.length>120||typeof p.name!=='string'||!p.name.length||p.name.length>240||typeof p.plate!=='string'||p.plate.length>40)return false;
  if(!['seconds','grams','millimeters'].every(k=>p[k]===null||(typeof p[k]==='number'&&Number.isFinite(p[k])&&p[k]>=0&&p[k]<=(k==='seconds'?3600000:1000000000))))return false;
  if(p.fingerprint!==undefined&&(typeof p.fingerprint!=='string'||!/^sha256:[a-f0-9]{64}$/.test(p.fingerprint)))return false;
  if(p.filaments!==undefined&&!validFilamentUsage({grams:null,millimeters:null,filaments:p.filaments}))return false;
  if(p.objects!==undefined&&(!Array.isArray(p.objects)||p.objects.length>128||new Set(p.objects.map(o=>o?.id)).size!==p.objects.length||!p.objects.every(o=>o&&typeof o.id==='string'&&o.id.length>0&&o.id.length<=120&&typeof o.name==='string'&&o.name.length>0&&o.name.length<=240)))return false;
  return true;
 });
}
function aggregatePrintMetadata(rows){
 if(duplicatePrintFiles(rows).size)throw Error('同じ内容の印刷ファイルが重複しています。対象プレートから重複分を外してください。');
 if(!rows.length||rows.length>64)throw Error('対象のプレートを1〜64件選択してください。');
 const sum=values=>values.every(v=>v!==null&&v!==undefined)?Math.round(values.reduce((a,b)=>a+b,0)*1000)/1000:null;
 const missingTime=rows.some(r=>!r.seconds),missingUsage=rows.some(r=>!r.filamentUsage),seconds=missingTime?null:sum(rows.map(r=>r.seconds));
 if(seconds!==null&&seconds>3600000)throw Error('合計印刷時間が1000時間を超えています。プレートを分けて予約してください。');
 const filaments=new Map(),usage=new Map();for(const [i,row] of rows.entries()){
  for(const f of row.filaments||[])filaments.set(f.color.toUpperCase()+':'+f.type.toUpperCase(),f);
  for(const [j,f] of (row.filamentUsage?.filaments||[]).entries()){const key=f.color&&f.type?f.color.toUpperCase()+':'+f.type.toUpperCase():i+':'+j;const old=usage.get(key);usage.set(key,old?{...f,grams:sum([old.grams,f.grams]),millimeters:sum([old.millimeters,f.millimeters])}:{...f});}
 }
 const complete=key=>rows.every(r=>r.filamentUsage&&r.filamentUsage[key]!==null),total=key=>complete(key)?sum(rows.map(r=>r.filamentUsage[key])):null;
 // If a plate has no trustworthy colour breakdown, require manual allocation rather than use a partial breakdown.
 const breakdownComplete=key=>rows.every(({filamentUsage:u})=>u?.filaments?.length&&u[key]!=null&&u.filaments.every(f=>f[key]!=null)&&Math.abs(u.filaments.reduce((n,f)=>n+f[key],0)-u[key])<0.0011);
 const gramsComplete=breakdownComplete('grams'),lengthComplete=breakdownComplete('millimeters');
 const usageRows=[...usage.values()].map(f=>({...f,grams:gramsComplete?f.grams:null,millimeters:lengthComplete?f.millimeters:null}));
 if(filaments.size>64||usageRows.length>64)throw Error('色の内訳が64件を超えています。プレートを分けて選択してください。');
 const plates=rows.map(r=>({...(r.fingerprint?{fingerprint:r.fingerprint}:{}),attachmentId:r.attachmentId,name:r.file.name,plate:String(r.plate||''),seconds:r.seconds??null,grams:r.filamentUsage?.grams??null,millimeters:r.filamentUsage?.millimeters??null,filaments:(r.filamentUsage?.filaments||[]).map(f=>({...f})),...(r.objects?.length?{objects:r.objects.map(o=>({...o}))}:{})}));
 const filamentUsage={grams:total('grams'),millimeters:total('millimeters'),filaments:usageRows,plates};
 if(!validPrintPlates(plates)||!validFilamentUsage(filamentUsage))throw Error('プレートの合計値が保存できる範囲を超えています。');
 return {rows,files:[...new Set(rows.map(r=>r.file))],file:rows[0].file,plate:rows.map(r=>r.plate||'1').join('・'),seconds:seconds&&seconds<=3600000?seconds:null,missingTime,missingUsage,layerHeight:rows.every(r=>r.layerHeight===rows[0].layerHeight)?rows[0].layerHeight:null,filaments:[...filaments.values()],filamentUsage};
}
