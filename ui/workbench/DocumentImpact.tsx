import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {activeDraftText} from '../../src/components/knowledge/noteDraft';
import {noteChanges,type KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {StudioTurn} from '../../src/data/travelStudio';
import type {WorkDirectory} from '../../src/data/projections/workWriting';
import type {WorkReference} from '../../src/data/workNote';
import {completedImpact,currentRefs,documentImpact,impactContext,impactEntry,impactQuestion,type ImpactEntry} from '../../src/data/projections/documentImpact';
import {inStudio,studioJob,submitStudio} from '../../src/data/studioStore';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import './document-impact.css';

export type ImpactOptions={
  busy:boolean;dir?:WorkDirectory;
  flush:()=>Promise<KnowledgeNote|undefined>;
  refresh?:(refs:WorkReference[])=>Promise<void>;
  locate?:(line:number)=>void;
};

// Both editors submit a single, read-only note question. Keep unsent chat,
// marked passages and any open writing proposal outside this request.
export function useDocumentImpact(note:KnowledgeNote,options:ImpactOptions|undefined,show:()=>void,jump:(id:string)=>void){
  const {toast}=useWorkdeck();
  const [loading,mark]=useState(false);
  const opened=useMemo(()=>options&&note.body.trim()?noteChanges(note).length:undefined,[note.id]);
  const running=useRef(false),active=useRef('');
  useLayoutEffect(()=>{active.current=note.id;return ()=>{active.current=''}},[note.id]);
  const latest=note.studio?.turns?.filter(t=>t.impact).at(-1);
  const work=note.studio?.work;
  const dir=work?.owner||work?.refs.length?options?.dir:undefined;
  const enabled=!!options&&latest?.impact?.revision===note.revision;
  const current=useMemo(()=>enabled?documentImpact(note,dir):undefined,[enabled,note,dir]);
  const busy=!!options?.busy||loading;
  async function run(refreshStamp?:string){
    if(!options||busy||running.current||studioJob(note.id))return;
    running.current=true;
    mark(true);
    try{
      const saved=await options.flush();
      if(active.current!==note.id)return;
      if(!saved||saved.id!==note.id)throw Error('笔记尚未保存，请先写下正文。');
      const impact=documentImpact(saved,options.dir,opened);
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
      show();
      await submitStudio(inStudio(saved),'note',impactQuestion,undefined,undefined,{
        impact:{context:impactContext(saved,impact),stamp:impact.stamp,...impact.range}
      });
    }catch(error){
      if(active.current===note.id)toast(error instanceof Error?error.message:'未能检查修改影响。','error');
    }finally{
      running.current=false;
      if(active.current)mark(false);
    }
  }
  return {busy,loading,run,latest:latest?.id,current,options,note,dir,opened};
}
type Check=ReturnType<typeof useDocumentImpact>;

export function DocumentImpact({check,editing}:{check:Check;editing:boolean}){
  const {note,dir,opened,current}=check;
  const [entry,setEntry]=useState<ImpactEntry>('hidden');
  useEffect(()=>{
    // The block editor already saves after a short pause. The rich editor
    // can stay dirty for 30 seconds. Listen only here, outside the editor render.
    const draft=editing?activeDraftText(note.id):undefined;
    let timer:number|undefined;
    const schedule=()=>{
      window.clearTimeout(timer);
      if(document.hidden)return;
      timer=window.setTimeout(()=>{
        const text=draft?.read(note.revision);
        setEntry(text===null?'hidden':impactEntry(note,dir,opened,text,current));
      },draft?.dirty?350:50);
    };
    const unsubscribe=draft?.observe(schedule);
    document.addEventListener('visibilitychange',schedule);
    schedule();
    return ()=>{
      window.clearTimeout(timer);
      unsubscribe?.();
      document.removeEventListener('visibilitychange',schedule);
    };
  },[editing,note,dir,opened,current]);
  const quiet=!check.loading&&(entry==='quiet'||entry==='reviewed');
  const hint=entry==='reviewed'?'查看上次检查结果':'保存修改，让 Agent 在对话中指出还需同步的地方';
  return <div className="qd-impact-slot">
    {(entry!=='hidden'||check.loading)&&<button type="button" className="qd-impact-trigger" title={'检查影响 · '+hint}
      data-quiet={quiet||undefined} disabled={check.busy} aria-busy={check.loading}
      aria-label="检查影响" aria-description={hint} onClick={()=>void check.run()}>
      <Icon name="search" size={15}/>{!quiet&&(check.loading?'检查中…':'检查影响')}
    </button>}
  </div>;
}

export function ImpactFindings({turn,check}:{turn:StudioTurn;check:Check}){
  const [limit,more]=useState(6);
  if(!turn.impact||turn.id!==check.latest)return null;
  const {current,options}=check;
  if(!current||turn.impact.stamp!==current.stamp)
    return <p className="qd-impact-stale">检查后内容有变化，以下意见对应旧版本。</p>;
  const {refs,related,updatedTasks,edits}=current;
  const count=refs.filter(r=>r.latest).length;
  const summary=[related.length&&related.length+' 处提到相同数值',refs.length&&refs.length+' 条参考有变化',
    updatedTasks.length&&updatedTasks.length+' 项任务待核对'].filter(Boolean).join(' · ');
  if(!summary&&!turn.error)return null;
  const total=related.length+updatedTasks.length+refs.length;
  return <details className="qd-impact-findings" open={!turn.result||total<=2||undefined}>
    <summary>{summary?'本机比对 · '+summary:'本机未找到相同旧值或来源变化'}</summary>
    {!turn.result&&edits.slice(0,3).map((change,i)=><p key={i}>{change.section} · {change.before||'新增'} → {change.after||'删除'}</p>)}
    {related.slice(0,limit).map((row,i)=><div className="qd-impact-line" key={i}>
      {options?.locate?<button type="button" onClick={()=>options.locate!(row.line)}>{row.section} · 第 {row.line} 行 <Icon name="arrow-right" size={13}/></button>:
        <strong>{row.section} · 第 {row.line} 行</strong>}
      <span>{row.text}</span>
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
