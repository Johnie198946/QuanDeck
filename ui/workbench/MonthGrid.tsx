import {useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
export const localTime=(date=new Date())=>new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
export function MonthGrid({value,onChange,marks}:{value:string;onChange:(value:string)=>void;marks?:Map<string,number>}){
  const selected=new Date(value||localTime());
  const [month,setMonth]=useState(()=>new Date(selected.getFullYear(),selected.getMonth(),1));
  const days=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  function shift(n:number){setMonth(new Date(month.getFullYear(),month.getMonth()+n,1));}
  return <div className="qnb-month"><header><button type="button" aria-label="上个月" onClick={()=>shift(-1)}><Icon name="chevron-left" size={14}/></button><strong>{month.getFullYear()} 年 {month.getMonth()+1} 月</strong><button type="button" aria-label="下个月" onClick={()=>shift(1)}><Icon name="chevron-right" size={14}/></button></header>
    <div>{Array.from('一二三四五六日',s=><small key={s}>{s}</small>)}{Array.from({length:(month.getDay()+6)%7},(_,i)=><span key={'gap'+i}/>)}
      {Array.from({length:days},(_,i)=>{const day=new Date(month.getFullYear(),month.getMonth(),i+1,selected.getHours(),selected.getMinutes());const count=marks?.get(localTime(day).slice(0,10));return <button type="button" key={i} data-count={count} aria-label={marks?localTime(day).slice(0,10)+(count?'，'+count+' 项安排':''):undefined} aria-pressed={day.toDateString()===selected.toDateString()} onClick={()=>onChange(localTime(day))}>{i+1}</button>;})}</div>
    </div>;
}
