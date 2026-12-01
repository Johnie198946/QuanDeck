import { feedbackLimit, feedbackOverflow } from './monitorAnnotations';

export function MonitorFeedbackMeter({text,frozen=false}:{text:string;frozen?:boolean}) {
  const size=text.trim().length;
  if (!size) return null;
  const issue=feedbackOverflow(text);
  return <div className="qmr-feedback-meter">
    <details><summary>{frozen?'重试将发送上次的内容':'查看本次提交内容'} · {size} / {feedbackLimit} 字符</summary>
      <pre>{text.trim()}</pre></details>
    {issue&&<p role="status">{issue}</p>}
  </div>;
}
