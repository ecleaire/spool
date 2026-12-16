import qrcode from 'qrcode-generator';
export function render(canvas,url){
 const code=qrcode(0,'M');
 code.addData(url);code.make();
 const n=code.getModuleCount();
 canvas.width=canvas.height=(n+8)*10;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle='#12362b';
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(code.isDark(i,j))ctx.fillRect(40+j*10,40+i*10,10,10);
}
