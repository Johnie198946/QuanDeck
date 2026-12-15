import {useEffect,useRef,useState,type ReactNode} from 'react';
import {HtmlPreview} from '../../src/components/runtime/HtmlPreview';
import {Icon} from '../../src/components/ui/Icon';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import type {GuideChapter} from './projectSpaceGuideData';
import {GuideContent} from './ProjectGuideChapter';

type Document=NonNullable<KnowledgeNote['projectBriefing']>['presentation'];
interface Props {
  selected?:string;select:(key?:string)=>void;
  project:Snapshot;
  chapters:GuideChapter[];
  uploaded:Document;
  onSave?:(doc:Document)=>Promise<void>;
  onTurn:(step:number)=>void;
  slides:ReactNode;
  preferSlides:boolean;
}

export function BriefingStage({project,chapters,uploaded,onSave,onTurn,slides,preferSlides,selected,select}:Props) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [drag,dragging]=useState(false);
  const [expanded,expand]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const stage=useRef<HTMLElement>(null);
  const toggle=useRef<HTMLButtonElement>(null);
  const [fallback,setFallback]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const sources=[{value:'slides',label:'图文演示'},...(uploaded?[{value:'upload',label:uploaded.name}]:[]),
    ...chapters.map(c=>({value:'file:'+c.id,label:c.title}))];
  const active=sources.find(source=>source.value===selected)?.value ??
    (uploaded?'upload':preferSlides||!chapters.length?'slides':'file:'+chapters[0].id);
  const chapter=chapters.find(c=>active==='file:'+c.id);
  const isSlides=active==='slides';
  useEffect(()=>{
    const change=()=>{
      const full=!!stage.current && document.fullscreenElement===stage.current;
      expand(full);
      if(!document.fullscreenElement) toggle.current?.focus({preventScroll:true});
    };
    document.addEventListener('fullscreenchange',change);
    return ()=>document.removeEventListener('fullscreenchange',change);
  },[]);
  useEffect(()=>{
    if(!fallback)return;
    const modal=dialog.current!;
    modal.showModal();
    toggle.current?.focus();
    return ()=>modal.close();
  },[fallback]);
  async function fullscreen() {
    if(fallback){
      setFallback(false);expand(false);
      requestAnimationFrame(()=>toggle.current?.focus({preventScroll:true}));
      return;
    }
    if(expanded){await document.exitFullscreen();return;}
    toggle.current?.focus({preventScroll:true});
    try {await stage.current!.requestFullscreen();}
    catch {setFallback(true);expand(true);}
  }
  async function importFile(file:File) {
    if(!onSave||busy)return;
    setBusy(true);setError('');
    try {
      if(!/\.html?$/i.test(file.name)||file.size>2*1024*1024)throw Error('请选择 2 MB 以内的单个 HTML 文件。');
      const html=await file.text();
      if(!/<(?:body|main|h[1-6]|div|p|span|ul|ol|table|article|section|img|details|figure|strong|a|header|footer|pre)\b/i.test(html)||html.includes('\0'))throw Error('文件没有可显示的 HTML 内容。');
      await onSave({name:file.name,html});select('upload');
    } catch(cause){setError(cause instanceof Error?cause.message:'无法读取 HTML。');}
    finally {setBusy(false);}
  }
  const content=<section className="qbr-stage" ref={stage} aria-label="汇报演示" data-full={expanded||undefined} data-drag={drag||undefined}
    onDragOver={event=>{if(onSave&&event.dataTransfer.types.includes('Files')){event.preventDefault();dragging(true);}}}
    onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))dragging(false);}}
    onDrop={event=>{event.preventDefault();dragging(false);const file=event.dataTransfer.files[0];if(file)void importFile(file);}}
    onKeyDown={e=>{
      if(e.key==='Escape'&&expanded){e.stopPropagation();e.preventDefault();void fullscreen();return;}
      if(!isSlides || e.target instanceof HTMLSelectElement || e.altKey||e.ctrlKey||e.metaKey)return;
      if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();onTurn(e.key==='ArrowLeft'?-1:1);}
    }}>
    <header className="qbr-stage-tools">
      {sources.length===1?<strong><Icon name="play" size={15}/>图文演示</strong>:<label className="qbr-picker"><Icon name="play" size={14}/>
        <select value={active} aria-label="演示内容" onChange={event=>select(event.target.value)}>
          {sources.map(source=><option key={source.value} value={source.value}>{source.label}</option>)}
        </select></label>}
      {!expanded && onSave && <>
        <input ref={input} type="file" aria-label="导入 HTML" hidden accept=".htm,.html,text/html" onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';if(file)void importFile(file);
        }}/>
        <button type="button" className="qsg-inline-action" disabled={busy} title="选择或拖入 2 MB 以内的 HTML 文件" onClick={()=>input.current?.click()}>
          <Icon name="attachment" size={15}/>{busy?'读取中…':uploaded?'替换 HTML':'导入 HTML'}</button>
        {uploaded && active==='upload' && <button className="qbr-round" type="button" title="移除导入的 HTML" aria-label="移除导入的 HTML" disabled={busy} onClick={async()=>{
          setBusy(true);
          try {await onSave(undefined);select(undefined);setError('');}
          catch(cause){setError(cause instanceof Error?cause.message:'移除失败。');}
          finally{setBusy(false);}
        }}><Icon name="trash" size={15}/></button>}
      </>}
      <button type="button" className="qbr-round" aria-label={expanded?'退出全屏':'全屏演示'} ref={toggle} title={expanded?'退出全屏':'全屏演示'} onClick={()=>void fullscreen()}>
        <Icon name={expanded?'contract':'expand'} size={16}/></button>
    </header>
    {error && <p role="alert">{error}</p>}
    {isSlides?slides:<div className="qbr-document">
      {chapter?<GuideContent key={chapter.id} template="briefing" chapter={chapter} snapshot={project} text={chapter.text}/>:
        uploaded && <HtmlPreview html={uploaded.html} name={uploaded.name}/>}
    </div>}
  </section>;
  return fallback?<dialog ref={dialog} className="qbr-fallback" aria-label="汇报演示" onCancel={e=>{
    e.preventDefault();void fullscreen();
  }}>{content}</dialog>:content;
}
