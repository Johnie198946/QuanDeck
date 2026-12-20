import {memo,useState} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {type ChatTurn,type Citation,type Proposal,type Target,type ToolCall,toolLabels} from '../../data/chat/catalog';
import {describeChange} from '../../data/chat/settings';
import {reportWithDraft} from '../../data/chat/commands';
import {answerDraft} from '../../data/chat/drafts';
import {sourceLabel} from '../../data/chat/responses';
import {proposalGroup} from '../../state/chatSettings';
import {ReplyResourceLink} from '../results/ReplyResourcePreview';
import {InlineAiStatus} from '../ui/ai/InlineAiStatus';
import {CopyAction} from '../ui/ai/ResponseActions';
import {Icon} from '../ui/Icon';

export type TurnHandlers={
  run:(call:ToolCall,turn:ChatTurn)=>void;go:(target:Target)=>void;
  retry:(turn:ChatTurn)=>void;more:(turn:ChatTurn)=>void;select:(turn:ChatTurn,rows:Citation[])=>void;
  review:(turn:ChatTurn,changes:Proposal[],apply:boolean)=>Promise<void>;
};

type Props=TurnHandlers&{turn:ChatTurn;stage:string;busy:boolean};
function References({rows,go,busy,select}:{rows:Citation[];go:Props['go'];busy:boolean;select:(rows:Citation[])=>void}){
  const [chosen,choose]=useState<string[]>([]);
  const included=rows.filter(row=>chosen.includes(row.id));
  return <details className="qchat-sources">
    <summary><Icon name="bookmark" size={15}/>{rows.length} 条来源<Icon name="chevron-down" size={14}/></summary>
    <div className="qchat-references">
      {rows.map((r,i)=><div key={r.id}>
        <input type="checkbox" aria-label={'选择来源 '+(i+1)} checked={chosen.includes(r.id)} onChange={()=>{
          choose(list=>list.includes(r.id)?list.filter(v=>v!==r.id):[...list,r.id]);
        }}/>
        <button type="button" onClick={()=>go(r.target)}><strong>[{i+1}] {r.title}</strong><small>{sourceLabel(r)}</small>
          {r.excerpt&&<span>{r.excerpt}</span>}</button>
        <button type="button" className="qchat-icon" aria-label={'追问来源 '+(i+1)} title="就此追问" disabled={busy} onClick={()=>select([r])}><Icon name="message" size={15}/></button>
      </div>)}
    </div>
    {!!included.length&&<button type="button" className="qchat-use" disabled={busy} onClick={()=>select(included)}>用选中的 {included.length} 条记录继续</button>}
  </details>;
}
function ChangeGroup({turn,changes,review,busy}:Pick<Props,'turn'|'review'|'busy'>&{changes:Proposal[]}){
  const [saving,save]=useState(false);
  const state=turn.review?.[proposalGroup(changes[0])];
  const done=state==='已保存'||state==='已取消';
  async function respond(apply:boolean){
    if(done||saving)return;
    save(true);
    try{await review(turn,changes,apply)}finally{save(false)}
  }
  return <section className="qchat-change" aria-label="待确认设置">
    {changes.map(c=><div key={c.key}>{describeChange(c)}</div>)}
    {state&&<p role={done?'status':'alert'}>{state}</p>}
    {!done&&<div className="qchat-actions">
      <button type="button" disabled={saving||busy} onClick={()=>void respond(true)}>{saving?'正在保存…':'确认修改'}</button>
      <button type="button" disabled={saving} onClick={()=>void respond(false)}>取消</button>
    </div>}
  </section>;
}
export const ChatTurnView=memo(function ChatTurnView({turn,stage,busy,run,go,select,more,retry,review}:Props){
  const {reply,confirmation}=turn;
  if(confirmation)return <div className="qchat-receipt" role="status"><Icon name="check-circle" size={15}/>{confirmation.label}
    {confirmation.target&&<button type="button" onClick={()=>go(confirmation.target!)}>打开<Icon name="arrow-right" size={13}/></button>}</div>;
  const rows=reply?.citations||[];
  const last=(reply?.offset||0)+rows.length;
  const cases=new Map<string,Proposal[]>();
  for(const c of reply?.changes??[])cases.set(proposalGroup(c),[...cases.get(proposalGroup(c))||[],c]);
  const calls=[...reply?.calls||[]];
  if(reply?.issue&&!calls.some(c=>c.tool==='agents'))calls.push({tool:'agents'});
  if(reply?.query&&(rows.length||reply.provider)){
    const draft=answerDraft(reply);
    if(!calls.some(c=>c.tool==='note'))calls.push({tool:'note',text:draft});
    if(['reference','summary','results','memory','discussions'].includes(reply.query.kind))
      calls.push({tool:'task',text:draft,projectId:reply.query.projectIds?.length===1?reply.query.projectIds[0]:undefined});
    if(reply.query.kind==='agenda')calls.push({tool:'editSchedule'});
    if(reply.query.kind==='reference')calls.push({tool:'project',text:draft});
  }
  const report=reply?.query&&rows.length?reportWithDraft(reply.query,answerDraft(reply)):undefined;
  const retryButton=<button type="button" className="qchat-retry" disabled={busy} onClick={()=>retry(turn)}>重试</button>;
  return <article className="qchat-turn">
    <div className="qchat-question">{turn.question}</div>
    {reply?<div className="qchat-reply">
      <div className="qchat-byline"><span>{reply.provider||'本机'}</span><CopyAction value={()=>reply.answer}/></div>
      <div className="qchat-answer"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
        a:({href,children})=>{
          const index=href?.match(/^#qd-source-(\d+)$/)?.[1];
          const row=index?rows[Number(index)-1]:undefined;
          return row?<button className="qchat-ref" type="button" title={row.title} aria-label={'打开来源 '+index+' '+row.title}
            onClick={()=>go(row.target)}>[{index}]</button>:<ReplyResourceLink href={href}>{children}</ReplyResourceLink>;
        },
        img:({alt})=><span>{alt}</span>,
        table:({children})=><div className="qd-table-scroll" tabIndex={0} role="region" aria-label="回答表格"><table>{children}</table></div>,
      }}>{reply.answer.replace(/\[(\d{1,3})\](?!\()/g,(raw,n)=>rows[Number(n)-1]?'['+n+'](#qd-source-'+n+')':raw)
        .replace(/^• /gm,'- ')}</ReactMarkdown></div>
      {reply.issue&&<p className="qchat-warning">{reply.issue} {retryButton}</p>}
      {reply.warnings.map((warning,i)=><p key={i} className="qchat-warning">{warning}</p>)}
      {[...cases].map(([key,changes])=><ChangeGroup key={key} {...{turn,changes,review,busy}}/>)}
      {!!rows.length&&<References rows={rows} go={go} select={chosen=>select(turn,chosen)} busy={busy}/>}
      <div className="qchat-actions">
        {reply.query&&last<reply.total&&rows.length>0&&<button type="button" disabled={busy} onClick={()=>more(turn)}>继续看其余 {reply.total-last} 条</button>}
        {report&&<button type="button" disabled={busy} onClick={()=>run(report,turn)}>带入{report.period==='week'?'周报':report.period==='month'?'月报':'日报'}</button>}
        {calls.map((call,i)=>calls.findIndex(v=>v.tool===call.tool)===i&&<button key={call.tool} type="button"
          disabled={busy||turn.completed?.includes(call.tool)} onClick={()=>run(call,turn)}>
          {turn.completed?.includes(call.tool)&&<Icon name="check" size={13}/>}
          {call.tool==='reports'&&call.reportDraft?'带入工作汇报':call.tool==='note'&&call.text&&!!reply.query?'保存为笔记':toolLabels[call.tool]}
        </button>)}
      </div>
    </div>:turn.stopped||turn.error?<p className="qchat-warning" role="status">{turn.stopped?'已停止':turn.error} {retryButton}</p>:
      <InlineAiStatus state="thinking" label={stage}/>}
  </article>;
});
