import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { usePreviewZoom } from '../ui/PreviewZoom';
import { prepareHtmlPreview } from './sanitizeHtmlDocument';
import { useHtmlAnnotations } from './HtmlAnnotationContext';
import { htmlAnnotationRange, htmlVersion, selectedHtmlPassage, type HtmlDocumentIdentity } from './htmlAnnotation';

type Props = Omit<HtmlDocumentIdentity,'version'> & { html: string; staticFigures?:boolean; showSourcePhotos?:boolean; onMarked?: () => void };
type Passage = NonNullable<ReturnType<typeof selectedHtmlPassage>>;

export function HtmlPreview({ html, name, path, artifactId, runId, onMarked,staticFigures=false,showSourcePhotos=false }: Props) {
  const { controls, scale } = usePreviewZoom('网页');
  const annotations = useHtmlAnnotations();
  const enabled = Boolean(annotations);
  const canMark = enabled && !annotations?.readOnly;
  const [network, setNetwork] = useState(showSourcePhotos), [map, setMap] = useState<number | null>(null);
  const frameKey = useMemo(() => crypto.randomUUID(), [html, enabled]);
  const [frame, setFrame] = useState<{key:string; document:Document}>();
  const loaded = frame?.key === frameKey ? frame.document : null;
  const [digest, setDigest] = useState<{source:string; version:string}>();
  const version = digest?.source === html ? digest.version : '';
  const [error, setError] = useState('');
  const [selection, setSelection] = useState<Passage>();
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const [editing, setEditing] = useState(false), [comment, setComment] = useState('');
  const viewport = useRef<HTMLDivElement>(null), tool = useRef<HTMLDivElement>(null);
  const document = useMemo(() => prepareHtmlPreview(html, network, staticFigures), [html, network, staticFigures]);

  useEffect(() => {
    let active = true;
    setError('');
    if (enabled) htmlVersion(html).then(hash => { if (active) setDigest({source:html, version:hash}); })
      .catch(() => { if (active) setError('暂时无法识别文档版本，请重新打开预览。'); });
    return () => { active = false; };
  }, [enabled, html]);

  useEffect(() => {
    setSelection(undefined); setEditing(false); setComment('');
    if (!loaded || !canMark) return;
    function readSelection() {
      const next = selectedHtmlPassage(loaded!);
      // Focusing the optional annotation input can collapse the native selection.
      if (!next && tool.current?.contains(window.document.activeElement)) return;
      setSelection(next); setEditing(false); setComment('');
    }
    loaded.addEventListener('selectionchange',readSelection);
    return () => loaded.removeEventListener('selectionchange',readSelection);
  }, [loaded, canMark]);

  useEffect(() => {
    if (!selection || !loaded?.defaultView || !viewport.current) return;
    const frameWindow = loaded.defaultView, container = viewport.current;
    function update() {
      const box = selection!.range.getBoundingClientRect();
      const width = tool.current?.offsetWidth || 92, height = tool.current?.offsetHeight || 34;
      const edge = Math.max(4, container.clientHeight - height - 4);
      const left = Math.max(4, Math.min((box.left + box.width / 2) * scale - width / 2, container.clientWidth - width - 4));
      const after = box.bottom * scale + 6;
      const top = Math.max(4, Math.min(after <= edge ? after : box.top * scale - height - 6, edge));
      setPosition({ left, top });
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container); if (tool.current) observer.observe(tool.current);
    frameWindow.addEventListener('scroll',update,true);
    return () => { observer.disconnect(); frameWindow.removeEventListener('scroll',update,true); };
  }, [loaded, selection, scale, editing]);

  useEffect(() => {
    const frameWindow = loaded?.defaultView as (Window & typeof globalThis) | null;
    if (!loaded || !annotations || !frameWindow?.CSS?.highlights || typeof frameWindow.Highlight !== 'function') return;
    const ranges = annotations.marks.filter(({document: doc}) => doc.version === version &&
      doc.name === name && doc.path === path && doc.runId === runId && doc.artifactId === artifactId)
      .flatMap(mark => htmlAnnotationRange(loaded, mark) ?? []);
    if (editing && selection) ranges.push(selection.range);
    frameWindow.CSS.highlights.set('qd-html-annotation', new frameWindow.Highlight(...ranges));
    return () => { frameWindow.CSS.highlights.delete('qd-html-annotation'); };
  }, [loaded, annotations, version, name, path, runId, artifactId, editing, selection]);

  function closeSelection() {
    loaded?.getSelection()?.removeAllRanges();
    setSelection(undefined); setEditing(false); setComment('');
  }
  function addAnnotation() {
    if (!selection || !annotations || !version) return;
    annotations.add({ id: crypto.randomUUID(), document: {name, path, runId, artifactId, version},
      ...selection.passage, comment: comment.trim() });
    closeSelection(); onMarked?.();
  }

  return <div className="qd-html-reader">
    {(document.maps.length > 0 || document.hasExternalImages) && <div className="qd-html-tools">
      {document.maps.map((item, index) => <button type="button" key={item.url} aria-expanded={map === index} onClick={() => setMap(map === index ? null : index)}>{map === index ? '收起地图' : '展开地图'} · {item.title}</button>)}
      {document.hasExternalImages && <button type="button" onClick={() => setNetwork(!network)}>{network ? '隐藏网络图片' : '加载网络图片'}</button>}
    </div>}
    {map !== null && document.maps[map] && <iframe className="qd-html-map" title={document.maps[map].title} src={document.maps[map].url} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" />}
    {controls}
    {error && <p role="alert">{error}</p>}
    <div className="qd-html-viewport" ref={viewport}>
      <iframe key={frameKey} className="qd-html-document"
        style={{width:100/scale+'%',height:100/scale+'%',transform:'scale('+scale+')'}} title={`图文预览：${name}`} srcDoc={document.html}
        // Only the host reads this passive document. Scripts remain disabled by both the sandbox and CSP.
        sandbox={enabled ? 'allow-same-origin allow-popups allow-popups-to-escape-sandbox' : 'allow-popups allow-popups-to-escape-sandbox'}
        onLoad={event => {
          const doc=enabled && event.currentTarget.contentDocument;
          if (doc) setFrame({key:frameKey, document:doc});
        }} referrerPolicy="no-referrer" />
      {selection && canMark && version && <div className="qd-html-mark-tool" data-editing={editing || undefined} ref={tool} style={position}
        onKeyDown={event => { if (event.key === 'Escape') {event.stopPropagation(); closeSelection();} }}>
        {editing ? <form onSubmit={event => {event.preventDefault();addAnnotation();}}>
          <div className="qd-html-mark-quote" aria-label="引用原文" title={selection.passage.quote}><span aria-hidden="true">“</span><span>{selection.passage.quote}</span></div>
          <textarea autoFocus rows={2} aria-label="选段注释" placeholder="写批注…" value={comment}
          onChange={event => setComment(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
              event.preventDefault();event.currentTarget.form?.requestSubmit();
            }
          }}/><div className="qd-html-mark-actions">
          <button type="button" onClick={closeSelection}>取消</button>
          <button type="submit" aria-label="加入回复" title="加入回复（⌘↵）"><Icon name="arrow-right" className="qd-html-mark-send" size={16}/></button>
          </div></form> :
          <button type="button" aria-label="标记选段" onMouseDown={event=>event.preventDefault()} onClick={()=>setEditing(true)}><Icon name="message" size={15}/>批注</button>}
      </div>}
    </div>
  </div>;
}
