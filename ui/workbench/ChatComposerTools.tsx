import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { fileSize, removeOutputFile } from '../../src/data/outputFiles';
import { MaterialFileBody, downloadMaterialFile } from './MaterialPreview';
import { chatLink, materialId, materialName, saveChatFile, type ChatMaterial } from './chatMaterials';

import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {analysisNoteId} from './projectAnalysisNotes';
import {changeChatDraftMaterial,type ChatNote} from './projectChatStore';
import type {WorkbenchFileOwner} from '../../src/data/workbenchTaskBrief';

export function useChatMaterials(project:string) {
  const {library}=useKnowledgeLibrary();
  const note=library.notes.find(n=>n.id===analysisNoteId(project)) as ChatNote|undefined;
  return {items:note?.projectChatDraftMaterials??[],add:async(entry:ChatMaterial)=>{
    try {await changeChatDraftMaterial(project,entry);}
    catch(error){if(entry.kind!=='link')await removeOutputFile(project,entry.file.id);throw error;}
  },remove:async(entry:ChatMaterial)=>{
    await changeChatDraftMaterial(project,entry,true);
    if(entry.kind!=='link')await removeOutputFile(project,entry.file.id);
  }};
}

export function ChatMaterialList({items,project,owner={kind:'draft'},remove,disabled}:{owner?:WorkbenchFileOwner;items:ChatMaterial[];project:string;disabled?:boolean;remove?:(item:ChatMaterial)=>Promise<void>}) {
  const [opened,setOpened]=useState(''),[error,setError]=useState('');
  if(!items.length)return null;
  const selected=items.find(item=>materialId(item)===opened);
  return <div className="qcm-materials"><div className="qcm-chips">{items.map(item=>{
    const name=materialName(item),id=materialId(item);
    return <span className="qcm-chip" key={id}>
      {item.kind==='link'?<a href={item.url} rel="noopener noreferrer" target="_blank"><Icon name="link" size={13}/><span>{name}</span></a>:
        <button type="button" aria-expanded={opened===id} title={name} onClick={()=>{setOpened(opened===id?'':id);setError('');}}><Icon name={item.kind==='receipt'?'list-bullets':'attachment'} size={13}/><span>{name}</span></button>}
      {remove && <button type="button" disabled={disabled} aria-label={'移除'+name} onClick={()=>void remove(item).catch(e=>setError(String(e)))}><Icon name="close" size={13}/></button>}
    </span>;
  })}</div>
  {selected && selected.kind!=='link' && <div className="qcm-preview" role="region" aria-label={'附件预览：'+selected.file.name}>
    <MaterialFileBody source={{storage:project,file:selected.file,owner}}/>
    <button type="button" onClick={()=>void downloadMaterialFile({storage:project,file:selected.file}).catch(e=>setError(String(e)))}>下载原件 · {fileSize(selected.file.size)}</button>
  </div>}
  {error&&<p role="alert">{error}</p>}</div>;
}

export function ComposerAddMenu({project,disabled,add,setLoading,onIssue}:{project:string;disabled:boolean;add:(entry:ChatMaterial)=>Promise<void>;setLoading:(v:boolean)=>void;onIssue:(message:string)=>void}) {
  const [panel,setPanel]=useState<'menu'|'link'>(),[url,setUrl]=useState(''),[invalid,setInvalid]=useState(false);
  const wrap=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null),chooser=useRef<HTMLInputElement>(null);
  const linkInput=useRef<HTMLInputElement>(null),kind=useRef<'file'|'receipt'>('file'),loading=useRef(false);
  useLayoutEffect(()=>{if(panel==='link')linkInput.current?.focus();},[panel]);
  useEffect(()=>{
    if(!panel)return;
    const outside=(e:Event)=>{if(e.target instanceof Node&&!wrap.current?.contains(e.target))setPanel(undefined);};
    document.addEventListener('pointerdown',outside);document.addEventListener('focusin',outside);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);};
  },[panel]);
  function close(){setPanel(undefined);toggle.current?.focus({preventScroll:true});}
  function pick(next:'file'|'receipt') {
    if(!chooser.current)return;
    kind.current=next;chooser.current.accept=next==='receipt'?'image/*,.pdf':'';close();chooser.current.click();
  }
  async function upload(files:File[]) {
    if(!files.length||loading.current)return;
    loading.current=true;setLoading(true);onIssue('');
    try {for(const file of files)await add(await saveChatFile(project,file,kind.current));}
    catch(e){onIssue(e instanceof Error?e.message:'文件未能保存。');}
    finally{loading.current=false;setLoading(false);}
  }
  async function addUrl(){const link=chatLink(url);if(!link){setInvalid(true);linkInput.current?.focus();return;}try{await add({kind:'link',url:link});}catch(error){onIssue(String(error));return;}setUrl('');setInvalid(false);close();}
  return <div className="qpc-more" ref={wrap} onKeyDown={e=>{if(panel&&e.key==='Escape'){e.stopPropagation();e.preventDefault();close();}}}>
    <button ref={toggle} type="button" className="qpc-plus" title="添加资料" aria-label="更多项目操作" aria-expanded={!!panel} disabled={disabled}
      onClick={()=>setPanel(panel?undefined:'menu')} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setPanel('menu');requestAnimationFrame(()=>wrap.current?.querySelector<HTMLButtonElement>('.qpc-menu button')?.focus());}}}><Icon name="plus" size={16}/></button>
    <input hidden ref={chooser} type="file" multiple aria-label="选择项目聊天附件" onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';void upload(files);}}/>
    {panel==='menu'&&<div role="group" aria-label="添加项目资料" className="qpc-menu qcm-add-menu">
      <button type="button" onClick={()=>pick('file')}><span><Icon name="picture" size={15}/>上传文件</span><small>从设备添加图片、文档或 PDF。</small></button>
      <button type="button" onClick={()=>{setInvalid(false);setPanel('link');}}><span><Icon name="link" size={15}/>添加链接</span><small>附上本次讨论用到的网页或资料。</small><Icon name="chevron-right" size={16}/></button>
      <button type="button" onClick={()=>pick('receipt')}><span><Icon name="list-bullets" size={15}/>添加凭证</span><small>上传票据或确认记录的图片、PDF。</small><Icon name="chevron-right" size={16}/></button>
    </div>}
    {panel==='link'&&<div role="group" aria-label="添加链接" className="qpc-menu qcm-link-form">
      <header><button type="button" aria-label="返回添加资料" onClick={()=>{setPanel('menu');requestAnimationFrame(()=>wrap.current?.querySelector<HTMLButtonElement>('.qcm-add-menu button:nth-child(2)')?.focus());}}><Icon name="chevron-left" size={15}/></button><Icon name="link" size={14}/><strong>添加链接</strong></header>
      <input ref={linkInput} type="url" value={url} aria-label="网页地址" placeholder="粘贴网页或资料链接" aria-invalid={invalid}
        onChange={e=>{setUrl(e.target.value);setInvalid(false);}} onKeyDown={e=>{if(e.key==='Enter'){e.stopPropagation();e.preventDefault();if(url.trim())addUrl();}}}/>
      {invalid&&<small role="alert">请输入完整的 http 或 https 地址。</small>}
      <button type="button" className="qcm-confirm-link" disabled={!url.trim()} onClick={addUrl}>添加</button></div>}
  </div>;
}

type RecognitionResult={isFinal:boolean;0:{transcript:string}};
type Recognition={lang:string;continuous:boolean;interimResults:boolean;
  onresult:((e:{resultIndex:number;results:ArrayLike<RecognitionResult>})=>void)|null;
  onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;start:()=>void;stop:()=>void;abort:()=>void};
export function ComposerDictation({disabled,onText,onIssue}:{disabled:boolean;onText:(text:string)=>void;onIssue:(message:string)=>void}) {
  const [listening,setListening]=useState(false);
  const active=useRef<Recognition|null>(null),callback=useRef(onText);callback.current=onText;
  function abort(){const r=active.current;if(r){r.onend=null;r.onresult=null;r.onerror=null;active.current=null;r.abort();}}
  useEffect(()=>()=>abort(),[]);
  useEffect(()=>{if(disabled){abort();setListening(false);}},[disabled]);
  function toggle() {
    if(active.current){active.current.stop();return;}
    const device=window as Window & {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
    const API=device.SpeechRecognition??device.webkitSpeechRecognition;
    if(!API){onIssue('此浏览器不支持语音输入。可用系统听写或键盘输入。');return;}
    const speech=new API();active.current=speech;speech.lang='zh-CN';speech.interimResults=false;speech.continuous=false;
    speech.onresult=e=>{for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)callback.current(e.results[i][0].transcript);};
    speech.onerror=e=>{if(e.error!=='aborted')onIssue(e.error==='not-allowed'?'麦克风未获授权，请检查浏览器的语音输入权限。':'未收到语音文字，请再试一次。');};
    speech.onend=()=>{active.current=null;setListening(false);};
    try {onIssue('');setListening(true);speech.start();}catch{abort();setListening(false);onIssue('无法启动语音输入，请检查浏览器的麦克风设置。');}
  }
  return <button type="button" className="qcm-voice" disabled={disabled} onClick={toggle} aria-pressed={listening} title="语音输入" aria-label={listening?'结束听写':'语音输入'}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" aria-hidden="true"><path d="M2 11v2m5-6v10m5-15v20m5-17v14m5-9v4"/></svg>
  </button>;
}
