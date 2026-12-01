import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { downloadOutputFile } from '../../src/data/outputFiles';
import { KNOWLEDGE_FILES } from '../../src/data/knowledgeNotes';
import type { OutputAttachment } from '../../src/data/types';
import { acquireNotePicture, isPreviewableNotePicture } from '../../src/components/knowledge/NoteThumbnail';
import { Icon } from '../../src/components/ui/Icon';
import './reading-pictures.css';

type Picture = { id: string; name: string; file?: OutputAttachment; url?: string };

function pictureGroups(body: string, files: OutputAttachment[], urls: ReadonlyMap<string,string>) {
  const saved = new Map(files.filter(isPreviewableNotePicture).map(file => [file.id,file]));
  const seen = new Set<string>();
  const groups: Picture[][] = [];
  let current: Picture[] = [];
  const finish = () => { if(current.length)groups.push(current);current=[]; };
  for (const line of body.split('\n')) {
    if (!line.trim()) continue;
    const links = [...line.matchAll(/(!?)\[([^\]\n]*)\]\(attachment:([\w-]+)\)/g)];
    const onlyPictures = links.length && !line.replace(/!?\[[^\]\n]*\]\(attachment:[\w-]+\)/g,'').trim() &&
      links.every(([,image,,id])=>saved.has(id)||image&&urls.has(id));
    if(!onlyPictures)finish();
    for (const [,image,alt,id] of links) {
      const file = saved.get(id), url = image ? urls.get(id) : undefined;
      if (seen.has(id) || (!file && !url)) continue;
      seen.add(id);
      current.push({id,name:alt || file?.name || '正文图片',file,url});
    }
    if(!onlyPictures)finish();
  }
  finish();
  for (const file of saved.values()) if (!seen.has(file.id)) current.push({id:file.id,name:file.name,file,url:urls.get(file.id)});
  finish();
  return groups;
}

function Tile({ picture, noteId, selected, muted, choose, navigate }: {
  picture: Picture; noteId: string; selected: boolean; muted: boolean;
  choose: () => void; navigate: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const tile=useRef<HTMLButtonElement>(null);
  const [near,setNear]=useState(false);
  useEffect(()=>{
    const node=tile.current;
    if(!node || near)return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))setNear(true);},{rootMargin:'180px'});
    observer.observe(node);
    return ()=>observer.disconnect();
  },[near]);
  const [source,setSource] = useState<string>();
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    setSource(undefined); setFailed(false);
    if (picture.url || !picture.file || (!near && !selected)) return;
    let alive = true;
    const handle = acquireNotePicture(noteId,picture.file,selected?'enlarged':'thumbnail');
    void handle.url.then(url => { if (alive) setSource(url); },() => { if (alive) setFailed(true); });
    return () => { alive = false; handle.release(); };
  }, [noteId,picture.id,picture.url,picture.file?.size,picture.file?.type,near,selected]);
  const src = picture.url ?? source;
  return <button ref={tile} type="button" className="qr-picture-tile" data-picture-id={picture.id} data-muted={muted || undefined}
    aria-label={(selected ? '收起图片，' : '放大图片，')+picture.name} aria-pressed={selected}
    tabIndex={muted ? -1 : 0} inert={muted} onClick={choose} onKeyDown={navigate}>
    <span className="qr-picture-frame">
      {src && !failed ? <img src={src} alt={picture.name} draggable={false} decoding="async" loading={selected ? 'eager' : 'lazy'} onError={()=>setFailed(true)}/>
        : <span className="qr-picture-fallback"><Icon name="picture" size={19}/>{failed ? '图片暂时无法读取' : '正在读取图片…'}</span>}
      {selected && <span className="qr-picture-collapse" aria-hidden="true"><Icon name="contract" size={16}/></span>}
    </span>
  </button>;
}

export function ReadingPictures({ noteId, body, files, urls, selectedId, select }: {
  noteId: string; body: string; files: OutputAttachment[]; urls: ReadonlyMap<string,string>; selectedId?: string;
  select: (id?: string) => void;
}) {
  const [downloadError,setDownloadError]=useState('');
  useEffect(()=>setDownloadError(''),[selectedId]);
  const gallery = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => pictureGroups(body,files,urls), [body,files,urls]);
  const pictures = groups.flat();
  const selected = pictures.find(picture => picture.id===selectedId);

  useLayoutEffect(() => {
    const root = gallery.current, pane = root?.closest<HTMLElement>('.qr-reading-detail-content');
    if (!selected || !root || !pane) return;
    const tiles = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-picture-id]'));
    const active = tiles.find(tile=>tile.dataset.pictureId===selected.id);
    if (!active) return;
    const holder = pane.getBoundingClientRect(), initial = active.getBoundingClientRect();
    if (initial.bottom < holder.top || initial.top > holder.bottom) pane.scrollTop += initial.top-holder.top - (holder.height-initial.height)/2;
    function position() {
      if (!active || !pane) return;
      const bounds = pane.getBoundingClientRect(), field = active.getBoundingClientRect();
      const controls = pane.parentElement?.querySelector('.qr-detail-controls')?.getBoundingClientRect();
      const top = Math.max(bounds.top,controls ? controls.bottom+4 : 0,0);
      const bottom = Math.min(bounds.bottom,window.innerHeight);
      const width = Math.max(1,pane.clientWidth-24), height = Math.max(1,bottom-top-24);
      const img = active.querySelector('img');
      const ratio = img?.naturalWidth && img.naturalHeight ? img.naturalWidth/img.naturalHeight : field.width/Math.max(field.height,1);
      const center = bounds.left+pane.clientWidth/2;
      active.style.setProperty('--qr-zoom-width',Math.min(width,height*ratio)+'px');
      active.style.setProperty('--qr-zoom-height',Math.min(height,width/ratio)+'px');
      active.style.setProperty('--qr-zoom-x',(center-field.left-field.width/2)+'px');
      active.style.setProperty('--qr-zoom-y',((top+bottom)/2-field.top-field.height/2)+'px');
      for (const tile of tiles) {
        if (tile===active) continue;
        const cell = tile.getBoundingClientRect();
        const distance = cell.left+cell.width/2 < center ? bounds.left-cell.right-8 : bounds.right-cell.left+8;
        tile.style.setProperty('--qr-leave-x',distance+'px');
      }
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(active); observer.observe(pane);
    root.addEventListener('load',position,true); window.addEventListener('resize',position);
    // Opening from a body image also transfers focus into its enlarged view.
    const frame = requestAnimationFrame(()=>active.focus({preventScroll:true}));
    return () => {
      cancelAnimationFrame(frame);observer.disconnect();root.removeEventListener('load',position,true);window.removeEventListener('resize',position);
    };
  }, [selected?.id,pictures.length]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, picture: Picture) {
    if (event.key === 'Escape' && selected) { event.preventDefault(); event.stopPropagation(); select(); return; }
    const index = pictures.findIndex(item => item.id===picture.id);
    let next: number;
    if (event.key === 'ArrowLeft') next=Math.max(0,index-1);
    else if (event.key === 'ArrowRight') next=Math.min(pictures.length-1,index+1);
    else if (event.key === 'Home') next=0;
    else if (event.key === 'End') next=pictures.length-1;
    else return;
    event.preventDefault();
    if (selected) select(pictures[next].id);
    else gallery.current?.querySelectorAll<HTMLButtonElement>('[data-picture-id]')[next]?.focus();
  }
  if (!pictures.length) return <p className="qr-reading-empty">尚未添加图片。</p>;
  return <>{selected?.file && <div className="qr-picture-actions">
    <button type="button" onClick={()=>void downloadOutputFile(KNOWLEDGE_FILES,selected.file!).catch(()=>setDownloadError('图片下载失败，请重试。'))}>下载图片原件</button>
    {downloadError && <small role="alert">{downloadError}</small>}
  </div>}<div ref={gallery} className="qr-pictures" data-zoom={selected ? true : undefined} aria-label="笔记图片">
    {groups.map((group,index)=><div className="qr-picture-group" data-count={group.length} role="group" aria-label={'第 '+(index+1)+' 组图片'} key={group[0].id}>
      {group.map(picture=><Tile key={picture.id} noteId={noteId} picture={picture} selected={selected?.id===picture.id} muted={!!selected && selected.id!==picture.id}
        choose={()=>select(selected?.id===picture.id ? undefined : picture.id)} navigate={event=>navigate(event,picture)}/>)}
    </div>)}
  </div></>;
}
