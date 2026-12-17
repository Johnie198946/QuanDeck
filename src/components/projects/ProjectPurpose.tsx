import {templateLabels,suggestOutcomeTemplate,type OutcomeNoteTemplate} from '../../data/outcomeNoteTemplate';
import {Icon,type IconName} from '../ui/Icon';
import './project-purpose.css';

const descriptions:Record<OutcomeNoteTemplate,[IconName,string]>={
  management:['check-square','汇总资料和任务，跟踪里程碑、风险与下一步。'],
  travel:['map','按天安排地点、交通和住宿，整理地图和图文攻略。'],
  research:['search','梳理问题、证据、反例和待验证的结论。'],
  briefing:['list-bullets','向业务负责人汇报阶段成果、变化与待决策事项。'],
  notebook:['bookmark','按主题整理资料、结论和出处。'],
};

export function ProjectPurpose({name,goal,value,onChange,disabled}:{
  name:string;goal:string;value?:OutcomeNoteTemplate;onChange:(value?:OutcomeNoteTemplate)=>void;disabled?:boolean;
}){
  const suggestion=suggestOutcomeTemplate(name,goal);
  const active=value??suggestion;
  return <div className="qp-purpose" data-management={active==='management'||undefined}>
    <span><Icon name={active?descriptions[active][0]:'folder'} size={19}/></span>
    <div><strong>{active?templateLabels[active]:'按资料自动分类'}</strong>
      {!value&&active&&<small>根据目标推荐</small>}
      <p>{active?descriptions[active][1]:'项目有了资料后，由 Agent 选择成果笔记的版式。'}</p>
    </div>
    <label>更换<Icon name="chevron-down" size={13}/>
      <select aria-label="项目用途" value={value??''} disabled={disabled} onChange={e=>onChange((e.target.value||undefined) as OutcomeNoteTemplate|undefined)}>
        <option value="">自动选择{suggestion?' · '+templateLabels[suggestion]:''}</option>
        {Object.entries(templateLabels).map(([key,text])=><option value={key} key={key}>{text}</option>)}
      </select>
    </label>
  </div>;
}
