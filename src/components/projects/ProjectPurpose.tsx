import {templateLabels,suggestOutcomeTemplate,type OutcomeNoteTemplate} from '../../data/outcomeNoteTemplate';
import {Icon,type IconName} from '../ui/Icon';
import './project-purpose.css';

const purposeLabels={...templateLabels,management:'项目进展',briefing:'业务汇报'};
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
  return <div className="qp-purpose" role="group" aria-label="项目用途">
    <div><button type="button" className="qp-purpose-auto" disabled={disabled} aria-pressed={!value} onClick={()=>onChange(undefined)}>自动选择</button>
      <strong>{active?purposeLabels[active]:'按资料自动分类'}</strong>
      {!value&&active&&<small>根据目标推荐</small>}
      <p>{active?descriptions[active][1]:'可以先选用途，或在添加资料后由 Agent 建议成果笔记的版式。'}</p>
    </div>
    <div className="qp-purpose-options">
      {(Object.keys(descriptions) as OutcomeNoteTemplate[]).map(key=><button type="button" key={key} disabled={disabled}
        aria-label={purposeLabels[key]} title={descriptions[key][1]} aria-pressed={active===key}
        onClick={()=>onChange(key)}><Icon name={descriptions[key][0]} size={15}/>{purposeLabels[key]}</button>)}
    </div>
  </div>;
}
