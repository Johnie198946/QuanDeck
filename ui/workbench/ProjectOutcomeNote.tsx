import {OutcomeActionText,type ActionReader} from './OutcomeActionText';
import {AgentAnswerMarkdown} from './AgentAnswerMarkdown';
import {createPortal} from 'react-dom';
import {useEffect,useRef,useState} from 'react';
import {desktopHost} from '../../src/integration/desktop';
import type {Snapshot} from '../../src/data/types';
import type {OutcomeGuide,OutcomeMaterialPreview} from '../../src/data/outcomeGuide';
import {OutcomeReadDialog} from './OutcomeReadDialog';
import {saveProjectOutcome} from './projectGuideEdits';

export function OrganizeProjectOutcome({snapshot,current,disabled,onSaved,checkFiles}:{
  checkFiles?:boolean;
  snapshot:Snapshot;current?:OutcomeGuide;disabled?:boolean;onSaved:()=>void;
}) {
  const running=useRef<string|undefined>(undefined);
  const [status,setStatus]=useState('');
  const [preview,review]=useState<OutcomeMaterialPreview>();
  const [error,setError]=useState('');
  useEffect(()=>desktopHost()?.onOutcomeGuideProgress?.(event=>{
    if(!event.automatic || event.projectId!==snapshot.project.id || running.current)return;
    if(event.stage==='failed'){
      setStatus('');
      setError('自动整理未完成，原笔记已保留。可手动重试。');
      return;
    }
    setError('');
    setStatus(event.stage==='review'?'有不同方案待核对，已保留原笔记。':event.stage==='saved'?'已自动更新成果笔记。':'正在根据新资料整理成果笔记…');
  }),[snapshot.project.id]);

  async function generate(proof?:string) {
    if(running.current)return;
    const host=desktopHost();
    if(!host?.generateOutcomeGuide){setError('请在 QuanDeck 桌面端整理成果笔记。');return;}
    const id=crypto.randomUUID();
    running.current=id;
    setStatus('正在读取资料…');
    setError('');
    let unsubscribe:(()=>void)|undefined;
    try {
      if(!proof && checkFiles && host.previewOutcomeMaterials){
        const local=await host.previewOutcomeMaterials(snapshot.project.id,id);
        if(local.files.length){
          review(local);
          setStatus('');
          return;
        }
      }
      unsubscribe=host.onOutcomeGuideProgress?.(event=>{
        if(event.requestId!==id || running.current!==id)return;
        setStatus(event.stage==='responding'?'Agent 正在整理…':event.stage==='reconnecting'?'正在重新连接 Agent…':'等待 Agent 回复…');
      });
      const next=await host.generateOutcomeGuide(snapshot.project.id,id,proof);
      if(next.reviewPending)setStatus('请先核对不同方案，原笔记已保留。');
      else if(next.id===current?.id) setStatus('资料没有变化，已显示最近一次整理结果。');
      else {
        setStatus('正在保存成果笔记…');
        await saveProjectOutcome(snapshot,current?.id,next);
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
      {running.current?'正在整理…':current&&!current.manual?'重新整理成果笔记':'整理成果笔记'}
    </button>
    {preview&&createPortal(<OutcomeReadDialog preview={preview} close={()=>review(undefined)}
      submit={()=>{review(undefined);void generate(preview.proof);}}/>,document.body)}
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export const OutcomeMarkdown=AgentAnswerMarkdown;

export function ProjectOutcomeContent({sources,text,onTask,onMaterial,onLog,reader,inlineOnly}:{
  inlineOnly?:boolean;
  reader?:ActionReader;
  sources:OutcomeGuide['sources'];text:string;onTask?:(id:string,itemId?:string)=>void;onMaterial?:(id:string)=>void;onLog?:(id:string)=>void;
}) {
  const byId=new Map(sources.map(source=>[source.id,source]));
  function reference(id:string,inline=false){
    const source=byId.get(id);
    if(!source)return;
    const {logId,taskId,itemId,materialId,title,status}=source;
    const label=[id,title,status].filter(Boolean).join(' · ');
    const open=logId&&onLog?()=>onLog(logId):materialId&&onMaterial?()=>onMaterial(materialId)
      :taskId&&onTask?()=>onTask(taskId,itemId):undefined;
    const className=inline?'qsg-citation':'qsg-chip';
    const content=inline?id.slice(1):label;
    return open?<button type="button" key={id} className={className} aria-label={inline?'查看来源 '+label:label}
      title={label} onClick={open}>{content}</button>:<span key={id} className={className} title={label} aria-label={label}>{content}</span>;
  }
  return <>
    {text && <OutcomeActionText text={text} reader={reader} citation={id=>reference(id,true)}/>}
    {!inlineOnly&&!!sources.length&&<footer className="qsg-sources" aria-label="整理来源">
      {sources.map(source=>reference(source.id))}
    </footer>}
  </>;
}
