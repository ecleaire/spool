import {eventRequest} from './gallery-requests.js';

export async function unlockEditing(workId){
  const dialog=document.querySelector('#edit-unlock');
  const form=dialog.querySelector('form'),input=form.elements.password;
  const error=form.querySelector('[role=alert]'),submit=form.querySelector('[type=submit]');
  form.reset();error.textContent='';submit.disabled=false;input.readOnly=false;
  return new Promise(resolve=>{
    let verified=null;
    const attempt=new AbortController();
    dialog.addEventListener('close',()=>{
      attempt.abort();form.onsubmit=null;form.reset();resolve(verified);
    },{once:true});
    form.querySelector('[type=button]').onclick=()=>dialog.close();
    form.onsubmit=async event=>{
      event.preventDefault();if(submit.disabled)return;
      const password=input.value;
      submit.disabled=true;input.readOnly=true;
      try{
        await eventRequest('/works/'+workId+'/unlock',{method:'POST',signal:attempt.signal,body:JSON.stringify({password})});
        if(dialog.open&&!attempt.signal.aborted){verified=password;dialog.close()}
      }catch(reason){if(!attempt.signal.aborted){error.textContent=reason.message;input.select()}}
      finally{if(!attempt.signal.aborted){submit.disabled=false;input.readOnly=false}}
    };
    dialog.showModal();input.focus();
  });
}

const accountPath='/admin/edit-access/accounts';
const search=document.querySelector('#edit-account-search'),filter=document.querySelector('#edit-account-filter');
const normalize=value=>value.normalize('NFKC').toLocaleLowerCase();
function filterAccounts(){
  const list=document.querySelector('#edit-account-list');
  if(list.hasAttribute('aria-busy'))return;
  const rows=list.querySelectorAll('label'),query=normalize(search.value.trim());
  let visible=0;
  for(const row of rows){
    const input=row.querySelector('input');
    const matches=filter.value==='all'||(filter.value==='admin'?row.dataset.admin==='true':input.checked===(filter.value==='allowed'));
    row.hidden=!matches||!normalize(row.textContent).includes(query);
    if(!row.hidden)visible++;
  }
  document.querySelector('#edit-account-count').textContent=visible+'件を表示 / 全'+rows.length+'件';
}
search.addEventListener('input',filterAccounts);
filter.addEventListener('change',filterAccounts);
const pendingAccountSaves=new Set();
let accountLoad=0;
export async function loadEditAccounts(){
  const request=++accountLoad;
  const list=document.querySelector('#edit-account-list');
  list.replaceChildren();
  const count=document.querySelector('#edit-account-count');
  count.textContent='読み込み中…';
  list.setAttribute('aria-busy','true');
  let accounts;
  try{
    await Promise.allSettled(pendingAccountSaves);
    if(request!==accountLoad)return;
    ({accounts}=await eventRequest(accountPath));
  }catch(error){
    if(request===accountLoad){count.textContent='';throw error}
    return;
  }finally{
    if(request===accountLoad)list.removeAttribute('aria-busy');
  }
  if(request!==accountLoad)return;
  for(const account of accounts){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';input.checked=account.allowed;input.disabled=account.admin;
    label.dataset.admin=String(account.admin);
    label.append(input,document.createTextNode(' '+(account.name?account.name+' · ':'')+account.email+(account.admin?'（Administrator）':'')));
    input.onchange=async()=>{
      const allowed=input.checked;
      input.disabled=true;
      document.querySelector('#admin-error').textContent='';
      const save=eventRequest(accountPath,{method:'PUT',body:JSON.stringify({email:account.email,allowed})});
      pendingAccountSaves.add(save);
      try{await save}
      catch(error){input.checked=!allowed;document.querySelector('#admin-error').textContent=error.message}
      finally{pendingAccountSaves.delete(save);input.disabled=false;if(input.isConnected)filterAccounts()}
    };
    list.append(label);
  }
  configurePosting(accounts);
  filterAccounts();
}
const form=document.querySelector('#edit-passwords-form');
form.onsubmit=async event=>{
  event.preventDefault();
  const button=form.querySelector('button'),status=form.querySelector('[role=status]');
  if(button.disabled)return;
  const inputs=[...form.querySelectorAll('input')];
  const passwords=inputs.map(input=>input.value).filter(Boolean);
  for(const input of inputs)input.readOnly=true;
  button.disabled=true;status.textContent='';
  try{await eventRequest('/admin/edit-access/passwords',{method:'PUT',body:JSON.stringify({passwords})});
    form.reset();status.textContent='編集用パスワードを変更しました。';}
  catch(error){status.textContent=error.message}
  finally{
    for(const input of inputs)input.readOnly=false;
    button.disabled=false;
  }
};

function configurePosting(accounts){
  const picker=document.querySelector('#posting-account'),permission=document.querySelector('#post-permission');
  const promote=document.querySelector('#promote-account'),error=document.querySelector('#admin-error');
  const supported=accounts.some(account=>typeof account.postAllowed==='boolean');
  picker.closest('details').hidden=!supported;
  if(!supported)return;
  const previous=picker.value;
  picker.replaceChildren(...accounts.map(a=>new Option(a.email,a.email)));
  if(accounts.some(a=>a.email===previous))picker.value=previous;
  const selected=()=>accounts.find(a=>a.email===picker.value);
  function refresh(){
    const account=selected();
    permission.checked=account?.postAllowed!==false && !!account;
    permission.disabled=promote.disabled=!account||account.admin;
  }
  async function update(action,allowed){
    const account=selected();
    if(!account||account.admin)return;
    permission.disabled=promote.disabled=picker.disabled=true;
    const save=eventRequest(accountPath,{method:'PUT',body:JSON.stringify({email:account.email,action,allowed})});
    pendingAccountSaves.add(save);
    try{
      await save;error.textContent='';
      if(action==='post')account.postAllowed=allowed;
      else account.admin=true;
    }catch(reason){error.textContent=reason.message}
    finally{pendingAccountSaves.delete(save);picker.disabled=false;refresh()}
    if(action==='admin' && account.admin)await loadEditAccounts();
  }
  picker.onchange=refresh;
  permission.onchange=()=>update('post',permission.checked);
  promote.onclick=()=>{
    if(confirm(picker.value+' をSPOOL全体のAdministratorに任命しますか？'))void update('admin',true);
  };
  refresh();
}
