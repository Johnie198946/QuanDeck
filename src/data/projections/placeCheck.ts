import {findingSource,findingStatus,type Finding} from '../tripRecheck';
import type {StudioTurn} from '../travelStudio';

// Only compare one unqualified, same-day interval on each side. A seasonal
// schedule, split shift or overnight range needs the original wording.
function interval(text:string){
  const match=/^([01]?\d|2[0-3]):([0-5]\d)\s*[-–—~～至]\s*([01]?\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
  if(!match)return;
  const start=Number(match[1])*60+Number(match[2]),end=Number(match[3])*60+Number(match[4]);
  if(end>start)return {start,end};
}

export function hoursChange(f:Finding){
  if(f.field!=='营业时间'||findingStatus(f)!=='different')return;
  const old=interval(f.before),next=interval(f.value);
  if(!old||!next)return;
  const opening=next.start-old.start,closing=next.end-old.end;
  if(opening&&closing&&opening!==closing)return;
  const shift=opening||closing,minutes=Math.abs(shift);
  if(!minutes)return;
  const duration=[minutes>=60?Math.floor(minutes/60)+' 小时':'',minutes%60?minutes%60+' 分钟':''].filter(Boolean).join(' ');
  const label=opening&&closing?'营业时间':opening?'开门时间':'关门时间';
  return {text:label+(shift>0?'推迟':'提前')+' '+duration,from:opening?old.start:old.end,to:opening?next.start:next.end};
}

export function placeCheck(turn:StudioTurn,first?:Finding){
  const rows=turn.findings??[];
  const count=new Set(rows.map(f=>f.key)).size;
  if(first){
    const source=findingSource(turn,first);
    const status=findingStatus(first);
    const shift=source?hoursChange(first):undefined;
    const title=shift?.text??(status==='new'?'补充了'+first.field:first.field+(status==='same'?'与原记录不同':'有变化'));
    return {tone:'change' as const,title,shift,source};
  }
  const pending=rows.filter(f=>findingStatus(f)==='pending');
  if(pending.length){
    const places=new Set(pending.map(f=>f.key)).size;
    const subject=places===1?pending[0].name:places+' 处地点';
    return {tone:'pending' as const,title:subject+(pending.length===1?'的'+pending[0].field+'待核实':'有信息待核实'),
      detail:'暂时没有足够依据，已保留原记录'};
  }
  const name=count===1?rows[0].name:count+' 处地点';
  const fields=Array.from(new Set(rows.map(f=>f.field)));
  return {tone:'same' as const,title:name+'与记录一致',detail:fields.join('、')+'均无变化'};
}
