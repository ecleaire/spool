export const rulesKey='settings/operations.json';
export const defaultRules={open:true,startsAt:null,closesAt:null,reactionLimited:false,limit:13,seconds:3,winners:{}};
const invalid=()=>{throw Object.assign(Error('受付・リアクション・受賞作品の設定を確認してください。'),{status:400})};
export function validateRules(value){
  if(!value || typeof value.open!=='boolean' ||
     ([value.startsAt??null,value.closesAt].some(date=>date!==null && (!Number.isSafeInteger(date)||date<0||date>8640000000000000))) ||
     (value.startsAt!=null && value.closesAt!=null && value.startsAt>=value.closesAt) ||
     (value.reactionLimited!==undefined&&typeof value.reactionLimited!=='boolean') ||
     !Number.isInteger(value.limit)||value.limit<1||value.limit>100 ||
     !Number.isInteger(value.seconds)||value.seconds<1||value.seconds>3600 ||
     !value.winners||typeof value.winners!=='object'||Array.isArray(value.winners)||
     Object.keys(value.winners).length>20)invalid();
  for(const [award,work] of Object.entries(value.winners)){
    if(!/^[\w-]{1,90}$/.test(award)||typeof work!=='string'||!/^[\w-]{1,90}$/.test(work))invalid();
  }
  return {open:value.open,startsAt:value.startsAt??null,closesAt:value.closesAt,reactionLimited:value.reactionLimited===true,limit:value.limit,seconds:value.seconds,winners:value.winners};
}
export async function canSubmit(bucket,actor,rules){
  if(actor.role==='guest'||!rules.open||(rules.startsAt!=null && Date.now()<rules.startsAt)||(rules.closesAt!==null && Date.now()>=rules.closesAt))return false;
  if(actor.canManage)return true;
  const record=await bucket.get('edit-access/post/'+encodeURIComponent(actor.email||actor.id)+'.json');
  return !record||(await record.json()).allowed===true;
}
