import { createContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ExtraProps } from 'react-markdown';
import { PhotoDialog } from '../discussion/VisualMedia';
import { desktopHost } from '../../integration/desktop';
import { Icon } from '../ui/Icon';
import { LoadingState } from '../ui/LoadingState';
import { WebPreviewFrame } from '../ui/WebPreviewFrame';
import './reply-resource-preview.css';

export const TaskResourcePreviews = createContext(false);

export function safeResourceUrl(value?:string) {
  try {
    const url=new URL(value ?? '');
    return ['http:','https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function WebPageDialog({href,label,onClose}:{href:string;label:string;onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const previous=document.activeElement, el=dialog.current;
    el?.showModal();
    return ()=>{el?.close(); if(previous instanceof HTMLElement && previous.isConnected)previous.focus({preventScroll:true});};
  },[]);
  return createPortal(<dialog className="qd-resource-dialog" ref={dialog} aria-label={'网页预览 · '+label}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header><div><strong>{label}</strong><small>{new URL(href).host}</small></div>
      <a href={href} target="_blank" rel="noopener noreferrer">打开原网页<Icon name="external" size={14}/></a>
      <button data-qd-dismiss type="button" aria-label="关闭网页预览" onClick={onClose}><Icon name="close" size={18}/></button></header>
    <WebPreviewFrame title={'网页内容 · '+label} credentialless src={href}/>
    <footer>若网站限制嵌入，可打开原网页查看。</footer>
  </dialog>,document.body);
}

type ResourceLinkProps = ExtraProps & {href?:string;children?:ReactNode;image?:boolean};

export function ReplyResourceLink({href:value,children,image}:ResourceLinkProps) {
  const [preview,setPreview]=useState<{href:string;label:string}>();
  const [opening,setOpening]=useState('');
  const [failed,setFailed]=useState('');
  const href=safeResourceUrl(value);
  if (!href) return <>{children}</>;
  const picture=image || /\.(?:avif|bmp|gif|ico|jpe?g|png|webp)$/i.test(new URL(href).pathname);
  const open=preview?.href===href ? preview : undefined;
  if (picture && href.startsWith('https:')) {
    const label=typeof children==='string' && children!==href ? children : '参考图片';
    return <ReplyResourceImage src={href} alt={label}/>;
  }
  return <><a href={href} target="_blank" rel="noopener noreferrer" aria-haspopup="dialog"
    title={(picture?'预览图片':'预览网页')+' · '+new URL(href).host} onClick={event=>{
      if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button!==0)return;
      event.preventDefault();
      const native=desktopHost()?.openTaskWebPreview;
      if (!picture && native) {
        setFailed('');
        if (opening===href) return;
        setOpening(href);
        void native(href).catch(()=>setFailed(href)).finally(()=>setOpening(''));
        return;
      }
      setPreview({href,label:event.currentTarget.textContent?.trim() || new URL(href).host});
    }}>{children}</a>
    {opening===href && <LoadingState size="inline">正在打开网页</LoadingState>}
    {failed===href && <span role="status"> 网页未能载入。<a href={href} target="_blank" rel="noopener noreferrer">在浏览器中打开</a></span>}
    {open && (picture ? <PhotoDialog url={href} alt={open.label} onClose={()=>setPreview(undefined)}/>
      : <WebPageDialog href={href} label={open.label} onClose={()=>setPreview(undefined)}/>)}</>;
}

export function ReplyResourceImage({src,alt}:{src:string;alt?:string}) {
  const href=safeResourceUrl(src), label=alt || '参考图片';
  const [failed,setFailed]=useState('');
  const [expanded,setExpanded]=useState('');
  if (!href) return <span>{label}</span>;
  if (!href.startsWith('https:')) return <ReplyResourceLink href={href} image>{label} · 预览图片</ReplyResourceLink>;
  return <span className="qd-reply-photo" data-clip-photo={href} data-clip-alt={label}>
    {failed===href ? <span className="qd-reply-photo-error" role="status">{label} · 图片未能载入
      <button type="button" onClick={()=>setFailed('')}>重新加载图片</button>
    </span> : <button className="qd-reply-photo-open" type="button" aria-label={'放大图片：'+label} onClick={()=>setExpanded(href)}>
      <img src={href} alt={label} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(href)}/>
    </button>}
    {expanded===href && <PhotoDialog url={href} alt={label} onClose={()=>setExpanded('')}/>}
  </span>;
}
