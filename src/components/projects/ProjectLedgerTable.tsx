import {useMemo,useState} from 'react';
import type {Snapshot} from '../../data/types';
import {type ProjectRegisterTable,registerOwner} from '../../data/projectLedgerTable';
import {workStateNames} from '../../data/projectMemoryFacts';
import {Icon} from '../ui/Icon';
import './project-ledger.css';

type Props={
  table:ProjectRegisterTable; snapshot:Snapshot;
  onOpen:(id:string,edit?:boolean)=>void;
  query:string; onSearch:(query:string)=>void;
};
const pageSize=16;
const match=(text:string)=>text.normalize('NFKC').toLocaleLowerCase();
const time=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function LedgerTable({table,snapshot,onOpen,query,onSearch}:Props) {
  const [scope,setScope]=useState('全部');
  const [offset,setOffset]=useState(0);
  const records=useMemo(()=>{
    const labels=new Map(table.rows.map(r=>[r.key,r.title]));
    const attachments=new Map(table.files.map(f=>[f.id,f.name]));
    const bodies=new Map(snapshot.collaboration?.artifacts.map(a=>[a.id,a.body]));
    return table.rows.map(row=>{
      const status=workStateNames[row.state]??row.state;
      const current=row.subproject?.name || (row.workItemId?labels.get(row.taskId):'直属任务');
      const refs=row.fileIds.map(id=>attachments.get(id)).join('、');
      const title=(key:string)=>labels.get(key)||'已移除';
      const previous=row.previous.map(title).join('、'),following=row.following.map(title).join('、');
      const content=match([row.title,row.key,row.goal,row.delivery,...row.criteria,current,status,registerOwner(row.owner),
        ...row.comments.map(c=>c.text),...row.inputs.map(i=>i.text),
        ...row.coverage.flatMap(r=>[r.label,r.value]),...row.evidence.flatMap(r=>[r.manual?.reason,r.manual?.locator]),...row.evidence.map(o=>o.label),row.latest?.text,row.nextStep,refs,previous,following,
        row.artifact && bodies.get(row.artifact.id),
        row.reply && snapshot.sessions[row.reply.sessionId]?.rounds.find(r=>r.id===row.reply?.roundId)?.reply].join(' '));
      return {row,current,status,refs,previous,following,content};
    }).sort((a,b)=>(b.row.updatedAt??'').localeCompare(a.row.updatedAt??''));
  },[table,snapshot]);
  const matches=records.filter(({row,content})=>
    (scope==='全部' || (scope==='待跟进'?!row.settled:scope==='已完成'?row.settled&&!row.archived&&row.state!=='cancelled':
      row.archived || row.state==='cancelled')) && content.includes(match(query.trim())));
  const start=Math.min(offset,Math.max(0,Math.floor((matches.length-1)/pageSize)*pageSize));
  return <div className="qm-register">
    <div className="qm-register-tools">
      <h3>{snapshot.project.name}<small>{matches.length} 项任务</small></h3>
      <label><Icon name="search" size={15}/><input aria-label="查找任务或结论" type="search" value={query}
        onChange={e=>{onSearch(e.target.value);setOffset(0);}} placeholder="搜输入、批注、附件或结论"/></label>
    </div>
    <div role="group" aria-label="按进度筛选" className="qm-register-picks">
      {['全部','待跟进','已完成','归档与取消'].map(title=><button type="button" key={title} aria-pressed={scope===title}
        onClick={()=>{setScope(title);setOffset(0);}}>{title}</button>)}
    </div>
    <table aria-label="任务台账明细">
      <thead><tr><th>任务 / 子项目</th><th>状态 / 负责人</th><th>批注</th><th>最新记录</th><th>交接</th></tr></thead>
      <tbody>{matches.slice(start,start+pageSize).map(({row,current,status,refs,previous,following})=>
        <tr key={row.key}>
          <th scope="row"><button type="button" aria-label={row.title+' '+status} onClick={()=>onOpen(row.key)}>
            <strong>{row.title}</strong><small>{current} · v{row.specRevision}</small>
          </button>
          {!!row.fileIds.length && <button className="qm-register-files" type="button" title={refs} onClick={()=>onOpen(row.key)}>
            <Icon name="attachment" size={13}/>{row.fileIds.length} 份材料</button>}
          </th>
          <td><span className="qm-ctx-badge" data-state={row.state}>{status}</span>
            <small>{registerOwner(row.executor||row.owner)}</small></td>
          <td data-name="批注">
            {row.archived?<span>{row.comments[0]?.text||'—'}</span>:
              <button type="button" className="qm-remark" aria-label={'批注 · '+row.title} onClick={()=>onOpen(row.key,true)}>
                <Icon name={row.comments.length?'pencil':'plus'} size={14}/>
                <span>{row.comments[0]?.text||'写批注'}</span>
              </button>}
            {row.comments.length>1 && <small>{row.comments.length} 位作者</small>}
          </td>
          <td data-name="记录"><button type="button" onClick={()=>onOpen(row.key)}>
            <span>{row.blocker||row.latest?.text||row.nextStep||'暂无进展'}</span>
            {row.latest && Number.isFinite(Date.parse(row.latest.at)) && <small>{time.format(new Date(row.latest.at))}</small>}
          </button></td>
          <td><button className="qm-register-flow" onClick={()=>onOpen(row.key)} type="button" title={[previous,following].filter(Boolean).join(' → ')}>
            {previous||following ? <span>{previous && '前置 '+row.previous.length}{previous&&following?' · ':''}{following && '后续 '+row.following.length}</span>:'详情'}
            <Icon name="chevron-right" size={14}/></button></td>
        </tr>)}</tbody>
    </table>
    {!matches.length && <p className="qm-ctx-muted" role="status">{records.length?'没有匹配的任务，试试切换筛选或清空搜索。':'建项资料已登记。项目还没有任务。'}</p>}
    {matches.length>pageSize && <div className="qm-ctx-pager">
      <button type="button" disabled={!start} onClick={()=>setOffset(start-pageSize)}>上一页</button>
      <small>{start+1}–{Math.min(start+pageSize,matches.length)} / {matches.length}</small>
      <button type="button" disabled={start+pageSize>=matches.length} onClick={()=>setOffset(start+pageSize)}>下一页</button>
    </div>}
  </div>;
}
