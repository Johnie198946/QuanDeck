import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LoadingState } from '../ui/LoadingState';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
GlobalWorkerOptions.workerSrc = workerUrl;

function openPdf(bytes:Uint8Array){
  const assets=new URL(`${import.meta.env.BASE_URL}pdfjs/`,window.location.href).href;
  return getDocument({data:Uint8Array.from(bytes),useSystemFonts:true,enableXfa:false,cMapUrl:assets+'cmaps/',cMapPacked:true,standardFontDataUrl:assets+'standard_fonts/',wasmUrl:assets+'wasm/'});
}

export async function pdfExcerpt(bytes:Uint8Array){
  const task=openPdf(bytes);
  try{
    const pdf=await task.promise;
    let text='',partial=pdf.numPages>8;
    for(let i=1;i<=Math.min(8,pdf.numPages)&&text.length<30000;i++){
      const page=await pdf.getPage(i);
      const content=await page.getTextContent();
      const value=content.items.map(item=>'str' in item?item.str:'').join(' ').trim();
      if(!value)partial=true;
      text+=value+'\n';
      page.cleanup();
    }
    return {text:text.slice(0,30000).trim(),partial:partial||text.length>=30000};
  }finally{await task.destroy()}
}

export type PreviewPage = {page: number; text: string; canvas: HTMLCanvasElement};
type PageProps = {name: string; onPage?: (page?: PreviewPage) => void};
type Opened = {bytes: Uint8Array} & ({pdf: PDFDocumentProxy} | {error: string});

export default function PdfPreview({bytes, name, onPage}: PageProps & {bytes: Uint8Array}) {
  const [loaded, setLoaded] = useState<Opened>();
  const [page, setPage] = useState(1);
  useEffect(() => {
    let active = true;
    setPage(1);
    setLoaded(undefined);
    const task = openPdf(bytes);
    task.promise.then(pdf => {
      if (active) setLoaded({bytes, pdf});
    }, reason => {
      if (active) setLoaded({bytes, error: reason?.name === 'PasswordException'
        ? '此 PDF 已加密，请在本地 PDF 阅读器中打开。' : 'PDF 暂时无法读取，请查看原文件。'});
    });
    return () => { active = false; void task.destroy(); };
  }, [bytes]);

  // Drop the preceding document during the render that changes the source.
  const current = loaded?.bytes === bytes ? loaded : undefined;
  return <div className="qd-attachment-pdf">{!current ? <LoadingState size="inline">正在读取 PDF</LoadingState>
    : 'error' in current ? <p role="alert">{current.error}</p> : <>
      <div className="qd-attachment-pdf-controls">
        <button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>上一页</button>
        <span role="status">{page} / {current.pdf.numPages} 页</span>
        <button type="button" disabled={page >= current.pdf.numPages} onClick={() => setPage(value => value + 1)}>下一页</button>
      </div>
      <PdfSheet key={page} pdf={current.pdf} page={page} name={name} onPage={onPage}/>
    </>}</div>;
}

function PdfSheet({pdf, page, name, onPage}: PageProps & {pdf: PDFDocumentProxy; page: number}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState(false);
  const [text, setText] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true, render: RenderTask | undefined, sheet: PDFPageProxy | undefined;
    pdf.getPage(page).then(value => {
      if (!active) return;
      sheet = value;
      void value.getTextContent().then(content => {
        if (active) setText(content.items.map(item => 'str' in item ? item.str : '').join(' '));
      }, () => { if (active) setText(''); });
      const original = value.getViewport({scale: 1});
      const viewport = value.getViewport({scale: Math.min(1.5, 1200 / original.width, 1800 / original.height)});
      target.width = viewport.width;
      target.height = viewport.height;
      render = value.render({canvas: target, viewport, annotationMode: 0});
      return render.promise;
    }).then(() => { if (active) setRendered(true); })
      .catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      render?.cancel();
      sheet?.cleanup();
      target.width = target.height = 0;
    };
  }, [pdf, page]);

  // The canvas can be shown before text extraction finishes. Only publish
  // a matching pair, and invalidate it before the next page is interactive.
  useLayoutEffect(() => {
    if (!onPage || !rendered || text === undefined || !canvas.current) return;
    onPage({page, text, canvas: canvas.current});
    return () => onPage(undefined);
  }, [onPage, page, rendered, text]);

  if (failed) return <p role="alert">此页无法预览，请查看原文件。</p>;
  return <>
    {!rendered && <LoadingState size="inline">正在读取 PDF</LoadingState>}
    <canvas ref={canvas} aria-label={name + '，第 ' + page + ' 页'} aria-busy={!rendered} role="img"
      style={!rendered ? {display: 'none'} : undefined}/>
    {rendered && text && <details className="qd-attachment-pdf-text"><summary>读取页面文字</summary><p>{text}</p></details>}
  </>;
}
