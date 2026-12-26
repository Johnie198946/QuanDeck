import {useMemo,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import {Icon} from '../../src/components/ui/Icon';
import type {Snapshot} from '../../src/data/types';
import {outcomeActions,taskForAction,type ActionContext,type OutcomeActionDraft} from '../../src/data/outcomeActions';
import {AgentAnswerMarkdown} from './AgentAnswerMarkdown';
import './outcome-actions.css';

export type ActionReader=Omit<ActionContext,'projectId'> & {snapshot:Snapshot;onTask:(taskId:string,itemId?:string)=>void};

export function OutcomeActionText({text,reader,citation}:{
  text:string;reader?:ActionReader;citation?:(id:string)=>ReactNode;
}) {
  const [draft,prepare]=useState<OutcomeActionDraft>();
  const actions=useMemo(()=>reader?outcomeActions(text,{...reader,projectId:reader.snapshot.project.id}):undefined,
    [text,reader?.report,reader?.section,reader?.edition,reader?.sources,reader?.snapshot.project.id]);
  if(!reader||!actions?.size)return <AgentAnswerMarkdown text={text} citation={citation}/>;
  const {snapshot,onTask}=reader;
  function button(line:number){
    const action=actions?.get(line);
    if(!action)return;
    const existing=taskForAction(snapshot,action.source.key);
    const label=existing?'查看任务':'转为任务';
    return <button type="button" aria-haspopup="dialog" className="qoa-convert"
      data-action-source={action.source.key} data-linked={!!existing} aria-label={label+' · '+action.title}
      onClick={()=>existing?onTask(existing.id):prepare(action)}>
      <Icon name={existing?'arrow-right':'plus'} size={13}/>{label}
    </button>;
  }
  return <>
    <AgentAnswerMarkdown text={text} citation={citation} action={button}/>
    {draft&&createPortal(<HomeTaskDialog projects={[snapshot]} projectLocked initialProject={snapshot.project.id}
      action={draft} onCreated={id=>onTask(id)} onOpenTask={(_,id)=>onTask(id)}
      onClose={()=>prepare(undefined)}/>,document.body)}
  </>;
}
