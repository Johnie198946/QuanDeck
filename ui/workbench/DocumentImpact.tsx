import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {activeDraftText} from '../../src/components/knowledge/noteDraft';
import {noteChanges,type KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {StudioTurn} from '../../src/data/travelStudio';
import type {WorkDirectory} from '../../src/data/projections/workWriting';
import type {WorkReference} from '../../src/data/workNote';
import {canCheck,completedImpact,currentRefs,impactEntry,impactInput,impactQuestion,type ImpactEntry} from '../../src/data/projections/documentImpact';
import type {Findings} from '../../src/data/projections/impactAnalysis';
import {readDocumentImpact} from './readDocumentImpact';
import {inStudio,studioJob,submitStudio} from '../../src/data/studioStore';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import './document-impact.css';

export type ImpactOptions={
  busy:boolean;dir?:WorkDirectory;
  flush:()=>Promise<KnowledgeNote|undefined>;
  hasEdits?:()=>boolean;
  refresh?:(refs:WorkReference[])=>Promise<void>;
  locate?:(line:number)=>void;
};

// Both editors submit a single, read-only note question. Keep unsent chat,
// marked passages and any open writing proposal outside this request.
export function useDocumentImpact(note:KnowledgeNote,options:ImpactOptions|undefined,show:()=>void,jump:(id:string)=>void){
  const {toast}=useWorkdeck();
  const [loading,mark]=useState(false);
  const [drafting,setDrafting]=useState(false);
  const dirty=options?.hasEdits?.()??drafting;
  const opened=useMemo(()=>options&&note.body.trim()?noteChanges(note).length:undefined,[note.id]);
  const running=useRef<AbortController|null>(null);
  useLayoutEffect(()=>{
    mark(false);
    return ()=>{running.current?.abort();running.current=null};
  },[note.id]);
  const latest=note.studio?.turns?.filter(t=>t.impact).at(-1);
  const work=note.studio?.work;
  const dir=work?.owner||work?.refs.length?options?.dir:undefined;
  const enabled=!!options&&latest?.impact?.revision===note.revision;
  const [cache,store]=useState<{note:KnowledgeNote;dir?:WorkDirectory;report:Findings}>();
  // Pending recalculation must not offer stale line links or claim the
  // previous review is outdated before the comparison has actually finished.
  const current=!enabled?undefined:cache?.note===note&&cache.dir===dir?cache.report:null;
  useEffect(()=>{
    if(!enabled){store(undefined);return}
    const controller=new AbortController();
    void readDocumentImpact({input:impactInput(note,dir),purpose:'findings'},controller.signal)
      .then(reply=>{
        if(!controller.signal.aborted&&reply?.findings)store({note,dir,report:reply.findings});
      }).catch(()=>{
        if(!controller.signal.aborted)store(undefined);
      });
    return ()=>controller.abort();
  },[enabled,note,dir]);
  const busy=!!options?.busy||loading;
  async function run(refreshStamp?:string){
    if(!options||busy||running.current||studioJob(note.id))return;
    const controller=new AbortController();
    running.current=controller;
    mark(true);
    try{
      const saved=await options.flush();
      if(controller.signal.aborted)return;
      if(!saved||saved.id!==note.id)throw Error('笔记尚未保存，请先写下正文。');
      const result=await readDocumentImpact({input:impactInput(saved,options.dir,opened),
        purpose:refreshStamp?'findings':'request'},controller.signal);
      if(!result?.findings||controller.signal.aborted||studioJob(note.id))return;
      // A worker can finish after the next keystroke but before autosave.
      // submitStudio also checks for a concurrent *saved* revision.
      if(options.hasEdits?.()??activeDraftText(saved.id)?.dirty)throw Error('正文又有修改，请重新检查。');
      const impact=result.findings;
      if(refreshStamp){
        if(refreshStamp!==impact.stamp||!options.refresh)throw Error('正文或参考已变化，请重新检查。');
        await options.refresh(currentRefs(saved.studio?.work?.refs||[],impact.refs));
        toast('已更新参考，正文保持原样。');
        return;
      }
      if(!impact.stamp){
        toast(impact.compared?'没有需要检查的内容变化。':'还没有可对比的旧稿。修改正文后再检查。');
        return;
      }
      const prior=completedImpact(saved,impact.stamp);
      if(prior){jump(prior.id);return}
      if(!result.context)throw Error('未能读取本次修改，请重新检查。');
      show();
      await submitStudio(inStudio(saved),'note',impactQuestion,undefined,undefined,{
        impact:{context:result.context,stamp:impact.stamp,...impact.range}
      });
    }catch(error){
      if(!controller.signal.aborted)toast(error instanceof Error?error.message:'未能检查修改影响。','error');
    }finally{
      if(running.current===controller){running.current=null;mark(false)}
    }
  }
  const prior=current?.stamp&&completedImpact(note,current.stamp);
  const view=prior&&!dirty?()=>jump(prior.id):undefined;
  return {busy,loading,dirty,setDrafting,run,view,latest:latest?.id,current,options,note,dir,opened};
}
type Check=ReturnType<typeof useDocumentImpact>;

export function DocumentImpact({check,editing}:{check:Check;editing:boolean}){
  const {note,dir,opened,current,setDrafting,loading}=check;
  const [entry,setEntry]=useState<ImpactEntry>('hidden');
  useEffect(()=>{
    // The block editor already saves after a short pause. The rich editor
    // can stay dirty for 30 seconds. Listen only here, outside the editor render.
    const draft=editing?activeDraftText(note.id):undefined;
    let timer:number|undefined,preview:AbortController|undefined;
    const schedule=()=>{
      window.clearTimeout(timer);
      preview?.abort();
      setDrafting(!!draft?.dirty);
      if(document.hidden||loading)return;
      timer=window.setTimeout(async()=>{
        let text=draft?.read(note.revision);
        if(text===null){setEntry('hidden');return}
        if(text?.body===note.body&&text.title===note.title)text=undefined;
        if(!canCheck(note,text)){setEntry('hidden');return}
        if(!text&&current!==undefined){
          if(current)setEntry(impactEntry(note,dir,opened,undefined,current));
          return;
        }
        const controller=new AbortController();
        preview=controller;
        try{
          const result=await readDocumentImpact({input:impactInput(note,dir,opened,text),purpose:'preview'},controller.signal);
          if(result&&!controller.signal.aborted)setEntry(result.entry);
        }catch{
          if(!controller.signal.aborted)setEntry('hidden');
        }
      },draft?.dirty?350:50);
    };
    const unsubscribe=draft?.observe(schedule);
    document.addEventListener('visibilitychange',schedule);
    schedule();
    return ()=>{
      window.clearTimeout(timer);
      preview?.abort();
      unsubscribe?.();
      document.removeEventListener('visibilitychange',schedule);
    };
  },[editing,note,dir,opened,current,setDrafting,loading]);
  const reviewed=!loading&&entry==='reviewed'&&!!check.view;
  const quiet=!loading&&(entry==='quiet'||entry==='reviewed');
  const label=check.loading?'检查中…':reviewed?'上次检查':'检查影响';
  const hint=reviewed?'查看上次检查结果':(quiet?'':'有内容可能需要同步。')+'保存修改，让 Agent 在对话中指出还需同步的地方';
  const visible=entry!=='hidden'||check.loading;
  return <div className="qd-impact-slot">
    <button type="button" className={visible?'qd-impact-trigger':undefined} style={visible?undefined:{display:'none'}} title={label+' · '+hint}
      data-quiet={quiet||undefined} disabled={check.busy} aria-busy={check.loading}
      aria-description={hint} onClick={reviewed?check.view:()=>void check.run()}>
      {label}
    </button>
  </div>;
}

export function ImpactFindings({turn,check}:{turn:StudioTurn;check:Check}){
  const [limit,more]=useState(6);
  if(!turn.impact||turn.id!==check.latest)return null;
  const {current,options}=check;
  if(check.dirty)return <p className="qd-impact-stale">正文正在修改，以下意见对应上次保存的版本。</p>;
  if(current===null)return null;
  if(!current||turn.impact.stamp!==current.stamp)
    return <p className="qd-impact-stale">检查后内容有变化，以下意见对应旧版本。</p>;
  const {refs,related,updatedTasks,edits}=current;
  const count=refs.filter(r=>r.latest).length;
  const uncertain=related.filter(r=>r.uncertain).length;
  const strong=related.length-uncertain;
  const premises=edits.filter(e=>e.premise);
  const summary=[strong&&strong+' 处可能沿用旧内容',uncertain&&uncertain+' 处仅数值相同',
    !strong&&premises.length&&premises.length+' 项前提变化',refs.length&&refs.length+' 条参考有变化',
    updatedTasks.length&&updatedTasks.length+' 项任务待核对'].filter(Boolean).join(' · ');
  if(!summary&&!turn.error)return null;
  const total=related.length+updatedTasks.length+refs.length;
  return <details className="qd-impact-findings" open={!turn.result||total<=2||undefined}>
    <summary>{summary?'本机比对 · '+summary:'本机未找到相同旧值或来源变化'}</summary>
    {(!turn.result?edits:strong?[]:premises).slice(0,3).map((change,i)=><p key={i}>{change.section} · {change.before||'新增'} → {change.after||'删除'}</p>)}
    {related.slice(0,limit).map((row,i)=><div className="qd-impact-line" key={i}>
      {options?.locate?<button type="button" onClick={()=>options.locate!(row.line)}>{row.section} · 第 {row.line} 行 <Icon name="arrow-right" size={13}/></button>:
        <strong>{row.section} · 第 {row.line} 行</strong>}
      <span>{row.uncertain&&'口径待确认 · '}{row.text}</span>
    </div>)}
    {updatedTasks.slice(0,limit).map(task=><div className="qd-impact-line" key={task.key}>
      <strong>{task.title} · {task.value?'仍提及 '+task.value:'同步后有更新'}</strong>
      <span>{task.status} {task.detail}</span>
    </div>)}
    {Math.max(related.length,updatedTasks.length)>limit&&<button type="button" onClick={()=>more(n=>n+12)}>查看更多位置和任务</button>}
    {refs.map(({ref,latest})=><div className="qd-impact-line" key={ref.key}>
      <strong>{ref.title} · {ref.label}</strong><span>引用时　{ref.text}</span>
      <span>{latest?'当前　'+latest.text:'来源已不可用，原摘录已保留。'}</span>
    </div>)}
    {!!count&&options?.refresh&&<button type="button" disabled={check.busy} onClick={()=>void check.run(current.stamp)}>更新 {count} 条参考</button>}
  </details>;
}
