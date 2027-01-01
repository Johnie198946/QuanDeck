import { blobFromBytes } from '../../../src/data/blobFromBytes';
import {materialLabel} from '../../../src/data/materialLabel';
import {sceneHint} from '../../../src/data/placeContinuity';
import {useEffect,useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {KNOWLEDGE_FILES,type KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {readOutputPreview,downloadOutputFile,readOutputBlob,fileSize} from '../../../src/data/outputFiles';
import {desktopHost} from '../../../src/integration/desktop';
import {publicImageLink} from '../../../src/data/outcomePictures';
import {addNoteMedia} from '../../../src/data/studioStore';
import {useStudio,message} from './context';
import {Picture} from './Pictures';

type FileInfo=KnowledgeNote['attachments'][number];
function LocalMedia({file}:{file:FileInfo}){
  const {note,notify}=useStudio();
  const [url,src]=useState(''),[issue,warn]=useState(''),[busy,wait]=useState(false);
  const live=useRef(true);
  const blob=useRef('');
  useEffect(()=>{
    live.current=true;
    return ()=>{live.current=false;if(blob.current)URL.revokeObjectURL(blob.current)};
  },[]);
  const preview=async()=>{
    if(busy)return;
    wait(true);
    try{
      let source:Blob;
      if(desktopHost()){
        const media=await readOutputPreview(KNOWLEDGE_FILES,note.id,file);
        if(media.kind!=='video'&&media.kind!=='image')throw Error('请下载后用本机播放器打开。');
        source=blobFromBytes(media.bytes, media.mime);
      }else source=await readOutputBlob(KNOWLEDGE_FILES,file.id);
      if(live.current){blob.current=URL.createObjectURL(source);src(blob.current)}
    }catch(e){if(live.current)warn(message(e))}
    finally{if(live.current)wait(false)}
  };
  return <div className="qds-media-item">
    <div className="qds-heading">
      <button type="button" className="qds-text" disabled={!!url||busy} onClick={()=>void preview()}><Icon name="picture" size={16}/>{file.name} · {fileSize(file.size)}</button>
      <button type="button" className="qds-action" onClick={()=>void downloadOutputFile(KNOWLEDGE_FILES,file).catch(e=>notify(message(e),true))}>下载</button>
    </div>
    {issue&&<p role="status">{issue}</p>}
    {url&&(file.type.startsWith('image/')?<img src={url} alt={file.name}/>:file.type.startsWith('audio/')?
      <audio controls src={url}/>:<video controls playsInline src={url} onError={()=>warn('播放器不支持这个格式，可下载原件。')}/>)}
  </div>;
}

export function TripMedia(){
  const {note,places,studio,open,addMaterial,go,notify}=useStudio();
  const pick=useRef<HTMLInputElement>(null);
  const [busy,wait]=useState(false);
  const links=studio.clips.filter(c=>publicImageLink(c.url));
  const photos=places.filter(p=>p.profile.photos.length);
  const save=async(files:File[])=>{
    if(!files.length||busy)return;
    wait(true);const failed:string[]=[];
    for(const file of files){
      try{await addNoteMedia(note,file)}catch(e){failed.push(file.name+' · '+message(e))}
    }
    if(failed.length)notify(failed.join('，'),true);else notify('已保存 '+files.length+' 个文件');
    wait(false);
  };
  return <section className="qds-pad qds-media">
    <div className="qds-heading"><h2>音视频与照片</h2>
      <div className="qds-actions">
        <button type="button" className="qds-action" onClick={addMaterial}><Icon name="link" size={14}/>存链接</button>
        <button type="button" className="qds-action" disabled={busy} onClick={()=>pick.current?.click()}><Icon name="plus" size={14}/>{busy?'保存中':'添加文件'}</button>
      </div>
    </div>
    <input hidden type="file" ref={pick} multiple accept="image/*,audio/*,video/*" onChange={e=>{void save(Array.from(e.target.files||[]));e.target.value=''}}/>
    {note.attachments.map(a=><LocalMedia file={a} key={a.id}/>)}
    {links.map(c=>{
      const {heading,host,detail}=materialLabel(c);
      return <a className="qds-media-link" key={c.id} href={c.url} target="_blank" rel="noreferrer"><Icon name="link" size={16}/><span>{heading}<small>{[host!==heading?host:'',detail].filter(Boolean).join(' · ')}</small></span><Icon name="external" size={13}/></a>
    })}
    {!links.length&&!note.attachments.length&&<p className="qds-meta">保存想看的游记、视频链接，或上传这次旅行的照片与录音。</p>}
    <div className="qds-heading"><h3>地点相册</h3><button type="button" className="qds-text" onClick={()=>go('inspire')}>找灵感<Icon name="chevron-right" size={14}/></button></div>
    <div className="qds-grid qds-inspiration">{photos.map(p=>
      <button key={p.key} type="button" onClick={()=>open(p,p.profile.photos[0].url)}><div className="qds-visual"><Picture wait alt={p.name} photos={p.profile.photos}/></div>
        <b>{p.name}</b><small>{[p.profile.photos.length+' 张',sceneHint(p.profile.photos[0],studio.seed)].filter(Boolean).join(' · ')}</small></button>)}</div>
    {!photos.length&&<button className="qds-action" type="button" onClick={()=>go('explore')}>探索有照片的地点</button>}
  </section>;
}
