import {useMemo} from 'react';
import type {PublicKnowledgeSource} from '../../data/knowledgeNotes';
import {WebSearch} from '../ui/ai/WebSearch';
import {webSources} from '../ui/ai/webSources';

/** Keep every cited excerpt and timestamp even if several refer to one page. */
export function AnswerSources({sources}:{sources:PublicKnowledgeSource[]}) {
  const rows=useMemo(()=>sources.map((s,i)=>[String(i),s.title,s.url] as const),[sources]);
  const count=useMemo(()=>webSources(rows).length,[rows]);
  return <WebSearch rows={rows} label={'查阅来源 · '+count+' 条'}>
    <details className="qd-web-evidence">
      <summary>查看摘录与读取日期</summary>
      <ol>{sources.map((source,index)=><li key={source.url+'-'+index}>
        <b>{source.title}</b>{source.label && <small> · {source.label}</small>}
        <p>{source.excerpt}</p>
        {Number.isFinite(Date.parse(source.checkedAt))&&<small>{new Date(source.checkedAt).toLocaleDateString('zh-CN')} 读取</small>}
      </li>)}</ol>
    </details>
  </WebSearch>;
}
