import { useEffect, useRef, useState } from 'react';
import { LoadingState } from '../ui/LoadingState';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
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

export type PreviewPage={page:number;text:string;canvas:HTMLCanvasElement};
export default function PdfPreview({ bytes, name, onPage }: { bytes: Uint8Array; name: string; onPage?:(page?:PreviewPage)=>void }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null), [page, setPage] = useState(1), [error, setError] = useState(''), [rendering, setRendering] = useState(true), [pageText, setPageText] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true; setError(''); setPage(1); setDocument(null); setRendering(true); setPageText('');
    const task = openPdf(bytes);
    task.promise.then(value => { if (active) setDocument(value); }).catch(reason => { if (active) setError(reason?.name === 'PasswordException' ? '此 PDF 已加密，请在本地 PDF 阅读器中打开。' : 'PDF 暂时无法读取，请查看原文件。'); });
    return () => { active = false; void task.destroy(); };
  }, [bytes]);
  useEffect(() => {
    if (!document) return;
    let active = true, render: RenderTask | undefined; setRendering(true); setPageText('');
    document.getPage(page).then(value => {
      if (!active || !canvas.current) return;
      void value.getTextContent().then(content => { if (active) setPageText(content.items.map(item => 'str' in item ? item.str : '').join(' ')); }).catch(() => {});
      const original = value.getViewport({ scale: 1 });
      const viewport = value.getViewport({ scale: Math.min(1.5, 1200 / original.width, 1800 / original.height) });
      canvas.current.width = viewport.width; canvas.current.height = viewport.height;
      render = value.render({ canvas: canvas.current, viewport, annotationMode: 0 });
      return render.promise;
    }).then(() => { if (active) setRendering(false); }).catch(reason => { if (active && reason?.name !== 'RenderingCancelledException') { setError('此页无法预览，请查看原文件。'); setRendering(false); } });
    return () => { active = false; render?.cancel(); };
  }, [document, page]);
  useEffect(()=>{
    if(!onPage)return;
    onPage(!error&&!rendering&&canvas.current?{page,text:pageText,canvas:canvas.current}:undefined);
  },[onPage,pageText,rendering,error,page]);
  return <div className="qd-attachment-pdf">{error ? <p role="alert">{error}</p> : <>
    {document && <div className="qd-attachment-pdf-controls">
      <button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>上一页</button>
      <span role="status">{page} / {document.numPages} 页</span>
      <button type="button" disabled={page >= document.numPages} onClick={() => setPage(value => value + 1)}>下一页</button>
    </div>}
    {(rendering || !document) && <LoadingState size="inline">正在读取 PDF</LoadingState>}
    <canvas ref={canvas} aria-label={`${name}，第 ${page} 页`} aria-busy={rendering} role="img"
      style={rendering ? { display: 'none' } : undefined}/>
    {pageText && <details className="qd-attachment-pdf-text"><summary>读取页面文字</summary><p>{pageText}</p></details>}
  </>}</div>;
}
