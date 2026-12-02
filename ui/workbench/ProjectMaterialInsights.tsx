import { useMemo, useState } from 'react';
import type { KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import { cachedMaterialInsight, materialFingerprint, type ProjectMaterialInsight } from '../../src/data/materialInsight';
import type { Snapshot } from '../../src/data/types';
import { desktopHost } from '../../src/integration/desktop';
import { Icon } from '../../src/components/ui/Icon';
import { collectionFile, type ProjectCollectionItem } from './projectSpaceCollectionData';
import { ProjectCollectionFileSample } from './ProjectCollectionFileSample';
import { FormatGlyph, formatsFor } from './collectionPresentation';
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
  const description=cached?.points[0]?.text || cached?.uses[0] || excerpt;
  return <section className="qmi-panel" aria-label="资料解读">
    <div className="qmi-feature">
      <div className="qmi-feature-image" aria-hidden="true">
        <FormatGlyph format={formatsFor(item)[0]}/>
        {image && <ProjectCollectionFileSample source={collectionFile(snapshot.project.id,item,image)}/>}
      </div>
      <header className="qmi-heading">
        <div className="qmi-feature-tags"><span className="qmi-tag"><Icon name="ask-ai" size={12}/>资料解读</span>
          {sourceLabel && <span className="qmi-tag">{sourceLabel}</span>}
          {cached?.category && <span className="qmi-tag qmi-category">{cached.category}</span>}</div>
        <h4>{item.title}</h4>
        {description && <p>{description}</p>}
      </header>
    </div>
    <details className="qmi-expand" open={!cached}>
      <summary><span>{cached?'查看解读详情':'整理资料'}</span><Icon name="chevron-down" size={15}/></summary>
    {cached ? <>
      <div className="qmi-sections">
        {cached.points.length ? <section aria-label="要点">
          <h5><Icon name="list-bullets" size={15}/>要点</h5>
          <ul className="qmi-points">{cached.points.map((point,i)=><li key={i}>
            <p>{point.text}</p>
            <details><summary>原文依据</summary><blockquote>{point.quote}<cite>{point.source}</cite></blockquote></details>
          </li>)}</ul>
        </section> : <p className="qmi-muted">现有内容不足以提炼要点。</p>}
        {!!cached.uses.length && <section className="qmi-applications" aria-label="建议用途">
          <h5><Icon name="bulb" size={15}/>建议用途</h5>
          <ul>{cached.uses.map((use,i)=><li key={i}>{use}</li>)}</ul>
        </section>}
      </div>
      {!!cached.coverage.length && <p className="qmi-muted">{cached.coverage.join(' ')}</p>}
      {cached.retryableFiles && host?.distillProjectMaterial && <button type="button" className="qmi-action" disabled={pending} onClick={()=>void generate()}>
        {pending?'正在读取…':'重试读取附件'}</button>}
    </> : <>
      {excerpt && <><h5><Icon name="pencil" size={15}/>原文摘录</h5><blockquote>{excerpt}</blockquote></>}
      {host?.distillProjectMaterial ? <>
        <p className="qmi-muted">使用本条资料的正文和可读取的附件文字生成分类、要点及建议用途。</p>
        <button type="button" className="qmi-action" disabled={pending} onClick={()=>void generate()}><Icon name="ask-ai" size={14}/>
          {pending?'正在整理…':error?'重试整理':'AI 整理'}</button>
      </> : <p className="qmi-muted">在桌面端连接 Agent 后，可整理这条资料。</p>}
    </>}
    {error && <p role="alert" className="qmi-error">{error}</p>}
    </details>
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
