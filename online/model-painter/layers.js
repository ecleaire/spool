import {decode} from './project.js';
import {setFace} from './models.js';

const encode=value=>value ? (value.finish+1)*16777216+parseInt(value.hex.slice(1),16) : 0;
export class PaintStack {
  constructor(entries, saved) {
    this.parts=[...entries.values()];
    this.visibleCodes=this.parts.map(e=>new Float64Array(e.count));
    this.indices=new Map(this.parts.map((entry,k)=>[entry,k]));
    this.layers=saved?.layers??[this.empty('ベース')];
    this.active=saved?.active??0;
    if(!this.layers.every(layer=>layer.maps.length===this.parts.length && this.parts.every((e,i)=>e.count===layer.maps[i].length))) throw Error('形状とレイヤーの面数が一致しません。');
    if(saved) this.refresh();
  }
  empty(name) {return {name,visible:true,locked:false,maps:this.parts.map(e=>new Float64Array(e.count))};}
  get current() {return this.layers[this.active];}
  get editable() {return this.current.visible && !this.current.locked;}
  read(entry,face) {return decode(this.current.maps[this.indices.get(entry)][face]);}
  write(entry,face,value,layer=this.current) {
    const k=this.indices.get(entry);
    layer.maps[k][face]=encode(value);
    this.display(k,face);
  }
  display(k,face) {
    const entry=this.parts[k];
    let code=0;
    for(let i=this.layers.length-1;i>=0;i--) {
      const l=this.layers[i];
      if(l.visible && (code=l.maps[k][face])) break;
    }
    if(this.visibleCodes[k][face]===code) return;
    this.visibleCodes[k][face]=code;
    setFace(entry,face,decode(code));
  }
  refresh() {
    this.parts.forEach((entry,k)=>{
      for(let i=0;i<entry.count;i++) this.display(k,i);
    });
  }
  // Layer operations replace objects. Pixel arrays remain shared with the undo
  // record until a merge or duplication creates a new array.
  state() {return {active:this.active,layers:this.layers.slice()};}
  restore(state) {this.active=state.active;this.layers=state.layers.slice();this.refresh();}
  edit(action,name) {
    const i=this.active, layer=this.current, below=this.layers[i-1];
    if(['add','copy'].includes(action) && this.layers.length>=12) throw Error('レイヤーは最大12枚です。');
    if(action==='add'||action==='copy') {
      const next=action==='copy'?{...layer,name:(layer.name+' 複製').slice(0,40),locked:false,visible:true,maps:layer.maps.map(a=>a.slice())}:this.empty('レイヤー '+(this.layers.length+1));
      this.layers.splice(i+1,0,next);
      this.active++;
    } else if(action==='delete') {
      if(layer.locked || this.layers.length===1) throw Error('最後の1枚またはロック中のレイヤーは削除できません。');
      this.layers.splice(i,1);this.active=Math.max(0,i-1);
    } else if(action==='merge') {
      if(!below||!below.visible||below.locked||!this.editable) throw Error('表示中でロックされていない上下2枚が必要です。');
      const maps=layer.maps.map((map,k)=>map.map((v,n)=>v||below.maps[k][n]));
      this.layers.splice(i-1,2,{...below,maps});this.active--;
    } else if(action==='up'||action==='down') {
      const j=i+(action==='up'?1:-1);
      if(!this.layers[j]) return false;
      [this.layers[i],this.layers[j]]=[this.layers[j],layer];this.active=j;
    } else if(action==='visible'||action==='locked') this.layers[i]={...layer,[action]:!layer[action]};
    else if(action==='rename'&&name?.trim()) this.layers[i]={...layer,name:name.trim().slice(0,40)};
    else return false;
    if(!['rename','locked','add','copy'].includes(action)) this.refresh();
    return true;
  }
}
