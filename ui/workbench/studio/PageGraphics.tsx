
import {useMemo,useRef,useState} from 'react';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {Icon} from '../../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {desktopHost} from '../../../src/integration/desktop';
import {illustratedPage,manuscriptAccent} from '../../../src/data/slideGraphic';
import {pageGraphic,replyGraphics,staticSvg,svgLimit,svgUrl} from '../../../src/data/pageGraphics';
import type {PageGraphic} from '../../../src/data/notePages';
import {pageLabel} from '../../../src/data/notePages';
import {sameNotebook} from '../../../src/data/chat/handoff';
import {noteResultFiles} from '../../../src/data/projections/noteResultFiles';
import type {WorkDocument} from '../../../src/data/projections/noteWork';
import type {PageControls} from './useNotePages';
import {useSidebar} from './StudioInspector';

function PictureActions({graphic}:{graphic:PageGraphic}){
  const {toast}=useWorkdeck();
  return <>
    <button type="button" onClick={()=>void navigator.clipboard.writeText(graphic.source)
      .then(()=>toast('已复制 SVG 源码'),()=>toast('未能复制，请下载 SVG。','error'))}>
      <Icon name="copy" size={14}/>复制源码</button>
    <a href={svgUrl(graphic.source)} download={graphic.name.replace(/[\\/:*?"<>|]/g,'-')+'.svg'}><Icon name="external" size={14}/>下载 SVG</a>
  </>;
}

export function PagePictures({book,main}:{book:PageControls;main?:boolean}){
  const data=book.note.pageBook;
  const ids=main?data?.mainGraphics:book.page?.graphics;
  const rows=useMemo(()=>ids?.flatMap(id=>{
    const graphic=data?.graphics?.find(g=>g.id===id);
    return graphic&&staticSvg(graphic.source)?[graphic]:[];
  }),[ids,data?.graphics]);
  if(!rows?.length)return null;
  return <div className={'qnp-pictures'+(main?' main':'')} aria-label="本页插图">
    {rows.map(graphic=><figure key={graphic.id}>
      <button type="button" className="qnp-image" aria-label={'查看 '+graphic.name}
        onClick={()=>book.open({kind:'graphics',initial:graphic})}><img src={svgUrl(graphic.source)} alt={graphic.name}/></button>
      <figcaption><strong>{graphic.name}</strong><PictureActions graphic={graphic}/>
        <button type="button" aria-label={'从本页移除 '+graphic.name} title="从本页移除，保留在素材库"
          onClick={()=>void book.apply({kind:'unpin',id:main?undefined:book.page?.id,graphicId:graphic.id}).catch(book.fail)}>
          <Icon name="close" size={14}/></button>
      </figcaption>
    </figure>)}
  </div>;
}

type Choice=PageGraphic&{origin:string};
export function GraphicDrawer({book,initial}:{book:PageControls;initial?:PageGraphic}){
  const {toast}=useWorkdeck();
  const side=useSidebar();
  const {note,page}=book;
  const [imported,keep]=useState<PageGraphic[]>(()=>initial?[initial]:[]);
  const [selected,pick]=useState(initial?.id);
  const [error,warn]=useState('');
  const [busy,wait]=useState(false);
  const [text,change]=useState('');
  const [adding,add]=useState(false);
  const upload=useRef<HTMLInputElement>(null);
  const close=()=>book.open(undefined);
  const target=page?pageLabel(book.index+1):'主笔记';
  const accent=useMemo(()=>manuscriptAccent(note.pageBook),[note.pageBook]);
  const suggestion=useMemo(()=>page&&illustratedPage(page,accent),[page,accent]);
  const {items,files}=useMemo(()=>{
    const choices=new Map<string,Choice>(),docs=new Map<string,WorkDocument>();
    function include(g:PageGraphic,origin:string){
      if(!choices.has(g.id))choices.set(g.id,{...g,origin});
    }
    const shelf=note.pageBook?.graphics?.filter(g=>staticSvg(g.source))??[];
    const pins=page?.graphics??(!page?note.pageBook?.mainGraphics:undefined);
    for(const g of imported)if(staticSvg(g.source))include(g,'本次选择');
    for(const g of shelf)if(pins?.includes(g.id))include(g,'本页已用');
    if(suggestion)include(suggestion,'随文预览');
    for(const g of shelf)include(g,'已收藏');
    for(const turn of [...note.studio?.turns??[]].reverse()){
      if(!note.studio||!turn.result||turn.stopped||turn.dismissed||turn.feedback==='down'||!sameNotebook(note.studio,turn))continue;
      const owner=turn.page&&book.pages.find(p=>p.id===turn.page?.id);
      if(turn.page&&!owner)continue;
      const name=owner?.title||turn.question.trim().slice(0,38)||'对话图形';
      for(const g of replyGraphics(turn.result.work?.answer||turn.result.shape.answer||'',name))
        include(g,owner&&owner===page&&owner.version===turn.page?.version?'本页回复':'对话');
    }
    for(const group of side?.activity?.groups??[])for(const row of group.rows){
      if(!row.latest)continue;
      for(const g of replyGraphics(row.material?.text||row.latest.text,row.title))include(g,'任务');
      const addFile=(doc:WorkDocument)=>{
        const key=JSON.stringify([doc.runId,doc.path]);
        if(/\.svg$/i.test(doc.path)&&!docs.has(key))docs.set(key,doc);
      };
      row.files?.forEach(addFile);
      for(const previous of row.history??[]){
        for(const g of replyGraphics(note.receiptEdits?.[previous.id]??previous.text,row.title))include(g,'历史回复');
        noteResultFiles(group.snapshot,previous).forEach(addFile);
      }
    }
    for(const g of replyGraphics(note.body,note.title))include(g,'主笔记');
    for(const p of book.pages)for(const g of replyGraphics(p.body,p.title))include(g,'子页');
    const rank=['本页回复','随文预览','本页已用','已收藏','本次选择'];
    const order=(g:Choice)=>rank.includes(g.origin)?rank.indexOf(g.origin):rank.length;
    return {items:[...choices.values()].sort((a,b)=>order(a)-order(b)),files:[...docs.values()]};
  },[note,imported,side?.activity,book.pages,page,suggestion]);
  const graphic=items.find(g=>g.id===selected)??items[0];
  const used=graphic&&(page?page.graphics:note.pageBook?.mainGraphics)?.includes(graphic.id);
  const diagram=!!graphic&&graphic.id===suggestion?.id;
  const replace=diagram&&!!page?.diagram&&!used;
  const saved=graphic&&note.pageBook?.graphics?.some(g=>g.id===graphic.id);
  const pinned=graphic&&(note.pageBook?.mainGraphics?.includes(graphic.id)||note.pageBook?.items.some(p=>p.graphics?.includes(graphic.id)));
  async function perform(job:()=>Promise<void>){
    if(busy)return;
    wait(true);warn('');
    try{await job()}catch(e){warn(e instanceof Error?e.message:'未能读取或保存图形。')}
    finally{wait(false)}
  }
  function checked(source:string,name:string){
    const g=pageGraphic(source,name);
    if(!g)throw Error('「'+name+'」无法使用。请选择带 viewBox 的静态 SVG，不能含脚本、外链、样式表或嵌入网页。');
    return g;
  }
  function receive(source:string,name:string){
    const g=checked(source,name);
    keep(existing=>[g,...existing.filter(row=>row.id!==g.id)]);
    pick(g.id);add(false);change('');
  }
  async function read(file:WorkDocument){
    const data=await desktopHost()?.previewRunAttachment?.(file.runId,file.path);
    if(!data||data.kind!=='image'||data.mime!=='image/svg+xml')throw Error('未能从该任务读取 SVG。');
    receive(new TextDecoder().decode(data.bytes),file.name);
  }
  async function choose(batch:File[]){
    if(batch.some(file=>file.size>svgLimit))throw Error('请选择每张 512 KB 以内的静态 SVG。');
    if(batch.reduce((n,f)=>n+f.size,0)>8*1024*1024)throw Error('这批图片超过 8 MB，请分批选择。');
    const graphics=await Promise.all(batch.map(async file=>checked(await file.text(),file.name)));
    const unique=new Map(graphics.map(g=>[g.id,g]));
    keep(existing=>[...unique.values(),...existing.filter(g=>!unique.has(g.id))]);
    pick(graphics[0].id);add(false);change('');
  }
  const unsaved=imported.filter(g=>!note.pageBook?.graphics?.some(saved=>saved.id===g.id));
  async function save(libraryOnly:boolean){
    if(!graphic)return;
    await book.apply(libraryOnly?{kind:'collect',graphics:[graphic]}:{kind:'pin',graphic,id:page?.id,diagram});
    toast(libraryOnly?'已收藏到本篇素材库':replace?'已更新本页配图，旧图保留在素材库':'已放入'+target);
    if(!libraryOnly)close();
  }
  return <ModalDialog className="qnp-dialog qnp-drawer" aria-label="SVG 素材库" busy={busy} onDismiss={close} dismissOnBackdrop>
    <header><div><h2>SVG 素材库</h2><small>{target}{page&&' · '+page.title}</small></div><DialogCloseButton label="关闭素材库" onClick={close} disabled={busy}/></header>
    <div className="qnp-drawer-tools">
      <input hidden ref={upload} type="file" multiple accept=".svg,image/svg+xml" onChange={e=>{
        const batch=Array.from(e.target.files??[]);e.target.value='';if(batch.length)void perform(()=>choose(batch));
      }}/>
      <button type="button" disabled={busy} onClick={()=>upload.current?.click()}><Icon name="plus" size={14}/>导入 SVG</button>
      <button type="button" aria-expanded={adding} onClick={()=>add(!adding)}>粘贴源码</button>
      <button type="button" disabled={busy} onClick={()=>{
        close();
        side?.chat();
        const style='主色用 '+accent+'，保留可编辑的文字和分组。';
        requestAnimationFrame(()=>book.compose.current?.(page?
          '按当前页的结论和画面提示，画一张透明底的 SVG 素材，供我放入 PPT。'+style+'只画核心关系，省去页眉和页码，缺少依据的数据不画。':
          '请根据已讨论的内容，画一张可编辑的 16:9 SVG。'+style));
      }}><Icon name="ask-ai" size={14}/>让 Agent 画{page?'本页':'图'}</button>
    </div>
    <div className="qnp-body">
      {unsaved.length>1&&<div className="qnp-caption">
        待收藏 · {unsaved.length} 张
        <button type="button" disabled={busy} onClick={()=>void perform(async()=>{
          await book.apply({kind:'collect',graphics:unsaved});toast('已收藏 '+unsaved.length+' 张素材');
        })}>全部收藏到本篇</button></div>}
      {adding&&<div className="qnp-add-source">
        <textarea value={text} autoFocus rows={5} onChange={e=>change(e.target.value)} aria-label="SVG 源码" placeholder="粘贴完整的 <svg>…</svg>"/>
        <button className="qr-primary-action" type="button" disabled={busy||!text.trim()} onClick={()=>void perform(async()=>receive(text,page?.title||'粘贴的图形'))}>预览图形</button>
      </div>}
      {graphic&&<figure className="qnp-showcase">
        <img src={svgUrl(graphic.source)} alt={graphic.name}/>
        <figcaption><strong title={graphic.name}>{graphic.origin==='随文预览'?'随文预览 · '+graphic.name.split(' · ').at(-1):graphic.name}</strong><PictureActions graphic={graphic}/></figcaption>
      </figure>}
      {items.length>1&&<div className="qnp-grid" role="group" aria-label="选择素材">
        {items.map(g=><button key={g.id} type="button" aria-pressed={graphic?.id===g.id} title={g.name}
          onClick={()=>{pick(g.id);warn('')}}>
          <img alt="" loading="lazy" src={svgUrl(g.source)}/><span><small>{g.origin}</small>{g.name}</span>
        </button>)}
      </div>}
      {!!files.length&&<section className="qnp-file-list"><h3>任务附件</h3>{files.map(file=>
        <button key={JSON.stringify([file.runId,file.path])} type="button" disabled={busy} onClick={()=>void perform(()=>read(file))}>
          <Icon name="picture" size={16}/>{file.name}<Icon name="chevron-right" size={14}/></button>)}</section>}
      {!items.length&&!files.length&&!adding&&<div className="qnp-empty">
        <Icon name="picture" size={30}/><strong>这篇笔记还没有 SVG</strong>
        <p>{page?'写下两到五条要点，或用「画面：收集 → 审核 → 发布」描述流程，就能在这里预览。':'各页选用、收藏的图和本篇对话、任务中的 SVG 都能在这里找到。'}</p>
      </div>}
    </div>
    {error&&<p role="alert" className="qnp-issue">{error}</p>}
    {graphic&&<footer>
      {saved?(!pinned&&<button type="button" disabled={busy} onClick={()=>void perform(async()=>{
        await book.apply({kind:'forget',graphicId:graphic.id});keep(old=>old.filter(g=>g.id!==graphic.id));
      })}>取消收藏</button>):<button type="button" disabled={busy} onClick={()=>void perform(()=>save(true))}>收藏到本篇</button>}
      <button className="qr-primary-action" type="button" disabled={busy||used} onClick={()=>void perform(()=>save(false))}>
        {used?'本页已使用':replace?'更新本页配图':'放入'+target}</button>
    </footer>}
  </ModalDialog>;
}
