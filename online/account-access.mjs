import {redactEmails} from './security.mjs';
import {CAPABILITIES} from './permissions.mjs';
import {classifyError} from './errors.mjs';
const accountLabel=account=>redactEmails(account.display_name||'アカウント')+(account.display_id?' · @'+redactEmails(account.display_id):'');
const FEATURES=[...CAPABILITIES.map(([key,group,label])=>[key,group+'：'+label]),['create_shared','共有ライブラリを作成'],['manage_members','共有設定・メンバーを管理'],['delete_shared','ホストとして共有ライブラリを削除']];
export function createAccountAccessEditor({context,esc}){
 return async function open(){
  const c=context();if(!c.isAdmin)return;
  document.querySelector('#account-access-dialog')?.remove();
  const dialog=document.createElement('dialog');dialog.id='account-access-dialog';dialog.className='cloud-tools-dialog account-access-dialog';dialog.setAttribute('aria-labelledby','accountAccessTitle');
  dialog.innerHTML='<div class="cloud-dialog-head"><div><small>SERVICE ACCESS</small><h2 id="accountAccessTitle">利用アカウントの権限</h2></div><button type="button" data-account-access-close aria-label="アカウント権限を閉じる">×</button></div><form id="accountAccessForm" class="cloud-dialog-body"><section class="permission-target"><div class="account-filters"><label>アカウント検索<input type="search" autocomplete="off" id="account-query" placeholder="表示名・表示ID"></label><label>絞り込み<select id="account-filter"><option value="">すべて</option><option value="admins">サービス管理者</option><option value="standard">通常利用</option><option value="shared_only">共有ライブラリのみ</option><option value="disabled">利用停止</option></select></label></div><small id="account-matches" role="status"></small><label>対象アカウント<select id="account-access-target" disabled><option value="">アカウントを選択</option></select></label><p id="account-access-identity"></p></section><label>利用範囲<select id="account-access-mode" disabled><option value="standard">通常利用</option><option value="shared_only">共有ライブラリのみ</option><option value="disabled">利用停止</option></select></label><p id="account-access-scope">この設定は、選んだアカウントのサービス全体に適用します。</p><details class="account-feature-details"><summary>利用できる機能を個別設定</summary><div class="account-feature-grid">'+FEATURES.map(([key,label])=>'<label class="permission-choice"><input type="checkbox" data-account-feature="'+key+'" disabled>'+esc(label)+'</label>').join('')+'</div></details><details class="permission-help"><summary>利用範囲と権限について</summary><p>「共有ライブラリのみ」では個人ライブラリは表示しません。元のデータは保持します。共有先のホストは、この設定の範囲内で操作を許可できます。利用停止も解除できます。</p><p>共有ライブラリの管理者と、サービス全体の管理者は別の役割です。</p></details><section id="account-diff" hidden><strong>保存前の変更</strong><ul></ul><button type="button" id="account-revert">変更を元に戻す</button></section><p id="account-access-result" role="status">読み込んでいます…</p><button type="button" id="account-access-retry" hidden>再読み込み</button></form><div class="permission-footer"><button type="submit" form="accountAccessForm" id="account-access-save" class="cloud-primary" disabled>アカウントを選択してください</button></div>';
  document.querySelector('#cloud-panel').append(dialog);dialog.showModal();
  const $=s=>dialog.querySelector(s),target=$('#account-access-target'),mode=$('#account-access-mode'),save=$('#account-access-save'),result=$('#account-access-result'),controls=[...dialog.querySelectorAll('[data-account-feature]')];let accounts=[],saving=false,busy=false,baseline='';
  const signature=()=>JSON.stringify({mode:mode.value,flags:controls.map(x=>x.checked)});
  const dirty=()=>baseline&&signature()!==baseline;
  const allowDiscard=()=>!dirty()||confirm('保存していないアカウント権限の変更を破棄しますか？');
  const close=()=>{if(!saving&&allowDiscard())dialog.close()};$('[data-account-access-close]').onclick=close;dialog.addEventListener('cancel',e=>{if(saving||!allowDiscard())e.preventDefault()});
  let selected='';
  const query=$('#account-query'),filter=$('#account-filter'),diff=$('#account-diff');
  const modeName=value=>[...mode.options].find(o=>o.value===value)?.textContent||'通常利用';
  function options(){
    const normalize=s=>s.normalize('NFKC').toLowerCase().trim();
    const q=normalize(query.value).replace(/^@/,'');
    const current=accounts.find(a=>a.email===selected);
    const matches=accounts.filter(a=>normalize(accountLabel(a)).includes(q)&&
      (!filter.value||(filter.value==='admins'?a.is_admin:a.mode===filter.value)));
    const pinned=current&&!matches.includes(current);
    $('#account-matches').textContent=matches.length+' / '+accounts.length+'件'+(pinned?'（選択中の対象は絞り込み対象外）':'');
    target.replaceChildren(new Option('アカウントを選択',''));
    for(const a of pinned?[current,...matches]:matches){
      target.add(new Option((a===current&&pinned?'選択中 · ':'')+accountLabel(a)+' · '+(a.is_admin?'サービス管理者 · ':'')+modeName(a.mode)+' · '+(Number(a._uiKey.slice(8))+1),a._uiKey));
    }
    target.value=current?._uiKey||'';
  }
  query.oninput=filter.onchange=options;
  query.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()};
  function changes(){
    if(!dirty())return [];
    const before=JSON.parse(baseline),rows=[];
    if(mode.value!==before.mode)rows.push(modeName(before.mode)+' → '+modeName(mode.value));
    controls.forEach((el,i)=>{if(el.checked!==before.flags[i])rows.push((el.checked?'許可　':'制限　')+FEATURES[i][1])});
    return rows;
  }
  function preview(){
    const rows=changes();
    diff.hidden=!rows.length;
    diff.querySelector('ul').replaceChildren(...rows.map(text=>{const li=document.createElement('li');li.textContent=text;return li}));
    save.disabled=busy||!rows.length;
  }
  $('#account-revert').onclick=()=>{choose();options()};
  function choose(){delete result.dataset.state;const account=accounts.find(x=>x._uiKey===target.value);selected=account?.email||'';mode.value=account?.mode||'standard';mode.disabled=!account;for(const input of controls){input.checked=account?.features?.[input.dataset.accountFeature]!==false;input.disabled=!account||input.dataset.accountFeature==='files_organize'&&c.organizeSupported===false;if(input.dataset.accountFeature==='files_organize'&&c.organizeSupported===false){input.checked=false;input.closest('label').title='attachment-organizer.sql のDB更新後に設定できます。';}}save.disabled=!account;save.textContent=account?accountLabel(account)+' の利用権限を保存':'アカウントを選択してください';$('#account-access-identity').textContent=account?[redactEmails(account.display_name),account.display_id?'@'+redactEmails(account.display_id):'',account.is_admin?'サービス管理者':''].filter(Boolean).join(' · '):'';baseline=account?signature():'';preview();result.textContent=account?'保存するまで変更は反映されません。':'';}
  $('#accountAccessForm').addEventListener('input',e=>{if(e.target===query||e.target===filter||e.target===target)return;preview();if(result.dataset.state==='success'){delete result.dataset.state;result.textContent='保存するまで変更は反映されません。';}});
  target.onchange=()=>{if(!allowDiscard()){target.value=accounts.find(x=>x.email===selected)?._uiKey||'';return;}choose();options()};
  async function load(){delete result.dataset.state;busy=true;target.disabled=true;save.disabled=true;$('#account-access-retry').hidden=true;result.textContent='アカウントを読み込んでいます…';try{const response=await c.client.rpc('get_spool_accounts');if(response.error)throw response.error;if(context().epoch!==c.epoch||!context().isAdmin||!dialog.open){dialog.close();return;}if(!Array.isArray(response.data))throw Error('アカウント一覧を確認できませんでした。');accounts=response.data.map((account,index)=>({...account,_uiKey:'account-'+index}));options();choose();}catch(error){result.textContent=error.code==='PGRST202'?'アカウント権限のDB更新が必要です。':'アカウント一覧を取得できませんでした。再読み込みしてください。';$('#account-access-retry').hidden=false;}finally{busy=false;target.disabled=!accounts.length;preview();}}
  $('#account-access-retry').onclick=()=>{if(!busy&&allowDiscard())void load()};
  $('#accountAccessForm').onsubmit=async event=>{event.preventDefault();const account=accounts.find(x=>x.email===selected);if(busy||!account||!dirty())return;const features=Object.fromEntries(controls.filter(x=>c.organizeSupported!==false||x.dataset.accountFeature!=='files_organize').map(x=>[x.dataset.accountFeature,x.checked])),nextMode=mode.value;if(!confirm(accountLabel(account)+' のサービス全体の設定を変更します。\n\n'+changes().join('\n')+'\n\n保存しますか？'))return;
  const locked=[...dialog.querySelectorAll('input,select,button')].filter(el=>!el.disabled);saving=busy=true;for(const input of dialog.querySelectorAll('input,select,button'))input.disabled=true;save.disabled=true;delete result.dataset.state;result.textContent='保存しています…';try{if(context().epoch!==c.epoch||!context().isAdmin)throw Error('アカウントが変わりました。画面を開き直してください。');const response=await c.client.rpc('set_spool_account_access',{target_email:account.email,access_mode:nextMode,feature_settings:features});if(response.error)throw response.error;if(context().epoch!==c.epoch||!context().isAdmin){dialog.close();return;}account.mode=nextMode;account.features=features;baseline=signature();options();result.textContent='✓ '+accountLabel(account)+' の利用権限を保存しました。';result.dataset.state='success';}catch(error){result.textContent=error.code==='PGRST202'?'アカウント権限のDB更新が必要です。':classifyError(error).action;}finally{saving=busy=false;for(const input of locked)input.disabled=false;preview();}};
  void load();
 };
}
