import {draft,downloadBlob} from './project.js';
export function library(select,make,open,notify){
  const panel=select('#library'),list=select('#works'),search=select('#search'),trash=select('#trash'),stars=select('#starred');
  const title=select('#work-title'),notes=select('#work-notes'),tags=select('#work-tags');
  const compare=new Map();
  let records=[];
  function fail(){notify('この端末に保存できません。作業ファイルをダウンロードしてください。',true);}
  async function refresh(){
    try {
      records=await draft('getAll',null,IDBKeyRange.bound('work:','work;'));
      records.sort((a,b)=>b.date-a.date);
      render();
    } catch {fail();}
  }
  function action(parent,label,fn){
    const button=document.createElement('button');
    button.textContent=label;button.type='button';
    button.onclick=async()=>{
      button.disabled=true;
      try {await fn();} catch {fail();} finally {button.disabled=false;}
    };
    parent.append(button);
  }
  function render(){
    const query=search.value.trim().toLowerCase();
    list.replaceChildren();
    for(const work of records){
      if(!!work.deleted!==trash.checked || stars.checked&&!work.star)continue;
      if(![work.title,work.notes,work.tags].join(' ').toLowerCase().includes(query))continue;
      const card=document.createElement('article');
      const label=document.createElement('strong');
      label.textContent=work.title;
      const caption=document.createElement('small');
      caption.textContent=new Date(work.date).toLocaleString('ja-JP')+'　'+(work.blob.size/1048576).toFixed(2)+' MB';
      const memo=document.createElement('p');
      memo.textContent=[work.tags,work.notes].filter(Boolean).join(' ／ ');
      const image=new Image();image.src=work.thumb;image.alt=work.title;
      const buttons=document.createElement('div');buttons.className='tools';
      async function update(fields) {
        await draft('put',{...work,...fields},work.id);
        compare.delete(work.id);
        await refresh();
      }
      if(work.deleted){
        action(buttons,'元に戻す',()=>update({deleted:false}));
        action(buttons,'完全に削除',async()=>{
          if(!confirm('「'+work.title+'」を完全に削除しますか？'))return;
          await draft('delete',null,work.id);await refresh();
        });
      }else{
        action(buttons,'開く',async()=>{
          if(await open(work)){
            title.value=work.title;tags.value=work.tags;notes.value=work.notes;
          }
        });
        action(buttons,work.star?'★ 解除':'☆ お気に入り',()=>update({star:!work.star}));
        action(buttons,'ダウンロード',()=>downloadBlob(work.blob,work.title.replace(/[^\p{L}\p{N}_-]/gu,'_')+'.spoolpaint'));
        action(buttons,'ゴミ箱へ',()=>update({deleted:true}));
        action(buttons,compare.has(work.id)?'比較から外す':'比較に追加',()=>{
          if(compare.has(work.id))compare.delete(work.id);
          else if(compare.size<2)compare.set(work.id,work);
          else return notify('比較は2件までです。');
          render();
        });
        action(buttons,'名前を変更',()=>{
          const name=prompt('作品名',work.title)?.trim();
          if(name)return update({title:name.slice(0,64)});
        });
      }
      card.append(label,caption,image,memo,buttons);
      list.append(card);
    }
    if(!list.children.length)list.textContent='該当する作品はありません。';
    select('#compare').disabled=compare.size!==2;
  }
  select('#store-work').onclick=async event=>{
    const data=make();
    if(!data)return;
    const date=Date.now();
    const {saved,...values}=data;
    const work={...values,id:'work:'+crypto.randomUUID(),date,title:title.value.trim()||data.name,notes:notes.value,tags:tags.value};
    event.target.disabled=true;
    try {
      await draft('put',work,work.id);
      saved();
      search.value='';trash.checked=stars.checked=false;
      await refresh();notify('「'+work.title+'」を端末に保存しました。');
    } catch {fail();}
    finally {event.target.disabled=false;}
  };
  select('#compare').onclick=()=>{
    const gallery=select('#comparison');
    gallery.replaceChildren();
    for(const work of compare.values()){
      const figure=document.createElement('figure');
      const img=new Image();img.src=work.thumb;img.alt=work.title;
      const caption=document.createElement('figcaption');caption.textContent=work.title;
      figure.append(img,caption);gallery.append(figure);
    }
    select('#compare-dialog').showModal();
  };
  search.oninput=render;trash.onchange=stars.onchange=render;
  panel.ontoggle=()=>{if(panel.open)refresh();};
}
