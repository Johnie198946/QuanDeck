import { blobFromBytes } from '../../data/blobFromBytes';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../ui/Icon';
import ReactMarkdown, {defaultUrlTransform} from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { answerEmphasis } from './answerEmphasis';
import { clipboardFragmentFormats, includeNoteLinkAddresses } from './noteClipboard';
import { desktopHost } from '../../integration/desktop';
import { readOutputBlob } from '../../data/outputFiles';
import { safeNoteUrl } from '../../data/noteUrl';

// Use the rendered paragraphs for plain-text targets and keep real cells for rich paste.
function clipboardText(content: HTMLElement) {
  const copy = content.cloneNode(true) as HTMLElement;
  // The editor preserves soft breaks, while the message drawer uses normal
  // prose spacing. Measure clipboard text in the same context for both.
  content.ownerDocument.body.append(copy);
  try {
    for(const picture of copy.querySelectorAll('img')) {
      const url=safeNoteUrl(picture.dataset.copySrc || picture.getAttribute('src') || '');
      picture.replaceWith(document.createTextNode([picture.alt || '图片',url].filter(Boolean).join(' ')));
    }
    includeNoteLinkAddresses(copy);
    for (const table of copy.querySelectorAll('table')) {
      const rows = Array.from(table.rows, row =>
        Array.from(row.cells, cell => cell.innerText.trim()).join(' | '));
      const block = document.createElement('p');
      block.style.whiteSpace = 'pre-wrap';
      block.textContent = rows.join('\n');
      table.replaceWith(block);
    }
    for (const list of copy.querySelectorAll('ol, ul')) {
      Array.from(list.children).forEach((item, i) => {
        const marker = list instanceof HTMLOListElement ? (list.start + i) + '. ' : '• ';
        const first = item.firstElementChild;
        (first?.tagName === 'P' ? first : item).prepend(marker);
      });
    }
    return copy.innerText.replace(/\n+$/, '');
  } finally {
    copy.remove();
  }
}

export function NoteAnswerCopyButton({answer,iconOnly=false,noteId,projectId,outputId,files}: {
  answer:string; iconOnly?:boolean; noteId?:string; projectId?:string; outputId?:string;
  files?:readonly import('../../data/types').OutputAttachment[];
}) {
  const [feedback, setFeedback] = useState('');
  const [preparing, setPreparing] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(''), 2400);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copyAnswer() {
    const host = desktopHost();
    setFeedback('');
    try {
      flushSync(() => setPreparing(true));
      const body=content.current!;
      const plain=clipboardText(body);
      const fragment=document.createDocumentFragment();
      fragment.append(...Array.from(body.childNodes,node=>node.cloneNode(true)));
      const images=Array.from(fragment.querySelectorAll('img'));
      const {html,png}=clipboardFragmentFormats(fragment,async picture=>{
        const src=picture.dataset.copySrc || picture.getAttribute('src') || '';
        delete picture.dataset.copySrc;
        const id=/^attachment:([\w-]+)$/u.exec(src)?.[1];
        if(id) {
          if(projectId && outputId && host?.previewOutputAttachment) {
            const file=await host.previewOutputAttachment(projectId,outputId,id).catch(()=>undefined);
            if (file?.kind==='image' && file.mime) return blobFromBytes(file.bytes, file.mime);
          }
          if(noteId && host?.readKnowledgeImage) {
            const type=files?.find(file=>file.id===id)?.type;
            if(type && /^image\/(?:png|jpeg|webp|gif)$/u.test(type))
              return blobFromBytes(await host.readKnowledgeImage(noteId,id), type);
            if(host.readKnowledgePicturePreview)
              return blobFromBytes(await host.readKnowledgePicturePreview(noteId,id,true), 'image/jpeg');
          }
          if(projectId && !host) return readOutputBlob(projectId,id);
          if(noteId && !host) return readOutputBlob('personal-knowledge',id);
          throw Error('图片原件无法定位');
        }
        const url=safeNoteUrl(src);
        if(!url)throw Error('图片地址不可复制');
        if(!picture.closest('a')) {
          const link=document.createElement('a');
          link.href=url;
          picture.replaceWith(link);
          link.append(picture);
        }
        const source=host?.readClipboardPicture ? await host.readClipboardPicture(url) : url;
        const response=await fetch(source,{credentials:'omit',referrerPolicy:'no-referrer'});
        if(!response.ok)throw Error('图片暂时无法读取');
        const blob=await response.blob();
        if(!/^image\/(?:png|jpeg|webp|gif|avif)$/u.test(blob.type))throw Error('图片格式不可复制');
        return blob;
      });
      if (host?.copyKnowledgeRich) {
        const [markup,bitmap]=await Promise.all([html,png]);
        await host.copyKnowledgeRich({plain,html:await markup.text(),png:await bitmap?.arrayBuffer()});
      } else if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([plain],{type:'text/plain'}),
            'text/html':html,...(images.length && {'image/png':png.then(bitmap=>{
              if(!bitmap)throw Error('未找到图片');
              return bitmap;
            })})})]);
        } catch(error) {
          // A text-only host can still preserve all words and table cells.
          // Never claim that copying an image succeeded after dropping it.
          if(images.length || !navigator.clipboard.writeText)throw error;
          await navigator.clipboard.writeText(plain);
        }
      } else if (!images.length) {
        await navigator.clipboard.writeText(plain);
      } else throw Error('当前环境无法写入图文');
      setFeedback('已复制');
    } catch {
      setFeedback('未能复制完整内容，请确认图片可以打开后重试');
    } finally {
      setPreparing(false);
    }
  }

  return <>
    <button type="button" className={iconOnly ? "qn-comment-tool" : "qd-link qd-answer-copy"} title={feedback || "复制完整回答"}
      disabled={!answer.trim()} onClick={copyAnswer}>
      {iconOnly && <Icon name={feedback ? (feedback === '已复制' ? 'check' : 'alert') : 'copy'} size={16}/>}
      <span className={iconOnly ? 'qd-visually-hidden' : undefined} aria-live="polite">{feedback || '复制回答'}</span>
    </button>
    {preparing && <div ref={content} className="qd-answer-clipboard" aria-hidden="true" inert>
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm,answerEmphasis]}
        urlTransform={(url,key)=>key==='src' && /^attachment:[\w-]+$/u.test(url) ? url : defaultUrlTransform(url)} components={{
        img:({src,alt})=>typeof src==='string' && src ? <img src={src.startsWith('attachment:') ? undefined : src} data-copy-src={src} alt={alt}/> : <span>{alt}</span>,
        input: ({ checked }) => <span>{checked ? '☑ ' : '☐ '}</span>,
      }}>{answer}</ReactMarkdown>
    </div>}
  </>;
}
