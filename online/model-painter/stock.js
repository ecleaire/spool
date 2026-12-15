// sRGB reference values under D65, not measured filament colours.
export function lab(hex) {
  const [r,g,b]=hex.slice(1).match(/../g).map(pair=>{
    const c=parseInt(pair,16)/255;
    return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
  });
  const f=t=>t>(6/29)**3?Math.cbrt(t):t*841/108+4/29;
  const x=f((.4124564*r+.3575761*g+.1804375*b)/.95047);
  const y=f(.2126729*r+.7151522*g+.072175*b);
  const z=f((.0193339*r+.119192*g+.9503041*b)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)];
}
export function inventory(select, color, swatch, announce) {
  const file=select('#stock-file'), filter=select('#stock-filter'), list=select('#stock');
  let items=[],source=null;
  function refresh() {
    list.replaceChildren();
    if(!items.length) return;
    const [l,a,b]=lab(color.value);
    const matches=items.filter(item=>item.title.toLowerCase().includes(filter.value.trim().toLowerCase()))
      .map(item=>({...item,d:Math.hypot(item.lab[0]-l,item.lab[1]-a,item.lab[2]-b)}))
      .sort((a,b)=>a.d-b.d);
    list.append(matches.length+' 件・近い順（上位50件）');
    for(const item of matches.slice(0,50)){
      const title=item.title+'　'+item.weight+' g　ΔE '+item.d.toFixed(1);
      const button=swatch(title,item.hex);
      button.textContent=title;
      button.style.setProperty('--coat',item.hex);
      list.append(button);
    }
  }
  file.onchange=async()=>{
    const upload=file.files[0]; file.value='';
    if(!upload) return;
    source=null;items=[];refresh.invalidate?.();refresh();
    try {
      if(upload.size>100*1024**2) throw Error('100 MB以下のJSONを選択してください。');
      const data=JSON.parse(await upload.text());
      if(![1,2].includes(data.version)||!Array.isArray(data.items)) throw Error();
      const found=data.items.filter(i=>i && (!i.inventoryStatus||i.inventoryStatus==='owned') && Number(i.remaining)>0 && /^#[0-9a-f]{6}$/i.test(i.color))
        .map(i=>({title:[i.brand,i.material,i.name,i.colorName].filter(Boolean).join(' ').slice(0,180),weight:Number(i.remaining),hex:i.color.toLowerCase(),lab:lab(i.color)}));
      items=found;source=data;refresh.invalidate?.();
      filter.value='';
      refresh();
      announce(items.length+' 件の在庫色を読み込みました。');
    } catch {announce('SPOOLの在庫JSON（v1・v2、100 MB以下）を確認してください。',true);}
  };
  filter.oninput=refresh;
  select('#forget-stock').onclick=()=>{items=[];source=null;refresh.invalidate?.();filter.value='';refresh();};
  refresh.data=()=>source;
  refresh.colors=()=>[...new Set(items.map(i=>i.hex))];
  return refresh;
}
