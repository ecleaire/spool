const defaultHashes = [{"salt": "1b99480cc27dd6d35c724c1b63cc6e9d", "hash": "ee23b73f6e3a03c5f36c6722e9e8ab5dff05b651150ae6fe08e433a4ce877931"}, {"salt": "a08a46de98835b15a6b6b746e0da1447", "hash": "2d44b887580966148ebb03dbc50e1e068d6aaa7e27bd38cf61f6e3803b82df08"}, {"salt": "631695919a8405ad11ba44d6d63908b2", "hash": "adbe20913de8ad97df8e0ccef6ca1206b90968802c957f10542af97c2baa0831"}];
const passwordsKey='edit-access/passwords.json';
const accountKey=email=>'edit-access/accounts/'+encodeURIComponent(email)+'.json';
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function passwordHash(password,salt){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bytes=Uint8Array.from(salt.match(/../g),s=>parseInt(s,16));
  return hex(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes,iterations:100000},key,256)));
}
async function read(bucket,key,fallback){
  const record=await bucket.get(key);
  return record?await record.json():fallback;
}
export async function memberMayEdit(bucket,actor){
  if(actor.role!=='member')return false;
  return (await read(bucket,accountKey(actor.email||actor.id),{allowed:true})).allowed===true;
}
export async function verifyEditPassword(bucket,actor,password,update){
  if(actor.canManage)return;
  if(!actor.editAllowed)fail(403,'作品の編集権限がありません。');
  if(typeof password!=='string'||!password.length||password.length>128)fail(403,'編集用パスワードを入力してください。');
  const key='edit-access/attempts/'+encodeURIComponent(actor.id)+'.json';
  const now=Date.now();
  const attempt=await update(bucket,key,null,old=>{
    const active=old && old.until>now;
    if(active && old.count>=5)fail(429,'時間をおいてからもう一度お試しください。');
    return {count:(active?old.count:0)+1,until:active?old.until:now+300000,nonce:crypto.randomUUID()};
  });
  const hashes=await read(bucket,passwordsKey,defaultHashes);
  const matches=await Promise.all(hashes.map(async row=>await passwordHash(password,row.salt)===row.hash));
  if(!matches.includes(true))fail(403,'編集用パスワードが違います。');
  await update(bucket,key,null,current=>current?.nonce===attempt.nonce?{count:0,until:0}:null);
}
export async function editSettings(request,bucket,actor,env,parse){
  if(!actor.canManage)fail(403,'Administrator権限が必要です。');
  const path=new URL(request.url).pathname;
  if(path.endsWith('/passwords') && request.method==='PUT'){
    const {passwords}=await parse(request,2048);
    if(!Array.isArray(passwords)||passwords.length<1||passwords.length>3||new Set(passwords).size!==passwords.length||
       passwords.some(p=>typeof p!=='string'||p.trim()!==p||p.length<4||p.length>128))fail(400,'異なる4〜128文字のパスワードを1〜3個入力してください。');
    const hashes=await Promise.all(passwords.map(async p=>{
      const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
      return {salt,hash:await passwordHash(p,salt)};
    }));
    await bucket.put(passwordsKey,JSON.stringify(hashes));
    return Response.json({saved:true});
  }
  if(!path.endsWith('/accounts')||!['GET','PUT'].includes(request.method))fail(404,'設定が見つかりません。');
  const accounts=await env.listEditAccounts();
  if(request.method==='GET'){
    const rows=await Promise.all(accounts.map(async a=>({email:a.email,name:a.display_name,admin:a.is_admin,postAllowed:a.is_admin||(await read(bucket,'edit-access/post/'+encodeURIComponent(a.email)+'.json',{allowed:true})).allowed,
      allowed:a.is_admin||await memberMayEdit(bucket,{role:'member',email:a.email})})));
    return Response.json({accounts:rows});
  }
  const {email,allowed,action="edit"}=await parse(request,2048);
  if(typeof allowed!=='boolean'||!accounts.some(a=>a.email===email&&!a.is_admin))fail(400,'変更できるアカウントを選んでください。');
  if(action==='admin'){
    if(!allowed)fail(400,'任命するアカウントを選んでください。');
    await env.grantAdmin(email);
  }else if(action==='post'){
    await bucket.put('edit-access/post/'+encodeURIComponent(email)+'.json',JSON.stringify({allowed}));
  }else if(action==='edit')await bucket.put(accountKey(email),JSON.stringify({allowed}));
  else fail(400,"操作を確認してください。");
  return Response.json({saved:true});
}
