import {AnimationMixer,LoopOnce} from 'three';

export function setupMotion(select,refresh){
  const bar=select('#motion'),clips=select('#motion-clip'),toggle=select('#motion-play');
  const time=select('#motion-time'),out=select('#motion-position'),speed=select('#motion-speed');
  const loop=select('#motion-loop'),ping=select('#motion-pingpong');
  let reverse=false;
  let mixer,action,model,playing=false,last=0;
  function display(){
    time.value=String(action?.time??0);
    out.textContent=(action?.time??0).toFixed(1)+' / '+Number(time.max).toFixed(1)+'秒';
    toggle.textContent=playing?'一時停止':'再生';
  }
  function pause(){
    if(!playing)return;
    playing=false;
    display();refresh(false);
  }
  function evaluate(){
    mixer.update(0);
    model.updateMatrixWorld(true);
    time.value=String(action.time);
    const label=action.time.toFixed(1)+' / '+Number(time.max).toFixed(1)+'秒';
    if(out.textContent!==label)out.textContent=label;
    refresh(playing);
  }
  function choose(){
    reverse=false;
    mixer.stopAllAction();
    const clip=model.animations[Number(clips.value)];
    action=mixer.clipAction(clip).setLoop(LoopOnce,1).play();
    action.clampWhenFinished=true;
    time.max=String(clip.duration);
    last=performance.now();
    evaluate();display();
  }
  function reset(){
    pause();mixer.stopAllAction();action=null;
    model.updateMatrixWorld(true);
    display();refresh(false);
  }
  function attach(root){
    model=root;
    const options=[];
    for(const [i,clip] of (root.animations??[]).entries()){
      if(clip.duration>0&&Number.isFinite(clip.duration)&&clip.tracks.length)
        options.push(new Option(clip.name||'動き '+(i+1),String(i)));
    }
    clips.replaceChildren(...options);
    bar.hidden=!options.length;
    if(bar.hidden)return;
    mixer=new AnimationMixer(root);
    time.max=String(root.animations[Number(clips.value)].duration);
    reverse=false;ping.checked=loop.checked=true;speed.value='0.75';display();
  }
  function dispose(){
    if(mixer){mixer.stopAllAction();mixer.uncacheRoot(model);}
    playing=false;model=mixer=action=null;
  }
  function tick(now){
    if(!playing)return;
    const delta=Math.max(0,Math.min(.2,(now-last)/1000));
    last=now;
    const duration=action.getClip().duration;
    const step=delta*Number(speed.value);
    const cycle=ping.checked?2*duration:duration;
    const next=(reverse?cycle-action.time:action.time)+step;
    const done=!loop.checked&&next>=cycle;
    const phase=done?cycle:next%cycle;
    reverse=ping.checked&&phase>=duration;
    action.time=reverse?cycle-phase:phase;
    evaluate();
    if(done){reverse=false;pause();}
  }
  toggle.onclick=()=>{
    if(playing)return pause();
    if(!action)choose();
    if(action.time>=Number(time.max)){
      if(ping.checked)reverse=true;
      else action.time=0;
    }
    playing=true;last=performance.now();display();refresh(true);
  };
  ping.onchange=()=>{reverse=false;};
  select('#motion-stop').onclick=()=>{
    pause();
    if(!action)choose();
    reverse=false;action.time=0;evaluate();
  };
  clips.onchange=choose;
  time.oninput=()=>{
    const value=Number(time.value);
    pause();if(!action)choose();
    reverse=ping.checked&&value>=Number(time.max);
    action.time=value;evaluate();
  };
  select('#motion-reset').onclick=reset;
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  // Export the authored transforms, then return to the exact preview pose.
  async function exportOriginal(write){
    if(!action)return write();
    const at=action.time;
    pause();mixer.stopAllAction();model.updateMatrixWorld(true);
    try{return await write();}
    finally{action.play();action.time=at;evaluate();}
  }
  return {attach,dispose,tick,pause,exportOriginal,get playing(){return playing;}};
}
