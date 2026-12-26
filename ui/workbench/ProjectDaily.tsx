import {useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import {cardTakeaway} from '../../src/data/projections/homeBoardData';
import {redactRuntimeText} from '../../src/data/runtimePresentation';
import {responsePreview} from '../../src/data/projections/projectBriefs';
import {moveTo,myDay,type DailyChoices,type TodaySection,type WorkItem} from '../../src/data/projections/projectWork';
import {WorkIcon,WorkDate,WorkTitle,WorkMenu,ProjectSource} from './ProjectWorkControls';
import type {WorkActions} from './ProjectWorkActions';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
import {ProgressButton} from './ProjectProgress';

const storageKey='quandeck.projects.daily.v1';
function savedChoices():DailyChoices{
  try{
    const raw:unknown=JSON.parse(localStorage.getItem(storageKey)||'{}');
    return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as DailyChoices:{};
  }catch{return {};}
}
export function useTodayList(){
  const [choices,update]=useState<DailyChoices>(savedChoices);
  const {toast}=useWorkdeck();
  function toggle(item:WorkItem){
    const next:Record<string,string>={};
    for(const [key,day] of Object.entries(choices))if(day>=item.today&&key!==item.key)next[key]=day;
    const add=choices[item.key]!==item.today;
    if(add)next[item.key]=item.today;
    update(next);
    try{localStorage.setItem(storageKey,JSON.stringify(next));}
    catch{toast('本次选择仅保存在当前窗口。');return;}
    toast(add?'已加入今天，原排期不变':'已移出今天，原排期不变');
  }
  return {choices,toggle};
}

type Props={items:WorkItem[];actions:WorkActions;daily:ReturnType<typeof useTodayList>;
  project:(id:string)=>void;notes:KnowledgeNote[];note:OpenCollectionNote;create:()=>void};
function DailyItem({item,actions,project,notes,note,daily,section}:Omit<Props,'items'|'create'>&{section:TodaySection;item:WorkItem}){
  const {card,step,task}=item;
  const latest=cardTakeaway(card);
  const pending=step.reminder?.action||item.handoff.label;
  const focus=item.active&&daily.choices[item.key]===item.today;
  const response=section==='respond';
  const optional=section==='later'||section==='next';
  const next=card.progress.at(-1)?.nextStep?.trim();
  const detail=response?responsePreview(card)||step.reminder?.detail:card.state==='blocked'?item.state?.blockReason||card.reason:
    next&&item.active?'下一步 · '+next:latest?.text;
  const mayFinish=moveTo(item,'done').type==='complete';
  const mayStart=moveTo(item,'running').type==='set';
  return <li className="qpw-today-row" data-work-key={item.key} data-state={card.state}>
    <button className="qpw-check" type="button" data-finish={mayFinish||undefined} title={mayFinish?'完成任务':step.status}
      aria-label={(mayFinish?'完成任务 · ':'查看状态 · ')+card.title}
      onClick={()=>mayFinish?void actions.move(item,'done'):actions.open(item)}>
      <WorkIcon state={card.state}/>
    </button>
    <div className="qpw-today-text">
      <WorkTitle actions={actions} item={item} details={detail&&detail!==card.title?redactRuntimeText(detail.slice(0,220)):undefined}/>
      <div className="qpw-today-origin">
        <ProjectSource item={item} open={project}/>
        {card.subproject&&<span>{card.subproject}</span>}
        {item.owner!=='我'&&<span>{item.owner}</span>}
        {card.state==='running'&&<span>进行中</span>}
        {card.state==='blocked'&&<span>受阻</span>}
        {card.priority&&card.priority<='P1'&&<span>{card.priority}</span>}
      </div>
    </div>
    <WorkDate {...{item,actions}}/>
    <div className="qpw-today-commands">
      {response?<button type="button" className="qpw-attend" onClick={()=>actions.open(item)}>{pending}<Icon name="arrow-right" size={14}/></button>:<>
        {(optional||focus)&&<button type="button" onClick={()=>daily.toggle(item)} aria-label={(focus?'移出今天 · ':'加入今天 · ')+card.title}
          title={(focus?'移出今天':'加入今天')+'，原排期不变'}><Icon name={focus?'close':'plus'} size={14}/>{!focus&&'加入今天'}</button>}
        {mayStart&&!optional&&<button type="button" aria-label={'开始 · '+card.title} onClick={()=>void actions.move(item,'running')}>
          <Icon name="play" size={13}/>{card.state==='blocked'?'恢复':'开始'}</button>}
        {task&&item.active&&!optional&&card.state!=='blocked'&&<ProgressButton projects={[item.snapshot]} notes={notes} onOpenNote={note}
          origin={{kind:'project'}} initial={{projectId:item.project.id,taskId:task.id}}/>}
        {!item.active&&<button type="button" onClick={()=>actions.open(item)}>{card.results.length?'查看成果':'查看记录'}<Icon name="arrow-right" size={14}/></button>}
      </>}
    </div>
    <WorkMenu {...{item,actions}}/>
  </li>;
}

export function ProjectDaily({items,create,...props}:Props){
  const sections=myDay(items,props.daily.choices);
  const [folded,toggle]=useState<Partial<Record<TodaySection,boolean>>>({});
  const initial=sections.find(section=>section.id!=='done');
  const focus=sections.some(section=>['now','late','respond','working'].includes(section.id));
  return <div className="qpw-today">
    {!focus&&<div className="qpw-today-clear"><Icon name="check-circle" size={21}/>
      <span>{initial?'今天没有待处理的任务，可以从下面选一项。':'今天没有待处理的任务。'}</span>
      {!initial&&<button type="button" className="qdesk-link" onClick={create}><Icon name="plus" size={14}/>新建任务</button>}
    </div>}
    {sections.map(({id,label,items:group})=>{
      const collapsed=folded[id]??(id==='done'||(['later','next'].includes(id)&&id!==initial?.id));
      return <section key={id} aria-label={label} data-group={id} className="qpw-day-group">
        <h3><button type="button" aria-expanded={!collapsed} onClick={()=>toggle(v=>({...v,[id]:!collapsed}))}>
          <Icon name={collapsed?'chevron-right':'chevron-down'} size={15}/>{label}<small>{group.length}</small>
        </button></h3>
        {!collapsed&&<ul>{group.map(item=><DailyItem key={item.key} item={item} section={id} {...props}/>)}</ul>}
      </section>;
    })}
  </div>;
}
