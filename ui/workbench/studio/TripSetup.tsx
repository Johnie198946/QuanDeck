import {useRef,useState} from 'react';
import {workScopePath,requireWorkScope} from '../../../src/data/projections/workWriting';
import {isLocalOnly} from '../../../src/data/chat/privacy';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {openBrief,suggestBrief,tripDateChange,type TripBrief} from '../../../src/data/tripBrief';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {TripDatePicker} from './TripDatePicker';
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

export function TripSetup({initial,editing,close,save,saveOnly,context,seed,membership,noteId,back,resume,sourceTitle,inheritedRefs}:Props){
  const {projectSnapshots,api}=useWorkdeck();
  const [draft,set]=useState(resume?.fields||initial),[idea,describe]=useState(resume?.idea??seed);
  const [include,reference]=useState(resume?.include??false);
  const [selected,select]=useState<Field>(),[calendar,open]=useState<HTMLButtonElement>();
  const [link,scope]=useState<Membership|undefined>(resume?resume.link:membership);
  const refs=link?.refs??inheritedRefs??[];
  const [choosing,choose]=useState(false);
  const [issue,warn]=useState(''),[busy,pending]=useState(false);
  const touched=useRef(new Set<Field>(resume?.touched));
  const {destination,companions,when,start,days}=draft;
  const ready=!!(idea.trim()||destination.trim()||when.trim()||companions.trim()||days||start);
  const adjusted=tripDateChange(idea,draft);
  const projectName=workScopePath(projectSnapshots,link?.owner);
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
    if(busy||!ready)return;
    pending(true);
    try{
      const confirmed=openBrief(draft);
      if(link?.owner)requireWorkScope(await api.listProjects(),link.owner);
      // A saved edition also owns block IDs, a revision and pending edits.
      // Only carry project membership into the new trip.
      if(!editing&&!saveOnly&&isLocalOnly(idea))throw Error('请在一起梳理中发送本机查询。');
      const work:Membership={owner:link?.owner,refs};
      await save(confirmed,work,idea.trim(),!!sourceTitle&&include);close();
    }catch(e){warn(message(e));pending(false)}
  }
  const option=(s:string,chosen:boolean,run:()=>void)=><button key={s} type="button" aria-pressed={chosen} onClick={run}>{s}</button>;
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
          const active=field==='when'?!!calendar:field===selected;
          return <section key={field} data-open={active}>
            <button type="button" className="qds-trip-row" aria-expanded={active} aria-haspopup={field==='when'?'dialog':undefined}
              onClick={e=>{if(field==='when')open(e.currentTarget);else select(active?undefined:field);warn('')}}>
              <Icon name={icon} size={16}/><span>{label}</span>
              <b data-blank={!draft[field]&&!(field==='when'&&days)}>{draft[field]||hint}{field==='when'&&days&&!/\d+\s*天$/.test(when)?' · '+days+' 天':''}</b>
              <Icon name={field==='when'?'chevron-right':'chevron-down'} size={14}/>
            </button>
            {active&&field!=='when'&&<div className="qds-trip-fields">
              {field==='destination'&&<>
                <input autoFocus aria-label={label} value={destination} placeholder="城市、地区，也可以是沿途的一条铁路线" maxLength={180} onChange={e=>change({destination:e.target.value})}/>
                <div className="qds-pills">{option('还没想好',destination==='一起找目的地',()=>change({destination:'一起找目的地'}))}</div>
              </>}
              {field==='companions'&&<>
                <input autoFocus aria-label={label} value={companions} placeholder="人数、同行人，或需要照顾的偏好" maxLength={180} onChange={e=>change({companions:e.target.value})}/>
                <div className="qds-pills">{['一个人','两个人','和家人','和朋友','稍后决定'].map(c=>option(c,companions===c,()=>change({companions:c})))}</div>
              </>}
            </div>}
          </section>;
        })}
        <section><button type="button" className="qds-trip-row" onClick={()=>choose(true)}>
          <Icon name="folder" size={16}/><span>所属项目</span><b title={projectName}>{projectName||(link?.owner?'重新选择项目':'个人笔记 · 选择项目')}{!!refs.length&&' · '+refs.length+' 份参考'}</b>
          <Icon name="chevron-right" size={14}/>
        </button></section>
        {issue&&<p role="alert" className="qds-risk">{issue}</p>}
      </form>
      <footer><small aria-live="polite">{adjusted?'将按新条件规划 · '+adjusted.before+' → '+adjusted.after:editing?'后续建议会沿用新条件':'没定的条件可以稍后补充'}</small>
        <button form="qds-trip-setup" type="submit" className="qr-primary-action" disabled={busy||!ready}>{editing?'保存条件':saveOnly?'创建旅行笔记':'开始梳理'}<Icon name="arrow-right" size={14}/></button></footer>
    </ModalDialog>
    {calendar&&<TripDatePicker anchor={calendar} initial={{when,start,days}} close={()=>open(undefined)}
      apply={dates=>{touched.current.add('when');set(old=>({...old,...dates}));warn('')}}/>}
    {choosing&&<div className="qd-writing"><Projects skip={noteId} current={link||{refs}} close={()=>choose(false)} save={scope}/></div>}
  </>;
}
