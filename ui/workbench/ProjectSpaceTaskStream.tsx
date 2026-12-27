import { StreamingResponse } from '../../src/components/ui/ai/StreamingResponse';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AgentLogo } from '../../src/components/ui/AgentLogo';
import {FlowDrop,FlowStrand} from '../../src/components/projects/FlowArt';
import { InlineAiStatus } from '../../src/components/ui/ai/InlineAiStatus';
import { ProgressIndicator } from '../../src/components/journal/RunProgress';
import { Icon } from '../../src/components/ui/Icon';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { appendTaskReplyPreview, taskExecutionStream, type TaskReplyPreview } from '../../src/data/projections/taskExecutionStream';
import { desktopHost } from '../../src/integration/desktop';
import './project-space-task-stream.css';

// Subscribe for the lifetime of the dialog, including while inspecting a previous result.
export function useTaskStream(branch:ProjectBranch) {
  const stream=useMemo(()=>taskExecutionStream(branch),[branch]);
  const {running,runId}=stream;
  const [preview,setPreview]=useState<TaskReplyPreview>();
  const current=useRef(branch);
  useLayoutEffect(()=>{current.current=branch;},[branch]);
  useLayoutEffect(()=>{
    setPreview(undefined);
    if(!running || !runId)return;
    return desktopHost()?.onTaskReplyPreview?.(event=>{
      const source=current.current;
      if(event.runId===runId)setPreview(previous=>appendTaskReplyPreview(previous,event,source));
    });
  },[branch.projectId,branch.taskId,branch.itemId,branch.row.session?.runtime?.progressTurnStartedAt,running,runId]);
  const text=running && runId && preview?.runId===runId &&
    !branch.row.session?.rounds.some(round=>round.id===preview.messageId) ? preview.text : '';
  return {...stream,text};
}

const clock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
export function ProjectSpaceTaskStream({branch,stream}:{branch:ProjectBranch;stream:ReturnType<typeof useTaskStream>}) {
  const {progress,steps,text,update}=stream;
  const {session,snapshot}=branch.row;
  const agent=snapshot.agents.find(a=>a.id===(session?.agentId || branch.node.agentId));
  const tool=session?.runtime?.connection?.tool;
  const name=agent?.name || (tool==='codex'?'Codex':branch.row.agent) || 'Agent';
  const identity=agent ?? (tool==='codex' ? {id:'codex',name,color:'var(--qr-copy)'} : undefined);
  const label=text?'正在回复':progress?.label || stream.label;
  const stage=progress?.stage || steps.at(-1)?.label;
  const earlier=steps.filter((step,i)=>i<steps.length-1 || !stage || !step.label.startsWith(stage));
  return <section className="qps-stream" aria-label="本轮执行">
    <header>
      <span className="qps-stream-route" aria-hidden="true">
        <svg width="128" height="56">
          <FlowStrand from={{x:24,y:28}} to={{x:104,y:28}} vertical={false} index={0}
            state="running" eventKey={steps.at(-1)?.id}/>
        </svg>
        <span className="qps-stream-source"><FlowDrop/></span>
        <span className="qps-stream-agent">{identity ? <AgentLogo agent={identity} tool={tool} size={23}/> : <Icon name="flask" size={19}/>}</span>
      </span>
      <div className="qps-stream-phase">
        <div><strong>{name}</strong>
          <InlineAiStatus state={text?'writing':steps.length?'analyzing':'thinking'} label={label}/>
        </div>
        {stage && stage!==label && <p className="qps-stream-stage" aria-live="polite">{stage}</p>}
      </div>
      {progress?.amount && <small>{progress.amount}</small>}
    </header>
    {progress && <ProgressIndicator progress={{...progress,stage:''}} agentName={name} color="var(--qr-info)" compact/>}
    {earlier.length>0 && <details>
      <summary><Icon name="chevron-right" size={13}/>此前的步骤 · {earlier.length}</summary>
      <ol aria-label="本轮执行事件">{earlier.map(step=><li key={step.id}>
        <i aria-hidden="true"/>
        <time dateTime={step.at}>{Number.isFinite(Date.parse(step.at)) ? clock.format(new Date(step.at)) : ''}</time>
        <span>{step.label}</span>
      </li>)}</ol>
    </details>}
    {(text || update) && <div className="qps-stream-text" data-writing={!!text} role="log" aria-label="实时回复">{text?<StreamingResponse text={text}/>:update}</div>}
  </section>;
}
