import {useState} from 'react';
import {inputStamp,taskInputs} from '../../data/ledgerInputs';
import {memoryExcerpt} from '../../data/projectMemoryFacts';
import {Icon} from '../ui/Icon';
import {ProgressBody} from './ProgressBody';
import {type SheetProps,useLedgerWrite} from './LedgerFieldView';

type LinkDraft={id:string;hash:string;expectedRevision:number;selected:Set<string>;pins:Map<string,string>;sources:Set<string>;locator:string;reason:string};
const stamp=(at:string)=>new Date(at).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const authority:Record<string,string>={accepted:'已验收',candidate:'待验收',stale:'需复核',returned:'已退回',historical:'历史版本',
  'confirmed-reply':'回复已确认','unconfirmed-reply':'回复未确认',reference:'参考输出'};

export function LedgerLinks(props:SheetProps & {onTask:(id:string)=>void}){
  const {table,snapshot,entry,pending}=props;
  const [draft,setDraft]=useState<LinkDraft>();
  const {save,notice,change}=useLedgerWrite(props);
  const [filter,setFilter]=useState<string>();
  const [sourceFilter,setSourceFilter]=useState<string>();
  if(!entry)return <>
    <h3>输入与输出</h3><p className="qm-ctx-muted">按任务核对每一轮的材料、回复、交付和验收依据。</p>
    {table.rows.map(row=>{
      const count=row.evidence.filter(out=>!out.stale&&out.manual).length;
      return <button key={row.key} className="ql-open" type="button" onClick={()=>props.onTask(row.key)}>
        <span><strong>{row.title}</strong><small>任务要求 v{row.specRevision}{!!row.inputs.length&&' · '+row.inputs.length+' 条选段与补充'}　{row.evidence.length} 项输出　{count} 项已核对来源</small></span>
        <Icon name="chevron-right" size={15}/></button>;
    })}
    {!table.rows.length && <p>建项资料已登记，尚未创建任务。</p>}
  </>;
  const c=snapshot.collaboration;
  const task=c?.tasks[entry.key];
  function describe(item:NonNullable<SheetProps['entry']>['evidence'][number]['sources'][number]){
    const {id,version,type}=item;
    const label=(item.current?'':'历史版本 · ')+item.label;
    const revision=version!=null?' v'+version:'';
    if(type==='file')return label+' · '+(files([id])||'历史附件');
    if(item.value)return label+revision+' · '+item.value;
    const text=type==='annotation'?c?.taskAnnotations?.find(r=>r.id===id)?.text:
      type==='rule'?c?.decisions.find(r=>r.decisionId+'@'+r.revision===id)?.text:
      type==='requirement'?c?.specs.find(r=>r.id===id)?.goal:
      undefined;
    return label+revision+(text?' · '+memoryExcerpt(text,75):'');
  }
  const trace=entry.coverage.find(row=>row.ref===sourceFilter);
  const outputs=entry.evidence.filter(row=>trace?trace.availableTo.includes(row.id):
    !filter||row.sent.includes(filter)||row.used.includes(filter)||row.changedInputs.includes(filter)||
    row.manual?.inputs.some(i=>i.id===filter)||row.sources.some(r=>r.scope===entry.key&&r.inputId===filter));
  const files=(ids:string[])=>table.files.filter(f=>ids.includes(f.id)).map(f=>f.name).join('、');
  const indices=(ids:string[])=>entry.inputs.flatMap((input,i)=>ids.includes(input.id)?[i+1]:[]).join('、');
  return <>
    <h3>输入与输出</h3>
    <p className="qm-ctx-muted">发送记录说明当时提供了哪些信息。核对采用依据不会改变任务的验收状态。</p>
    <section><h4>任务输入</h4>
      <details open={!entry.inputs.length}>
        <summary>任务要求 v{entry.specRevision} <small>{entry.inputs.length?'查看要求与验收口径':'当前要求'}</small></summary>
        <ProgressBody text={entry.requirement.goal}/>
        {entry.background&&<p>背景 · {entry.background}</p>}
        {entry.delivery&&<p>交付 · {entry.delivery}</p>}
        {entry.criteria.filter(text=>text!==entry.requirement.goal).map((text,i)=><p key={i}>验收 · {text}</p>)}
        {entry.specRevision>1 && <details><summary>初版要求</summary>
          {entry.firstRequirement?<ProgressBody text={entry.firstRequirement.goal}/>:<p>未留存初版要求。</p>}
        </details>}
      </details>
      {entry.inputs.map((input,i)=><details key={input.id}>
        <summary>输入 {i+1}　{input.noteId?'笔记选段':'任务补充'} · {stamp(input.at)} <small>已传递 {input.sentTo.length} 次 · 采用 {input.usedBy.length} 次</small></summary>
        <ProgressBody text={input.text}/>
        {!!input.viaFields.length && <small>通过此条补充的字段或指标采用 · {input.viaFields.length} 项输出</small>}
        {!!input.reviewFor.length && <small className="ql-warn">{input.reviewFor.length} 项对应关系待复核</small>}
        {input.dimensions&&<small>业务字段 v{input.dimensions.revision} · {Object.keys(input.dimensions.values).length} 项，{input.dimensions.metrics.length} 个指标{input.dimensions.replacedBy?' · 已替代':input.dimensions.stale?' · 待复核':''}</small>}
        {!!input.fileIds?.length&&<small>{files(input.fileIds)}</small>}
      </details>)}
    </section>
    {!!entry.coverage.length&&<details className="ql-coverage">
      <summary>从字段、指标和验收项追溯 · {entry.coverage.length} <small>已核对采用 {entry.coverage.filter(f=>f.usedBy.length).length} 项</small></summary>
      <p className="qm-ctx-muted">仅统计留有版本记录的关联。没有记录时，暂时无法判断是否使用。</p>
      {entry.coverage.map(item=><button className="ql-open" type="button" disabled={!!draft} key={item.ref}
        aria-pressed={item.ref===trace?.ref} onClick={()=>{setFilter(undefined);setSourceFilter(trace?.ref===item.ref?undefined:item.ref);}}>
        <span>{describe(item)}<small>{item.scope===entry.key&&item.inputId&&'输入 '+indices([item.inputId])+' · '}
          {item.availableTo.length?'关联 '+item.availableTo.length+' · 采用 '+item.usedBy.length:'暂无关联记录'}
          {!!item.unselectedBy.length&&' · 核对未选 '+item.unselectedBy.length}
          {!!item.pendingFor.length&&' · 待核对 '+item.pendingFor.length}
          {!!item.reviewFor.length&&' · 待复核 '+item.reviewFor.length}</small></span>
        <Icon name={item.ref===trace?.ref?'check':'chevron-down'} size={15}/>
      </button>)}
    </details>}
    <section><div className="qm-ctx-row"><h4>输出 · {outputs.length}</h4>
      {!!entry.inputs.length && <select disabled={!!draft} aria-label="按输入追溯输出" value={filter??''} onChange={e=>{setSourceFilter(undefined);setFilter(e.target.value||undefined);}}>
        <option value="">全部输出</option>{entry.inputs.map((item,i)=><option value={item.id} key={item.id}>输入 {i+1}</option>)}</select>}
    </div>
    {trace&&<button className="ql-text" type="button" disabled={!!draft} aria-label="清除来源筛选" onClick={()=>setSourceFilter(undefined)}>
      {trace.label} <Icon name="close" size={13}/></button>}
    {!outputs.length&&<p className="qm-ctx-muted">{filter||trace?'未找到对应的发送或采用记录。':'尚无公开回复或交付记录。'}</p>}
    {!draft&&notice}
    {outputs.map((out,i)=>{
      const use=draft?.id===out.id?draft:undefined;
      const pin=out.pin;
      const adopted=out.sources.filter(source=>out.usedSources.includes(source.ref));
      const outputText=out.kind==='reply'?snapshot.sessions[out.sessionId??'']?.rounds.find(r=>r.id===out.roundId)?.reply:
        out.artifactId?c?.artifacts.find(a=>a.id===out.artifactId&&a.key===entry.key)?.body:
        snapshot.outputs?.[out.id.slice('output:'.length)]?.body;
      const previous=table.useHistory.filter(v=>v.key===entry.key && v.outputId===out.id).slice(0,-1);
      return <article key={out.id} className="ql-output">
        <div className="qm-ctx-row"><b>{out.kind==='reply'?'公开回复':out.kind==='artifact'?'正式交付':'其他输出'} · {stamp(out.at)}</b>
          <small>{authority[out.authority]??out.authority}</small></div>
        <p>{out.label||'查看交付记录'}</p>
        {outputText&&outputText!==out.label && <details><summary>核对输出原文</summary><ProgressBody text={outputText}/></details>}
        {!!out.sources.length&&<details><summary>关联资料 · {out.sources.length}</summary>
          {out.sources.map(item=><p key={item.ref}>{describe(item)}</p>)}</details>}
        {!!out.changedInputs.length&&<small className="ql-warn">输入内容有变更，当前版本不能作为当时已发送的原文。</small>}
        <dl>
          <div><dt>当时的要求</dt><dd>{[pin&&'目标 v'+pin.goalRevision,pin?.specVersion&&'项目规范 v'+pin.specVersion,
            out.specRevision&&'任务要求 v'+out.specRevision,pin?.rules.length&&pin.rules.length+' 条条件',
            pin?.fieldIds?.length&&pin.fieldIds.length+' 组业务字段'].filter(Boolean).join(' · ')||'版本未留存'}</dd></div>
          <div><dt>已传递</dt><dd>{out.sent.length?'输入 '+indices(out.sent):'无单独输入的传递凭据'}</dd></div>
          <div><dt>核对采用</dt><dd>{out.stale?'版本变化，待复核':!out.manual?'待核对':out.used.length?'输入 '+indices(out.used):adopted.length?'已记录关联资料':'无对应输入'}
            {adopted.map(item=><small key={item.ref}>{describe(item)}</small>)}
            {out.manual?.locator&&<small>输出位置 · {out.manual.locator}</small>}
            {out.manual&&<small>{out.manual.reason} · v{out.manual.revision}</small>}</dd></div>
          {out.fileIds.length>0 && <div><dt>交付文件</dt><dd>{files(out.fileIds)}</dd></div>}
          {!!out.upstreamIds?.length&&<div><dt>前置成果</dt><dd>{out.upstreamIds.map(id=>table.rows.find(row=>row.evidence.some(o=>o.artifactId===id))?.title||'历史来源').join('、')}</dd></div>}
        </dl>
        {!!out.criteria?.length&&<details><summary>验收项 · {out.criteria.filter(c=>c.passed).length}/{out.criteria.length} 通过</summary>
          {out.criteria.map((item,j)=><p key={j}>{item.passed?'通过':'未通过'}　{item.text}</p>)}</details>}
        {!!previous.length&&<details><summary>核对历史 · {previous.length}</summary>{previous.map(r=>
          <p key={r.id}>v{r.revision} · {stamp(r.at)}　{r.reason} {r.locator} <small>{r.inputs.length?'输入 '+indices(r.inputs.map(ref=>ref.id)):'未选输入'} · {r.sources?.length??0} 项关联资料</small></p>)}</details>}
        {use?<form onSubmit={e=>{e.preventDefault();void save('verify_ledger_use',{outputId:use.id,hash:use.hash,
          expectedRevision:use.expectedRevision,sources:[...use.sources],locator:use.locator,inputs:[...use.selected].map(id=>({id,hash:use.pins.get(id)})),reason:use.reason})
          .then(ok=>{if(ok)setDraft(undefined);});}}>
          <fieldset disabled={pending}><legend>实际使用了哪些输入</legend>
            {entry.inputs.map((input,j)=><label key={input.id} className="ql-pick">
              <input type="checkbox" aria-label={'采用输入 '+(j+1)} checked={use.selected.has(input.id)}
                disabled={out.changedInputs.includes(input.id)||!(Date.parse(input.at)<=Date.parse(out.at))}
                onChange={e=>{const chosen=new Set(use.selected);if(e.target.checked)chosen.add(input.id);else chosen.delete(input.id);
                  setDraft({...use,selected:chosen});}}/>
              <span>输入 {j+1}　{memoryExcerpt(input.text,110)||'附件'}{Date.parse(input.at)>Date.parse(out.at)&&'（晚于输出）'}</span>
            </label>)}
            {out.sources.map(item=><label className="ql-pick" key={item.ref}>
              <input type="checkbox" checked={use.sources.has(item.ref)} disabled={!item.current}
                onChange={e=>{const sources=new Set(use.sources);if(e.target.checked)sources.add(item.ref);else sources.delete(item.ref);
                  setDraft({...use,sources});}}/><span>{describe(item)}</span>
            </label>)}
            <label>输出位置<input value={use.locator} maxLength={200} placeholder="可选，如报告第 2 页、报价表第 3 行" onChange={e=>setDraft({...use,locator:e.target.value})}/></label>
            <label>核对依据<textarea rows={2} required maxLength={500} value={use.reason} onChange={e=>setDraft({...use,reason:e.target.value})}
              placeholder={use.selected.size||use.sources.size?'说明采用了哪些事实或数据':'未选输入，请说明没有采用的原因'}/></label>
          </fieldset>
          <footer>{notice}
            <button disabled={pending} type="button" onClick={()=>{setDraft(undefined);props.setEditing(false);}}>取消</button>
            <button disabled={pending||!use.reason.trim()} className="ql-solid" type="submit">保存对应关系</button>
          </footer>
        </form>:task&&!task.archived&&(entry.inputs.length>0||out.sources.length>0||!!out.manual)&&<button disabled={!!draft} type="button" className="ql-text" aria-label={'核对来源 '+(i+1)}
          onClick={()=>{change();setDraft({id:out.id,hash:out.hash,pins:new Map(taskInputs(snapshot,task).map(input=>[input.id,inputStamp(input)])),
            sources:new Set(out.usedSources),locator:out.manual?.locator??'',expectedRevision:out.manual?.revision??0,selected:new Set(out.used),reason:out.stale?'':out.manual?.reason??''});}}>
          <Icon name="link" size={14}/>{out.manual?'修订对应关系':'核对来源'}</button>}
      </article>;
    })}
    </section>
  </>;
}
