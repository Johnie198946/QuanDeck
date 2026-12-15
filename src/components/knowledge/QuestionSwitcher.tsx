import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {NoteExpansion} from '../../data/knowledgeNotes';
import type {ActiveNoteQuestion} from './noteQuestion';
import {QuestionAgent} from './QuestionContext';
import {Icon} from '../ui/Icon';

type Tab=Pick<ActiveNoteQuestion,'answerId'|'question'|'quote'|'agentConnectionId'|'parentAnswerId'>;

export function useQuestionSwitcher(requests:readonly ActiveNoteQuestion[],answers:NoteExpansion[],current:string|undefined,open:(tab?:Tab)=>void) {
  const [seen,remember]=useState<Tab[]>([]);
  const strip=useRef<HTMLElement>(null);
  const tabs=seen.filter(tab=>requests.some(r=>r.answerId===tab.answerId)||answers.some(a=>a.id===tab.answerId));
  for(const {answerId,question,quote,agentConnectionId,parentAnswerId} of requests) {
    if(!tabs.some(t=>t.answerId===answerId)) tabs.push({answerId,question,quote,agentConnectionId,parentAnswerId});
  }
  useEffect(()=>{
    if(!current && !requests.length) { if(seen.length)remember([]); }
    else if(tabs.length!==seen.length || tabs.some((t,i)=>seen[i]!==t)) remember(tabs);
  },[tabs,seen,current,requests]);
  useEffect(()=>{
    strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[current,tabs.length]);
  const active=requests.find(q=>q.answerId===current);
  const last=requests.at(-1);
  return {
    active,
    launcher:!current && last && createPortal(<button type="button" className="qn-resume" onClick={()=>open(last)}>
      <QuestionAgent compact connection={last.agentConnectionId}/>{requests.some(r=>r.state.status!=='failed')?'查看回答进度':'查看未完成的问题'} · {requests.length}
    </button>,document.body),
    navigation: (tabs.length>1 || active) && <div className="qn-switched">
      {tabs.length>1 && <nav ref={strip} aria-label="切换问题">{tabs.map(tab=>{
        const row=requests.find(q=>q.answerId===tab.answerId);
        return <button key={tab.answerId} type="button" aria-pressed={current===tab.answerId}
          title={tab.question} onClick={()=>open(tab)}>
          <QuestionAgent connection={tab.agentConnectionId} compact size={16}/>
          <span>{tab.question}</span>
          {!row ? <Icon name="check" size={14}/> : <i aria-label={row.state.status==='failed'?'未完成':'进行中'} data-phase={row.state.status}/>}
        </button>;
      })}</nav>}
      {active && active.state.status!=='saving' && !('answer' in active.state && active.state.answer) &&
        <button type="button" onClick={()=>{active.stop();open(tabs.find(t=>t.answerId!==current));}}>
          {active.state.status==='failed'?'移除失败的问题':'停止本次回答'}
        </button>}
    </div>
  };
}
