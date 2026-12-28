import {useState} from 'react';
import {dateDay} from '../../../src/data/projectPlanning';
import {dateInZone,nextDate} from '../../../src/data/timeline';
import {period,suggestBrief,type TripBrief} from '../../../src/data/tripBrief';
import {ReviewDatePicker} from '../ReviewDatePicker';

type Dates=Pick<TripBrief,'start'|'when'|'days'>;

export function TripDatePicker({anchor,initial,close,apply}:{
  anchor:HTMLButtonElement;initial:Dates;close:()=>void;apply:(dates:Dates)=>void;
}){
  const today=dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [{when,start,days},set]=useState<Dates>(initial);
  const [from,choose]=useState<string>();
  const typed=!start&&when.trim()?suggestBrief(when):undefined;
  const explicitRange=typed&&/\d(?:日|号)?\s*(?:至|到|[~—～])\s*\d/.test(when);
  const first=start||typed?.start;
  const count=days??typed?.days;
  const valid=count==null||Number.isInteger(count)&&count>=1&&count<=60;
  const end=first&&nextDate(first,valid&&count?count-1:0);
  const mismatch=typed?.start&&typed.days&&days&&typed.days!==days;
  const error=explicitRange&&(!typed?.start||!typed.days)?'请核对出发日和返程日，行程应为 1 至 60 天。':!valid?'请填写 1 至 60 天的行程。':mismatch?'日期范围为 '+typed?.days+' 天，请核对天数或调整日期。':'';
  const selected=first&&end?{start:first,end}:undefined;
  function fixed(date:string,n?:number){
    set({start:date,days:n,when:period(date,n&&n>0&&n<=60&&Number.isInteger(n)?n:1)});
  }
  function select(a:string,b:string){
    const start=a<b?a:b;
    fixed(start,Math.abs(dateDay(a)!-dateDay(b)!)+1);
    choose(undefined);
  }
  function save(){
    if(error)throw Error(error);
    apply(first?{start:first,days:count,when:period(first,count||1)}:
      {start:undefined,when:when.trim()||'日期灵活',days:count});
  }
  return <ReviewDatePicker anchor={anchor} projectSpace title="出行日期" value={first||today} today={today}
    onClose={close} onApply={save} range={{
      selected,
      description:from?'已选 '+from+'，再选返程日或直接确定':first&&valid?period(first,count||1)+(count?' · '+count+' 天':''):'拖动选择日期，或依次点选出发日和返程日',
      onPick:date=>{
        if(from)select(from,date);
        else {fixed(date,valid?count:undefined);choose(date)}
      },
      onRange:({start,end})=>select(start,end),
      fields:<div className="qds-range-fields">
        <button type="button" aria-pressed={!first&&(!when||when==='日期灵活')}
          onClick={()=>{choose(undefined);set({when:'日期灵活',days:valid?count:undefined})}}>日期灵活</button>
        <input aria-label="出行日期" maxLength={180} placeholder="例如春节、明年二月" value={when==='日期灵活'?'':when}
          onChange={e=>{choose(undefined);set({when:e.target.value,days})}}/>
        <label><input type="number" min="1" max="60" aria-label="共几天" value={count??''} placeholder="待定"
          onChange={e=>{
            choose(undefined);
            const n=e.target.value?+e.target.value:undefined;
            if(first)fixed(first,n);
            else set({days:n,when:when.replace(/(\s*·\s*)?\d+\s*天$/,(_,dot='')=>n?dot+n+' 天':'')});
          }}/>天</label>
      </div>,
    }}/>;
}
