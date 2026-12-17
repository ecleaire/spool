import {AnimationMixer,LoopOnce} from 'three';

export function setupMotion(select,refresh){
  const bar=select('#motion'),clips=select('#motion-clip'),toggle=select('#motion-play');
  const time=select('#motion-time'),out=select('#motion-position'),speed=select('#motion-speed');
  const loop=select('#motion-loop'),ping=select('#motion-pingpong');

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
  function choose(keep=false){
    elapsed=0;
    mixer.stopAllAction();
    const clip=model.animations[Number(clips.value)];
    action=mixer.clipAction(clip).setLoop(LoopOnce,1).play();
    action.clampWhenFinished=true;
    time.max=String(clip.duration);
    if(!keep)resetRange();
    last=performance.now();
    evaluate();display();
  }
  function reset(){
    pause();elapsed=0;mixer.stopAllAction();action=null;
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
    bar.hidden=!options.length;select('#anim-options').hidden=bar.hidden;
    if(bar.hidden)return;
    mixer=new AnimationMixer(root);
    time.max=String(root.animations[Number(clips.value)].duration);
    resetRange();backward.checked=ease.checked=false;hold.value=0;ping.checked=loop.checked=true;speed.value='0.75';display();
  }
  function dispose(){
    if(mixer){mixer.stopAllAction();mixer.uncacheRoot(model);}
    playing=false;model=mixer=action=null;
  }
  const start=select('#anim-start'),end=select('#anim-end'),hold=select('#anim-hold');
  const backward=select('#anim-back'),ease=select('#anim-ease');
  let elapsed=0;
  const duration=()=>Number(time.max);
  function range(){
    let a=+start.value,b=+end.value;
    if(!(b>a&&a>=0&&b<=duration())){a=0;b=duration();}
    return {a,b,span:b-a};
  }
  function syncRange(){
    start.max=end.max=time.max;
    if(!(start.value!==''&&+start.value>=0&&+start.value<+end.value&&+end.value<=duration())){
      start.value=0;end.value=time.max;
    }
    hold.value=Math.max(0,Math.min(10,+hold.value||0));
  }
  function resetRange(){start.value=0;end.value=time.max;syncRange();elapsed=0;}
  function schedule(){
    const {a,b,span}=range(),travel=span/Number(speed.value),leg=travel+Math.max(0,Math.min(10,+hold.value||0));
    const length=leg*(ping.checked?2:1);
    function at(seconds){
      const returning=ping.checked&&seconds>=leg;
      const t=Math.min(1,Math.max(0,(seconds-(returning?leg:0))/travel));
      const f=ease.checked?t*t*(3-2*t):t;
      return backward.checked!==returning?b-span*f:a+span*f;
    }
    return {length,at};
  }
  function align(){
    syncRange();
    const {a,b,span}=range();
    const t=action?.time;
    if(t==null||t<a||t>b){elapsed=0;return;}
    let f=(t-a)/span;
    if(backward.checked)f=1-f;
    if(ease.checked)f=.5-Math.sin(Math.asin(1-2*f)/3);
    elapsed=f*span/Number(speed.value);
  }
  function pose(value){
    if(!action)choose(true);
    action.time=value;evaluate();
  }
  function tick(now){
    if(!playing)return;
    const plan=schedule();
    if(!(plan.length>0)){pause();return;}
    elapsed+=Math.max(0,Math.min(.2,(now-last)/1000));last=now;
    const done=!loop.checked&&elapsed>=plan.length;
    elapsed=done?plan.length:elapsed%plan.length;
    pose(plan.at(elapsed));
    if(done){elapsed=0;pause();}
  }
  toggle.onclick=()=>{
    if(playing)return pause();
    if(!action)choose(true);
    syncRange();
    if(elapsed>=schedule().length)elapsed=0;
    pose(schedule().at(elapsed));
    playing=true;last=performance.now();display();refresh(true);
  };
  function stop(){
    pause();syncRange();elapsed=0;
    pose(schedule().at(0));
  }
  select('#motion-stop').onclick=stop;
  clips.onchange=()=>{choose();pose(schedule().at(0));};
  time.oninput=()=>{
    const value=Number(time.value);
    pause();pose(value);align();
  };
  for(const control of [start,end,hold,speed,backward,ease,ping]){
    control.onchange=()=>{
      align();
      if(control===start||control===end||control===backward)stop();
    };
  }
  select('#anim-full').onclick=()=>{resetRange();stop();};
  for(const b of document.querySelectorAll('[data-frame]'))b.onclick=()=>{
    pause();syncRange();
    const {a,b:limit}=range();
    pose(Math.min(limit,Math.max(a,(action?.time??a)+Number(b.dataset.frame)/30)));align();
  };
  const fields=[clips,speed,ping,loop,backward,ease,start,end,hold];
  function snapshot(){
    if(!mixer)return null;
    return {fields:fields.map(el=>el.type==='checkbox'?el.checked:el.value),time:action?.time??null,elapsed};
  }
  function restore(data){
    if(!mixer||!Array.isArray(data?.fields))return;
    const values=data.fields;
    if(![...clips.options].some(o=>o.value===values[0]))return;
    clips.value=values[0];choose();
    fields.slice(1).forEach((el,i)=>{
      const v=values[i+1];
      if(el.type==='checkbox')el.checked=v===true;
      else if(el.tagName==='SELECT'){if([...el.options].some(o=>o.value===v))el.value=v;}
      else if(Number.isFinite(+v))el.value=String(+v);
    });
    syncRange();
    if(!Number.isFinite(data.time)){reset();return;}
    pose(Math.min(duration(),Math.max(0,data.time)));
    elapsed=Number.isFinite(data.elapsed)?Math.min(schedule().length,Math.max(0,data.elapsed)):0;
  }
  function capture(){
    pause();syncRange();
    const previous=snapshot(),plan=schedule();
    return {seconds:plan.length,repeat:loop.checked,draw:t=>pose(plan.at(t)),restore:()=>restore(previous)};
  }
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
  return {snapshot,restore,capture,attach,dispose,tick,pause,exportOriginal,get playing(){return playing;}};
}
