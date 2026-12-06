import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import type { MethodPreview } from '../../src/data/methodImport';
import './inspiration-import.css';

const sources = [
  { id: 'note', name: '帮你记' },
  { id: 'file', name: '文件' },
  { id: 'url', name: '链接' },
] as const;
type Source = typeof sources[number]['id'];
interface Result { item: { key: string; label: string }; preview?: MethodPreview; error?: string }
interface Props {
  dialog: RefObject<HTMLDialogElement | null>;
  tab: Source; changeTab: (source: Source) => void;
  available: KnowledgeNote[]; search: string; changeSearch: (value: string) => void;
  noteIds: string[]; toggleNote: (id: string) => void;
  files: File[]; addFiles: (files: File[]) => void; removeFile: (index: number) => void;
  links: string; changeLinks: (value: string) => void; urlCount: number; count: number;
  results?: Result[]; chosen: string[]; toggleResult: (key: string) => void;
  busy: string; error: string; committing: boolean; close: () => void; back: () => void; proceed: () => void;
}
function byteLabel(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + ' MB';
}

export function InspirationImportView(props: Props) {
  const { dialog, tab, changeTab, results, busy, error } = props;
  const uid = useId(), input = useRef<HTMLInputElement>(null), title = useRef<HTMLHeadingElement>(null);
  const [dragging, setDragging] = useState(false);
  const preview = results !== undefined, prior = useRef(preview);
  const counts = { file: props.files.length, note: props.noteIds.length, url: props.urlCount };
  const filter = props.search.trim().toLocaleLowerCase();
  const visible = props.available.filter(note => (note.title + ' ' + note.body).toLocaleLowerCase().includes(filter));
  useLayoutEffect(() => {
    const node = dialog.current, opener = document.activeElement;
    const fallback = node?.closest('.qd-flow-workbench')?.querySelector<HTMLButtonElement>('button[aria-label="灵感识别"]');
    return () => {
      node?.close();
      const target = opener instanceof HTMLElement && opener !== document.body && !node?.contains(opener) ? opener : fallback;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [dialog]);
  useLayoutEffect(() => {
    if (prior.current !== preview) {
      if (preview) title.current?.focus({ preventScroll: true });
      else dialog.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
      prior.current = preview;
    }
  }, [preview, dialog]);
  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === 'ArrowRight' ? (index + 1) % sources.length :
      event.key === 'ArrowLeft' ? (index + sources.length - 1) % sources.length :
      event.key === 'Home' ? 0 : event.key === 'End' ? sources.length - 1 : -1;
    if (next < 0 || busy) return;
    event.preventDefault();
    changeTab(sources[next].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }
  const description = preview ? '核对需求、方法与结果，再加入当前画布。' : '从文件、网页或笔记生成可运行的画布。';
  return <dialog ref={dialog} className="qi-import" aria-labelledby={uid+'-title'} aria-describedby={uid+'-desc'}
    onCancel={event => { event.preventDefault(); if (!props.committing) props.close(); }}>
    <header className="qi-import-head">
      <button data-qd-dismiss type="button" aria-label="关闭导入" className="qi-import-close" disabled={props.committing} onClick={props.close}><Icon name="close" size={19}/></button>
      <h2 id={uid+'-title'} ref={title} tabIndex={-1}>{preview ? '画布预览' : '灵感识别'}</h2>
    </header>
    <div className="qi-import-body">
      <p className="qi-import-intro" id={uid+'-desc'}>{description}</p>
      {results ? <div className="qi-import-results">{results.map(result =>
        <ResultCard key={result.item.key} result={result} chosen={props.chosen.includes(result.item.key)}
          busy={!!busy} toggle={() => props.toggleResult(result.item.key)}/>)}</div>
      : <>
        <div role="tablist" aria-label="资料来源" className="qi-import-tabs">
          {sources.map((source, index) => <button type="button" role="tab" key={source.id} id={uid+'-'+source.id}
            aria-selected={tab===source.id} aria-controls={uid+'-panel'} tabIndex={tab===source.id?0:-1} disabled={!!busy}
            onKeyDown={e=>moveTab(e,index)} onClick={()=>changeTab(source.id)}>
            {source.name}{counts[source.id]>0 && <span aria-label={counts[source.id]+' 份已选资料'}>{counts[source.id]}</span>}
          </button>)}
        </div>
        <div role="tabpanel" id={uid+'-panel'} aria-labelledby={uid+'-'+tab} className="qi-import-panel">
          <fieldset disabled={!!busy}><legend className="qi-import-sr">{sources.find(source=>source.id===tab)?.name}</legend>
            {tab==='file' ? <>
              <button type="button" className="qi-import-drop" data-dragging={dragging || undefined} onClick={()=>input.current?.click()}
                onDragEnter={e=>{e.preventDefault();if(!busy)setDragging(true);}}
                onDragOver={e=>e.preventDefault()} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))setDragging(false);}}
                onDrop={e=>{e.preventDefault();setDragging(false);if(!busy)props.addFiles(Array.from(e.dataTransfer.files));}}>
                <Icon name="attachment" size={23}/><strong>选择或拖入文件</strong>
                <span>Excel、Word、PDF 或文本</span>
              </button>
              <input ref={input} type="file" multiple hidden aria-label="选择识别文件" onChange={e=>{props.addFiles(Array.from(e.target.files??[]));e.target.value='';}}/>
              {!!props.files.length && <ul className="qi-import-files" aria-label="已选文件">{props.files.map((file,index)=><li key={JSON.stringify([file.name,file.size,file.lastModified,index])}>
                <Icon name="attachment" size={15}/><span>{file.name}</span><small>{byteLabel(file.size)}</small>
                <button type="button" aria-label={'移除 '+file.name} onClick={()=>props.removeFile(index)}><Icon name="close" size={15}/></button>
              </li>)}</ul>}
              <p className="qi-import-help">Excel 工作簿最大 256 MB，其他文件最大 25 MB。大工作簿会读取全部工作表文字，图片保留在原文件中。</p>
            </> : tab === 'note' ? <>
              <div className="qi-import-search"><Icon name="search" size={16}/>
              <input aria-label="查找来源笔记" placeholder="查找笔记" value={props.search} onChange={e=>props.changeSearch(e.target.value)}/>
              {props.search && <button type="button" aria-label="清空查找" onClick={e=>{props.changeSearch('');e.currentTarget.parentElement?.querySelector('input')?.focus();}}><Icon name="close" size={14}/></button>}</div>
              <div className="qi-import-notes">{visible.map(note=><label className="qi-import-note" key={note.id}>
                <input type="checkbox" checked={props.noteIds.includes(note.id)} onChange={()=>props.toggleNote(note.id)}/>
                <span>{note.title}</span>
              </label>)}</div>
              {!visible.length && <p className="qi-import-empty" role="status">{props.available.length?'没有找到匹配的笔记。':'还没有笔记，可以从文件或链接导入。'}</p>}
            </> : <label className="qi-import-links">
              <span>公开网页</span>
              <textarea aria-describedby={uid+'-url-help'} value={props.links} rows={4} placeholder="每行一个网址" onChange={e=>props.changeLinks(e.target.value)}/>
              <small id={uid+'-url-help'}>每行填写一个完整的 http 或 https 链接。</small>
            </label>}
          </fieldset>
        </div>
      </>}
      {error && <p className="qi-import-error" role="alert"><Icon name="alert" size={16}/>{error}</p>}
    </div>
    <footer className="qi-import-foot">
      {preview ? <button type="button" className="qi-import-back" disabled={!!busy} onClick={props.back}><Icon name="chevron-left" size={14}/>返回资料</button>
        : <span className="qi-import-count" aria-live="polite">已选 {props.count} 份资料</span>}
      <button type="button" className="qi-import-submit" disabled={!!busy || (preview ? !props.chosen.length : !props.count)}
        onClick={props.proceed}>{busy || (preview?'加入画布':'AI 识别')}</button>
      <span className="qi-import-sr" role="status">{busy}</span>
    </footer>
  </dialog>;
}

function ResultCard({result,chosen,busy,toggle}:{result: Result;chosen:boolean;busy:boolean;toggle:()=>void}) {
  const { item, preview, error } = result, name = preview?.source.title || item.label;
  return <article className="qi-import-result" data-failed={!preview || undefined}>
    <div className="qi-import-result-head">
      <label><input type="checkbox" aria-label={'加入 '+name} checked={chosen} disabled={busy || !preview?.steps.length} onChange={toggle}/><strong>{name}</strong></label>
      <small>{!preview ? '未读取' : preview.classification==='workflow' ? '方法流程' : '参考灵感'}</small>
    </div>
    {(error || preview?.reason) && <p className={error?'qi-import-failure':undefined}>{error || preview?.reason}</p>}
    {preview && <>
      {preview.source.coverage && <p>{preview.source.coverage}</p>}
      {'partial' in preview.source && preview.source.partial && <p>根据可读取的正文识别，未涵盖的内容请参照原件。</p>}
      {preview.steps.map(step=><details key={step.id}>
        <summary><span>{step.title}</span><small>{step.component}</small><Icon name="chevron-down" size={14}/></summary>
        <div className="qi-import-evidence"><p>{step.detail}</p>
          {([['输入',step.input],['输出',step.output],['标准',step.standard]] as const).map(([label,value])=>value&&<p key={label}><b>{label}</b>{value}</p>)}
          <blockquote>{step.quote}</blockquote>
        </div>
      </details>)}
      {!!preview.links.length && <ul>{preview.links.map(link=><li key={link.from+'-'+link.to}>
        {preview.steps.find(step=>step.id===link.from)?.title} → {preview.steps.find(step=>step.id===link.to)?.title} · {link.label}
      </li>)}</ul>}
    </>}
  </article>;
}
