import {useMemo} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import {taskConnections,type TaskLinkTarget,type TaskConnection} from '../../src/data/projections/taskConnections';
import type {ProjectBranch} from '../../src/data/projections/projectBranches';

export function TaskConnections({branch,open}:{branch:ProjectBranch;open:(target:TaskLinkTarget)=>void}) {
  const {taskId,itemId,row:{snapshot}}=branch;
  const links=useMemo(()=>taskConnections(snapshot,taskId,itemId),[snapshot,taskId,itemId]);
  if(!links.length)return null;
  function link(row:TaskConnection) {
    return <button type="button" key={row.key} onClick={()=>open(row.target)}
      aria-label={'打开'+row.kind+' · '+row.title+(row.target.replyId?'的原回复':row.target.resultId?'的已验收版本':'')}>
      <Icon name="merge" size={16}/>
      <span className="qps-link-kind">{row.kind}</span>
      <span className="qps-link-copy"><strong>{row.title}</strong>
        {row.excerpt&&<span>{resultExcerpt(row.excerpt,105)}</span>}
      </span>
      <span>{row.reason}</span><Icon name="chevron-right" size={14}/>
    </button>;
  }
  return <nav className="qps-links" aria-label="关联任务">
    {links.slice(0,2).map(link)}
    {links.length>2&&<details><summary>另有 {links.length-2} 项关联任务</summary>{links.slice(2).map(link)}</details>}
  </nav>;
}
