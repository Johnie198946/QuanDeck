import { useSurfaceChange } from '../../src/components/ui/surfaceMotion';
import {useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {AgendaEntry} from '../../src/data/agendaSchedule';
import {dateInZone,nextDate} from '../../src/data/timeline';
import {adjustSlot,calendarActivity,calendarConflicts,calendarPreview,calendarProject,calendarTracks,clockLabel,freeCalendarSlot,quarter,scheduleWeek,slotBetween,
  wallMinute,weekStart,type CalendarTrack,type CalendarBlock,type ScheduleFilter} from '../../src/data/weekSchedule';
import {Icon} from '../../src/components/ui/Icon';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {useVisibleClock} from '../../src/components/ui/useVisibleClock';
import {WorkLinkPicker,projectOptions} from './WorkLinkPicker';
import {CreateScheduleDialog,EditScheduleTodo,useScheduleCommands} from './ScheduleTodoComposer';
import './week-schedule.css';

type Props={
  entries:AgendaEntry[];zone:string;date:string;
  select:(date:string)=>void;detail:(entry:AgendaEntry)=>void;
};
type Selection={
  id:string;row:string;date:string;projectId?:string;entry?:AgendaEntry;
  title:string;start:number;minutes:number;original?:number;originalMinutes?:number;
};
type Drag={anchor:number;pointer:number;offset?:number;resize?:boolean;moved?:boolean;startX:number};
const md=(s:string)=>Number(s.slice(5,7))+' 月 '+Number(s.slice(-2))+' 日';
const weekName=(s:string)=>'周'+'日一二三四五六'[new Date(s+'T12:00Z').getUTCDay()];
const range=(start:number,minutes:number)=>({left:'calc('+start/14.4+'% + 2px)',width:'calc('+minutes/14.4+'% - 4px)'});
const stamp=(s:Selection)=>clockLabel(s.start)+(s.minutes?' – '+clockLabel(s.start+s.minutes):'');
const fits=(s:Selection,b:CalendarBlock)=>!s.entry?.done&&s.minutes>0&&!b.entry.done&&b.entry.key!==s.id&&!b.point&&b.start<s.start+s.minutes&&b.end>s.start;

export function WeekSchedule(props:Props){
  const [open,show]=useState(false);
  return <>
    <button type="button" title="日程日历" aria-label="日程日历" aria-haspopup="dialog" className="qr-open-week" onClick={()=>show(true)}>
      <Icon name="calendar" size={15}/><span>日历</span>
    </button>
    {open&&createPortal(<ScheduleBoard {...props} close={()=>show(false)}/>,document.body)}
  </>;
}

function ScheduleBoard({date,zone,entries,detail,select,close}:Props&{close:()=>void}){
  const now=useVisibleClock(60000);
  const dialog=useRef<HTMLDialogElement>(null),scroll=useRef<HTMLDivElement>(null),id=useId();
  const activeField=useRef<HTMLInputElement>(null),drag=useRef<Drag>(undefined);
  const [day,go]=useState(date),[weekly,week]=useState(false),[filter,choose]=useState<ScheduleFilter>('all');
  const title = useSurfaceChange<HTMLHeadingElement>(day + (weekly ? '/week' : '/day'), 'week');
  const [picked,pick]=useState<Selection>(),[editing,edit]=useState<AgendaEntry>();
  const [linking,link]=useState(false);
  const [error,issue]=useState(''),[busy,wait]=useState(false);
  const [hour,measure]=useState(96),[focus,jump]=useState<number>();
  const lock=useRef(false),lastConflict=useRef('');
  const {projectSnapshots,toast}=useWorkdeck(),commands=useScheduleCommands(zone);
  const first=weekStart(day),today=dateInZone(now,zone),current=wallMinute(now,zone);
  const projects=useMemo(()=>projectSnapshots.filter(s=>!s.project.deletedAt).map(s=>s.project),[projectSnapshots]);
  const days=useMemo(()=>scheduleWeek(entries,first,zone),[first,entries,zone]);
  const dateRow=days.find(d=>d.date===day)!;
  const rows=useMemo(()=>calendarTracks(days,projects,weekly?undefined:day,filter),[days,projects,day,weekly,filter]);
  const total=rows.reduce((n,d)=>n+d.allDay.length+d.blocks.length,0);
  const changed=!!picked&&(!picked.entry||picked.title!==picked.entry.title||picked.start!==picked.original||picked.minutes!==picked.originalMinutes);
  const dirty=changed&&(!!picked?.entry||!!picked?.title.trim());
  function preventLoss(){
    if(!dirty)return false;
    issue('有尚未保存的安排。请先点「完成」，或点下方 × 取消本次修改。');return true;
  }
  const overlaps=picked&&days.find(d=>d.date===picked.date)?.blocks.find(b=>fits(picked,b));
  const selectedRow=rows.find(row=>row.key===picked?.row);
  const preview=selectedRow&&picked&&changed?calendarPreview(selectedRow,picked,days.find(d=>d.date===picked.date)!):undefined;
  const {items:conflict,count:conflictCount,isConflict}=calendarConflicts(rows,preview);
  const visibleTotal=total+(preview?.draft?1:0);
  function clear(){pick(undefined);issue('');drag.current=undefined}
  function navigate(date:string){if(preventLoss())return;clear();go(date);jump(undefined)}
  function discard(){if(preventLoss())return;if(picked||error)clear();else close()}
  useLayoutEffect(()=>{
    const d=dialog.current!,trigger=document.activeElement;
    d.showModal();
    const grid=scroll.current!;
    const shade=()=>{grid.dataset.more=String(grid.scrollHeight>grid.clientHeight+grid.scrollTop+2)};
    const resize=()=>{measure(Math.max(76,(grid.clientWidth-(grid.querySelector('.qs-lane')?.getBoundingClientRect().width||192))/12));shade()};
    grid.addEventListener('scroll',shade,{passive:true});
    const observer=new ResizeObserver(resize);
    observer.observe(grid);resize();
    return ()=>{observer.disconnect();grid.removeEventListener('scroll',shade);d.close();if(trigger instanceof HTMLElement)trigger.focus({preventScroll:true})};
  },[]);
  useLayoutEffect(()=>{
    const grid=scroll.current!;
    grid.scrollLeft=(focus!==undefined?Math.floor(Math.max(0,focus-60)/60):8)*hour;
    if(focus===undefined)grid.scrollTop=0;
  },[day,weekly,hour,focus]);
  function reveal(row:string,minute:number,end=minute+35){
    const el=scroll.current!,lane=el.querySelector('.qs-lane')?.clientWidth||192;
    const left=minute*hour/60,right=end*hour/60;
    if(left<el.scrollLeft)el.scrollLeft=left-10;
    else if(right>el.scrollLeft+el.clientWidth-lane)el.scrollLeft=right-el.clientWidth+lane+14;
    const track=Array.from(el.querySelectorAll<HTMLElement>('[data-track]')).find(t=>t.dataset.track===row);
    if(track&&track.offsetTop<el.scrollTop+32)el.scrollTop=track.offsetTop-32;
    else if(track&&track.offsetTop+track.offsetHeight>el.scrollTop+el.clientHeight)el.scrollTop=track.offsetTop+track.offsetHeight-el.clientHeight;
  }
  function nextConflict(){
    const i=conflict.findIndex(({b})=>b.entry.key===lastConflict.current);
    const target=conflict[(i+1)%conflict.length];
    if(!target)return;
    lastConflict.current=target.b.entry.key;
    if(activate(target.r,target.b))reveal(target.r.key,target.b.start,target.b.end);
  }
  function activate(row:CalendarTrack,b:CalendarTrack['blocks'][number]){
    if(picked?.id!==b.entry.key&&preventLoss())return false;
    if(b.entry.at!==b.from||b.label.includes('跨日')||b.end<b.start){edit(b.entry);return false}
    issue('');
    pick({row:row.key,date:row.date,id:b.entry.key,title:b.entry.title,entry:b.entry,projectId:calendarProject(b.entry),
      start:b.start,minutes:b.end-b.start,original:b.start,originalMinutes:b.end-b.start});
    return true;
  }
  function create(row:CalendarTrack,start:number,minutes=30){
    if(picked?.entry&&preventLoss())return;
    issue('');
    pick({row:row.key,projectId:weekly&&!picked?.entry?picked?.projectId:row.project,date:row.date,id:picked&&!picked.entry?picked.id:crypto.randomUUID(),title:picked&&!picked.entry?picked.title:'',start,minutes:Math.min(minutes,1440-start)});
  }
  function add(){
    if(preventLoss())return;
    const row=weekly?rows.find(d=>d.date===day)!:rows[0];
    const from=day===today?Math.max(480,current):540;
    const slot=freeCalendarSlot(dateRow,from);
    if(slot==null)issue('今天剩余时间不足一小时。请在时间轴上选择时段。');
    else{create(row,slot,60);reveal(row.key,slot,slot+60);requestAnimationFrame(()=>activeField.current?.focus())}
  }
  function adjust(delta:1|-1,resize:boolean){
    if(!picked||resize&&picked.entry?.end!==undefined)return;
    const next=adjustSlot(picked.start,picked.minutes,delta,resize);
    pick({...picked,...next});reveal(picked.row,next.start,next.start+next.minutes);
  }
  function pointerMinute(e:React.PointerEvent){
    const box=(e.currentTarget.closest('.qs-slots') as HTMLElement).getBoundingClientRect();
    return Math.max(0,Math.min(1440,Math.round((e.clientX-box.left)/box.width*96)*quarter));
  }
  function dragMove(e:React.PointerEvent){
    const move=drag.current;
    if(!picked||!move||e.pointerId!==move.pointer)return;
    if(!move.moved&&Math.abs(e.clientX-move.startX)<3)return;
    move.moved=true;
    const at=pointerMinute(e);
    const slot=move.resize?{minutes:Math.max(15,Math.min(1440-picked.start,at-picked.start))}:
      move.offset!=null?{start:Math.min(1440-(picked.minutes||1),Math.max(0,at-move.offset))}:slotBetween(move.anchor,at);
    pick({...picked,...slot});
  }
  async function save(){
    if(lock.current||!picked)return;
    if(!changed){clear();return}
    const {title,start,date,minutes,projectId,entry}=picked;
    if(!title.trim()){activeField.current?.focus();issue('请输入日程名称');return}
    if(!entry&&projectId){link(true);return}
    wait(true);lock.current=true;issue('');
    try{
      if(entry)await commands.revise(entry,title.trim(),date,clockLabel(start),undefined,minutes);
      else {await commands.create(picked.id,title.trim(),date,clockLabel(start),undefined,minutes);toast('已加入日程')}
      select(date);go(date);pick(undefined);choose('all');
      if(day!==date)jump(start);else reveal(picked.row,start,start+minutes);
    }catch(e){issue(e instanceof Error?e.message:'未能保存，请再试一次。')}
    finally{wait(false);lock.current=false}
  }
  const nowVisible=weekly?first<=today&&today<=rows[6].date:today===day;
  // 72px header, 48px filters, 32px time ruler and 60px action bar.
  const height=212+rows.reduce((sum,r)=>sum+Math.max(56,r.lanes*24+8),0);
  return <dialog className="qtimeboard" style={{'--rows-height':height+'px'} as React.CSSProperties} ref={dialog} aria-labelledby={id}
    onCancel={e=>{if(e.target===e.currentTarget){e.preventDefault();if(!busy)discard()}}}
    onKeyDown={e=>{
      if(busy||editing||linking||!picked||e.target instanceof Element&&e.target.closest('.qd-link-picker')||e.target instanceof HTMLInputElement&&!e.altKey)return;
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
        e.preventDefault();adjust(e.key==='ArrowRight'?1:-1,e.shiftKey);
      }
    }}>
    <header inert={busy}>
      <div className="qs-title"><h2 ref={title} id={id}>{weekly?md(first)+' – '+md(rows[6].date):md(day)+' · '+weekName(day)}</h2>
        <p>{visibleTotal} 项日程 · {weekly?'一周概览':projects.length+' 个项目'}</p></div>
      <div className="qs-switch" role="group" aria-label="日历视图" data-segment-control="">
        {['日','周'].map((s,i)=><button type="button" key={s} aria-label={s+'视图'} aria-pressed={weekly===!!i}
          onClick={()=>{if(weekly===!!i||preventLoss())return;clear();jump(undefined);week(!!i)}}>{s}</button>)}
      </div>
      <div className="qs-date">
        <button aria-label={weekly?'上一周':'前一天'} onClick={()=>navigate(nextDate(day,weekly?-7:-1))}><Icon name="chevron-left" size={15}/></button>
        <button className="qs-raised" disabled={day===today} onClick={()=>navigate(today)}>今天</button>
        <button aria-label={weekly?'下一周':'后一天'} onClick={()=>navigate(nextDate(day,weekly?7:1))}><Icon name="chevron-right" size={15}/></button>
      </div>
      <button className="qs-new" onClick={add}><Icon name="plus" size={16}/>新建待办</button>
      <button aria-label="关闭日历" data-qd-dismiss onClick={()=>{if(!preventLoss())close()}}><Icon name="close" size={17}/></button>
    </header>
    <div className="qs-options" inert={busy}>
      <span>状态</span>
      <div className="qs-switch" role="group" aria-label="日程状态" data-segment-control="">
        {(['all','open','done'] as const).map((s,i)=><button type="button" key={s} aria-pressed={filter===s}
          onClick={()=>{if(filter===s||preventLoss())return;clear();choose(s)}}>{['全部','待办','已完成'][i]}</button>)}
      </div>
      <div className="qs-legend"><span>个人</span><span>项目</span></div>
      <span className="qs-count" role="status" data-alert={conflictCount>0}>{conflictCount?conflictCount+' 项时间重叠':visibleTotal?'暂无冲突':'暂无日程'}</span>
    </div>
    <div ref={scroll} className="qs-grid" inert={busy} style={{'--day-span':hour*24+'px'} as React.CSSProperties}>
      <div className="qs-axis"><span className="qs-lane"/>
        <div>{Array.from({length:24},(_,i)=><time key={i} style={{visibility:nowVisible&&Math.abs((current/60-i)*hour-21)<47?'hidden':undefined}}>{clockLabel(i*60)}</time>)}
          {nowVisible&&<b style={{left:'clamp(26px,'+current/14.4+'%,100% - 26px)'}}> {clockLabel(current)}</b>}
        </div>
      </div>
      {rows.map(row=>{
        const here=picked?.row===row.key?picked:undefined;
        const {date}=row,live=date===today;
        const title=weekly?md(date)+' · '+weekName(date):row.name;
        const layout=here?preview:undefined;
        const overlap=row.blocks.some(b=>isConflict(row,b))||!!(here&&overlaps);
        const rowHeight=Math.max(56,(layout?.lanes??row.lanes)*24+8);
        const styleFor=(b:{stack:number;lane:number;left:number;width:number})=>{
          const height=Math.max(21,(rowHeight-6)/b.stack-2);
          return {...range(b.left,b.width),top:4+b.lane*(height+2),height};
        };
        const {count,busyUntil,next}=calendarActivity(row,live?current:undefined,layout);
        const hint=overlap?'时间重叠':busyUntil!=null?'忙到 '+clockLabel(busyUntil):next!=null?'下一项 '+clockLabel(next):
          count?'没有后续安排':'空闲';
        return <div className="qs-row" key={row.key} data-track={row.key} style={{minHeight:rowHeight}}>
          <div className="qs-lane">
            <div><strong title={title}>{title}</strong><span>{count} 项</span></div>
            <div><small data-alert={overlap}>{hint}</small>
              {!!row.allDay.length&&<details><summary>全天 {row.allDay.length}</summary>
                {row.allDay.map(e=><button key={e.key} type="button" title={e.title} onClick={()=>edit(e)}>{e.title}</button>)}
              </details>}
            </div>
          </div>
          <div className="qs-slots" style={{'--now':live?current/14.4+'%':'0%'} as React.CSSProperties}
            onPointerMove={dragMove} onPointerCancel={clear}
            onPointerUp={e=>{
              if(drag.current?.pointer!==e.pointerId)return;
              dragMove(e);drag.current=undefined;
              if(!picked?.entry)requestAnimationFrame(()=>activeField.current?.focus({preventScroll:true}));
            }}
            onLostPointerCapture={e=>{if(drag.current?.pointer===e.pointerId)drag.current=undefined}}>
            <div className="qs-space" tabIndex={0} role="button" aria-label={title+' 选择时段，方向键移动，按住 Shift 调整时长，回车新建'}
              onPointerDown={e=>{
                if(e.button!==0||e.pointerType==='touch')return;
                if(picked?.entry&&preventLoss())return;
                const anchor=Math.min(1425,pointerMinute(e));e.currentTarget.setPointerCapture(e.pointerId);
                drag.current={anchor,pointer:e.pointerId,startX:e.clientX};create(row,anchor);
              }}
              onClick={e=>{
                if(e.detail&&e.nativeEvent instanceof PointerEvent&&e.nativeEvent.pointerType==='touch'){
                  const r=e.currentTarget.getBoundingClientRect();
                  create(row,Math.max(0,Math.min(1425,Math.round((e.clientX-r.left)/r.width*96)*quarter)));
                }
              }}
              onKeyDown={e=>{
                const start=Math.min(1410,Math.round((scroll.current!.scrollLeft/hour*60+60)/quarter)*quarter);
                if(e.key==='Enter'||e.key===' '){
                  e.preventDefault();if(!here)create(row,start);requestAnimationFrame(()=>activeField.current?.focus());return;
                }
                if(!here&&['ArrowLeft','ArrowRight'].includes(e.key)){
                  e.preventDefault();e.stopPropagation();create(row,start);
                }
              }}/>
            {row.blocks.map(b=>{
              const selected=here?.id===b.entry.key;
              const pos=layout?.byId.get(b.entry.key)??b;
              const label=selected?stamp(here):b.label;
              const name=selected?here.title:b.entry.title;
              return <button key={b.entry.key} type="button" aria-label={label+' '+name}
                title={name+' · '+label+' · '+b.entry.source}
                className="qs-bar" data-project={!!calendarProject(b.entry)} data-stack={pos.stack>1}
                data-done={b.entry.done} data-point={b.point} data-selected={selected} data-conflict={isConflict(row,b)}
                style={styleFor(pos)}
                onPointerDown={e=>{
                  if(e.button!==0||e.pointerType==='touch')return;
                  if(!selected&&!activate(row,b))return;
                  const anchor=pointerMinute(e);
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current={anchor,pointer:e.pointerId,startX:e.clientX,offset:anchor-(selected?here.start:b.start),
                    resize:b.entry.end===undefined&&e.target instanceof HTMLElement&&e.target.matches('i')};
                }}
                onClick={()=>{if(!selected&&picked?.id!==b.entry.key&&!editing)activate(row,b)}}>
                <span>{name}</span>
                {pos.stack===1&&pos.width>=80&&<small>{label} · {b.entry.source}</small>}
                {b.entry.end===undefined&&!b.point&&<i aria-hidden="true"/>}
              </button>;
            })}
            {live&&<i className="qs-now"/>}
            {here&&!here.entry&&layout&&<output data-project={!!here.projectId} data-conflict={!!overlaps} style={styleFor(layout.byId.get(here.id)!)}><span>{here.title||'新建待办'}</span>{layout.byId.get(here.id)!.stack===1&&<small>{stamp(here)}</small>}</output>}
          </div>
        </div>;
      })}
    </div>
    {error&&<p className="qs-error" role="alert">{error}</p>}
    <footer>
      {picked&&selectedRow?<>
        <input key={picked.id} ref={activeField} className="qs-raised" aria-label="日程名称" disabled={busy} maxLength={280}
          value={picked.title} onChange={e=>{issue('');pick({...picked,title:e.target.value})}} placeholder="新建待办"
          onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void save()}}}/>
        {!picked.entry&&!!projects.length&&<WorkLinkPicker label="待办所属项目" icon="folder" disabled={busy}
          placeholder="项目已变化" value={picked.projectId||''} search="搜索项目"
          items={[{id:'',title:'个人日程',icon:'pencil'},...projectOptions(projectSnapshots.filter(s=>!s.project.deletedAt))]}
          onChange={id=>{
            const projectId=id||undefined,row=weekly?picked.row:projectId?'project:'+projectId:'personal';
            pick({...picked,projectId,row});
            reveal(row,picked.start,picked.start+picked.minutes);
          }}/>}
        <div className="qs-description"><span>{weekly?md(picked.date):selectedRow.name} · {stamp(picked)}</span>
          <small data-alert={!!overlaps}>{overlaps?'与「'+overlaps.entry.title+'」重叠':'← → 移动 15 分钟'+(picked.entry?.end===undefined?'　Shift 调整时长':'')+' · 输入时加按 Alt'}</small></div>
        {picked.entry&&!changed&&<>
          <button disabled={busy} onClick={()=>{close();detail(picked.entry!)}}>查看详情</button>
          <button disabled={busy} onClick={()=>{edit(picked.entry);clear()}}>编辑日程</button>
        </>}
        <button disabled={busy} aria-label="取消选择" title={picked.entry?"取消选择":"丢弃这条新待办"} onClick={clear}><Icon name={picked.entry?"close":"trash"} size={16}/></button>
        <button className="qs-raised" disabled={busy} onClick={()=>void save()}>{busy?'保存中':!picked.entry&&picked.projectId?'选择关联':'完成'}</button>
      </>:<>
        <span>拖选空白时段添加待办，拖动日程调整时间</span>
        {conflict.length>0&&<><strong>{conflict.length} 项时间重叠</strong><button className="qs-raised" onClick={nextConflict}>检查冲突</button></>}
      </>}
    </footer>
    {linking&&picked&&<CreateScheduleDialog zone={zone} initialProject={picked.projectId} seed={picked.title}
      draft={{id:picked.id,date:picked.date,time:clockLabel(picked.start),minutes:picked.minutes}}
      close={()=>link(false)} onSaved={date=>{clear();select(date);go(date);choose('all');toast('已加入日程')}}/>}
    {editing&&<EditScheduleTodo entry={editing} close={()=>edit(undefined)} onMove={date=>{navigate(date);select(date)}}/>}
  </dialog>
}
