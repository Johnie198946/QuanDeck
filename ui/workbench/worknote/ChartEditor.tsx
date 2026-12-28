import {WorkChartImage} from '../../../src/components/knowledge/WorkChartImage';
import {chartNames,chartSeries,type ChartKind,type WorkChart} from '../../../src/data/workChart';
import type {Block} from './model';
import {I} from './common';
import './chart-editor.css';

export function ChartEditor({block,spec,editing,toggle,change}:{
 block:Block;spec:WorkChart;editing:boolean;toggle:(v:boolean)=>void;change:(v:Block)=>void;
}){
 const cells=block.cells||[],valid=!!chartSeries(cells,spec);
 const update=(values:Partial<WorkChart>)=>change({...block,chart:{...spec,...values}});
 return <div className="chartEditor">
   <div className="chartTools">
     <div role="group" aria-label="图表类型" data-segment-control="">
       {(Object.keys(chartNames) as ChartKind[]).map(kind=><button key={kind} aria-pressed={kind===spec.kind}
         type="button" onClick={()=>update({kind})}>{chartNames[kind]}</button>)}
     </div>
     {!editing&&spec.unit&&<small>单位 · {spec.unit}</small>}
     <button type="button" aria-expanded={editing} onClick={()=>toggle(!editing)}>
       <I n={editing?'check':'table'} size={14}/>{editing?'收起数据':'编辑数据'}
     </button>
   </div>
   {valid?<div className="chartPlot"><WorkChartImage cells={cells} title={block.text} spec={spec}/></div>:
     <p role="status">请填写两列表头和 2 至 14 行数据。第一列是不同的名称，第二列只填数字。{spec.kind==='pie'?'饼图需为同一整体的非负构成，百分比合计应为 100。':''}</p>}
   {editing?<div className="chartFields">
     <label>单位<input maxLength={20} value={spec.unit} placeholder="如 万元" onChange={e=>update({unit:e.target.value})}/></label>
     <label>来源<input maxLength={160} value={spec.source} placeholder="资料名称、时间或引用编号" onChange={e=>update({source:e.target.value})}/></label>
     <label>图注<input maxLength={200} value={spec.caption} placeholder="这组数据说明了什么？" onChange={e=>update({caption:e.target.value})}/></label>
     <button type="button" onClick={()=>change({...block,chart:undefined})}>只保留表格</button>
   </div>:<>{spec.caption&&<p>{spec.caption}</p>}{spec.source&&<small>来源 · {spec.source}</small>}</>}
 </div>;
}
