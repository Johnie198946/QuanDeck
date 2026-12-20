import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {prepareTravelIdeas} from '../../../src/data/studioStore';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {checkedBrief,period,suggestBrief,tripDateChange,type TripBrief} from '../../../src/data/tripBrief';
import {dateInZone,nextDate} from '../../../src/data/timeline';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {ReviewCalendarGrid} from '../ReviewDatePicker';
import {Projects,type Membership} from '../worknote/Projects';
import {message} from './context';
import './planning.css';

export type TripSetupDraft={
  fields:TripBrief;idea:string;link?:Membership;touched:Field[];include:boolean;
};
type Props={
  resume?:TripSetupDraft;back?:(value:TripSetupDraft)=>void;
  sourceTitle?:string;inheritedRefs?:Membership['refs'];
  initial:TripBrief;saveOnly?:boolean;context?:string;editing?:boolean;seed:string;membership?:Membership;noteId?:string;
  close:()=>void;save:(value:TripBrief,scope:Membership,idea:string,includeSource:boolean)=>Promise<unknown>
};
const details=[
  ['destination','目的地','map-pin','还没想好'],
  ['when','出行日期','calendar','日期灵活'],
  ['companions','同行人','user','稍后决定'],
] as const;
type Field=typeof details[number][0];
const firstMissing=(draft:TripBrief)=>details.find(([field])=>!draft[field])?.[0];

export function TripSetup({initial,editing,close,save,saveOnly,context,seed,membership,noteId,back,resume,sourceTitle,inheritedRefs}:Props){
  useEffect(()=>{if(!editing&&!saveOnly)prepareTravelIdeas()},[editing,saveOnly]);
  const {api,projectSnapshots,refreshProjects}=useWorkdeck();
  const [draft,set]=useState(resume?.fields||initial),[idea,describe]=useState(resume?.idea??seed);
  const [include,reference]=useState(resume?.include??false);
  const [selected,select]=useState<Field>(),[calendar,open]=useState<'from'|'until'>();
  const [link,scope]=useState<Membership|undefined>(resume?resume.link:membership);
  const refs=link?.refs??inheritedRefs??[];
  const [choosing,choose]=useState(false);
  const [issue,warn]=useState(''),[busy,pending]=useState(false);
  const [key]=useState(()=>crypto.randomUUID());
  const month=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(calendar)month.current?.scrollIntoView({block:'nearest'});
  },[calendar]);
  const touched=useRef(new Set<Field>(resume?.touched));
  const today=dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
  const {destination,companions,when,start,days}=draft;
  const adjusted=tripDateChange(idea,draft);
  const owner=projectSnapshots.find(p=>p.project.id===link?.owner?.project);
  const group=owner?.projectPlanning?.subprojects?.find(s=>s.id===link?.owner?.sub);
  const projectName=group?.name||owner?.project.name;
  const name=(destination&&destination!=='一起找目的地'?destination.slice(0,45):'我的')+'旅行计划';
  const auto=!editing&&!link;
  const typed=!start&&when.trim()?suggestBrief(when):undefined;
  const first=start||typed?.start;
  const last=first&&nextDate(first,Math.max(0,(days||1)-1));
  function change(patch:Partial<TripBrief>){
    if(selected)touched.current.add(selected);
    set(d=>({...d,...patch}));warn('');
  }
  function intent(text:string){
    describe(text);warn('');
    const info=suggestBrief(text);
    set(old=>({...info,...touched.current.has('destination')&&{destination:old.destination},
      ...touched.current.has('companions')&&{companions:old.companions},
      ...touched.current.has('when')&&{when:old.when,start:old.start,days:old.days}}));
  }
  async function submit(){
    if(busy)return;
    const missing=firstMissing(draft);
    if(missing){
      select(missing);open(undefined);
      warn('请补充'+details.find(([f])=>f===missing)![1]+'，也可以稍后决定。');return;
    }
    pending(true);
    try{
      if(typed?.start&&typed.days&&days&&typed.days!==days)throw Error('日期范围为 '+typed.days+' 天，请核对天数或调整日期。');
      const confirmed=checkedBrief(typed?.start?{...draft,start:typed.start,days:typed.days||days,when:period(typed.start,typed.days||days||1)}:draft);
      if(link?.owner&&(!owner||(link.owner.sub&&!group)))throw Error('项目已有变化，请重新选择。');
      // A saved edition also owns block IDs, a revision and pending edits.
      // Only carry project membership into the new trip.
      let work:Membership={owner:link?.owner,refs};
      if(auto){
        const r=await api.createProject({name,outcomeNoteTemplate:'travel',requestId:key});
        if(!r.ok||!r.projectId)throw Error(r.message||'项目未创建。');
        work={owner:{project:r.projectId},refs};
        scope(work);await refreshProjects();
      }
      await save(confirmed,work,idea.trim(),!!sourceTitle&&include);close();
    }catch(e){warn(message(e));pending(false)}
  }
  const option=(s:string,chosen:boolean,run:()=>void)=><button key={s} type="button" aria-pressed={chosen} onClick={run}>{s}</button>;
  const pick=(date:string)=>{
    if(calendar==='until'&&first){
      const count=(Date.parse(date)-Date.parse(first))/86400000+1;
      change({start:first,days:count,when:period(first,count)});open(undefined);
    }else{
      change({start:date,when:period(date,days||1)});
      open(days?undefined:'until');
    }
  };
  return <>
    <ModalDialog aria-label="旅行条件" className="qds-modal qds-trip-setup" busy={busy}
      onDismiss={close} initialFocus={!editing&&!idea?'textarea':'.qds-trip-row'}>
      <header><div className="qds-trip-mark"><Icon name="map" size={22}/></div>
        <h2>{editing?'调整旅行条件':'一起规划旅行'}</h2>
        {back&&<button type="button" className="qds-trip-back" aria-label="返回整理成" disabled={busy}
          onClick={()=>back({fields:draft,idea,link,touched:Array.from(touched.current),include})}>
          <Icon name="chevron-left" size={15}/>整理成</button>}
        <DialogCloseButton label={back?'关闭':'返回'} disabled={busy} onClick={close}/></header>
      <form className="qds-dialog-scroll" onSubmit={e=>{e.preventDefault();void submit()}} id="qds-trip-setup">
        {context&&<p className="qds-meta">{context}</p>}
        {!editing&&<textarea value={idea} rows={3} aria-label="旅行想法" placeholder="想去哪里，最期待做什么？" maxLength={6000} onChange={e=>intent(e.target.value)}/>}
        {sourceTitle&&<label className="qds-trip-source">
          <input type="checkbox" checked={include} onChange={e=>reference(e.target.checked)}/>
          <span>参考原稿</span><b title={sourceTitle}>{sourceTitle}</b>
        </label>}
        {details.map(([field,label,icon,hint])=>{
          const active=field===selected;
          return <section key={field} data-open={active}>
            <button type="button" className="qds-trip-row" aria-expanded={active} onClick={()=>{select(active?undefined:field);open(undefined);warn('')}}>
              <Icon name={icon} size={16}/><span>{label}</span>
              <b data-blank={!draft[field]}>{draft[field]||hint}{field==='when'&&days&&(first||when==='日期灵活')?' · '+days+' 天':''}</b>
              <Icon name="chevron-down" size={14}/>
            </button>
            {active&&<div className="qds-trip-fields">
              {field==='destination'&&<>
                <input autoFocus aria-label={label} value={destination} placeholder="城市、地区，也可以是沿途的一条铁路线" maxLength={180} onChange={e=>change({destination:e.target.value})}/>
                <div className="qds-pills">{option('还没想好',destination==='一起找目的地',()=>change({destination:'一起找目的地'}))}</div>
              </>}
              {field==='companions'&&<>
                <input autoFocus aria-label={label} value={companions} placeholder="人数、同行人，或需要照顾的偏好" maxLength={180} onChange={e=>change({companions:e.target.value})}/>
                <div className="qds-pills">{['一个人','两个人','和家人','和朋友','稍后决定'].map(c=>option(c,companions===c,()=>change({companions:c})))}</div>
              </>}
              {field==='when'&&<>
                <div className="qds-brief-time">
                  <input aria-label="出行日期" maxLength={180} placeholder="例如春节、明年二月" value={when}
                    onChange={e=>{change({when:e.target.value,start:undefined});open(undefined)}}/>
                  <label><input type="number" min="1" max="60" aria-label="共几天" value={days??''} placeholder="待定"
                    onChange={e=>{const n=e.target.value?+e.target.value:undefined;change({days:n,...first&&n&&n<=60?{start:first,when:period(first,n)}:
                      !first&&/\d+\s*天$/.test(when)?{when:when.replace(/(\s*·\s*)?\d+\s*天$/,(_,dot='')=>n?dot+n+' 天':'')}:{}})}}/> 天</label>
                </div>
                <div className="qds-pills">
                  {option('选出发日',calendar==='from',()=>open(calendar==='from'?undefined:'from'))}
                  {first&&option('选返程日',calendar==='until',()=>open(calendar==='until'?undefined:'until'))}
                  {option('日期灵活',when==='日期灵活',()=>{change({when:'日期灵活',start:undefined});open(undefined)})}
                </div>
                {calendar&&<div ref={month} className="qds-trip-month"><ReviewCalendarGrid key={calendar} value={(calendar==='from'?first:last)||today}
                  min={calendar==='until'?first:undefined} max={calendar==='until'&&first?nextDate(first,59):undefined}
                  today={today} range={first&&last?{start:first,end:last}:undefined}
                  marked={new Set([first,last].filter(Boolean) as string[])} onPick={pick}/></div>}
              </>}
            </div>}
          </section>;
        })}
        <section><button type="button" className="qds-trip-row" onClick={()=>choose(true)}>
          <Icon name="folder" size={16}/><span>所属项目</span><b title={projectName}>{projectName||(auto?'新建 · '+name:link?.owner?'重新选择项目':'选择项目')}{!!refs.length&&' · '+refs.length+' 份参考'}</b>
          <Icon name="chevron-right" size={14}/>
        </button></section>
        {issue&&<p role="alert" className="qds-risk">{issue}</p>}
      </form>
      <footer><small aria-live="polite">{adjusted?'将按新条件规划 · '+adjusted.before+' → '+adjusted.after:editing?'后续建议会沿用新条件':'先收藏喜欢的地点，再决定怎么走'}</small>
        <button form="qds-trip-setup" type="submit" className="qr-primary-action" disabled={busy}>{editing?'保存条件':saveOnly?'创建旅行笔记':'开始梳理'}<Icon name="arrow-right" size={14}/></button></footer>
    </ModalDialog>
    {choosing&&<div className="qd-writing"><Projects skip={noteId} current={link||{refs}} close={()=>choose(false)} save={scope}/></div>}
  </>;
}
