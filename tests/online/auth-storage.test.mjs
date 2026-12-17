import assert from 'node:assert/strict';
import {createRememberedAuthStorage} from '../../online/auth-storage.mjs';
const store=()=>{const data=new Map();return{data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)}};
const key='spool-auth-project',session=store(),persistent=store();
const auth=createRememberedAuthStorage({key,session,persistent});
persistent.setItem(key,'unconsented token');assert.equal(auth.storage.getItem(key),null);persistent.removeItem(key);auth.storage.setItem(key,'session token');auth.storage.setItem(key+'-code-verifier','pkce');assert.equal(auth.remembered(),false);assert.equal(persistent.data.size,0);assert.equal(auth.loginDefault(),true);
auth.setRemember(true);assert.equal(auth.remembered(),true);assert.equal(session.data.size,0);assert.equal(persistent.getItem(key),'session token');assert.equal(persistent.getItem(key+'-code-verifier'),'pkce');
const restarted=createRememberedAuthStorage({key,session:store(),persistent});assert.equal(restarted.storage.getItem(key),'session token');restarted.storage.setItem(key,'refreshed token');assert.equal(auth.storage.getItem(key),'refreshed token');
auth.setRemember(false);assert.equal(auth.remembered(),false);assert.equal(session.getItem(key),'refreshed token');assert.equal(session.getItem(key+'-code-verifier'),'pkce');assert.equal(persistent.getItem(key+':remember'),'0');assert.equal(createRememberedAuthStorage({key,session:store(),persistent}).storage.getItem(key),null);
assert.equal(auth.loginDefault(),false);auth.setRemember(true);auth.storage.removeItem(key+'-code-verifier');assert.equal(auth.remembered(),true);auth.clear();assert.equal(persistent.data.size,0);assert.equal(session.data.size,0);
const blocked={getItem(){throw Error('denied')},setItem(){throw Error('denied')},removeItem(){throw Error('denied')}};const transient=store(),noLocal=createRememberedAuthStorage({key,session:transient,persistent:blocked});noLocal.storage.setItem(key,'tab only');assert.throws(()=>noLocal.setRemember(true),/保存できません/);assert.equal(noLocal.remembered(),false);assert.equal(noLocal.storage.getItem(key),'tab only');noLocal.clear();
// Failed migration retains the original mode and credentials.
const temporary=store(),durable=store(),migration=createRememberedAuthStorage({key,session:temporary,persistent:durable});migration.storage.setItem(key,'keep');migration.setRemember(true);temporary.setItem=()=>{throw Error('quota')};assert.throws(()=>migration.setRemember(false),/保存できません/);assert.equal(migration.remembered(),true);assert.equal(migration.storage.getItem(key),'keep');
const other=createRememberedAuthStorage({key:'spool-auth-other',session:store(),persistent:durable});assert.equal(other.storage.getItem('spool-auth-other'),null);assert.throws(()=>other.storage.getItem(key),/不正/);
assert.equal(migration.externalClear({storageArea:durable,key,newValue:null}),true);assert.equal(migration.externalClear({storageArea:durable,key:'unrelated',newValue:null}),false);assert.equal(migration.externalClear({storageArea:temporary,key,newValue:null}),false);

const partialSession=store(),partialLocal=store();partialSession.setItem(key,'original session');partialSession.setItem(key+'-code-verifier','original verifier');const write=partialLocal.setItem;let failOnce=true;partialLocal.setItem=(k,v)=>{if(k===key+'-code-verifier'&&failOnce){failOnce=false;throw Error('quota')}write(k,v)};const partial=createRememberedAuthStorage({key,session:partialSession,persistent:partialLocal});assert.throws(()=>partial.setRemember(true),/保存できません/);assert.equal(partial.remembered(),false);assert.equal(partialLocal.getItem(key),null);assert.equal(partialSession.getItem(key),'original session');assert.equal(partialSession.getItem(key+'-code-verifier'),'original verifier');
assert.throws(()=>createRememberedAuthStorage({key,session:null,persistent:null}).assertAvailable(),/保存できません/);

const optSession=store(),optLocal=store(),opt=createRememberedAuthStorage({key,session:optSession,persistent:optLocal});assert.equal(opt.loginDefault(),true);opt.setRemember(false);opt.storage.setItem(key,'temporary');opt.clear();assert.equal(optSession.getItem(key),null);assert.equal(opt.loginDefault(),false);assert.equal(optLocal.getItem(key+':remember'),'0');
const originalWrite=optLocal.setItem;let failPreference=true;optLocal.setItem=(k,v)=>{if(k===key+':remember'&&v==='1'&&failPreference){failPreference=false;throw Error('quota')}originalWrite(k,v)};assert.throws(()=>opt.setRemember(true),/保存できません/);assert.equal(opt.loginDefault(),false);

const isolated=createRememberedAuthStorage({key,session:store(),persistent:store()}),own={access_token:'own token',user:{id:'owner'}};assert.equal(isolated.matchesSession(own),false);isolated.storage.setItem(key,JSON.stringify(own));assert.equal(isolated.matchesSession(own),true);assert.equal(isolated.matchesSession({...own,access_token:'other tab token'}),false);assert.equal(isolated.matchesSession({...own,user:{id:'other user'}}),false);isolated.clear();assert.equal(isolated.matchesSession(own),false);
console.log('PASS: remember-on default with explicit opt-out, persistence, PKCE and token migration, browser restart, tab-only mode, logout cleanup, blocked storage, rollback and project isolation.');

{
const partial=store(),tab=store(),cleanup=createRememberedAuthStorage({key,session:tab,persistent:partial});
cleanup.setRemember(true);
cleanup.storage.setItem(key,'token');
cleanup.storage.setItem(key+'-user','profile');
tab.setItem(key+'-code-verifier','pending');
const remove=partial.removeItem;
partial.removeItem=k=>{if(k===key)throw Error('blocked');remove(k)};
assert.throws(()=>cleanup.clear(),{code:'AUTH_STORAGE_UNAVAILABLE'});
assert.equal(partial.getItem(key+'-user'),null);
assert.equal(tab.getItem(key+'-code-verifier'),null);
assert.throws(()=>cleanup.clear(),{code:'AUTH_STORAGE_UNAVAILABLE'});
partial.removeItem=remove;
cleanup.clear();
assert.equal(partial.data.size,0);
console.log('PASS logout continues cleanup after a partial failure and detects repeated failures');
}
