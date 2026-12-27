import {useMemo} from 'react';
import type {PublicKnowledgeSource} from '../../data/knowledgeNotes';
import {WebSearch} from '../ui/ai/WebSearch';
import {SourceStack} from '../ui/ai/SourceStack';
import {webSources} from '../ui/ai/webSources';

/** Keep every cited excerpt and timestamp even if several refer to one page. */
export function AnswerSources({sources}:{sources:PublicKnowledgeSource[]}) {
  const rows=useMemo(()=>sources.map((s,i)=>[String(i),s.title,s.url] as const),[sources]);
  const count=useMemo(()=>webSources(rows).length,[rows]);
  return <WebSearch rows={rows} label={'查阅来源 · '+count+' 条'}
    renderSources={pages=><SourceStack pages={pages} citations={sources}/>}/>;
}
