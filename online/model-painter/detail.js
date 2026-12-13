import * as THREE from 'three';

// Split triangles at edge midpoints without smoothing or moving the surface.
export function subdivide(geometry,steps) {
  if(!steps) return;
  if(geometry.attributes.skinIndex || Object.keys(geometry.morphAttributes).length) throw Error('スキンやモーフを持つモデルでは細分化をオフにしてください。');
  for(let level=0;level<steps;level++) {
    for(const [name,src] of Object.entries(geometry.attributes)){
      const n=src.itemSize;
      if(n>4 || src.isInterleavedBufferAttribute) throw Error('この頂点属性では細分化をオフにしてください。');
      const data=new Float32Array(src.count*4*n);
      for(let i=0;i<src.count;i+=3){
        for(let j=0;j<n;j++){
          const a=src.getComponent(i,j),b=src.getComponent(i+1,j),c=src.getComponent(i+2,j);
          const ab=(a+b)/2,bc=(b+c)/2,ca=(c+a)/2;
          const values=[a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca];
          for(let k=0;k<12;k++) data[(4*i+k)*n+j]=values[k];
        }
      }
      geometry.setAttribute(name,new THREE.BufferAttribute(data,n));
    }
    if(geometry.attributes.normal) geometry.normalizeNormals();
  }
}

export function stampTools(select,announce) {
  let picture;
  const input=select('#picture');
  input.onchange=async()=>{
    const file=input.files[0];input.value='';
    if(!file) return;
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>16000000) throw Error();
      const image=await createImageBitmap(file);
      picture?.close();picture=image;
      select('#stamp-kind').value='image';
      announce('画像を読み込みました。スタンプで配置できます。');
    } catch {announce('16 MB以下のPNG・JPEG・WebPを選んでください。',true);}
  };
  const overlay=select('#stamp-preview'),ctx=overlay.getContext('2d',{willReadFrequently:true});
  function draw(hex) {
    const size=+select('#stamp-size').value,kind=select('#stamp-kind').value;
    const text=select('#stamp-text').value.trim();
    const aspect=kind==='text'?Math.max(1,text.length*.86):kind==='image'&&picture?picture.width/picture.height:1;
    overlay.width=Math.max(1,Math.round(Math.min(size,size*aspect)));
    overlay.height=Math.max(1,Math.round(Math.min(size,size/aspect)));
    const w=overlay.width,h=overlay.height;
    ctx.fillStyle=hex;
    if(kind==='text'){
      if(!text) return false;
      ctx.font='bold '+Math.round(h*.8)+'px sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,w/2,h/2,w);
    } else if(kind==='image'){
      if(!picture) return false;
      ctx.drawImage(picture,0,0,w,h);
      if(select('#stencil').checked){ctx.globalCompositeOperation='source-in';ctx.fillRect(0,0,w,h);}
    } else if(kind==='ring'){
      ctx.strokeStyle=hex;ctx.lineWidth=w*.12;
      ctx.beginPath();ctx.arc(w/2,h/2,w*.42,0,Math.PI*2);ctx.stroke();
    } else if(kind==='square') ctx.fillRect(0,0,w,h);
    else {
      for(let i=0;i<10;i++){
        const t=i*Math.PI/5-Math.PI/2,r=w*(i%2 ? .21 : .49);
        ctx.lineTo(w/2+r*Math.cos(t),h/2+r*Math.sin(t));
      }
      ctx.closePath();ctx.fill();
    }
    return true;
  }
  function show(x,y,hex){
    const box=overlay.parentElement.getBoundingClientRect();
    overlay.hidden=!draw(hex);
    overlay.style.left=(x-box.left)+'px';overlay.style.top=(y-box.top)+'px';
    return !overlay.hidden;
  }
  function stamp(x,y,hex,picker,visit){
    if(!show(x,y,hex)) return announce('文字を入力するか、画像を選択してください。',true);
    overlay.hidden=true;
    const w=overlay.width,h=overlay.height,left=x-w/2,top=y-h/2;
    const pixels=ctx.getImageData(0,0,w,h).data;
    picker.invalidate();
    picker.readStroke(left,top,left+w,top+h,0,visit,true,(u,v)=>{
      const col=Math.floor(u-left),row=Math.floor(v-top);
      if(col<0||col>=w||row<0||row>=h)return;
      const offset=(row*w+col)*4;
      if(pixels[offset+3]<128) return;
      return '#'+(pixels[offset]*65536+pixels[offset+1]*256+pixels[offset+2]).toString(16).padStart(6,'0');
    });
  }
  return {show,stamp,hide:()=>{overlay.hidden=true;}};
}
