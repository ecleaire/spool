import {eventRequest} from './gallery-requests.js';

export function editOperations(session,awards,works,onSaved){
  const form=document.querySelector('#operations-form');
  const fields=form.elements;
  const rules=session.operations;
  form.hidden=!rules;
  if(!rules)return;
  fields.open.checked=rules.open;
  // datetime-local uses the device clock, while the stored deadline is an instant.
  for(const key of ['startsAt','closesAt']){
    const date=rules[key]==null?null:new Date(rules[key]);
    fields[key].value=date?new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16):'';
  }
  fields.reactionMode.value=rules.reactionLimited?'limited':'free';
  fields.reactionMode.onchange=()=>{
    const free=fields.reactionMode.value==='free';
    form.querySelector('#reaction-limits').hidden=free;
    fields.limit.disabled=fields.seconds.disabled=free;
  };
  fields.reactionMode.onchange();
  fields.limit.value=rules.limit;
  fields.seconds.value=rules.seconds;
  const winners=form.querySelector('.winner-fields');
  winners.replaceChildren();
  for(const award of awards){
    const label=document.createElement('label'),select=document.createElement('select');
    select.dataset.award=award.id;
    select.add(new Option('未選択',''));
    for(const work of works.filter(work=>work.shared&&!work.isDemo&&work.visibility!=='hidden')){
      select.add(new Option(work.title+(work.author?'（'+work.author+'）':''),work.id));
    }
    select.value=rules.winners[award.id]||'';
    label.append(award.name,select);winners.append(label);
  }
  const status=form.querySelector('[role=status]');
  status.textContent='';
  const inviteField=form.querySelector('#reaction-invite-url');
  inviteField.hidden=true;
  inviteField.value='';
  form.querySelector('#get-reaction-invite').onclick=async()=>{
    try{
      const {token}=await eventRequest('/admin/reaction-invite',{method:'POST'});
      const url=new URL('./reaction-invite.html',location.href);
      url.hash=token;
      inviteField.value=url.href;
      inviteField.hidden=false;
      inviteField.focus();
      inviteField.select();
    }catch(error){status.textContent=error.message}
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const body={open:fields.open.checked,startsAt:fields.startsAt.value?new Date(fields.startsAt.value).getTime():null,closesAt:fields.closesAt.value?new Date(fields.closesAt.value).getTime():null,
      reactionLimited:fields.reactionMode.value==="limited",
      limit:fields.limit.disabled?rules.limit:fields.limit.valueAsNumber,seconds:fields.seconds.disabled?rules.seconds:fields.seconds.valueAsNumber,revision:rules.revision,
      winners:Object.fromEntries([...winners.querySelectorAll('select')].filter(s=>s.value).map(s=>[s.dataset.award,s.value]))};
    const fieldset=form.querySelector('fieldset');
    fieldset.disabled=true;
    try{
      await eventRequest('/admin/operations',{method:'PUT',body:JSON.stringify(body)});
      await onSaved();status.textContent='保存しました。';
    }catch(error){status.textContent=error.message}
    finally{fieldset.disabled=false}
  };
}
