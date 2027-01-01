import {useEffect,useMemo,useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {checkPhotoSet,photoAccept} from '../../../src/data/photoUpload';
import {areaLandmark} from '../map/placeSearchPhotos';
import {catalogPhoto} from '../../../src/data/maps/placeMedia';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';
import {albumLimit,type PhotoOrigin} from '../../../src/data/tripPlaceCapture';
import {publicImageLink} from '../../../src/data/publicImageLink';
import type {GoogleNotePoint,PlaceSearchResult} from '../../../src/data/noteMap';
import {desktopHost} from '../../../src/integration/desktop';
import {readGoogleNoteGuide} from '../../../src/integration/googlePlacesFrame';
import {webPictures,type PhotoEdit,type PhotoInput} from '../../../src/data/tripPlacePhotos';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {message} from './context';
import {Picture} from './Pictures';
import {guidePhotos,placeAlbum,viewPhotoId,type ViewPhoto} from './placeCovers';
import {catalogPhotoView} from '../../../src/data/tripBundledPhotos';

type Item={key:string;added?:PhotoInput;original?:ViewPhoto};
const supported=(file:File)=>/^image\/(?:png|jpe?g|webp|gif|heic|heif)$/iu.test(file.type);
export function droppedPictures(files:FileList){
  return Array.from(files).filter(supported);
}

export type PhotoSelection={point:GoogleNotePoint;thumbnail?:PlaceSearchResult['thumbnail']};

// Only the user-selected place may contribute Maps media. Show its preview
// immediately, then append the independently resolved, credited full photos.
function useGooglePhotos(selection?:PhotoSelection){
  const host=desktopHost();
  const point=selection?.point;
  const key=point&&JSON.stringify([point.placeId,point.label,point.address,point.lat,point.lon]);
  const [done,set]=useState<{key:string;photos:ViewPhoto[]}>();
  const current=done?.key===key?done:undefined;
  useEffect(()=>{
    if(!key||!point||!host?.googleNoteMapFrame)return;
    const controller=new AbortController();
    const {label,placeId,address,lat,lon}=point;
    const selected={label,placeId,address,lat,lon};
    void readGoogleNoteGuide(route=>host.googleNoteMapFrame!(route),selected,controller.signal)
      .then(guide=>guidePhotos({name:label,point:selected},guide).filter(p=>p.google))
      .catch(()=>[]).then(photos=>{if(!controller.signal.aborted)set({key,photos})});
    return ()=>controller.abort();
  },[key,host]);
  const photos=[...current?.photos??[]];
  const thumb=selection?.thumbnail;
  const url=publicImageLink(thumb?.url),page=publicImageLink(thumb?.source);
  if(thumb&&point&&url&&page){
    const preview:ViewPhoto={url,page,caption:point.label,credit:thumb.credit,google:true};
    if(!photos.some(p=>viewPhotoId(p)===viewPhotoId(preview)))photos.unshift(preview);
  }
  return {photos,loading:!!key&&!!host?.googleNoteMapFrame&&!current};
}

export function useCapturePhotos(place:StudioPlace|undefined,source:string|undefined,images:string[]|undefined,initial?:File[],selection?:PhotoSelection,selected?:ReadingPlace,relocating=false,origins?:PhotoOrigin[]){
  const google=useGooglePhotos(selection);
  const [uploads,change]=useState<PhotoInput[]>(()=>initial?.slice(0,albumLimit).map(file=>({file,key:crypto.randomUUID()}))??[]);
  const [removed,remove]=useState<string[]>([]);
  const [picked,pick]=useState('');
  const [issue,warn]=useState('');
  const web=useMemo(()=>{
    if(!images?.length||!source)return [];
    try{return webPictures(images,source,origins).map(item=>({...item,key:crypto.randomUUID()}))}
    catch{return []}
  },[images,source,origins]);
  const area=selected&&areaLandmark(selected);
  const chosen=selected&&catalogPhoto(selected.catalogPhoto);
  const sourcePhoto=chosen||(area&&publicImageLink(area.url)&&{url:area.url,caption:area.caption,credit:area.credit,page:area.source,license:area.licenseUrl,lic:area.license});
  const previous=place?.profile.photos.filter(p=>!relocating||!catalogPhoto(p))??[];
  const existing=place?placeAlbum(place,[...previous,...place.profile.photoLinks??[]]):[];
  const originals=sourcePhoto?[sourcePhoto as ViewPhoto,...existing]:existing;
  const local:Item[]=[...uploads.map(added=>({key:added.key,added})),
    ...originals.filter(p=>p.fileId).map(original=>({key:original.fileId!,original})),
    ...web.map(added=>({key:added.key,added}))];
  const seen=new Set<string>([...removed,...place?.capture?.album?.hidden??[]]);
  const keep=(item:Item)=>!seen.has(item.key)&&seen.add(item.key);
  const available=local.filter(keep);
  // The attachment limit applies only to local files. A full row of link
  // photos must not push the selected venue's live photos out of the editor.
  const live=[...originals.filter(p=>!p.fileId),...google.photos].map(original=>({
    key:viewPhotoId(original),original:place&&!relocating&&!original.google?catalogPhotoView(place,original):original,
  }));
  const items:Item[]=[...available.slice(0,albumLimit),...live.filter(keep)];
  const active=items.findIndex(p=>p.key===(picked||place?.capture?.album?.cover));
  if(active>0)items.unshift(...items.splice(active,1));
  const edit:PhotoEdit={add:items.flatMap(p=>p.added?[p.added]:[]),remove:removed,google:google.photos.map(viewPhotoId),
    ...items[0]&&(active>=0||items[0].added)&&{cover:items[0].key}};
  function add(files:File[]){
    try{
      checkPhotoSet(files);
      const room=albumLimit-available.length;
      if(!room)throw Error('先移除一张照片，再添加新照片。');
      const added=files.slice(0,room).map(file=>({file,key:crypto.randomUUID()}));
      change(list=>[...added,...list]);
      if(!picked&&!place?.capture?.album?.cover)pick(added[0].key);
      warn(added.length<files.length?'只加入了前 '+added.length+' 张照片。':'');
    }catch(e){warn(message(e))}
  }
  return {edit,items,add,pick,loading:google.loading,issue:issue||(available.length>albumLimit?'最多保存 '+albumLimit+' 张附件，可移除后替换。':''),drop:(id:string)=>{
    warn('');remove(list=>[...list,id]);if(id===picked)pick('');
  },restore:removed.length?()=>remove(list=>list.slice(0,-1)):undefined};
}

function Preview({file}:{file:File}){
  const [url,set]=useState('');
  useEffect(()=>{
    const src=URL.createObjectURL(file);
    set(src);
    return ()=>URL.revokeObjectURL(src);
  },[file]);
  return url?<img key={url} src={url} alt="" onLoad={e=>{e.currentTarget.dataset.ready='true'}}/>:null;
}
export function CaptureThumbnail({item}:{item:Item}){
  return item.added?<Preview file={item.added.file}/>:item.original?<Picture photos={[item.original]} alt=""/>:null;
}
export function CapturePhotos({album,failed}:{album:ReturnType<typeof useCapturePhotos>;failed?:boolean}){
  const input=useRef<HTMLInputElement>(null);
  const roll=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(roll.current)roll.current.scrollLeft=0},[album.items[0]?.key]);
  const imported=album.items.flatMap(({added,original},i)=>{
    const credit=added?.credit||(original?.fileId&&original.credit),source=added?.source||original?.page;
    return credit&&source?[{credit,source,i}]:[];
  });
  const publicPhotos=album.items.flatMap((item,i)=>item.original?.license&&!item.original.google?[{photo:item.original,i}]:[]);
  const google=album.items.flatMap((item,i)=>item.original?.google?[{photo:item.original,i}]:[]);
  return <div className="qds-capture-pictures" role="group" aria-label="地点照片">
    <div className="qds-capture-photo-line">
      {album.items.length>0&&<div className="qds-capture-roll" ref={roll}>{album.items.map((item,i)=><span className="qds-capture-photo" key={item.key}
        data-origin={item.original?.google?'google':item.original?.license?'catalog':item.added?.source?'link':undefined}>
        <button type="button" aria-label={'将第 '+(i+1)+' 张设为封面'} aria-pressed={i===0} title={i?'设为封面':'当前封面'}
          onClick={()=>album.pick(item.key)}>
          <CaptureThumbnail item={item}/>
          {i===0&&<small>封面</small>}
        </button>
        <button type="button" className="qds-remove-photo" aria-label={'移除第 '+(i+1)+' 张照片'} title="移除照片" onClick={()=>album.drop(item.key)}>
          <Icon name="close" size={12}/></button>
      </span>)}</div>}
      <button type="button" className="qds-add-photo" aria-label="添加地点照片" title="点击、拖入或粘贴照片" onClick={()=>input.current?.click()}>
        <Icon name={album.items.length?'plus':'picture'} size={17}/>{album.items.length?'添加':'添加照片'}</button>
      <input hidden ref={input} type="file" multiple accept={photoAccept} onChange={e=>{
        const files=e.currentTarget.files;
        if(files?.length)album.add(Array.from(files));
        e.currentTarget.value='';
      }}/>
    </div>
    {(album.loading||failed||!!imported.length||album.items.length>1||album.restore||album.issue)&&<div className="qds-capture-photo-hint">
      <span>{album.issue||(album.loading?'正在添加照片…':failed&&!album.items.length?'未找到照片，可直接添加':failed?'部分照片未能下载':imported.length?album.items.length+' 张照片 · 点选设为封面':album.items.length>1?'点选图片设为封面':'')}</span>
      {album.restore&&<button type="button" className="qds-text" onClick={album.restore}>撤销移除</button>}
    </div>}
    {(imported.length>0||google.length>0||publicPhotos.length>0)&&<details className="qds-where-credit">
      <summary aria-label="照片信息">ⓘ</summary>
      {imported.map(({source,credit,i})=><div key={i}>第 {i+1} 张 · <a href={source} target="_blank" rel="noreferrer">{credit}</a></div>)}
      {publicPhotos.map(({photo,i})=><div key={photo.url}>第 {i+1} 张 · <a href={photo.page} target="_blank" rel="noreferrer">{photo.credit}</a>
        {' · '}<a href={photo.license} target="_blank" rel="noreferrer">{photo.lic||'许可'}</a></div>)}
      {google.length>0&&<span translate="no">Google Maps</span>}
      {google.map(({photo,i})=><div key={photo.url}><a href={photo.page} target="_blank" rel="noreferrer">第 {i+1} 张</a>
        {' · '}{photo.authors?.length?photo.authors.map(a=>a.url?<a key={a.name} href={a.url} target="_blank" rel="noreferrer">{a.name} </a>:
          <span key={a.name}>{a.name} </span>):photo.credit}</div>)}
    </details>}
  </div>;
}
