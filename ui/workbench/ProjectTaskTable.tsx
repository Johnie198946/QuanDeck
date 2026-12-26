import {useState} from 'react';
import type {Snapshot} from '../../src/data/types';
import {Icon} from '../../src/components/ui/Icon';
import {planGroups,type WorkItem} from '../../src/data/projections/projectWork';
import {cardTakeaway} from '../../src/data/projections/homeBoardData';
import {redactRuntimeText} from '../../src/data/runtimePresentation';
import {WorkOwner,WorkDate,WorkMenu,WorkTitle,WorkPriority} from './ProjectWorkControls';
import type {WorkActions} from './ProjectWorkActions';

function TaskRow({item,actions}:{item:WorkItem;actions:WorkActions}){
  const parent=item.parents[0];
  const conflicts=item.parents.some(p=>p.conflict||p.waiting);
  const takeaway=cardTakeaway(item.card);
  const signal=item.card.reason;
  const update=item.state?.blockReason||(signal&&!['已逾期','已手动完成'].includes(signal)?signal:takeaway?.text);
  const detail=update&&update!==item.card.title&&update!==item.step.status?redactRuntimeText(update.slice(0,180)):undefined;
  return <li className="qpw-tr" data-work-key={item.key} data-state={item.card.state}>
    <WorkTitle item={item} actions={actions} details={detail}/>
    <WorkMenu item={item} actions={actions} status/>
    <WorkOwner item={item} actions={actions}/>
    <WorkDate item={item} actions={actions} range/>
    <WorkPriority item={item} actions={actions}/>
    <button type="button" className="qpw-requires" data-warning={conflicts||undefined} data-empty={!parent||undefined}
      title={item.parents.map(p=>p.title+(p.waiting?' · 等待验收':p.conflict?' · 日期冲突':p.blocking?' · 执行依赖':' · 排期前置')).join('\n')||'关联前置任务'}
      aria-label={'前置任务 · '+item.card.title+'，'+(parent?.title??'未关联')}
      onClick={()=>item.active?actions.plan(item):actions.open(item)}>
      {parent?<><Icon name={conflicts?'alert':'merge'} size={14}/><span>{parent.title}</span>{item.parents.length>1?' +'+(item.parents.length-1):''}</>:item.active&&item.task?<><Icon name="plus" size={13}/>关联</>:'—'}
    </button>
    <WorkMenu item={item} actions={actions}/>
  </li>;
}

export function ProjectTaskTable({items,actions,snapshot}:{items:WorkItem[];actions:WorkActions;snapshot:Snapshot}){
  const groups=planGroups(snapshot,items);
  const [folded,fold]=useState<string[]>([]);
  return <div className="qpw-table">
    <div aria-hidden="true" className="qpw-tr qpw-columns">
      <span>任务名称</span><span>状态</span><span>执行人</span><span>排期</span><span>优先级</span><span>前置任务</span>
    </div>
    {groups.map(group=>{
      const collapsed=folded.includes(group.id);
      return <section key={group.id} aria-label={group.name}>
        {(group.id||groups.length>1)&&<h3><button type="button" aria-expanded={!collapsed} onClick={()=>fold(previous=>
          collapsed?previous.filter(id=>id!==group.id):[...previous,group.id])}>
          <Icon name={collapsed?'chevron-right':'chevron-down'} size={15}/>{group.name}
          <small>{group.items.filter(i=>!i.active).length} / {group.items.length}</small>
        </button></h3>}
        {!collapsed&&<ul>{group.items.map(item=><TaskRow key={item.key} item={item} actions={actions}/>)}</ul>}
      </section>;
    })}
  </div>;
}
