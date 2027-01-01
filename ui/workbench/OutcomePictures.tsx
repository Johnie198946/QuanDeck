import { blobFromBytes } from '../../src/data/blobFromBytes';
import {useEffect, useRef, useState} from 'react';
import {PhotoDialog} from '../../src/components/discussion/VisualMedia';
import type {KnowledgeLibrary} from '../../src/data/knowledgeNotes';
import {outcomePictureSources, type OutcomePictureSource} from '../../src/data/outcomePictures';
import type {Snapshot} from '../../src/data/types';
import {readMaterialFile} from './readMaterialFile';
import './outcome-pictures.css';

// Several sections may refer to the same library revision. Do not walk every
// project's notes once per day or keep old snapshots alive after navigation.
const indexes=new WeakMap<KnowledgeLibrary,{snapshot:Snapshot; sources:Map<string,OutcomePictureSource>}>();

function Picture({picture}:{picture:OutcomePictureSource}) {
  const figure=useRef<HTMLElement>(null);
  const [url,setUrl]=useState<string|undefined>('url' in picture ? picture.url : undefined);
  const [failed,setFailed]=useState(false);
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>{
    if (!('file' in picture)) return;
    const source=picture.file;
    let active=true;
    let blobUrl='';
    async function load() {
      try {
        const preview=await readMaterialFile(source);
        if (!active) return;
        if (preview.kind!=='image' || !preview.bytes.length) {setFailed(true);return;}
        blobUrl=URL.createObjectURL(blobFromBytes(preview.bytes, preview.mime));
        setUrl(blobUrl);
      } catch { if (active) setFailed(true); }
    }
    const observer=typeof IntersectionObserver==='function' ? new IntersectionObserver(([entry])=>{
      if (entry.isIntersecting) {observer?.disconnect();void load();}
    },{rootMargin:'180px'}) : undefined;
    if (observer && figure.current) observer.observe(figure.current);
    else void load();
    return ()=>{active=false;observer?.disconnect();if (blobUrl) URL.revokeObjectURL(blobUrl);};
  },[picture]);
  if (failed) return null;
  const credit='credit' in picture ? picture.credit : undefined;
  const source='source' in picture ? picture.source : undefined;
  return <figure ref={figure} data-picture-id={picture.id}>
    {url && <>
      <button type="button" aria-label={'放大图片：'+picture.title} onClick={()=>setExpanded(true)}>
        <img src={url} alt={picture.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>
      </button>
      <figcaption>{picture.title}{credit && <> · {credit}</>}{source && <> · <a href={source} target="_blank" rel="noreferrer">图片来源 ↗</a></>}</figcaption>
      {expanded && <PhotoDialog url={url} alt={picture.title} caption={credit} source={source} onClose={()=>setExpanded(false)}/>}
    </>}
  </figure>;
}

export function OutcomePictures({library,snapshot,ids}:{library:KnowledgeLibrary;snapshot:Snapshot;ids:readonly string[]}) {
  if (!ids.length) return null;
  let index=indexes.get(library);
  if (index?.snapshot!==snapshot) {
    index={snapshot,sources:outcomePictureSources(library,snapshot)};
    indexes.set(library,index);
  }
  const {sources}=index;
  const pictures=Array.from(new Set(ids)).flatMap(id=>sources.get(id) ?? []);
  if (!pictures.length) return null;
  return <div className="qsg-outcome-pictures">
    {pictures.map(picture=><Picture key={picture.id} picture={picture}/>)}
  </div>;
}
