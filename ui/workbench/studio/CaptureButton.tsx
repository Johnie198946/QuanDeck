import {Icon} from '../../../src/components/ui/Icon';
import {PromptButton} from '../../../src/components/ui/ai/PromptButton';
import type {CaptureAction} from '../../../src/data/studioCapture';

const labels={record:'记下',schedule:'写日程',progress:'写进展',ask:'一起梳理'} as const;
const hints={record:'直接保存到笔记',schedule:'核对日期和时间',progress:'记录进展，可选日程或项目任务',ask:'交给 Agent 处理'};
const actions=Object.keys(labels) as CaptureAction[];

/** The single visible action matches Enter. Changing a mistaken prediction
 * is local to this draft and cannot itself send or save anything. */
export function CaptureButton({inferred,choice,tool,busy,pick,submit}:{
  inferred:CaptureAction;choice?:CaptureAction;tool?:string;busy:boolean;
  pick:(choice?:CaptureAction)=>void;submit:()=>void;
}){
  const action=choice||inferred;
  const name=tool||labels[action];
  return <div className="qds-capture-action">
    <PromptButton type="button" className="qr-primary-action" disabled={busy}
      aria-keyshortcuts="Enter" title={hints[action]+'（Enter）'} onClick={submit} glyph="enter" size={14}>
      {busy?'正在打开':name}
    </PromptButton>
    <label className="qds-capture-switch" title="更改本次操作">
      <Icon name="chevron-down" size={14}/>
      <select aria-label="更改本次操作" value={choice||''} disabled={busy}
        onChange={e=>pick(e.target.value as CaptureAction||undefined)}>
        <option value="">自动识别（{labels[inferred]}）</option>
        {actions.map(key=><option key={key} value={key}>{labels[key]} · {key==='ask'?'交给 Agent':'不调用 Agent'}</option>)}
      </select>
    </label>
  </div>;
}
