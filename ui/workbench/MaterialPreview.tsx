import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { desktopHost } from '../../src/integration/desktop';
import { downloadOutputFile, fileSize } from '../../src/data/outputFiles';
import { PreviewBody } from '../../src/components/runtime/AttachmentPreview';
import type { RuntimeAttachmentPreview } from '../../src/integration/desktop';
import { checkedMaterialBlob,readMaterialFile } from './readMaterialFile';
import { type Material, type MaterialFile } from './outcomeMaterials';
import './material-shelf.css';

export async function downloadMaterialFile(source:MaterialFile) {
  if(desktopHost())return downloadOutputFile(source.storage,source.file);
  const blob=await checkedMaterialBlob(source),url=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=url;link.download=source.file.name;link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function MaterialFileBody({source}:{source:MaterialFile}) {
  const [data,setData]=useState<RuntimeAttachmentPreview>(),[error,setError]=useState('');
  const {file,noteId,storage,outputId,published}=source;
  useEffect(()=>{
    let live=true;
    setData(undefined);setError('');
    const work=readMaterialFile(source);
    work.then(result=>{if(live)setData(result);},err=>{if(live)setError(err instanceof Error?err.message:'无法读取材料。');});
    return ()=>{live=false;};
  },[storage,noteId,outputId,file.id,file.name,file.size,file.type,file.sha256,published?.contentHash,published?.reference.versionId]);
  if(error)return <p className="qmat-placeholder" role="alert">{error}</p>;
  if(!data)return <p className="qmat-placeholder" role="status">正在读取材料…</p>;
  const cover = (data.kind==='document' && data.blocks.length || data.kind==='spreadsheet' && data.sheets.length) ? data.cover : undefined;
  return <div className="qmat-file-body" data-kind={data.kind} onErrorCapture={event=>{
    if(data.kind==='image' && event.target instanceof HTMLImageElement)setError('图片无法解码，可下载原件。');
  }}><PreviewBody data={cover?{...data,cover:undefined}:data}/>
    {cover&&<details className="qmat-original-cover"><summary>查看原文件封面</summary>
      <PreviewBody data={{...cover,kind:'image',path:'',name:data.name+' · 文档封面'}}/></details>}
    {(data.truncated||data.note)&&<p className="qmat-file-note">{[data.note,data.truncated?'仅显示部分内容，可下载原件。':''].filter(Boolean).join(' ')}</p>}
  </div>;
}

export function MaterialIcon({item}:{item:Material}) {
  return <Icon name={item.href?'link':item.type==='图片'?'picture':item.type==='Excel 表格'?'table':item.text!==undefined?'list-bullets':'attachment'} size={19}/>;
}

export function MaterialPreview({item,onClose,openSource,edit}:{item:Material;onClose:()=>void;openSource?:()=>void;edit?:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),title=useId();
  const [error,setError]=useState('');
  useLayoutEffect(()=>{
    const before=document.activeElement,el=dialog.current;
    el?.showModal();
    return ()=>{el?.close();if(before instanceof HTMLElement&&before.isConnected)before.focus({preventScroll:true});};
  },[]);
  const source=item.part;
  const recursive = item.href && new URL(item.href).origin===location.origin && new URL(item.href).pathname===location.pathname;
  async function download(){
    if(!item.file)return;
    try{setError('');await downloadMaterialFile(item.file);}
    catch(e){setError(e instanceof Error?e.message:'原件暂时无法下载。');}
  }
  return createPortal(<dialog className="qmat-dialog" ref={dialog} aria-label="材料预览" aria-describedby={title}
    onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===dialog.current){const box=dialog.current.getBoundingClientRect();
      if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)onClose();}}}>
    <div className="qmat-surface">
      <header className="qmat-top"><button data-qd-dismiss type="button" className="qmat-close" aria-label="关闭材料预览" autoFocus onClick={onClose}><Icon name="close" size={18}/></button><strong>材料详情</strong></header>
      <div className="qmat-canvas" role="region" aria-label="材料内容">
        {item.file ? <MaterialFileBody key={item.id} source={item.file}/> : item.href && !recursive ?
          <iframe title={'网页预览：'+item.name} sandbox="allow-scripts" referrerPolicy="no-referrer" src={item.href}/> :
          item.href ? <p className="qmat-placeholder">这个链接指向当前页面。</p> :
          <article className="qmat-paper"><h3>{item.name}</h3>{item.text && item.text!==item.name && <p>{item.text}</p>}</article>}
      </div>
      <aside className="qmat-details">
        <div className="qmat-identity"><span className="qmat-lg-icon"><MaterialIcon item={item}/></span>
          <div><h2 id={title}>{item.name}</h2><small>{item.type}</small></div></div>
        <dl><div><dt>来源</dt><dd>{source.entry.title}</dd></div>
          {item.file&&<div><dt>文件大小</dt><dd>{fileSize(item.file.file.size)}</dd></div>}
          {item.href&&<div><dt>网址</dt><dd className="qmat-address">{item.href}</dd></div>}
          {item.text===undefined&&item.description&&<div className="qmat-long"><dt>成果说明</dt><dd>{item.description}</dd></div>}
          {source.outcome?.purpose&&<div className="qmat-long"><dt>预留用途</dt><dd>{source.outcome.purpose}</dd></div>}
        </dl>
        <div className="qmat-actions">
          {item.file&&<button type="button" onClick={()=>void download()}><Icon name="attachment" size={14}/>下载原件</button>}
          {item.href&&<a href={item.href} target="_blank" rel="noopener noreferrer">打开原网页<Icon name="external" size={14}/></a>}
          {openSource&&<button type="button" onClick={()=>{onClose();openSource();}}>查看来源<Icon name="arrow-right" size={13}/></button>}
          {edit&&<button type="button" onClick={()=>{onClose();edit();}}>编辑结果<Icon name="pencil" size={13}/></button>}
        </div>
        {item.href&&!recursive&&<p className="qmat-link-hint">部分网站限制嵌入，可打开原网页查看。</p>}
        {error&&<p role="alert">{error}</p>}
      </aside>
    </div>
  </dialog>,document.body);
}
