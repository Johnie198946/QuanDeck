import {Icon} from '../../../src/components/ui/Icon';
import {PromptButton} from '../../../src/components/ui/ai/PromptButton';
import type {CaptureAction} from '../../../src/data/studioCapture';

const labels={record:'记下',schedule:'写日程',progress:'写进展',manage:'安排工作',ask:'一起梳理',project:'新建项目',task:'新建任务'} as const;
const hints={record:'直接保存到笔记',schedule:'核对日期和时间',progress:'记录进展，可选日程或项目任务',manage:'核对项目、分工与日程',ask:'交给 Agent 处理',
  project:'核对项目名称和目标',task:'核对所属项目和任务内容'};
// A recognized command changes the one primary label, never the manual menu.
const actions:CaptureAction[]=['record','schedule','progress','manage','ask'];

/** The single visible action matches Enter. Changing a mistaken prediction
 * is local to this draft and cannot itself send or save anything. */
export function CaptureButton({inferred,follow,choice,discovering,busy,pick,submit,media,local,recordOnly}:{
  recordOnly?:boolean;follow?:boolean;
  inferred:CaptureAction;choice?:CaptureAction;media?:boolean;local?:boolean;discovering:boolean;busy:boolean;
  pick:(choice?:CaptureAction)=>void;submit:()=>void;
}){
  const action=choice||inferred;
  const name=follow&&!choice?'设置跟进':local&&action==='ask'?'仅在本机查询':discovering?'探索地点':labels[action];
  const ask=local?'仅在本机查询':hints.ask;
  return <div className="qds-capture-action">
    <PromptButton type="button" className="qr-primary-action" disabled={busy}
      aria-keyshortcuts="Enter" title={(follow&&!choice?'确认条件、材料和 Agent':action==='ask'?ask:hints[action])+'（Enter）'} onClick={submit} glyph="enter" size={14}>
      {busy?'正在打开':name}
    </PromptButton>
    {!recordOnly&&<label className="qds-capture-switch" title="更改本次操作">
      <Icon name="chevron-down" size={14}/>
      <select aria-label="更改本次操作" value={choice||''} disabled={busy}
        onChange={e=>pick(e.target.value as CaptureAction||undefined)}>
        <option value="">自动识别（{follow?'设置跟进':local?ask:labels[inferred]}）</option>
        {actions.filter(key=>!media&&!local||key==='record'||key==='ask').map(key=><option key={key} value={key}>{labels[key]} · {key==='ask'?local?'仅在本机查询':'交给 Agent':key==='manage'?'先核对分工':'不调用 Agent'}</option>)}
      </select>
    </label>}
  </div>;
}
