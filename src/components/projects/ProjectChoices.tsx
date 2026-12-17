import {PlanIllustration} from './PlanIllustration';
import {useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {appliedChoices,optionId,unresolved,type ReviewItem} from '../../data/collectionChoices';
import type {KnowledgeLibrary} from '../../data/knowledgeNotes';
import {mutateKnowledge} from '../../data/knowledgeStore';
import {analysisNoteId} from '../../data/projectAnalysisIdentity';
import {applyCollectionChoice} from '../../data/projectOutcome';
import {projectSources} from '../../data/projections/projectPlanContext';
import type {Snapshot} from '../../data/types';
import {useKnowledgeLibrary} from '../knowledge/useKnowledgeLibrary';
import {Icon} from '../ui/Icon';
import {DialogCloseButton,ModalDialog} from '../ui/ModalDialog';
import './project-choices.css';

interface Props {
  snapshot:Snapshot;
  library:KnowledgeLibrary;
  disabled?:boolean;
  receipt?:{noteId:string;previous:string[];close:()=>void};
  onOpenMaterial?:(id:string)=>void;
}

export function MemoryChoices({snapshot}:{snapshot:Snapshot}){
  const {library,ready}=useKnowledgeLibrary();
  return ready?<ProjectChoices snapshot={snapshot} library={library}/>:null;
}

export function ProjectChoices({snapshot,library,disabled,onOpenMaterial,receipt}:Props){
  const {issues,items,note}=useMemo(()=>projectSources(library,snapshot),[library,snapshot]);
  const [active,choose]=useState<string>();
  const pending=issues.filter(unresolved);
  const first=receipt?pending.find(row=>row.options.some(option=>{
    const item=items.find(entry=>entry.id===option.id);
    return item?.noteId===receipt.noteId && !!item.recordId && !receipt.previous.includes(item.recordId);
  })):pending[0]??issues[0];
  const selected=issues.find(issue=>issue.key===active);
  if(!first)return null;
  const guide=note?.projectOutcome??note?.projectOutcomeDraft;
  const previous=guide && (pending.length>0 || guide.appliedChoices!==appliedChoices(issues));
  const title=first.topic+' · '+(first.selected?.value??first.options.map(o=>o.value).join(' / '));
  return <div className={receipt?'qchoice-wrap qchoice-receipt':'qchoice-wrap'}>
    {receipt&&<button type="button" aria-label="关闭收藏提醒" onClick={receipt.close}><Icon name="close" size={16}/></button>}
    <button className="qchoice-flag" type="button" aria-haspopup="dialog" disabled={disabled} onClick={()=>choose(first.key)}>
      <span className="qchoice-mark" data-pending={pending.length>0}>
        <Icon name={pending.length?'merge':'check-circle'} size={17}/>
      </span>
      <span className="qchoice-copy" aria-live="polite"><strong>{receipt&&snapshot.project.name+' · '}{pending.length?(pending.length>1?pending.length+' 项待核对':'有不同方案'):first.parallel?'并列保留':'已选方案'}</strong>
        <span title={title}>{title}{previous&&!receipt&&' · 报告待核对'}</span></span>
      <span className="qchoice-link">{pending.length?'比较':'查看'}<Icon name="chevron-right" size={13}/></span>
    </button>
    {selected&&createPortal(<ChoiceDialog key={snapshot.project.id+selected.key} row={selected} snapshot={snapshot}
      sources={items} issues={issues} held={!!previous} choose={choose}
      open={onOpenMaterial&&((id:string)=>{choose(undefined);onOpenMaterial(id);})}/>,document.body)}
  </div>;
}

function ChoiceDialog({row,issues,sources,snapshot,held,choose,open}:{
  row:ReviewItem; issues:ReviewItem[];sources:ReturnType<typeof projectSources>['items'];snapshot:Snapshot;
  held?:boolean;choose:(key?:string)=>void;open?:(id:string)=>void;
}){
  const current=row.selected?optionId(row.selected):row.parallel?'parallel':'';
  const [pick,setPick]=useState({value:current,fingerprint:row.fingerprint});
  const [busy,pending]=useState(false);
  const [error,show]=useState('');
  const writing=useRef(false);
  const outdated=pick.fingerprint!==row.fingerprint;
  const value=outdated?'':pick.value;
  const select=(value:string)=>{setPick({value,fingerprint:row.fingerprint});show('');};
  async function commit(next:string){
    if(!next||writing.current||outdated)return;
    writing.current=true;pending(true);
    try{
      await mutateKnowledge(library=>applyCollectionChoice(library,snapshot,row,next),analysisNoteId(snapshot.project.id));
      choose();
    }catch(err){show(err instanceof Error?err.message:'未能保存，请重试。');}
    finally{writing.current=false;pending(false);}
  }
  const chosen=row.options.find(option=>optionId(option)===value);
  return <ModalDialog className="qchoice-dialog" aria-label="核对收藏方案" busy={busy} onDismiss={()=>choose()}
    initialFocus="[data-qd-dismiss]">
    <header><DialogCloseButton label="关闭方案比较" onClick={()=>choose()} disabled={busy}/>
      <strong>核对收藏方案</strong><span/></header>
    <div className="qchoice-content">
      <div className="qchoice-kicker"><Icon name="folder" size={14}/>{snapshot.project.name}</div>
      {issues.length>1&&<nav aria-label="需要核对的事项">{issues.map(issue=>
        <button type="button" key={issue.key} aria-pressed={issue.key===row.key} disabled={busy}
          onClick={()=>choose(issue.key)}>{issue.topic}{unresolved(issue)?'':' · 已处理'}</button>)}</nav>}
      <div className="qchoice-title"><h2>{row.night&&row.topic.endsWith('住宿')?row.topic.slice(0,-2)+'住哪里？':row.topic}</h2><PlanIllustration/></div>
      <p>{held&&'报告仍为旧版。'}选择只影响这一项，原收藏都会保留。{row.night&&'不更改订单。'}</p>
      {row.options.length>1 && <aside><Icon name="bulb" size={18}/><div><strong>选择建议</strong><p>{row.advice}</p></div></aside>}
      <fieldset disabled={busy} data-pair={row.options.length===2}>
        <legend>选择用于项目的方案</legend>
        {row.options.map((option,index)=>{
          const id=optionId(option);
          const source=sources.find(s=>s.id===option.id);
          return <div key={id} className="qchoice-option" data-checked={id===value}>
            <label>
              <input type="radio" name="project-choice" checked={value===id} onChange={()=>select(id)} value={id} aria-label={option.value}/>
              <span className="qchoice-caption"><strong>{option.value}{current===id&&<small>当前选择</small>}</strong>
                <span className="qchoice-evidence">{option.quote.replace(/\*\*|\[S\d+\]/gu,'')}</span></span>
            </label>
            {source&&<div className="qchoice-source">
              <Icon name="bookmark" size={12}/><span title={source.title}>{source.noteTitle||source.title}</span>
              {Number.isFinite(Date.parse(source.at))&&<time dateTime={source.at}>{new Date(source.at).toLocaleDateString('zh-CN')} 收藏</time>}
              {open&&<button type="button" aria-label={'查看第 '+(index+1)+' 份收藏'} onClick={()=>open(source.id)}>查看原文</button>}
            </div>}
          </div>;
        })}
        {row.options.length>1&&<div className="qchoice-option qchoice-parallel" data-checked={value==='parallel'}>
          <label><input type="radio" name="project-choice" value="parallel" checked={value==='parallel'} onChange={()=>select('parallel')}/>
            <span><strong>并列保留{row.parallel&&<small>当前选择</small>}</strong><span className="qchoice-evidence">报告列出差异，暂不确定采用哪一项。</span></span>
          </label>
        </div>}
      </fieldset>
      {(error||outdated)&&<p role="alert">{error||'方案已有更新，请重新选择。'}</p>}
    </div>
    <footer>
      {current?<button type="button" className="qd-btn ghost" disabled={busy||outdated} onClick={()=>void commit('reopen')}>撤回选择</button>:
        <button type="button" className="qd-btn ghost" disabled={busy} onClick={()=>choose()}>稍后决定</button>}
      <button type="button" className="qd-btn primary" disabled={busy||!value||current===value} onClick={()=>void commit(value)}>
        {busy?'正在保存…':value==='parallel'?'保留这些方案':chosen&&chosen.value.length<8?'采用'+chosen.value:'确认选择'}
      </button>
    </footer>
  </ModalDialog>;
}
