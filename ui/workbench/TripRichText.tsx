import {useLayoutEffect, useRef} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {writerBody} from '../../src/components/knowledge/NoteWriter';
import {Icon} from '../../src/components/ui/Icon';
import {safeResourceUrl} from '../../src/components/results/ReplyResourcePreview';

export function TripRichText({value,onChange,disabled}:{value:string;onChange:(value:string)=>void;disabled:boolean}) {
  const seed=useRef<HTMLDivElement>(null);
  const editor=useRef<HTMLDivElement>(null);
  const initial=useRef(value);
  useLayoutEffect(()=>{
    if(seed.current && editor.current)editor.current.replaceChildren(...Array.from(seed.current.childNodes,node=>node.cloneNode(true)));
  },[]);

  function format(command:string,argument?:string) {
    const el=editor.current;
    if(disabled || !el)return;
    if(!el.contains(window.getSelection()?.anchorNode ?? null))el.focus();
    document.execCommand(command,false,argument);
    onChange(writerBody(el));
  }
  return <div className="qtrip-rich">
    <div className="qtrip-rich-tools" role="toolbar" aria-label="详情格式">
      <button type="button" aria-label="标题段落" title="标题段落" onMouseDown={event=>event.preventDefault()} onClick={()=>format('formatBlock','h3')}>H</button>
      <button type="button" aria-label="正文段落" title="正文段落" onMouseDown={event=>event.preventDefault()} onClick={()=>format('formatBlock','p')}>¶</button>
      <button type="button" aria-label="加粗" title="加粗" onMouseDown={event=>event.preventDefault()} onClick={()=>format('bold')}><b>B</b></button>
      <button type="button" aria-label="斜体" title="斜体" onMouseDown={event=>event.preventDefault()} onClick={()=>format('italic')}><i>I</i></button>
      <button type="button" aria-label="项目符号" title="项目符号" onMouseDown={event=>event.preventDefault()} onClick={()=>format('insertUnorderedList')}><Icon name="list-bullets" size={16}/></button>
      <button type="button" aria-label="编号列表" title="编号列表" onMouseDown={event=>event.preventDefault()} onClick={()=>format('insertOrderedList')}><Icon name="list-numbers" size={16}/></button>
    </div>
    <div hidden ref={seed} aria-hidden="true">
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} urlTransform={url=>/^attachment:[\w-]+$/.test(url)?url:safeResourceUrl(url)}
        components={{
          img:({src,alt})=> typeof src==='string' && src.startsWith('attachment:')
            ? <span contentEditable={false}><img data-note-image={src.slice('attachment:'.length)} alt={alt || '图片'}/></span>
            : typeof src==='string' && src.startsWith('https:') ? <span contentEditable={false} data-note-remote-image={src} data-alt={alt}><img src={src} alt={alt || '图片'} referrerPolicy="no-referrer"/></span> : null,
          a:({href,children})=>href?.startsWith('attachment:') ? <span contentEditable={false} data-note-file={href.slice('attachment:'.length)} data-label={String(children)}>{children}</span> : <a href={href}>{children}</a>,
        }}>{initial.current}</ReactMarkdown>
    </div>
    <div ref={editor} className="qtrip-rich-content qd-result-prose" role="textbox" aria-label="详情" aria-multiline="true"
      contentEditable={!disabled} suppressContentEditableWarning onInput={event=>onChange(writerBody(event.currentTarget))}
      onPaste={event=>{event.preventDefault();document.execCommand('insertText',false,event.clipboardData.getData('text/plain'));}}/>
  </div>;
}
