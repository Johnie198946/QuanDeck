import {useState} from 'react';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {OutcomeNoteTemplate} from '../../src/data/outcomeNoteTemplate';
import {briefingAudiences,type BriefingAudience} from '../../src/data/leadershipBriefing';
import {Icon} from '../../src/components/ui/Icon';

export function TemplateSelect({projectId,template,onChange,suggestManagement}:{projectId:string;template:OutcomeNoteTemplate;onChange:()=>void;suggestManagement?:boolean}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const [busy,setBusy]=useState(false);
  async function change(outcomeNoteTemplate:OutcomeNoteTemplate) {
    setBusy(true);
    try {
      const result=await api.updateProject(projectId,{outcomeNoteTemplate});
      if(!result.ok)throw Error(result.message || '模板未保存。');
      await refreshProjects();
      onChange();
    } catch(error){toast(error instanceof Error?error.message:'模板切换失败。','error');}
    finally {setBusy(false);}
  }
  return <><label className="qbr-picker"><Icon name="list-bullets" size={15}/>
    <select aria-label="成果模板" disabled={busy} value={template} onChange={e=>void change(e.target.value as OutcomeNoteTemplate)}>
      <option value="management">项目管理</option>
      <option value="travel">旅行攻略</option>
      <option value="notebook">通用笔记</option>
      <option value="briefing">阶段性业务汇报</option>
      <option value="research">研究笔记</option>
    </select>
  </label>
  {suggestManagement&&<button type="button" disabled={busy} className="qpm-turn-on" onClick={()=>void change('management')}>
    <Icon name="chart" size={15}/>开启项目管理</button>}
  </>;
}

export function BriefingOptions({audience,innovation,disabled,save}:{
  audience:BriefingAudience;innovation:boolean;disabled:boolean;
  save:(settings:{audience?:BriefingAudience;innovation?:boolean})=>void;
}) {
  return <>
    <label className="qbr-picker"><Icon name="user" size={14}/>
      <select aria-label="汇报对象" value={audience} disabled={disabled} onChange={e=>save({audience:e.target.value as BriefingAudience})}>
        {Object.entries(briefingAudiences).map(([key,item])=><option key={key} value={key}>{item.label}</option>)}
      </select>
    </label>
    <label className="qbr-innovation" title="将分析与洞察从 5 分钟调至 6 分钟，重点说明假设验证和继续投入的依据">
      <input type="checkbox" checked={innovation} disabled={disabled} onChange={e=>save({innovation:e.target.checked})}/>创新业务
    </label>
  </>;
}
