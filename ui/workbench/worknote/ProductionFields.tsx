import {editionNames} from '../../../src/data/workEditions';
import type {ProductionBrief} from '../../../src/data/workProduction';
import type {EditionKind} from '../../../src/data/workNote';
import './work-arrangement.css';

export function ProductionFields({value,change,choose=true,requirements=true}:{value:ProductionBrief;change:(value:ProductionBrief)=>void;choose?:boolean;requirements?:boolean}){
  const edit=(patch:Partial<ProductionBrief>)=>change({...value,...patch});
  const study=value.edition==='study';
  const audience=<label>主要给谁看？<input type="text" maxLength={120} placeholder="例如管理层或项目组" value={value.audience} onChange={e=>edit({audience:e.target.value})}/></label>;
  return <>
    <div className="qd-arrange-scope">
      {choose?<label>材料类型<select value={value.edition} onChange={e=>edit({edition:e.target.value as EditionKind})}>
        {Object.entries(editionNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>:audience}
      <label>最终格式<select value={value.format} onChange={e=>edit({format:e.target.value as ProductionBrief['format']})}>
        <option value="html">HTML 网页</option><option value="md">Markdown 文档</option>
      </select></label>
    </div>
    {choose&&audience}
    <label>{study?'希望研究回答什么问题？':'希望对方看完后做什么决定？'}
      <input type="text" maxLength={360} placeholder={study?'写下核心问题和比较范围':'例如确认上线顺序和资源安排'} value={value.goal} onChange={e=>edit({goal:e.target.value})}/></label>
    {requirements&&<label>有哪些必须体现的事实或要求？
      <textarea rows={3} maxLength={1400} value={value.requirements} onChange={e=>edit({requirements:e.target.value})}
        placeholder={study?'时间范围、可信来源、判断标准等，可稍后补充':'讲述时长、关键数据、不能对外的内容等，可稍后补充'}/></label>}
  </>;
}
