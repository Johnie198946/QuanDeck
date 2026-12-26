import { hasSecret } from '../../data/chat/privacy';
import { RuntimeChoice } from '../../../ui/workbench/RuntimeChoice';
import { redactRuntimeText } from '../../data/runtimePresentation';
import { useId, useState } from 'react';
import type { RuntimeRequest, RuntimePermissionOption } from '../../integration/desktop';
import { MarkdownMessage } from './RichMessage';
import { AgentLogo } from '../ui/AgentLogo';
import './runtime-approvals.css';

type RequestControls = {
  requests: RuntimeRequest[]; runId: string; tool?: string; busy: boolean; compact?: boolean; inline?: boolean; optional?:boolean; answerLabel?:string; onSkip?:()=>void;
  onControl: (action: string, payload?: unknown) => Promise<boolean>;
} & ({ inPermissionSettings: true } | { inPermissionSettings?: false; onOpenPermissions: () => void | Promise<void> });

export function RuntimeRequests(props: RequestControls) {
  const { requests, runId, ...controls } = props;
  const [navigationError, setNavigationError] = useState('');
  const permissions = requests.filter(request => request.kind === 'permission');
  const visible = props.inPermissionSettings ? permissions : requests.filter(request => request.kind !== 'permission');
  return <>
    {!props.inPermissionSettings && !!permissions.length && <div className="qd-permission-link">
      <span>有 {permissions.length} 项工具操作等待授权</span>
      <button type="button" className="qd-btn" onClick={() => {
        setNavigationError('');
        Promise.resolve().then(props.onOpenPermissions).catch(() => setNavigationError('无法打开权限设置，请重试。'));
      }}>前往权限设置</button>
      {navigationError && <span role="alert">{navigationError}</span>}
    </div>}
    {visible.map(request => <RuntimeRequestForm {...controls} key={JSON.stringify([runId, request.targetSessionId, request.token || request.id])}
      runId={runId} request={request} />)}
  </>;
}
function RuntimeRequestForm({ request, runId, tool, busy, onControl, compact, inline, optional, answerLabel, onSkip, inPermissionSettings }: { optional?:boolean; answerLabel?:string; onSkip?:()=>void; inline?: boolean; compact?: boolean; inPermissionSettings?: boolean; request: RuntimeRequest; runId: string; tool?: string; busy: boolean; onControl: (action: string, payload?: unknown) => Promise<boolean> }) {
  const fieldGroup = useId();
  const [answers, setAnswers] = useState<Record<string, { selected: string[]; text: string }>>({});
  const [error, setError] = useState('');
  const questions = request.questions ?? [];
  const sourceTool = request.permissionSource || tool || '';
  const permissionOptions: RuntimePermissionOption[] = request.permissionOptions?.filter(option =>
    ['once', 'deny', 'cancel'].includes(option.scope) || sourceTool==='antigravity' && option.scope==='rule') ?? [
    { id: 'legacy-once', scope: 'once', label: '允许本次', description: '历史请求只记录了单次授权。' },
    { id: 'legacy-deny', scope: 'deny', label: '拒绝', description: '不批准当前操作。' },
  ];
  const source = ({ codex: 'Codex', workbuddy:'WorkBuddy', claude: 'Claude', dsh: 'DeepSeek Harness', antigravity: 'Antigravity', hermes: 'Hermes' } as Record<string, string>)[sourceTool] || '源 Agent';
  const respond = (option: RuntimePermissionOption) => onControl('reply', { requestId: request.id, requestToken:request.token, ...(request.permissionOptions ? { approvalOptionId: option.id } : { decision: option.scope === 'once' ? 'allowed-once' : 'rejected' }) });
  const answer = async () => {
    if(optional&&questions.some(q=>!q.isSecret&&(hasSecret(answers[q.id]?.text??'')||
      answers[q.id]?.selected.some(hasSecret)||(answers[q.id]?.text.length??0)>6000))){
      setError('请移除可能的凭据，并将每个回答控制在 6000 字以内。');
      return;
    }
    const blank=(q:typeof questions[number])=>!answers[q.id]?.selected.length&&!answers[q.id]?.text.trim();
    if(optional?questions.every(blank):questions.some(blank)){
      setError(optional?'可以只回答已确定的部分，或选择跳过。':'请填写每个问题后再发送');
      return;
    }
    const value = tool === 'dsh'
      ? { answers: questions.map(q => ({ id: q.id, selected: answers[q.id]?.selected ?? [], ...(answers[q.id]?.text.trim() ? { custom: answers[q.id].text.trim() } : {}) })) }
      : { answers: Object.fromEntries(questions.map(q => [q.id, { answers: [...(answers[q.id]?.selected ?? []), ...(answers[q.id]?.text.trim() ? [answers[q.id].text.trim()] : [])] }])) };
    return onControl('reply', { requestId: request.id, requestToken:request.token, answer: value });
  };
  if (!inline && request.kind!=='permission' && questions.length) {
    return <RuntimeChoice request={request} runId={runId} source={source} busy={busy} answers={answers} setAnswers={setAnswers} submit={answer}/>;
  }
  return <section className="qd-runtime-request" aria-label={request.kind === 'permission' ? '操作授权' : 'Agent 提问'}>
    <h2 className={inPermissionSettings ? 'qd-setting-agent' : undefined}>
      {inPermissionSettings && sourceTool && <AgentLogo agent={{ id:sourceTool, name:source, color:'#64748b' }} size={18} />}
      {request.kind === 'permission' ? `${source} 请求工具授权` : questions.length>1?`${source} 有 ${questions.length} 个问题`:`${source} 有一个问题`}
    </h2>
    {!compact && <p className="qd-approval-origin">{request.kind === 'permission' ? '选择这次操作的授权方式。' : '回复后，任务会继续。'}</p>}<MarkdownMessage text={request.prompt} runId={runId} />
    {request.details && <details><summary>查看操作详情</summary><pre>{redactRuntimeText(request.details)}</pre></details>}
    {!compact && request.targetSessionId && <small>来源会话 {request.targetSessionId}</small>}
    {request.kind === 'permission' ? <>
      {error && <p role="alert" className="qd-runtime-error">{error}</p>}
      <div className="qd-approval-choices" aria-label="源 Agent 提供的授权范围">
        {permissionOptions.filter(option => !['deny', 'cancel'].includes(option.scope)).map(option => <div className="qd-approval-choice" key={option.id}>
          <button type="button" disabled={busy} onClick={() => void respond(option)}><strong>{option.label}</strong><small>{option.description}</small></button>
          {option.rule && <details><summary>{option.detailLabel || `查看要记住的${option.label.includes('网站') ? '网站' : '命令前缀'}`}</summary><pre>{redactRuntimeText(option.rule)}</pre></details>}
        </div>)}
      </div>
      {!permissionOptions.length && <p role="status">此请求没有提供当前版本可处理的选项，请在源 Agent 中查看。</p>}
      <div className="qd-runtime-actions">{permissionOptions.filter(option => ['deny', 'cancel'].includes(option.scope)).map(option => <button key={option.id} type="button" disabled={busy} onClick={() => void respond(option)}>{option.label}</button>)}</div>
    </> : <>
      {questions.map(question => {
        const multi = question.multiSelect;
        return <fieldset key={question.id} disabled={busy}><legend>{question.question || question.title || question.header}</legend>
          {question.options?.map(option => <label className="qd-runtime-option" key={option.label}><input type={multi ? 'checkbox' : 'radio'} name={`${fieldGroup}:${question.id}`} checked={answers[question.id]?.selected.includes(option.label) || false} onChange={event => setAnswers(old => ({ ...old, [question.id]: { text: multi ? old[question.id]?.text ?? '' : '', selected: multi ? event.target.checked ? [...(old[question.id]?.selected ?? []), option.label] : (old[question.id]?.selected ?? []).filter(v => v !== option.label) : [option.label] } }))} /><span>{option.label}{option.isDestructive&&<strong> · 有破坏性的操作</strong>}{option.description && <small>{option.description}</small>}</span></label>)}
          {question.isSecret?<input type="password" autoComplete="off" aria-label={question.question||question.header}
            value={answers[question.id]?.text??''} onChange={event=>setAnswers(old=>({...old,[question.id]:{selected:[],text:event.target.value}}))}/>:
          <textarea aria-label={`${question.question || question.header}：补充回答`} placeholder={optional&&question.options?.length?'也可以自己填写':optional?'还没定可以先留空':'也可以自己填写回答'} rows={optional?1:2} value={answers[question.id]?.text ?? ''} onChange={event => setAnswers(old => ({ ...old, [question.id]: { selected: multi ? old[question.id]?.selected ?? [] : [], text: event.target.value } }))} />}
        </fieldset>;
      })}
      {error && <p className="qd-runtime-error" role="alert">{error}</p>}
      <div className="qd-runtime-actions">
        {onSkip&&<button type="button" className="qd-btn ghost" onClick={onSkip}>{optional?'跳过':'取消回答'}</button>}
        <button type="button" className="primary" disabled={busy || !questions.length} onClick={() => void answer()}>{answerLabel??'发送回答'}</button>
      </div>
    </>}
  </section>;
}
