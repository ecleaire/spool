import {gif,sheet} from './media.js';
import * as THREE from 'three';

export async function present({type,camera,renderer,controls,render,overlay,bg,signal,title,report,motion}) {
  const canvas=renderer.domElement;
  const output=document.createElement('canvas');
  const ctx=output.getContext('2d');
  const start=camera.position.clone(), q=camera.quaternion.clone(),aspect=camera.aspect;
  const target=controls.target.clone(), visible=overlay.visible;
  const size=renderer.getSize(new THREE.Vector2()),ratio=renderer.getPixelRatio();
  const enabled=controls.enabled;
  const distance=start.distanceTo(target);
  let stream,recorder;
  try {
    controls.enabled=false;overlay.visible=false;
    const grid=type==='six'||type==='pdf';
    const side=grid?768:type==='gif'?384:1024;
    renderer.setPixelRatio(1);
    renderer.setSize(side,side,false);
    camera.aspect=1;camera.updateProjectionMatrix();
    output.width=grid?side*3:side;
    output.height=grid?side*2:side;
    function frame(direction,x=0,y=0) {
      camera.position.copy(direction.normalize().multiplyScalar(distance).add(target));
      camera.lookAt(target);camera.updateMatrixWorld();
      render();
      ctx.fillStyle=bg;ctx.fillRect(x,y,side,side);ctx.drawImage(canvas,x,y);
    }
    if(grid){
      const axes=[[0,0,1],[1,0,0],[0,0,-1],[-1,0,0],[0,1,0],[0,-1,0]];
      axes.forEach((axis,i)=>{
        const x=i%3*side,y=Math.floor(i/3)*side;
        frame(new THREE.Vector3(...axis),x,y);
        ctx.font='bold 25px sans-serif';ctx.fillStyle='#153f34';ctx.fillRect(x+12,y+12,96,46);
        ctx.fillStyle='white';ctx.fillText(['正面','右','背面','左','上','下'][i],x+28,y+44);
      });
      if(type==='pdf')return sheet(output,title,report);
      return await new Promise(resolve=>output.toBlob(resolve));
    }
    if(motion&&motion.seconds>120)throw Error('動画は120秒以内に収まるよう範囲や速度を調整してください。');
    if(type==='gif'){
      const count=motion?Math.ceil(Math.min(240,motion.seconds*15)):60;
      const encoder=gif(side,motion?Math.max(2,Math.round(motion.seconds*100/count)):10,motion?.repeat??true),offset=start.clone().sub(target);
      if(!motion&&Math.hypot(offset.x,offset.z)<distance*.1)offset.set(distance,.3*distance,distance);
      for(let i=0;i<count;i++){
        if(signal.aborted)return null;
        if(motion){motion.draw(i*motion.seconds/Math.max(1,count-1));frame(offset.clone());}
        else frame(offset.clone().applyAxisAngle(new THREE.Vector3(0,1,0),i*Math.PI/30));
        encoder.add(ctx);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      return encoder.finish();
    }
    if(!window.MediaRecorder || !output.captureStream || !MediaRecorder.isTypeSupported('video/webm')) throw Error('このブラウザーではWebMを出力できません。');
    const offset=start.clone().sub(target);
    if(!motion&&Math.hypot(offset.x,offset.z)<distance*.1) offset.set(distance,.3*distance,distance);
    const up=new THREE.Vector3(0,1,0);
    motion?.draw(0);frame(offset.clone());
    stream=output.captureStream(30);
    recorder=new MediaRecorder(stream,{mimeType:'video/webm',videoBitsPerSecond:5500000});
    const chunks=[];
    recorder.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
    const done=new Promise(resolve=>{recorder.onstop=()=>resolve(new Blob(chunks,{type:'video/webm'}));});
    recorder.start();
    const t0=performance.now();
    while(!signal.aborted && performance.now()-t0<(motion?motion.seconds*1000:6000)){
      const angle=2*Math.PI*(performance.now()-t0)/6000;
      if(motion){motion.draw(Math.min(motion.seconds,(performance.now()-t0)/1000));frame(offset.clone());}
      else frame(offset.clone().applyAxisAngle(up,angle));
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    if(motion&&!signal.aborted){motion.draw(motion.seconds);frame(offset.clone());await new Promise(r=>setTimeout(r,50));}
    if(recorder.state!=='inactive') recorder.stop();
    const result=await done;
    return signal.aborted?null:result;
  } finally {
    if(recorder?.state==='recording') recorder.stop();
    stream?.getTracks().forEach(track=>track.stop());
    renderer.setPixelRatio(ratio);renderer.setSize(size.x,size.y,false);
    camera.position.copy(start);camera.quaternion.copy(q);camera.aspect=aspect;
    camera.updateProjectionMatrix();camera.updateMatrixWorld();controls.enabled=enabled;
    overlay.visible=visible;
    render();
  }
}
