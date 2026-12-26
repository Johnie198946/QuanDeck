import { LoadingState } from '../../src/components/ui/LoadingState';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { RuntimeAttachmentPreview } from '../../src/integration/desktop';
import { htmlText } from './monitorFile';
import type { MaterialFile } from '../../src/data/projections/outcomeMaterials';
import { readMaterialFile } from './readMaterialFile';

const PdfPreview=lazy(()=>import('../../src/components/runtime/PdfPreview'));

function Sample({preview}:{preview:RuntimeAttachmentPreview}) {
  const [image,setImage]=useState('');
  useEffect(()=>{
    if (preview.kind!=='image') return;
    const url=URL.createObjectURL(new Blob([Uint8Array.from(preview.bytes)],{type:preview.mime}));
    setImage(url);
    return ()=>URL.revokeObjectURL(url);
  },[preview]);
  if(preview.kind==='image')return image?<img className="qsc-sample-image" src={image} alt=""/>:null;
  if(preview.kind==='pdf')return <div className="qsc-sample-pdf"><Suspense fallback={<LoadingState size="inline">正在打开 PDF</LoadingState>}><PdfPreview bytes={preview.bytes} name={preview.name}/></Suspense></div>;
  if(preview.kind==='spreadsheet'){
    const sheet=preview.sheets[0];
    return <table className="qsc-sample-grid"><tbody>{sheet?.rows.slice(0,3).map((row,i)=><tr key={i}>{row.cells.slice(0,4).map((cell,j)=><td key={j}>{cell.text || cell.formula}</td>)}</tr>)}</tbody></table>;
  }
  const text=preview.kind==='document'?preview.blocks.slice(0,4).map(block=>block.kind==='table'?block.rows[0]?.join(' · '):block.text).join(' ')
    :preview.kind==='slides'?preview.slides[0]?.join(' · '):preview.kind==='text'?preview.text:preview.kind==='html'?htmlText(preview.html).slice(0,4).join(' '):'';
  return text?<span className="qsc-sample-prose">{text.slice(0,300)}</span>:null;
}

/** Keep preview workers and decoded byte buffers bounded by the visible portion of the list. */
export function ProjectCollectionFileSample({source}:{source:MaterialFile}) {
  const frame=useRef<HTMLDivElement>(null);
  const [near,setNear]=useState(false),[preview,setPreview]=useState<RuntimeAttachmentPreview>();
  useEffect(()=>{
    const node=frame.current;
    if(!node)return;
    const observer=new IntersectionObserver(([entry])=>setNear(entry.isIntersecting),{rootMargin:'40px'});
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    let live=true;
    if(near)void readMaterialFile(source,true).then(data=>{if(live)setPreview(data);},()=>{});
    else setPreview(undefined);
    return ()=>{live=false;};
  },[near,source.storage,source.noteId,source.file.id]);
  return <div ref={frame} className="qsc-sample-file" aria-hidden="true" inert>
    {preview && <Sample preview={preview}/>}
  </div>;
}
