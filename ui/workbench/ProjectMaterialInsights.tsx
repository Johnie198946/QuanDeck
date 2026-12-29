import {previewTitle} from './previewText';
import { useMemo, useState } from 'react';
import type { KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import { cachedMaterialInsight, materialFingerprint, type ProjectMaterialInsight } from '../../src/data/materialInsight';
import type { Snapshot } from '../../src/data/types';
import { desktopHost } from '../../src/integration/desktop';
import { Icon } from '../../src/components/ui/Icon';
import { collectionFile, type ProjectCollectionItem } from './projectSpaceCollectionData';
import { ProjectCollectionFileSample } from './ProjectCollectionFileSample';
import { FormatGlyph, materialFormat, formatsFor } from './collectionPresentation';
import { projectMaterialUsage } from './projectMaterialUsage';
import './project-material-insights.css';

interface Props {
  item:ProjectCollectionItem; snapshot:Snapshot; library:KnowledgeLibrary;
  onOpenNote?:(noteId:string)=>void; onOpenTask?:(taskId:string,itemId?:string)=>void;
}

export function ProjectMaterialInsightLabel({library,projectId,item}:{library:KnowledgeLibrary;projectId:string;item:ProjectCollectionItem}) {
  const summary=cachedMaterialInsight(library,projectId,item);
  return summary?.category ? <span className="qmi-tag">{summary.category}</span> : null;
}

const materialDate = new Intl.DateTimeFormat('zh-CN', {month:'long',day:'numeric'});

function KeyPoint({text}:{text:string}) {
  // Keep a short leading clause with its qualifier; long prose stays readable.
  const lead = /^[^，。；：,;:\n]{2,24}(?=[，。；：,;:\n]|$)/u.exec(text)?.[0];
  return <p>{lead ? <><mark className="qmi-point-label">{lead}</mark>{text.slice(lead.length)}</> : text}</p>;
}

function Insight({item,snapshot,library,fingerprint}:Props & {fingerprint:string}) {
  const [pending,setPending]=useState(false),[error,setError]=useState(''),[generated,setGenerated]=useState<ProjectMaterialInsight>();
  const cached=cachedMaterialInsight(library,snapshot.project.id,item) ?? generated;
  const host=desktopHost();
  async function generate() {
    if (!host?.distillProjectMaterial || pending) return;
    setError('');setPending(true);
    try {setGenerated(await host.distillProjectMaterial(snapshot.project.id,item.id,fingerprint));}
    catch(cause){setError(cause instanceof Error?cause.message:'暂时无法整理，请重试。');}
    finally{setPending(false);}
  }
  const raw=item.text.trim().split(/\r?\n/u).find(line=>line.trim() && !/^https?:\/\/\S+$/iu.test(line.trim()))?.trim();
  const excerpt=raw && (raw.length>160 ? raw.slice(0,160)+'…' : raw);
  const image=item.files?.find(file=>file.type.startsWith('image/'));
  const sourceLabel=cached?.provider==='示例解读'?'示例解读':cached ? 'AI 整理 · '+cached.provider : undefined;
  const date = Number.isFinite(Date.parse(item.at)) ? materialDate.format(new Date(item.at)) : undefined;
  return <section className="qmi-panel" aria-label="资料解读" aria-busy={pending}>
    {!!item.files?.length && <header className="qmi-feature">
      <div className="qmi-feature-image" aria-hidden="true">
        <FormatGlyph format={formatsFor(item)[0]} item={item}/>
        {image && <ProjectCollectionFileSample source={collectionFile(snapshot.project.id,item,image)}/>}
      </div>
      <div className="qmi-heading">
        <h4 title={item.title}>{previewTitle(item.title)}</h4>
        <div className="qmi-feature-meta">
          <span><FormatGlyph format={formatsFor(item)[0]} item={item}/>{materialFormat(item)}</span>
          {date && <time dateTime={item.at}>{date}</time>}
        </div>
        {cached?.category && <span className="qmi-tag qmi-category">{cached.category}</span>}
      </div>
    </header>}
    <div className="qmi-sections">
      {!item.files?.length && cached?.category && <span className="qmi-tag qmi-category">{cached.category}</span>}
      {cached ? <>
        <section aria-label="要点">
          <div className="qmi-section-title">
            <h5>要点</h5>
            {sourceLabel && <small><Icon name="ask-ai" size={13}/>{sourceLabel}</small>}
          </div>
          {cached.points.length ? <ul className="qmi-points">{cached.points.map((point,i)=><li key={i}>
            <KeyPoint text={point.text}/>
            <details><summary>原文依据</summary><blockquote>{point.quote}<cite>{point.source}</cite></blockquote></details>
          </li>)}</ul> : <p className="qmi-muted">现有内容不足以提炼要点。</p>}
        </section>
        {!!cached.uses.length && <section className="qmi-applications" aria-label="建议用途">
          <h5><Icon name="bulb" size={16}/>建议用途</h5>
          <ul>{cached.uses.map((use,i)=><li key={i}>{use}</li>)}</ul>
        </section>}
        {!!cached.coverage.length && <p className="qmi-muted">{cached.coverage.join(' ')}</p>}
        {cached.retryableFiles && host?.distillProjectMaterial && <button type="button" className="qmi-action" disabled={pending} onClick={()=>void generate()}>
          {pending?'正在读取…':'重试读取附件'}</button>}
      </> : <>
        {!!item.files?.length && excerpt && <section aria-label="原文摘录"><h5>原文摘录</h5><blockquote>{excerpt}</blockquote></section>}
        <div className="qmi-generate">
          {host?.distillProjectMaterial ? <>
            <p className="qmi-muted">{item.files?.length?'从正文和附件中提取要点，整理可用之处。':'从这条收藏中提取要点，整理可用之处。'}</p>
            <button type="button" className="qmi-action" disabled={pending} onClick={()=>void generate()}><Icon name="ask-ai" size={14}/>
              {pending?'正在整理…':error?'重试整理':'AI 整理'}</button>
          </> : <p className="qmi-muted">在桌面端连接 Agent 后，可整理这条资料。</p>}
        </div>
      </>}
      {error && <p role="alert" className="qmi-error">{error}</p>}
    </div>
  </section>;
}

export function ProjectMaterialInsights(props:Props) {
  const {item,snapshot,library,onOpenNote,onOpenTask}=props;
  const fingerprint=useMemo(()=>materialFingerprint(snapshot.project.id,item),[snapshot.project.id,item]);
  const used=useMemo(()=>projectMaterialUsage(item,snapshot,library),[item,snapshot,library]);
  return <div className="qmi">
    <Insight key={fingerprint} {...props} fingerprint={fingerprint}/>
    <section className="qmi-usage" aria-label="实际引用"><h4><Icon name="link" size={16}/>实际引用</h4>
      {used.length ? <ul>{used.map(use=>{
        const open=use.kind==='task' && onOpenTask ? ()=>onOpenTask(use.id,use.itemId) : use.kind==='note' && onOpenNote ? ()=>onOpenNote(use.id) : undefined;
        return <li key={JSON.stringify([use.kind,use.id,use.itemId])}><small>{use.detail}</small>{open
          ? <button type="button" onClick={open}>{use.title}<Icon name="arrow-right" size={13}/></button> : <span>{use.title}</span>}</li>;
      })}</ul> : <p className="qmi-muted">暂无任务或笔记引用这条资料的记录。</p>}
    </section>
  </div>;
}
