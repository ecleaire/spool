// 256-colour GIF, 9-bit LZW dictionary reset before its first width change.
export function gif(side,delay=10,repeat=true){
  const u16=x=>[x&255,x>>8];
  const header=[...u16(side),...u16(side),247,0,0];
  for(let i=0;i<256;i++)header.push(Math.round((i>>5)*255/7),Math.round((i>>2&7)*255/7),(i&3)*85);
  const parts=['GIF89a',new Uint8Array([...header,33,255,11]),'NETSCAPE2.0',new Uint8Array([3,1,0,0,0])];
  if(!repeat)parts.splice(1,3,new Uint8Array(header));
  return {
    add(ctx){
      const rgba=ctx.getImageData(0,0,side,side).data;
      const bytes=[],dict=new Map();
      let bits=0,n=0,prefix=-1;
      function emit(v){
        bits|=v<<n;n+=9;
        while(n>=8){bytes.push(bits&255);bits>>>=8;n-=8;}
      }
      emit(256);
      for(let i=0;i<rgba.length;i+=4){
        const pixel=(rgba[i]&224)|(rgba[i+1]>>3&28)|(rgba[i+2]>>6);
        if(prefix<0){prefix=pixel;continue;}
        const key=prefix*256+pixel;
        if(dict.has(key)){prefix=dict.get(key);continue;}
        emit(prefix);
        if(dict.size===250){emit(256);dict.clear();}
        else dict.set(key,258+dict.size);
        prefix=pixel;
      }
      emit(prefix);emit(257);if(n)bytes.push(bits);
      const frame=[33,249,4,4,...u16(delay),0,0,44,0,0,0,0,...u16(side),...u16(side),0,8];
      for(let i=0;i<bytes.length;i+=255)frame.push(Math.min(255,bytes.length-i),...bytes.slice(i,i+255));
      frame.push(0);parts.push(new Uint8Array(frame));
    },
    finish:()=>new Blob([...parts,';'],{type:'image/gif'})
  };
}

// Rasterise Japanese labels with the browser's fonts for portable PDF output.
export async function sheet(canvas,title,report){
  const page=document.createElement('canvas');
  page.width=1684;page.height=2382;
  const c=page.getContext('2d');
  c.fillStyle='#ffffff';c.fillRect(0,0,page.width,page.height);
  function label(text,x,y,size,width=1500){
    c.fillStyle='#173b2e';c.font='bold '+size+'px sans-serif';c.fillText(text,x,y,width);
  }
  label('SPOOL    /    配色指示書',92,118,40);
  label(title,92,230,70);
  c.drawImage(canvas,92,300,1500,1000);
  label('塗色 '+report.counts.length+' 色　　未着色 '+(report.total-report.painted)+' 面　　全 '+report.total+' 面',92,1410,38);
  report.counts.slice(0,24).forEach(([hex,n],i)=>{
    const x=92+i%3*500,y=1480+Math.floor(i/3)*85;
    c.fillStyle=hex;c.fillRect(x,y,62,62);c.strokeStyle='#888';c.strokeRect(x,y,62,62);
    label(hex.toUpperCase()+'　'+n+' 面',x+82,y+43,32,394);
  });
  label('使用面数の上位24色を表示。画面の参考色です。印刷前に色・寸法を確認してください。',92,2270,28);
  const jpg=await new Promise(resolve=>page.toBlob(resolve,'image/jpeg',.94));
  const objects=[],offsets=[0];
  let size=0;
  function append(s){objects.push(s);size+=typeof s==='string'?s.length:s.size;}
  function object(body){
    offsets.push(size);
    append((offsets.length-1)+' 0 obj\n'+body+'\nendobj\n');
  }
  append('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /P 5 0 R >> >> /Contents 4 0 R >>');
  const content='q 595 0 0 842 0 0 cm /P Do Q\n';
  object('<< /Length '+content.length+' >>\nstream\n'+content+'endstream');
  offsets.push(size);
  append('5 0 obj\n<< /Type /XObject /Subtype /Image /Width 1684 /Height 2382 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.size+' >>\nstream\n');
  append(jpg);append('\nendstream\nendobj\n');
  const end=size;
  append('xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+end+'\n%%EOF\n');
  return new Blob(objects,{type:'application/pdf'});
}
