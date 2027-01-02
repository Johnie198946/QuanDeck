import { blobFromBytes } from '../../data/blobFromBytes';
import { ModalDialog } from '../ui/ModalDialog';
import { LoadingState } from '../ui/LoadingState';
import { Icon } from '../ui/Icon';
import {AttachmentActions} from './AttachmentActions';
import {fileIdentity} from '../../data/projections/noteResultFiles';
import {staticSvg,svgLimit} from '../../data/pageGraphics';
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { PdfPreview } from './DeferredPdfPreview';
import { createPortal } from 'react-dom';
import { desktopHost, type RuntimeAttachment, type RuntimeAttachmentPreview } from '../../integration/desktop';
import './attachment-preview.css';
import { readPhotoRouteSvg } from './photoRouteFolio';
import { PhotoRouteSpread } from './PhotoRouteSpread';
import { useItineraryDiagram } from './useItineraryDiagram';
import { SlidePreview } from './SlidePreview';
import { HtmlPreview } from './HtmlPreview';
import { readNoteFilePreview } from '../../data/noteFilePreview';
import type { OutputAttachment } from '../../data/types';
import { NoteExcerpt } from '../knowledge/NoteExcerpt';

const columns = (count: number) => Array.from({ length: count }, (_, index) => index < 26 ? String.fromCharCode(65 + index) : 'A' + String.fromCharCode(65 + index - 26));
const extension = (file: RuntimeAttachment) => file.name.split('.').at(-1)?.toUpperCase() || '文件';
const size = (bytes?: number) => bytes == null ? '' : bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

const missingAttachment = '在原位置找不到附件，请检查文件是否已移动或删除。';
function attachmentError(reason: unknown, fallback = '附件暂时无法预览') {
  const message = reason instanceof Error ? reason.message : fallback;
  return /\b(?:ENOENT|ENOTDIR)\b/.test(message) ? missingAttachment : message;
}

function FileAction({ missing, retry, reveal }: { missing: boolean; retry: () => void; reveal?: () => Promise<void> }) {
  if (missing) return <button type="button" onClick={retry}>重新读取</button>;
  return reveal && desktopHost()?.revealRunAttachment
    ? <button type="button" onClick={() => void reveal()}>在文件夹中查看</button> : null;
}

/** Inline links stay part of the sentence. Only visible local images are read
 * automatically, through the same run-bound service as an explicit preview. */
type InlineSource = { runId: string; noteFile?: never } | { runId?: never; noteFile: { noteId: string; file: OutputAttachment } };
export function InlineAttachmentPreview({ runId:ownerRun, noteFile, attachment, featured = false, compact = false, origin, cover }: InlineSource & { attachment: RuntimeAttachment; cover?:React.ReactNode; featured?: boolean;compact?:boolean;origin?:{number:number;version:string} }) {
  const actions=useContext(AttachmentActions);
  const file=ownerRun&&actions?.files?.find(f=>fileIdentity(f.path)===fileIdentity(attachment.path));
  const runId=file?file.runId:ownerRun;
  const start=origin?origin.number-1:0;
  const [sheet,selectSheet]=useState(start);
  const [open, setOpen] = useState(false), [visible, setVisible] = useState(false);
  const [data, setData] = useState<RuntimeAttachmentPreview | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const missing = error === missingAttachment && !data;
  const [thumbnail, setThumbnail] = useState('');
  const [view, setView] = useState<'diagram' | 'folio' | 'source'>('diagram');
  const folio = useMemo(() => readPhotoRouteSvg(data), [data]);
  const diagram = useItineraryDiagram(folio, thumbnail);
  const folioInline = featured && !!folio;
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const graphic=useMemo(()=>actions?.graphic&&data?.kind==='image'&&data.mime==='image/svg+xml'&&data.bytes.length<=svgLimit&&staticSvg(new TextDecoder().decode(data.bytes)),[data,actions?.graphic]);
  const markdown=data?.kind==='text'&&/\.(md|markdown)$/i.test(attachment.path);
  const fileType=attachment.path.match(/\.([a-z0-9]{1,5})$/i)?.[1]?.toUpperCase()??'文件';
  const image = featured || /\.(svg|png|jpe?g|gif|webp)(?:[?#]|$)/i.test(attachment.path);
  // A gallery can supply its already loaded thumbnail. Only opening the
  // original should trigger a second, fresh native read in that case.
  const lazyThumbnail = image && !cover;
  const requested = open || lazyThumbnail && visible;
  useEffect(() => {
    if (!lazyThumbnail || !trigger.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '120px' });
    observer.observe(trigger.current);
    return () => observer.disconnect();
  }, [lazyThumbnail, attachment.path]);
  useEffect(() => {
    if (!requested) return;
    let active = true; setLoading(true); setError(''); setData(null);
    const host = desktopHost();
    (noteFile ? readNoteFilePreview(noteFile.noteId, noteFile.file) : host?.previewRunAttachment ? host.previewRunAttachment(runId!, attachment.path) : Promise.reject(new Error('请在 QuanDeck 桌面客户端中预览本地附件')))
      .then(result => {
        if(!active)return;
        if(origin&&(result.kind!=='slides'||result.fileVersion!==origin.version||!result.slides[start]))
          throw Error('原演示稿已变化。请从任务结果预览新版，本页手稿仍保留。');
        setData(result);
      })
      .catch(reason => { if (active) setError(attachmentError(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [runId, noteFile?.noteId, noteFile?.file.id, noteFile?.file.size, attachment.path, requested, attempt, start, origin?.version]);
  useEffect(() => {
    setThumbnail('');
    if (data?.kind !== 'image') return;
    const url = URL.createObjectURL(blobFromBytes(data.bytes, data.mime));
    setThumbnail(url);
    return () => URL.revokeObjectURL(url);
  }, [data]);
  async function reveal() {
    if (!runId) return;
    try { await desktopHost()?.revealRunAttachment?.(runId, attachment.path); }
    catch (reason) { setError(attachmentError(reason, '无法定位文件')); }
  }
  const diagramImage = diagram
    ? <img className="qr-itinerary-diagram" src={diagram} alt={folio?.title + ' · 行程图'}/>
    : <LoadingState>正在载入行程图</LoadingState>;
  return <span className={cover?'qd-attachment-cover':['qd-inline-attachment', featured && 'is-figure', folioInline && 'is-folio'].filter(Boolean).join(' ')}>
    <button ref={trigger} type="button" title={compact?'预览原件 · '+attachment.name:undefined} className={image ? 'has-picture' : ''} aria-label={`预览附件：${attachment.name}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { selectSheet(start); setView('diagram'); setOpen(true); }}>
      {cover??(origin?<><Icon name="document" size={14}/>原稿 · 第 {origin.number} 页</>:compact?<span>{fileType}</span>:folioInline ? diagramImage : <>
        {thumbnail ? <img src={thumbnail} alt="" onError={() => setThumbnail('')} /> : <span className="qd-inline-attachment-type" aria-hidden="true">{image ? loading ? '读取中' : error ? '预览失败' : '图片' : '文件'}</span>}
        <span>{attachment.name}</span>
      </>)}
    </button>
    {open && createPortal(<ModalDialog id={id} className={folio ? 'qd-inline-attachment-dialog is-folio' : 'qd-inline-attachment-dialog'} aria-label={`附件：${attachment.name}`}
    onDismiss={() => setOpen(false)} returnFocus={trigger} dismissOnBackdrop>
      <header data-document-views={markdown ? '' : undefined}><strong>{data?.name || attachment.name}</strong>
        <span className={folio ? 'qr-folio-actions' : undefined}>
          {markdown&&<span className="qr-itinerary-views" role="group" aria-label="文档视图">
            <button type="button" aria-pressed={view!=='source'} onClick={()=>setView('diagram')}>正文</button>
            <button type="button" aria-pressed={view==='source'} onClick={()=>setView('source')}>原文</button>
          </span>}
          {folio && <span className="qr-itinerary-views" role="group" aria-label="预览样式">
            <button type="button" aria-pressed={view === 'diagram'} onClick={() => setView('diagram')}>行程图</button>
            <button type="button" aria-pressed={view === 'folio'} onClick={() => setView('folio')}>旅行画册</button>
            {!folio.illustrated && <button type="button" aria-pressed={view === 'source'} onClick={() => setView('source')}>原附件</button>}
          </span>}
          <button data-qd-dismiss aria-label="关闭预览" type="button" onClick={() => setOpen(false)} autoFocus><Icon name="close" size={18}/></button>
        </span>
      </header>
      <div className="qd-inline-attachment-body">
        {loading && <LoadingState>正在读取本地附件</LoadingState>}
        {error && <p className={missing ? 'qd-attachment-missing' : 'qd-attachment-error'} role="alert">{error}</p>}
        {folio && view === 'diagram' && diagramImage}
        {folio && view === 'folio' && <PhotoRouteSpread folio={folio}/>}
        {markdown&&view!=='source'&&data?.kind==='text'?
          <article className="qd-attachment-paper">
            <NoteExcerpt text={data.text}/>
          </article>:data && (!folio || view === 'source') &&
          <PreviewBody data={data} initialSheet={start} onSheet={selectSheet} runId={runId} artifactId={noteFile?.file.id} onMarked={() => setOpen(false)}/>}
      </div>
      <footer>
        {data&&runId&&actions&&<span className="qnr-preview-actions">
          {data.kind==='slides'&&actions.outline&&file&&data.slides.some(page=>page.length>0)&&
            <button type="button" onClick={()=>{setOpen(false);actions.outline!(file,data.slides,data.fileVersion)}}>按页建子页</button>}
          {graphic&&<button type="button" onClick={()=>{setOpen(false);actions.graphic!(data)}}>选用 SVG</button>}
          {actions.ask&&<button type="button" onClick={()=>{
            const page=data.kind==='slides'?data.slides[sheet]:undefined;
            const name=data.name.split(/[\\/]/).at(-1)?.slice(0,160)??'这份附件';
            const title=page?.[0]?.trim().slice(0,90);
            setOpen(false);
            actions.ask!('关于《'+name+'》'+(page?'第 '+(sheet+1)+' 页'+(title?'「'+title+'」':''):'')+'，');
          }}>{data.kind==='slides'?'追问这一页':'追问附件'}</button>}
        </span>}
        {folio && diagram && <a className="qr-diagram-save" href={diagram} download={folio.title.replace(/[\\/:*?"<>|]/g, '-') + '-行程图.svg'}>保存行程图 SVG</a>}
        {data?.truncated && <span>预览已截取部分内容，完整内容请查看原文件。</span>}
        {data?.note && <span>{data.note}</span>}
        <FileAction missing={missing} retry={() => setAttempt(n => n + 1)} reveal={runId ? reveal : undefined}/>
      </footer>
    </ModalDialog>, document.body)}
  </span>;
}

function CodeDiff({ text, truncated }: { text: string; truncated?: boolean }) {
  const lines = text.split(/\r?\n/);
  let inHunk = false;
  const preview = lines.slice(0, 2000).map(line => {
    if (line.startsWith('diff --git ')) inHunk = false;
    if (line.startsWith('@@ ')) inHunk = true;
    const type = inHunk && line.startsWith('+') ? 'added' : inHunk && line.startsWith('-') ? 'removed' : 'context';
    return { line, type };
  });
  const additions = preview.filter(line => line.type === 'added').length;
  const removals = preview.filter(line => line.type === 'removed').length;
  return <section className="qd-code-diff" aria-label="代码差异">
    <header><strong>代码差异</strong><span>新增 {additions} 行 · 删除 {removals} 行{(truncated || lines.length > preview.length) && ' · 仅统计预览部分'}</span></header>
    <pre className="qd-attachment-text" tabIndex={0}>{preview.map((item, index) =>
      <span key={index} className={item.type}>{item.line + (index + 1 < preview.length ? '\n' : '')}</span>)}</pre>
  </section>;
}

export function PreviewBody({ data, runId, artifactId, onMarked, onSheet, initialSheet=0 }: { data: RuntimeAttachmentPreview;initialSheet?:number;onSheet?:(n:number)=>void; runId?: string; artifactId?: string; onMarked?: () => void }) {
  const [source, setSource] = useState<{owner: RuntimeAttachmentPreview; url: string}>();
  const url = source?.owner === data ? source.url : '';
  const [decoded, setDecoded] = useState('');
  const [sheet, setSheet] = useState(initialSheet), [mediaError, setMediaError] = useState('');
  useEffect(() => {
    setMediaError('');
    if (!('bytes' in data) || data.kind === 'pdf') return;
    const local = URL.createObjectURL(blobFromBytes(data.bytes, data.mime));
    setSource({owner:data,url:local}); return () => { URL.revokeObjectURL(local); };
  }, [data]);
  useEffect(()=>{onSheet?.(sheet)},[sheet,onSheet]);
  if (mediaError) return <p className="qd-attachment-error" role="alert">{mediaError}</p>;
  if (data.kind === 'image' || data.kind === 'video') {
    const pending = !url || decoded !== url;
    return <>
      {pending && <LoadingState>{data.kind === 'image' ? '正在加载图片' : '正在加载视频'}</LoadingState>}
      {url && (data.kind === 'image'
        ? <img key={url} className="qd-attachment-image" src={url} alt={data.name} style={pending ? {display:'none'} : undefined}
            onLoad={() => setDecoded(url)} onError={() => setMediaError('图片无法读取，请查看原文件。')} />
        : <video key={url} className="qd-attachment-video" src={url} controls preload="metadata" playsInline
            onLoadedMetadata={() => setDecoded(url)} onError={() => setMediaError('此视频格式无法播放，请在本地播放器中打开。')}>
            <track kind="captions" />此视频格式暂不支持播放，请在本地播放器中打开。
          </video>)}
    </>;
  }
  if (data.kind === 'pdf') return <PdfPreview bytes={data.bytes} name={data.name} />;
  if (data.kind === 'html') return <HtmlPreview html={data.html} name={data.name} path={data.path || undefined} runId={runId} artifactId={artifactId} onMarked={onMarked} />;
  if (data.kind === 'text') return /\.(diff|patch)$/i.test(data.name) && /^@@ /m.test(data.text)
    ? <CodeDiff text={data.text} truncated={data.truncated} />
    : <pre className="qd-attachment-text">{data.text}</pre>;
  const cover = data.cover && <figure className="qd-office-cover"><PreviewBody data={{kind:'image', ...data.cover, path:'', name:data.name + ' · 文档封面'}} /><figcaption>原文件自带封面</figcaption></figure>;
  if (data.kind === 'slides') return <SlidePreview data={data} sheet={sheet} go={setSheet} cover={cover}/>;
  if (data.kind === 'document') return <div className="qd-attachment-document">{cover}{data.blocks.map((block, index) => block.kind === 'table' ? <div className="qd-attachment-table-scroll" key={index} tabIndex={0} role="region" aria-label={`文档表格 ${index + 1}`}><table><tbody>{block.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}</tbody></table></div> : block.kind === 'heading' ? <p className={`qd-attachment-heading level-${block.level}`} key={index}>{block.text}</p> : <p className={block.kind === 'list' ? 'qd-attachment-list' : ''} key={index}>{block.text}</p>)}</div>;
  if (data.kind === 'spreadsheet') {
    if (!data.sheets.length) return <p role="status">没有可预览的工作表。</p>;
    const current = data.sheets[Math.min(sheet, data.sheets.length - 1)];
    const count = Math.max(1, ...current.rows.map(row => row.cells.length));
    return <div className="qd-attachment-workbook">{cover}<label>工作表<select value={sheet} onChange={event => setSheet(Number(event.target.value))}>{data.sheets.map((item, i) => <option value={i} key={i}>{item.name}</option>)}</select></label><div className="qd-attachment-table-scroll" tabIndex={0} role="region" aria-label={current.name}><table><thead><tr><th aria-label="行号" />{columns(count).map(column => <th key={column}>{column}</th>)}</tr></thead><tbody>{current.rows.map((row, index) => <tr key={index}><th scope="row">{row.number}</th>{Array.from({ length: count }, (_, i) => <td key={i} title={row.cells[i]?.formula ? `公式：${row.cells[i].formula}` : undefined}>{row.cells[i]?.text}</td>)}</tr>)}</tbody></table></div></div>;
  }
  return null;
}

export function AttachmentPreview({ runId, attachment, initialOpen=false }: { runId: string; attachment: RuntimeAttachment; initialOpen?:boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(initialOpen), [data, setData] = useState<RuntimeAttachmentPreview | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const id = useId();
  useEffect(() => { setExpanded(initialOpen); setData(null); setError(''); }, [runId, attachment.path, initialOpen]);
  useEffect(() => {
    if (!expanded || data) return;
    let active = true; setLoading(true); setError('');
    const host = desktopHost();
    (host?.previewRunAttachment ? host.previewRunAttachment(runId!, attachment.path) : Promise.reject(new Error('请在 QuanDeck 桌面客户端中预览本地附件')))
      .then(result => { if (active) setData(result); }).catch(reason => { if (active) setError(attachmentError(reason)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [runId, attachment.path, expanded, data, attempt]);
  async function reveal() { try { await desktopHost()?.revealRunAttachment?.(runId, attachment.path); } catch (reason) { setError(attachmentError(reason, '无法定位文件')); } }
  return <section className="qd-attachment" aria-label={`附件：${attachment.name}`}>
    <header className="qd-attachment-header"><span className="qd-attachment-format" aria-hidden="true">{extension(attachment)}</span><div><strong>{attachment.name}</strong><small>{size(data?.size ?? attachment.size)}</small></div><button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>{expanded ? '收起' : '预览'}</button></header>
    {expanded && <div id={id} className="qd-attachment-preview">{loading && <LoadingState>正在读取本地附件</LoadingState>}{error && <p className="qd-attachment-error" role="alert">{error}</p>}{data && <PreviewBody data={data} runId={runId} />}<footer>{data?.truncated && <p>预览已截取部分内容，完整内容请查看原文件。</p>}{data?.note && <p>{data.note}</p>}<FileAction missing={error === missingAttachment && !data} retry={() => setAttempt(n => n + 1)} reveal={reveal}/></footer></div>}
  </section>;
}
