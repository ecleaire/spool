// One immutable patch per stroke in a user-chosen shared folder. Patches
// address a fixed project revision and layer. Later logical clocks win,
// with a stable peer tiebreaker for simultaneous edits of the same face.
import {decode,validCoating} from './project.js';
export function collaboration(select,getState,onReceive,notify){
  let session;
  const indicator=select('#live-status');
  const who=crypto.randomUUID();
  function end(){
    if(!session)return;
    clearInterval(session.handle);
    indicator.textContent='共同着色を終了しました。';
    session=null;
    select('#live-stop').disabled=true;
    select('#live-start').disabled=false;
  }
  select('#live-stop').onclick=end;
  function valid(s){
    if(session!==s)return false;
    const state=getState();
    if(state.stack!==s.stack || s.layer!==state.stack.layers[s.index] || !s.layer.visible || s.layer.locked){
      end();return false;
    }
    return true;
  }
  async function scan(s){
    if(!valid(s)||s.reading||getState().busy)return;
    s.reading=true;
    try{
      const names=[];
      for await(const [name,handle] of s.dir.entries()){
        if(!name.startsWith(s.prefix)||s.seen.has(name)||handle.kind!=='file')continue;
        const suffix=name.slice(s.prefix.length);
        const match=/^(\d{1,10})-([0-9a-f-]{36})\.bin$/.exec(suffix);
        if(!match||match[2]===who||+match[1]>=4294967294)continue;
        names.push({name,handle,clock:+match[1],peer:match[2]});
      }
      names.sort((a,b)=>a.clock-b.clock||a.peer.localeCompare(b.peer));
      for(const {handle,name,clock,peer} of names){
        const file=await handle.getFile();
        if(file.size>6000012 || file.size<24 || file.size%12)continue;
        const data=new Uint32Array(await file.arrayBuffer());
        if(!valid(s)||getState().busy)return;
        if(data[0]!==0x53504c31 || data[1]!==clock || data[2]!==data.length/3-1)continue;
        const changes=[];
        for(let i=3;i<data.length;i+=3){
          const k=data[i]&0x7fffffff,f=data[i+1]&0xfffff;
          const high=(data[i+1]>>>20)+(data[i]>>>31)*4096;
          const code=data[i+2]+high*4294967296;
          if(!s.layer.maps[k] || f>=s.layer.maps[k].length || !validCoating(code))continue;
          const key=k*500001+f,prior=s.clocks.get(key);
          if(prior && (clock<prior.clock || clock===prior.clock&&peer<=prior.peer))continue;
          s.clocks.set(key,{clock,peer});
          if(s.layer.maps[k][f]!==code)changes.push({entry:s.stack.parts[k],face:f,value:decode(code)});
        }
        s.time=Math.max(s.time,clock);
        s.seen.add(name);
        if(changes.length)onReceive(s.layer,changes);
      }
      if(session===s)indicator.textContent='同期中　'+s.layer.name+' ／ 受信 '+s.seen.size+' 件 ／ 送信待ち '+s.pending;
    }catch{if(session===s)indicator.textContent='読み込み失敗。フォルダーの接続を確認してください。';}
    finally{s.reading=false;}
  }
  async function start(dir,base){
    if(!dir||!base)return notify('先に共有フォルダーから版を開いてください。',true);
    const {stack,busy,clean}=getState();
    if(!stack||busy||!clean||!stack.editable)return notify('未変更の共有版で、表示中の編集可能なレイヤーを指定してください。',true);
    end();
    const s={dir,stack,index:stack.active,layer:stack.current,time:0,clocks:new Map(),seen:new Set(),pending:0,prefix:'paint-'+base.slice(6,-11)+'-'+stack.active+'-'};
    session=s;
    select('#live-start').disabled=true;select('#live-stop').disabled=false;
    s.handle=setInterval(()=>scan(s),2400);
    await scan(s);
  }
  function send(changes,undo=false){
    const s=session;
    if(!s || !valid(s))return;
    if(changes.label || changes.some(c=>c.layer!==s.layer)){
      end();notify('レイヤー・UVの変更により共同着色を終了しました。');return;
    }
    const clock=++s.time;
    const bytes=new Uint32Array(3+changes.length*3);
    bytes.set([0x53504c31,clock,changes.length]);
    for(let i=0;i<changes.length;i++){
      const c=changes[i],k=s.stack.indices.get(c.entry);
      // Face IDs use fewer than 20 bits. Older clients skip extended codes.
      const code=s.layer.maps[k][c.face];
      // Store the extra mixed-finish bit in the part word, retaining legacy packets.
      const high=Math.floor(code/4294967296);
      bytes.set([k+(high>>>12)*2147483648,c.face+(high&4095)*1048576,code],3+3*i);
      s.clocks.set(k*500001+c.face,{clock,peer:who});
    }
    s.pending++;
    const name=s.prefix+clock+'-'+who+'.bin';
    (async()=>{
      const h=await s.dir.getFileHandle(name,{create:true});
      const w=await h.createWritable();
      await w.write(bytes);await w.close();
    })().catch(()=>{
      if(session===s)end();
      notify('色の送信に失敗しました。作業を別ファイルに保存してください。',true);
    }).finally(()=>s.pending--);
  }
  return {start,end,send};
}
