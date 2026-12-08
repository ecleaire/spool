const maxBytes=10*1024*1024;
const supported=new Set(['image/jpeg','image/png','image/webp']);

export function validEntryPhotoFile(file){
  if(!file||!file.size||file.size>maxBytes)return false;
  return supported.has(file.type) || ['image/x-png','image/pjpeg','image/jpg'].includes(file.type) ||
    ((!file.type||file.type==='application/octet-stream') &&
     /\.(jpe?g|png|webp)$/i.test(file.name||''));
}

async function imageType(file){
  const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
  if([255,216,255].every((v,i)=>bytes[i]===v))return 'image/jpeg';
  if([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'image/png';
  const header=String.fromCharCode(...bytes);
  return header.startsWith('RIFF')&&header.slice(8)==='WEBP'?'image/webp':'';
}

async function resizePhoto(file,label,{maxSide,quality,byteLimit,thumbnail=false}){
  if(!validEntryPhotoFile(file))throw Error(label+'はJPEG・PNG・WebPの画像を10MB以内で選んでください。');
  const type=await imageType(file);
  if(!type)throw Error(label+'の形式を確認してください。JPEG・PNG・WebPに対応しています。');
  const source=file.type===type?file:file.slice(0,file.size,type);
  let image,url,canvas;
  try{
    if(typeof createImageBitmap==='function'){
      try{image=await createImageBitmap(source)}catch{/* Try the browser image decoder below. */}
    }
    if(!image){
      url=URL.createObjectURL(source);
      image=new Image();
      await new Promise((resolve,reject)=>{
        image.onload=resolve;
        image.onerror=()=>reject(Error(label+'を読み込めません。画像を選び直してください。'));
        image.src=url;
      });
    }
    const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
    if(width*height>40000000)throw Error(label+'は4000万画素以内に縮小して選んでください。');
    const scale=Math.min(1,maxSide/Math.max(width,height));
    if(!thumbnail && scale===1 && source.size<=1024*1024)return source;
    canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    try{
      const context=canvas.getContext('2d');
      context.imageSmoothingQuality='high';
      context.drawImage(image,0,0,canvas.width,canvas.height);
      const result=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));
      if(result?.size && result.size<=byteLimit && supported.has(result.type) &&
        (!thumbnail || result.size<source.size))return result;
    }catch{/* Compression is optional once the source image has been validated. */}
    return thumbnail?null:source;
  }finally{
    image?.close?.();
    if(url)URL.revokeObjectURL(url);
    if(canvas)canvas.width=canvas.height=0;
  }
}

export function prepareEntryPhoto(file,label){
  return resizePhoto(file,label,{maxSide:3072,quality:0.94,byteLimit:maxBytes});
}

export function prepareGalleryThumbnail(file){
  return resizePhoto(file,'一覧画像',{maxSide:512,quality:0.78,byteLimit:256*1024,thumbnail:true});
}
