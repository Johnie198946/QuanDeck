import {useRef,useState} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {desktopHost} from '../../src/integration/desktop';
import type {Snapshot} from '../../src/data/types';
import type {OutcomeGuide} from '../../src/data/outcomeGuide';
import {answerEmphasis} from '../../src/components/knowledge/answerEmphasis';
import {saveProjectOutcome} from './projectGuideEdits';
import '../../src/components/knowledge/note-answer.css';

export function OrganizeProjectOutcome({project,current,disabled,onSaved}:{
  project:Snapshot['project'];current?:OutcomeGuide;disabled?:boolean;onSaved:()=>void;
}) {
  const running=useRef<string|undefined>(undefined);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  async function generate() {
    if(running.current)return;
    const host=desktopHost();
    if(!host?.generateOutcomeGuide){setError('请在 QuanDeck 桌面端整理成果笔记。');return;}
    const id=crypto.randomUUID();
    running.current=id;
    setStatus('正在读取资料…');
    setError('');
    let unsubscribe:(()=>void)|undefined;
    try {
      unsubscribe=host.onOutcomeGuideProgress?.(event=>{
        if(event.requestId!==id || running.current!==id)return;
        setStatus(event.stage==='responding'?'Agent 正在整理…':event.stage==='reconnecting'?'正在重新连接 Agent…':'等待 Agent 回复…');
      });
      const next=await host.generateOutcomeGuide(project.id,id);
      if(next.id===current?.id) setStatus('资料没有变化，已显示最近一次整理结果。');
      else {
        setStatus('正在保存成果笔记…');
        await saveProjectOutcome(project,current?.id,next);
        setStatus('已整理到成果笔记。');
      }
      onSaved();
    } catch(failure) {
      setStatus('');
      const message=failure instanceof Error ? failure.message : '整理失败，请重试。';
      setError(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,''));
    } finally {
      running.current=undefined;
      unsubscribe?.();
    }
  }
  return <div className="qsg-organize">
    <button className="qr-primary-action" type="button" disabled={!!running.current||disabled} onClick={()=>void generate()}>
      {running.current?'正在整理…':current?'重新整理成果笔记':'整理成果笔记'}
    </button>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function OutcomeMarkdown({text}:{text:string}) {
  return <div className="qd-answer-content"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm,answerEmphasis]} components={{img:()=>null}}>{text}</ReactMarkdown></div>;
}

export function ProjectOutcomeContent({outcome,text,onTask,onMaterial}:{
  outcome:OutcomeGuide;text:string;onTask?:(id:string,itemId?:string)=>void;onMaterial?:(id:string)=>void;
}) {
  return <>
    {text && <OutcomeMarkdown text={text}/>}
    <footer className="qsg-sources" aria-label="整理来源">
      {outcome.sources.map(source=>{
        const label=source.id+' · '+source.title+' · '+source.status;
        if (source.taskId && onTask) {
          const taskId=source.taskId;
          return <button type="button" key={source.id} className="qsg-chip" onClick={()=>onTask(taskId,source.itemId)}>{label}</button>;
        }
        if (source.materialId && onMaterial) {
          const materialId=source.materialId;
          return <button type="button" key={source.id} className="qsg-chip" onClick={()=>onMaterial(materialId)}>{label}</button>;
        }
        return <span key={source.id} className="qsg-chip">{label}</span>;
      })}
    </footer>
  </>;
}
