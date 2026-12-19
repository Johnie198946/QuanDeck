import {useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {AgendaEntry} from '../../src/data/agendaSchedule';
import {dateInZone,nextDate} from '../../src/data/timeline';
import {adjustSlot,clockLabel,quarter,scheduleWeek,slotBetween,wallMinute,weekStart} from '../../src/data/weekSchedule';
import {Icon} from '../../src/components/ui/Icon';
import {EditScheduleTodo,NewScheduleTodo} from './ScheduleTodoComposer';
import './week-schedule.css';

type Props={
  entries:AgendaEntry[]; zone:string; now:number; date:string;
  select:(date:string)=>void; detail:(entry:AgendaEntry)=>void;
};
type Slot={date:string;start:number;minutes:number};
function range(start:number,minutes:number){return {left:start/14.4+'%',width:minutes/14.4+'%'}}
function md(date:string){return Number(date.slice(5,7))+' 月 '+Number(date.slice(-2))+' 日'}
const hourWidth=104;

export function WeekSchedule(props:Props){
  const [open,show]=useState(false);
  return <>
    <button type="button" title="日程日历" aria-label="日程日历" aria-haspopup="dialog" className="qr-open-week" onClick={()=>show(true)}>
      <Icon name="calendar" size={15}/><span>日历</span>
    </button>
    {open&&createPortal(<WeekView {...props} close={()=>show(false)}/>,document.body)}
  </>;
}

function WeekView({date,zone,now,entries,detail,select,close}:Props&{close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),scroll=useRef<HTMLDivElement>(null),id=useId();
  const [day,go]=useState(date),[onlyOpen,filter]=useState(false),[source,choose]=useState('');
  const [selecting,highlight]=useState<Slot>(),[editing,edit]=useState<AgendaEntry>();
  const drag=useRef<{anchor:number;pointer:number}|undefined>(undefined);
  const first=weekStart(day),today=dateInZone(now,zone),current=wallMinute(now,zone);
  const all=useMemo(()=>scheduleWeek(entries,first,zone),[first,entries,zone]);
  const sources=[...new Set(all.flatMap(d=>[...d.allDay,...d.blocks.map(b=>b.entry)]).map(e=>e.source))];
  const rows=useMemo(()=>onlyOpen||source?scheduleWeek(entries.filter(e=>(!onlyOpen||!e.done)&&(!source||source===e.source)),first,zone):all,
    [entries,onlyOpen,source,first,zone,all]);
  const conflictKeys=new Set(all.flatMap(d=>d.blocks.filter(b=>b.conflict).map(b=>b.entry.key)));
  const [hint,peek]=useState<AgendaEntry>();
  const focus=useRef<string|undefined>(undefined);
  const [goto,jump]=useState<number>();
  useLayoutEffect(()=>{
    const d=dialog.current!,trigger=document.activeElement;
    d.showModal();
    return ()=>{ d.close(); if(trigger instanceof HTMLElement)trigger.focus({preventScroll:true}) };
  },[]);
  useEffect(()=>{
    const grid=scroll.current!;
    const firstItem=all.find(d=>d.date===day)?.blocks.find(b=>!b.entry.done);
    const x=goto??(today===day&&current>=360&&current<=1200?current-120:(firstItem?.start??540)-60);
    grid.scrollLeft=Math.max(0,Math.floor(x/60)*hourWidth);
    const el=grid.querySelector<HTMLElement>('[data-date="'+day+'"]');
    if(el)grid.scrollTop=Math.max(0,el.offsetTop-100);
  },[day,goto]);
  function selectDay(key:string,minute?:number){
    go(key);choose('');peek(undefined);highlight(undefined);jump(minute);
  }
  function moved(key:string){
    select(key);selectDay(key);filter(false);
  }
  function slotAt(e:React.PointerEvent<HTMLElement>){
    const r=e.currentTarget.getBoundingClientRect();
    return Math.min(1440,Math.max(0,Math.round((e.clientX-r.left)*96/r.width)*quarter));
  }
  function conflict(){
    const options=all.flatMap(d=>d.blocks.filter(b=>b.conflict).map(b=>({...b,date:d.date})));
    const i=options.findIndex(b=>b.entry.key===focus.current);
    const next=options[(i+1)%options.length];
    if(next){focus.current=next.entry.key;selectDay(next.date,Math.max(0,next.start-60));peek(next.entry)}
  }
  return <dialog ref={dialog} className="qtimeboard" aria-labelledby={id}
    onCancel={e=>{if(e.target===e.currentTarget){e.preventDefault();if(hint)peek(undefined);else close()}}}>
    <NewScheduleTodo zone={zone} date={day} onSaved={moved} launcher={open=>{
      function create(slot:Slot){
        highlight(undefined);jump(Math.max(0,slot.start-120));open({date:slot.date,time:clockLabel(slot.start),minutes:slot.minutes});
      }
      return <>
        <header>
          <h2 id={id}>日程日历</h2>
          <div className="qtimeboard-date">
            <button type="button" aria-label="上一周" onClick={()=>selectDay(nextDate(day,-7))}><Icon name="chevron-left" size={16}/></button>
            <strong>{day.slice(0,4)} 年　{md(first)} – {first.slice(0,4)!==rows[6].date.slice(0,4)?rows[6].date.slice(0,4)+' 年 ':''}{md(rows[6].date)}</strong>
            <button type="button" aria-label="下一周" onClick={()=>selectDay(nextDate(day,7))}><Icon name="chevron-right" size={16}/></button>
            <button type="button" onClick={()=>selectDay(today,Math.max(0,current-120))}>今天</button>
          </div>
          <span className="qtimeboard-fill"/>
          <button type="button" className="qtimeboard-add" onClick={()=>open()}><Icon name="plus" size={15}/>新建待办</button>
          <button type="button" data-qd-dismiss aria-label="关闭日历" onClick={close}><Icon name="close" size={18}/></button>
        </header>
        <div className="qtimeboard-options">
          <select aria-label="日程来源" value={source} onChange={e=>{choose(e.target.value);peek(undefined)}}>
            <option value="">全部来源</option>
            {sources.map(s=><option key={s}>{s}</option>)}
          </select>
          <button aria-pressed={onlyOpen} type="button" onClick={()=>{filter(!onlyOpen);peek(undefined)}}>只看待办</button>
          {conflictKeys.size>0&&<button type="button" className="qtimeboard-conflict" onClick={conflict}>{conflictKeys.size} 项时间重叠<Icon name="chevron-right" size={13}/></button>}
          <span className="qtimeboard-fill"/>
          <button type="button" aria-label="往前查看 3 小时" onClick={()=>scroll.current!.scrollBy({left:-3*hourWidth})}><Icon name="chevron-left" size={16}/></button>
          <button type="button" onClick={()=>scroll.current!.scrollTo({left:8*hourWidth})}>工作时段</button>
          <button type="button" aria-label="往后查看 3 小时" onClick={()=>scroll.current!.scrollBy({left:3*hourWidth})}><Icon name="chevron-right" size={16}/></button>
        </div>
        <div className="qtimeboard-grid" ref={scroll} style={{'--week-hours':hourWidth*24+'px'} as React.CSSProperties}>
          <div className="qtimeboard-head"><b>日期</b><div>
            {Array.from({length:24},(_,h)=><time key={h}>{clockLabel(h*60)}</time>)}
            {first<=today&&today<=rows[6].date&&<em style={{left:current/14.4+'%'}}>{clockLabel(current)}</em>}
          </div></div>
          {rows.map((d,i)=>{
            const active=selecting?.date===d.date?selecting:undefined;
            return <div key={d.date} data-date={d.date} className="qtimeboard-row" data-today={d.date===today||undefined}>
              <div className="qtimeboard-day">
                <button type="button" title="查看当天日程" onClick={()=>{select(d.date);close()}}><b>{Number(d.date.slice(-2))}</b>周{'一二三四五六日'[i]}</button>
                {d.allDay.length>0&&<details><summary>全天 / 待安排 · {d.allDay.length}</summary>
                  {d.allDay.map(e=><button key={e.key} type="button" title={e.title} onClick={()=>peek(e)}>{e.title}</button>)}
                </details>}
              </div>
              <div className="qtimeboard-events" style={{minHeight:Math.max(68,d.lanes*50+14)}}>
                <div className="qtimeboard-slots" tabIndex={0} role="button" aria-label={md(d.date)+' 选择时段，方向键移动，按住 Shift 调时长，回车新建'}
                  onPointerDown={e=>{
                    if(e.button!==0||e.pointerType==='touch')return;
                    const anchor=Math.min(1425,slotAt(e));e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current={anchor,pointer:e.pointerId};
                    peek(undefined);highlight({date:d.date,start:anchor,minutes:Math.min(30,1440-anchor)});
                  }}
                  onPointerMove={e=>{
                    if(drag.current?.pointer!==e.pointerId)return;
                    const {anchor}=drag.current;
                    highlight({date:d.date,...slotBetween(anchor,slotAt(e))});
                  }}
                  onPointerUp={e=>{
                    if(drag.current?.pointer!==e.pointerId)return;
                    const {anchor}=drag.current;
                    drag.current=undefined;
                    create({date:d.date,...(anchor===slotAt(e)?{start:anchor,minutes:Math.min(30,1440-anchor)}:slotBetween(anchor,slotAt(e)))});
                  }}
                  onLostPointerCapture={()=>{if(drag.current){drag.current=undefined;highlight(undefined)}}}
                  onClick={e=>{if(e.detail>0&&e.nativeEvent instanceof PointerEvent&&e.nativeEvent.pointerType==='touch'){
                    const r=e.currentTarget.getBoundingClientRect();
                    const start=Math.min(1425,Math.max(0,Math.round((e.clientX-r.left)*96/r.width)*quarter));
                    create({date:d.date,start,minutes:Math.min(30,1440-start)});
                  }}}
                  onKeyDown={e=>{
                    const pos=active??{date:d.date,start:Math.min(1410,Math.round((scroll.current!.scrollLeft/hourWidth*60+60)/quarter)*quarter),minutes:30};
                    if(e.key==='Enter'||e.key===' '){e.preventDefault();create(pos);return}
                    if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
                    e.preventDefault();const next=adjustSlot(pos.start,pos.minutes,e.key==='ArrowRight'?1:-1,e.shiftKey);
                    highlight({date:d.date,...next});
                    const el=scroll.current!,left=next.start*hourWidth/60,right=(next.start+next.minutes)*hourWidth/60;
                    if(left<el.scrollLeft)el.scrollLeft=left;
                    if(right>el.scrollLeft+el.clientWidth-160)el.scrollLeft=right-el.clientWidth+180;
                  }}/>
                {d.blocks.map(b=><button key={b.entry.key} type="button"
                  data-short={b.width>b.end-b.start||undefined}
                  style={{...range(b.left,b.width),top:b.lane*50+7}}
                  aria-label={b.label+' '+b.entry.title} title={b.label+' · '+b.entry.title+' · '+b.entry.source}
                  data-conflict={conflictKeys.has(b.entry.key)||undefined} data-done={b.entry.done||undefined} data-point={b.point||undefined}
                  data-selected={hint?.key===b.entry.key||undefined} onClick={()=>{highlight(undefined);peek(b.entry)}}>
                  <span>{b.entry.title}</span><small>{b.label}</small>
                  {b.width>b.end-b.start&&<i aria-hidden="true" style={{left:'min(calc(100% - 3px), '+(b.start-b.left)/b.width*100+'%)',
                    width:b.point?'3px':Math.max(0,b.end-b.start)/b.width*100+'%'}}/>}
                </button>)}
                {d.date===today&&<i style={{left:current/14.4+'%'}}/>}
                {active&&<output style={range(active.start,active.minutes)}><span>{clockLabel(active.start)} – {clockLabel(active.start+active.minutes)}</span></output>}
              </div>
            </div>;
          })}
        </div>
        <footer>{hint?<>
          <strong>{hint.title}</strong><span>{hint.source}</span><span className="qtimeboard-fill"/>
          <button type="button" onClick={()=>{close();detail(hint)}}>查看详情</button>
          <button type="button" className="qtimeboard-add" onClick={()=>{edit(hint);peek(undefined)}}><Icon name="pencil" size={14}/>编辑日程</button>
          <button type="button" aria-label="取消选择" onClick={()=>peek(undefined)}><Icon name="close" size={15}/></button>
        </>:<><span>拖选空白时段添加待办，点击日程可修改时间。</span><span className="qtimeboard-fill"/><span>← → 移动 15 分钟　Shift + ← → 调整时长</span></>}</footer>
      </>;
    }}/>
    {editing&&<EditScheduleTodo entry={editing} close={()=>edit(undefined)} onMove={moved}/>}
  </dialog>
}
