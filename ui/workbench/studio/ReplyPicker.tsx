import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {DirectorySearch} from '../../../src/components/ui/DirectorySearch';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {effectsReduced} from '../../../src/components/ui/useReducedEffects';
import {NoteExcerpt} from '../../../src/components/knowledge/NoteExcerpt';
import {NoteFormatChoice} from '../../../src/components/knowledge/NoteFormatChoice';
import {joinExcerpts,noteFormats,type NoteFormat} from '../../../src/data/noteFormatting';
import {resultParts,excerptHeading,excerptSection,excerptRange,type ResultPart} from '../../../src/data/noteResultExcerpts';
import '../work-excerpt.css';
import './reply-picker.css';

type Props={
  title:string;destination:string;body:string;source:string;allowReplace:boolean;stale:boolean;
  busy:boolean;alert:ReactNode;close:()=>void;save:(chosen:string,replace:boolean)=>void;
};
const batch=60;

function Preview({title,body,chosen,format,replace,count}:{
  title:string;body:string;chosen:string;format:NoteFormat;replace:boolean;count:number;
}){
  const previous=useMemo(()=>resultParts(body).slice(-2).map(p=>p.text).join('\n\n'),[body]);
  const preview=useRef<HTMLDivElement>(null),lastCount=useRef(0);
  useLayoutEffect(()=>{
    const last=preview.current?.querySelector<HTMLElement>('.qnp-preview-new .qn-note-excerpt > :last-child');
    const added=lastCount.current<count;
    lastCount.current=count;
    if(!last||!added)return;
    const reduce=effectsReduced();
    last.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduce?'instant':'smooth'});
    if(!reduce)last.animate([{opacity:.35,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:230,easing:'ease-out'});
  },[count]);
  return <div className="qnp-preview" ref={preview} role="region" aria-label="写入预览" tabIndex={0}>
    <article>
      <h3>{title}</h3>
      {!replace&&previous&&<div className="qnp-preview-before"><NoteExcerpt text={previous} inertLinks/></div>}
      <div className="qnp-preview-divider"><span>{replace?'替换本页':'新增内容'}</span></div>
      {chosen?<div className="qnp-preview-new" key={format}><NoteExcerpt text={chosen} inertLinks/></div>:
        <p className="qnp-preview-blank">选中段落，在这里预览排版</p>}
    </article>
  </div>;
}

export function ReplyPicker({title,destination,body,source,allowReplace,stale,busy,alert,close,save}:Props){
  const parts=useMemo(()=>resultParts(source),[source]);
  const [format,style]=useState<NoteFormat>('body');
  const [replace,overwrite]=useState(false);
  const [picked,select]=useState(()=>new Set(parts.length===1?[parts[0].offset]:[]));
  const [query,search]=useState(''),[only,filter]=useState(false);
  const [limit,extend]=useState(batch),[preview,showPreview]=useState(false);
  const list=useRef<HTMLDivElement>(null),anchor=useRef<number>(undefined);
  const term=query.trim().toLowerCase();
  const selected=useMemo(()=>parts.filter(p=>picked.has(p.offset)),[parts,picked]);
  const chosen=useMemo(()=>joinExcerpts(source,selected,format),[source,selected,format]);
  const hits=useMemo(()=>(only?selected:parts).filter(p=>!term||p.text.toLowerCase().includes(term)),[parts,selected,term,only]);
  const all=!!hits.length&&hits.every(p=>picked.has(p.offset));
  const disabled=busy||!chosen.trim();
  const restore=()=>{anchor.current=undefined;extend(batch);if(list.current)list.current.scrollTop=0};
  function setRows(rows:ResultPart[],checked:boolean){
    const next=new Set(picked);
    for(const p of rows)if(checked)next.add(p.offset);else next.delete(p.offset);
    if(!next.size)filter(false);
    select(next);
  }
  function toggle(index:number,range:boolean){
    const row=hits[index],rows=excerptRange(hits,index,range?anchor.current:undefined);
    setRows(rows,!picked.has(row.offset));
    if(rows.length===1)anchor.current=row.offset;
  }
  function focus(index:number){
    if(index>=limit)extend(limit+batch);
    requestAnimationFrame(()=>list.current?.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[index]?.focus());
  }
  function switchPane(){
    const root=list.current?.closest('dialog');
    showPreview(!preview);
    requestAnimationFrame(()=>root?.querySelector<HTMLElement>(preview?'.qnp-pick-search input':'.qnp-preview')?.focus({preventScroll:true}));
  }
  const confirm=()=>{if(!disabled)save(chosen,replace)};
  return <ModalDialog aria-label="摘录回复" className="qn-paper-dialog qnp-pick" onDismiss={close} busy={busy}
    initialFocus=".qnp-pick-search input" onKeyDown={e=>{
      if(e.nativeEvent.isComposing||e.repeat||busy)return;
      if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();confirm()}
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='f'){
        e.preventDefault();showPreview(false);
        const root=e.currentTarget;
        requestAnimationFrame(()=>root.querySelector<HTMLInputElement>('.qnp-pick-search input')?.select());
      }
    }}>
    <header>
      <span className="qnp-pick-icon"><Icon name="bookmark" size={20}/></span>
      <div><h2>摘录到{destination}</h2><p>{stale?'原回复来自另一页或旧版，请核对后再追加。':'原对话保留，选中的内容按原文顺序写入。'}</p></div>
      <DialogCloseButton label="关闭摘录" onClick={close} disabled={busy}/>
    </header>
    <div className="qnp-pick-grid" data-preview={preview||undefined}>
      <section className="qnp-pick-left" aria-label="选择段落">
        <div className="qnp-pick-search">
          <DirectorySearch label="搜索段落" placeholder={'搜索 '+parts.length+' 段内容'} value={query}
            onChange={value=>{search(value);restore()}} onNext={()=>focus(0)}/>
          <button type="button" aria-pressed={only} disabled={busy||!picked.size&&!only}
            onClick={()=>{filter(!only);restore()}}>{only?'显示全部':'只看已选'}</button>
          <button type="button" disabled={busy||!hits.length} onClick={()=>{anchor.current=undefined;setRows(hits,!all)}}>
            {term?all?'取消匹配项':'全选匹配项':all?'取消全选':'全选'}</button>
        </div>
        <div ref={list} className="qnp-pick-list">
          {hits.slice(0,limit).map((p,i)=>{
            const head=excerptHeading(p),group=head&&!term&&!only?excerptSection(hits,i):[];
            const full=group.every(item=>picked.has(item.offset));
            return <div key={p.offset} className="qn-excerpt-row" data-heading={!!head||undefined}>
              <label className="qn-excerpt-part" onMouseDown={e=>{if(e.shiftKey)e.preventDefault()}}>
                <input type="checkbox" disabled={busy} checked={picked.has(p.offset)}
                  aria-label={p.text.includes('|')&&p.text.includes('\n')?'表格 · '+p.text.split('\n')[0].replace(/\|/g,' ').trim():undefined}
                  onKeyDown={e=>{
                    if(e.key==='ArrowUp'||e.key==='ArrowDown'){
                      e.preventDefault();focus(Math.max(0,Math.min(hits.length-1,i+(e.key==='ArrowUp'?-1:1))));
                    }
                  }}
                  onChange={e=>toggle(i,(e.nativeEvent as MouseEvent).shiftKey)}/>
                <span className="qn-part-check" aria-hidden="true"><Icon name="check" size={13}/></span>
                <NoteExcerpt text={p.text} inertLinks/>
              </label>
              {group.length>1&&<button type="button" disabled={busy} title={head?.[2]}
                onClick={()=>{anchor.current=undefined;setRows(group,!full)}}>{full?'取消整节':'选整节'}</button>}
            </div>;
          })}
          {hits.length>limit&&<button className="qn-excerpt-more" type="button" onClick={()=>extend(limit+batch)}>显示更多段落 · 还有 {hits.length-limit} 段</button>}
          {!hits.length&&<p className="qn-excerpt-empty">{term?'没有匹配的段落':'没有可摘录的文字'}</p>}
        </div>
      </section>
      <section className="qnp-pick-right" aria-label="排版预览">
        <div className="qnp-pick-mode"><strong>写入预览</strong><NoteFormatChoice value={format} change={style} disabled={busy}/></div>
        <Preview title={title} body={body} chosen={chosen} count={picked.size} format={format} replace={replace}/>
        <p className="qnp-format-hint" key={format}>{noteFormats[format].hint}</p>
      </section>
    </div>
    {alert}
    <footer>
      <div role="status" aria-live="polite"><span key={picked.size}>已选 <b>{picked.size}</b> 段</span></div>
      {allowReplace?<label><input type="checkbox" checked={replace} onChange={e=>overwrite(e.target.checked)} disabled={busy}/>替换本页正文</label>:
        <small>按住 <kbd>Shift</kbd> 连选多段</small>}
      <button type="button" className="qnp-pick-switch" onClick={switchPane}>{preview?'返回选段':'预览排版'}</button>
      <button type="button" className="qr-primary-action" disabled={disabled} onClick={confirm} aria-keyshortcuts="Meta+Enter Control+Enter">
        {busy?'正在写入…':replace?'确认替换':'追加到'+(destination==='主笔记'?'主笔记':'本页')}
        <Icon name="enter" size={15}/>
      </button>
    </footer>
  </ModalDialog>;
}
