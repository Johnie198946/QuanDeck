import { blobFromBytes } from '../../data/blobFromBytes';
import { useEffect, useState, type ReactNode } from 'react';
import type { PreviewPicture, RuntimeAttachmentPreview, SlideFrame } from '../../integration/desktop';

type Deck=Extract<RuntimeAttachmentPreview,{kind:'slides'}>;
function Picture({picture,alt}:{picture:PreviewPicture;alt:string}){
  const [photo,show]=useState<{picture:PreviewPicture;url:string}>();
  const [error,fail]=useState(false);
  useEffect(()=>{
    const url=URL.createObjectURL(blobFromBytes(picture.bytes, picture.mime));
    fail(false);
    show({url,picture});
    return ()=>URL.revokeObjectURL(url);
  },[picture]);
  if(error)return <span className="qd-attachment-error" role="alert">图片无法读取，请查看原文件。</span>;
  return photo?.picture===picture?<img alt={alt} src={photo.url} onError={()=>fail(true)}/>:null;
}

function Drawing({frame,pictures,label}:{frame:SlideFrame;pictures:PreviewPicture[];label:string}){
  return <div className="qd-slide-frame" role="img" aria-label={label}
    style={{aspectRatio:frame.ratio,maxWidth:'calc((100dvh - 288px) * '+frame.ratio+')',backgroundColor:frame.background}}>
    {frame.layers.map((l,i)=>{
      const box={left:l.x*100+'%',top:l.y*100+'%',width:l.w*100+'%',height:l.h*100+'%'};
      if(l.kind==='picture')return pictures[l.image]&&<div key={i} style={box}><Picture picture={pictures[l.image]} alt=""/></div>;
      return <div key={i} style={{...box,backgroundColor:l.fill,borderRadius:l.radius+'%',textAlign:l.align,color:l.color,
        border:l.stroke?'1px solid '+l.stroke:undefined,fontSize:l.size*100+'cqw',fontWeight:l.bold?700:400,justifyContent:l.anchor}}>
        <span>{l.text}</span>
      </div>;
    })}
  </div>;
}

export function SlidePreview({data,cover,sheet,go}:{data:Deck;cover:ReactNode;sheet:number;go:(n:number)=>void}){
  const [text,read]=useState(false);
  const index=Math.max(0,Math.min(sheet,data.slides.length-1)),label='第 '+(index+1)+' 页';
  const lines=data.slides[index],frame=data.frames?.[index],pictures=data.pictures??[];
  const photo=!data.frames&&pictures[index];
  return <div className="qd-slides-preview" onKeyDown={e=>{
    if(e.target instanceof HTMLSelectElement||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();e.stopPropagation();
      go(Math.min(data.slides.length-1,Math.max(0,index+(e.key==='ArrowLeft'?-1:1))));
    }
  }}>
    {photo?<figure className="qd-slide-photo"><Picture picture={photo} alt={label}/>
      {photo.name&&<figcaption>{photo.name}</figcaption>}</figure>:
    frame&&(!text||!lines?.length)?<Drawing frame={frame} pictures={pictures} label={label+'简化预览'}/>:
    <>{index===0&&!frame&&cover}
      <section key={index} aria-label={label+'文字'} tabIndex={0}>
        {lines?.length?<><h3>{lines[0]}</h3>{lines.slice(1).map((line,i)=><p key={i}>{line}</p>)}</>:
          <p>本页未包含可读取的文字，请打开原演示稿查看。</p>}
      </section>
    </>}
    <nav aria-label="幻灯片翻页">
      <button type="button" disabled={index<=0} onClick={()=>go(index-1)}>上一页</button>
      <label><select aria-label="跳转到幻灯片" value={index} onChange={e=>go(Number(e.target.value))}>
        {data.slides.map((row,i)=><option key={i} value={i}>{i+1}{row[0]?' · '+row[0].slice(0,32):''}</option>)}
      </select><span aria-live="polite">{index+1} / {data.slides.length}</span></label>
      <button type="button" disabled={index>=data.slides.length-1} onClick={()=>go(index+1)}>下一页</button>
      {frame&&!!lines?.length&&<button type="button" aria-pressed={text} onClick={()=>read(v=>!v)}>{text?'看版面':'看文字'}</button>}
    </nav>
  </div>;
}
