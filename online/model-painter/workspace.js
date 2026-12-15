// A dedicated directory can be shared using the user's existing sync client.
// Each revision is immutable, so two editors can publish branches independently.
export function workspace(select,save,load,notify,live,version){
  let dir,base='',stamp='';
  let origin=null;
  select('#live-start').onclick=()=>{
    if(!origin || version()!==origin.version || origin.name!==base)return notify('新規版を保存するか、共有版を開いてください。',true);
    live.start(dir,base);
  };
  const menu=select('#revisions'),status=select('#sync-status');
  const valid=/^spool-[0-9]{13}-[0-9a-f-]{36}\.spoolpaint$/;
  async function scan(){
    if(!dir)return;
    const names=[];
    for await(const [name,handle] of dir.entries())if(handle.kind==='file'&&valid.test(name))names.push(name);
    names.sort().reverse();
    if(stamp!==names.join('|')){
      stamp=names.join('|');
      const last=menu.value;
      menu.replaceChildren(...names.map(name=>new Option(new Date(Number(name.slice(6,19))).toLocaleString('ja-JP')+' · '+name.slice(20,26),name)));
      if(names.includes(last))menu.value=last;
    }
    status.textContent=names.length+' 版'+(names.length&&names[0]!==base?' ／ 他の版があります。開くと編集内容が切り替わります。':'');
    await readNote();
  }
  async function readNote(){
    const target=menu.value;
    let note='';
    if(valid.test(target)){
      try{
        const handle=await dir.getFileHandle(target+'.txt');
        const file=await handle.getFile();
        if(file.size<16384)note=await file.text();
      }catch{}
    }
    if(target===menu.value)select('#revision-note').textContent=note;
  }
  menu.onchange=readNote;
  async function write(name,blob){
    const handle=await dir.getFileHandle(name,{create:true});
    const writer=await handle.createWritable();
    await writer.write(blob);await writer.close();
  }
  async function run(fn){
    try {await fn();}catch(error){if(error.name!=='AbortError')notify('フォルダーを確認してください。'+error.message,true);}
  }
  select('#connect').onclick=()=>run(async()=>{
    if(!window.showDirectoryPicker)return notify('このブラウザーではフォルダー連携を使用できません。作業ファイルで受け渡してください。',true);
    const chosen=await window.showDirectoryPicker({mode:'readwrite'});
    live.end();origin=null;dir=chosen;
    base=stamp='';menu.replaceChildren();
    select('#collab-actions').disabled=false;
    await scan();
  });
  select('#sync-open').onclick=()=>run(async()=>{
    const name=menu.value;
    if(!valid.test(name))return;
    const file=await (await dir.getFileHandle(name)).getFile();
    if(await load(file)){base=name;origin={name,version:version()};await scan();}
  });
  select('#sync-save').onclick=()=>run(async()=>{
    const blob=save();
    if(!blob)return notify('先にモデルを開いてください。');
    const name='spool-'+Date.now()+'-'+crypto.randomUUID()+'.spoolpaint';
    const note=select('#sync-comment').value.trim();
    const parent=base, saved=version();live.end();
    await write(name,blob);base=name;origin={name,version:saved};
    await write(name+'.txt',new Blob([note+(parent?'\n元の版 '+parent.slice(20,26):'')]));
    select('#sync-comment').value='';
    await scan();menu.value=name;await readNote();
    notify('フォルダーに新しい版を保存しました。');
  });
  select('#sync-refresh').onclick=()=>run(scan);
  select('#disconnect').onclick=()=>{
    live.end();origin=null;dir=null;menu.replaceChildren();select('#collab-actions').disabled=true;
    status.textContent=select('#revision-note').textContent='';
  };
  setInterval(()=>{if(dir&&!document.hidden&&select('#collab').open)run(scan);},30000);
}
