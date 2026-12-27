import { useEffect, useId, useState } from 'react';
import { DeleteWorkButton } from '../../src/components/projects/DeleteWorkButton';
import { Icon } from '../../src/components/ui/Icon';
import { branchLabel, type ProjectBranch } from '../../src/data/projections/projectBranches';
import './project-branches.css';

function shortTitle(text:string) {
  const characters=Array.from(text);
  return characters.length>20?characters.slice(0,19).join('')+'…':text;
}
export function ProjectBranchSummary({branches,selectedKey,onSelect}:{branches:ProjectBranch[];selectedKey?:string;onSelect:(key:string)=>void}) {
  const [expanded,setExpanded]=useState(false);
  const id=useId(),project=branches[0]?.projectId;
  useEffect(()=>setExpanded(false),[project]);
  return <section className="qbr-summary" aria-label="项目任务总览">
    <div className="qbr-summary-heading"><h2>项目任务</h2><span aria-label={'共 '+branches.length+' 项任务'}>{branches.length}</span></div>
    {branches.length>0 ? <div className="qbr-table-scroll" id={id} data-expanded={expanded||undefined}><table aria-label="项目任务一览">
      <thead><tr><th scope="col">序号</th><th scope="col">任务名</th><th scope="col">状态</th></tr></thead>
      <tbody>{(expanded?branches:branches.slice(0,5)).map((b,index)=>
        <tr key={b.key} data-current={selectedKey===b.key||undefined} onClick={event=>{if(!(event.target as HTMLElement).closest?.('dialog,[role="dialog"]'))onSelect(b.key);}}>
          <td>{index+1}</td><td><button type="button" data-summary-key={b.key} aria-current={selectedKey===b.key||undefined}
            title={b.title} aria-label={b.title} onClick={e=>{e.stopPropagation();onSelect(b.key);}}>{shortTitle(b.title)}</button></td>
          <td><span className="qbr-status-label" title={branchLabel(b.tone,b.taskStatus??b.status)}><span className="qbr-dot" data-tone={b.tone} aria-hidden="true"/>{b.taskStatus??b.status}</span><DeleteWorkButton projectId={b.projectId} taskId={b.taskId} workItemId={b.itemId} title={b.title} className="qbr-delete"/></td>
        </tr>)}</tbody></table></div> : <p>暂无任务</p>}
    {branches.length>5 && <button type="button" className="qbr-expand" aria-expanded={expanded} aria-controls={id} onClick={()=>setExpanded(!expanded)}>
      {expanded?'收起':'展开全部 '+branches.length+' 项'}<Icon name="chevron-down" size={13}/></button>}
  </section>;
}
