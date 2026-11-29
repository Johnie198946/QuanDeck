import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { InspirationNode } from '../../data/inspirationCanvas';
import { methodSourceUrl, type CanvasFilterItem, type CanvasMethodResult } from '../../data/canvasMethod';
import './canvas-result.css';

export type ResultCard = NonNullable<InspirationNode['resultCard']>;
const labels = {running:'运行中', idle:'待运行', failed:'运行失败', blocked:'待补资料',
  pending:'待核实', partial:'部分已核实', empty:'无符合项', complete:'已完成'};

function resultState(card:ResultCard, running:boolean) {
  if (running) return 'running';
  if (card.failure) return 'failed';
  const platforms=card.result?.hotelEvidence;
  if (platforms?.length && card.result?.status !== 'blocked') {
    const decided=new Set(platforms.filter(item => item.status==='read' && (item.verdict==='matched' || item.verdict==='excluded'))
      .map(item => item.platform));
    if (!decided.size) return 'pending';
    return decided.size===3 ? 'complete' : 'partial';
  }
  if (card.result?.status==='partial' && card.result.filtered?.matched===0 && card.result.filtered.unknown>0) return 'pending';
  return card.result ? card.result.status || 'complete' : 'idle';
}

export function resultGlance(card:ResultCard, running:boolean) {
  const state = resultState(card,running);
  if (state==='failed') return card.failure!.message;
  if (state==='idle') return card.expectation || '连接方法后运行画布';
  if (state==='running') return '正在处理输入资料…';
  const result = card.result!;
  if (result.hotelEvidence?.length) {
    const n = result.hotelEvidence.filter(item => item.status === 'read').length;
    return '已读取 ' + n + ' / ' + result.hotelEvidence.length + ' 个平台页面';
  }
  if (result.filtered && state!=='blocked') {
    return result.filtered.matched + ' 项符合' + (result.filtered.unknown ? ' · '+result.filtered.unknown+' 项待核实' : '');
  }
  return result.text;
}

export function CanvasResultPreview({card,running}:{card:ResultCard;running:boolean}) {
  const state=resultState(card,running);
  const summary=card.result?.filtered;
  const preview=state!=='blocked' && state!=='failed' && state!=='running' && summary?.items[0];
  return <span className="qd-canvas-result-preview" aria-live="polite">
    <span className="qd-canvas-result-state" data-state={state}>{labels[state]}</span>
    <span className="qd-canvas-result-excerpt">{resultGlance(card,running)}</span>
    {preview && <span className="qd-canvas-result-first">{preview.name}</span>}
  </span>;
}

function ResultSource({source,cardTitle}:{source:string; cardTitle:(id:string)=>string|undefined}) {
  const url=methodSourceUrl(source);
  if (url) {
    const parsed=new URL(url);
    const place=parsed.pathname.match(/\/maps\/place\/([^/]+)/)?.[1];
    let label=parsed.hostname;
    if (place) {
      try {label=decodeURIComponent(place.replace(/\+/g,' '));} catch { /* Keep the hostname. */ }
    }
    return <a href={url} target="_blank" rel="noreferrer" aria-label={'查看来源 '+label}>{label} ↗</a>;
  }
  return source.startsWith('node:') ? <span>{cardTitle(source.slice(5)) || '已移除的输入卡'}</span> : null;
}

function Markdown({text}:{text:string}) {
  return <div className="qd-result-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={methodSourceUrl}
    components={{a:({href,children})=>href ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>,
      img:({alt})=><span>{alt}</span>}}>{text}</ReactMarkdown></div>;
}

function ItemList({items,pending=false,cardTitle}:{items:CanvasFilterItem[];pending?:boolean;cardTitle:(id:string)=>string|undefined}) {
  return <ul className="qd-canvas-result-list" aria-label={pending?'待核实的结果':'符合条件的结果'}>{items.map((item,i)=><li key={i}>
    <strong>{item.name}</strong>
    {!!item.facts.length && <span>{pending?'待核实 · ':''}{item.facts.join(' · ')}</span>}
    {item.source && <small><ResultSource source={item.source} cardTitle={cardTitle}/></small>}
  </li>)}</ul>;
}

function Delivery({result,cardTitle}:{result:CanvasMethodResult;cardTitle:(id:string)=>string|undefined}) {
  const filtered=result.filtered;
  if (result.hotelEvidence?.length) {
    const labels = {booking:'Booking', agoda:'Agoda', trip:'Trip.com'} as const;
    const states = {read:'已读取', unconfirmed:'身份待核实', unavailable:'暂未取得'} as const;
    const verdicts = {matched:'符合条件', excluded:'不符合', unknown:'待核实'} as const;
    const notices = result.text.split('\n').filter(line => /^(尚未指定入住|本次仅完成本地核对|Agent 未交回补充说明)/.test(line));
    return <div className="qd-hotel-evidence" aria-label="分平台核实结果">
      {notices.map((line,i) => <p key={i}>{line}</p>)}
      {result.hotelEvidence.map(item => <section key={item.platform}>
        <header><strong>{labels[item.platform]}</strong><small>{item.status === 'read' ? verdicts[item.verdict ?? 'unknown'] : states[item.status]}</small></header>
        {item.status === 'read' && <dl>{([['房价', item.price], ['温泉',item.onsen], ['含早',item.breakfast]] as const)
          .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ? <details>
              <summary>{item.verdict==='matched' ? '符合 · 查看原文' : item.verdict==='excluded' ? '查看原文' : '待核实 · 查看原文'}</summary>
              <q>{value}</q>
            </details> : '待核实'}</dd></div>)}</dl>}
        {item.reason && <p>{item.reason}</p>}
        {item.url && methodSourceUrl(item.url) && <a href={item.url} target="_blank" rel="noreferrer">打开{labels[item.platform]}页面 ↗</a>}
      </section>)}
    </div>;
  }
  return <>
    {filtered && result.status!=='blocked' ? <>
      <div className="qd-canvas-result-count"><b>{filtered.matched}</b> 项符合<span>共检查 {filtered.total} 项</span></div>
      {!!filtered.conditions.length && <ul className="qd-canvas-result-rules" aria-label="本次筛选条件">{filtered.conditions.map((rule,i)=><li key={i}>{rule}</li>)}</ul>}
      {result.text && <Markdown text={result.text}/>}
      {!!filtered.items.length && <ItemList items={filtered.items} cardTitle={cardTitle}/>}
      {!!filtered.pendingItems?.length && <details className="qd-canvas-result-pending"><summary>待核实 · {filtered.unknown}</summary>
        <ItemList items={filtered.pendingItems} cardTitle={cardTitle} pending/></details>}
    </> : <Markdown text={result.text}/>}
    {!!result.sources.length && <details className="qd-canvas-result-sources"><summary>来源 · {result.sources.length}</summary>
      <ul>{result.sources.map((source,i)=><li key={i}><ResultSource source={source} cardTitle={cardTitle}/></li>)}</ul></details>}
  </>;
}

export function CanvasResultContent({card,running,cardTitle,openInput,retry}:{card:ResultCard;running:boolean;
  cardTitle:(id:string)=>string|undefined;openInput:(id:string)=>void;retry:()=>void}) {
  const state=resultState(card,running);
  const result=card.result;
  const at=card.failure?.at || result?.at;
  return <section className="qd-canvas-result-content" aria-label="运行结果" aria-busy={running}>
    <header><strong className="qd-canvas-result-state" data-state={state}>{labels[state]}</strong>
      {!running && at && <time dateTime={at}>{new Date(at).toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>}</header>
    {state==='idle' && <p>运行后在这里查看结果。</p>}
    {running && <p role="status">正在处理输入资料…</p>}
    {state==='failed' && <p role="alert">{card.failure?.message}</p>}
    {!running && !card.failure && result && <Delivery result={result} cardTitle={cardTitle}/>}
    {!running && (state==='blocked' || state==='failed') && <div className="qd-canvas-result-actions">
      {state==='blocked' && result?.inputId && cardTitle(result.inputId) && <button onClick={()=>openInput(result.inputId!)}>补充来源</button>}
      <button onClick={retry}>重新运行</button></div>}
    {state==='failed' && result && <details className="qd-canvas-result-previous"><summary>上次运行结果</summary><Delivery result={result} cardTitle={cardTitle}/></details>}
  </section>;
}
