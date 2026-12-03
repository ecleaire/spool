// Quote every value and keep user-supplied titles and labels literal in spreadsheets.
function csvCell(value){
  const text=String(value??'');
  const literal=/^[\s\uFEFF]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(text)?"'"+text:text;
  return '"'+literal.replaceAll('"','""')+'"';
}

export function renderWorkReport(works,types,count){
  const summary=document.querySelector('#work-report-summary');
  const button=document.querySelector('#work-report-download');
  const totals=types.map(()=>0);
  const rows=works.map(work=>{
    const counts=types.map((type,index)=>{
      const value=count(work.id,type.id);
      totals[index]+=value;
      return value;
    });
    return [work.title,work.author,work.comment,work.isDemo?'デモ':'応募作品',
      work.visibility==='hidden'?'非公開':'公開中',counts.reduce((sum,n)=>sum+n,0),...counts];
  });
  summary.replaceChildren();
  for(const [label,value] of [['合計',totals.reduce((sum,n)=>sum+n,0)],...types.map((type,i)=>[type.label,totals[i]])]){
    const line=document.createElement('li');
    line.textContent=label+' '+value+'件';
    summary.append(line);
  }
  button.disabled=!rows.length;
  button.onclick=()=>{
    if(!rows.length)return;
    const header=['作品名','作者名','作品への一言','作品区分','公開状態','リアクション合計',...types.map(t=>t.label)];
    const csv=[header,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
    const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;link.download='SPOOL-応募作品集計.csv';document.body.append(link);
    link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
}
