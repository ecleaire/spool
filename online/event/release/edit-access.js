import {eventRequest} from './gallery-requests.js';

export async function unlockEditing(workId){
  const dialog=document.querySelector('#edit-unlock');
  const form=dialog.querySelector('form'),input=form.elements.password;
  const error=form.querySelector('[role=alert]'),submit=form.querySelector('[type=submit]');
  form.reset();error.textContent='';submit.disabled=false;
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
      submit.disabled=true;
      try{
        await eventRequest('/works/'+workId+'/unlock',{method:'POST',signal:attempt.signal,body:JSON.stringify({password})});
        if(dialog.open&&!attempt.signal.aborted){verified=password;dialog.close()}
      }catch(reason){if(!attempt.signal.aborted){error.textContent=reason.message;input.select()}}
      finally{if(!attempt.signal.aborted)submit.disabled=false}
    };
    dialog.showModal();input.focus();
  });
}

const accountPath='/admin/edit-access/accounts';
export async function loadEditAccounts(){
  const list=document.querySelector('#edit-account-list');
  list.replaceChildren();
  const {accounts}=await eventRequest(accountPath);
  for(const account of accounts){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';input.checked=account.allowed;input.disabled=account.admin;
    label.append(input,document.createTextNode(' '+account.email+(account.admin?'（Administrator）':'')));
    input.onchange=async()=>{
      const allowed=input.checked;
      input.disabled=true;
      try{await eventRequest(accountPath,{method:'PUT',body:JSON.stringify({email:account.email,allowed})});
        document.querySelector('#admin-error').textContent='';}
      catch(error){input.checked=!allowed;document.querySelector('#admin-error').textContent=error.message}
      finally{input.disabled=false}
    };
    list.append(label);
  }
}
const form=document.querySelector('#edit-passwords-form');
form.onsubmit=async event=>{
  event.preventDefault();
  const button=form.querySelector('button'),status=form.querySelector('[role=status]');
  if(button.disabled)return;
  const passwords=[...form.querySelectorAll('input')].map(i=>i.value).filter(Boolean);
  button.disabled=true;status.textContent='';
  try{await eventRequest('/admin/edit-access/passwords',{method:'PUT',body:JSON.stringify({passwords})});
    form.reset();status.textContent='編集用パスワードを変更しました。';}
  catch(error){status.textContent=error.message}
  finally{button.disabled=false}
};
