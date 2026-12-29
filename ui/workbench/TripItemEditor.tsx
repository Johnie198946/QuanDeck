import {useMemo,useState} from 'react';
import {RouteConfirmationFields} from './RouteConfirmationFields';
import {inferAtlasRoute,validateAtlasRoute} from '../../src/data/maps/confirmedRoute';
import {TripRichText} from './TripRichText';
import {MaterialThumbnail} from './BriefAttachmentGallery';
import {safeResourceUrl} from '../../src/components/results/ReplyResourcePreview';
import type {TripDay,TripItem} from '../../src/data/tripPlan';
import {Icon} from '../../src/components/ui/Icon';
import {pickedPoint} from '../../src/data/maps/routeEditing';
import {PlaceThumb,ReadingPlaceSearch} from './ReadingPlaceSearch';
import {hasPoint,type ReadingPlace} from '../../src/data/maps/readingPlace';
import {tripItemMap} from '../../src/data/maps/tripMapData';
import {TripMap} from './TripMap';

export interface TripItemDraft {
  item:TripItem; original?:TripItem; from:string; to:string; uploads:File[];
}
export function TripItemEditor({draft,days,places,busy,project,onChange,onCancel,onSave}:{
  draft:TripItemDraft;days:TripDay[];places:ReadingPlace[];busy:boolean;project:string;
  onChange:(next:TripItemDraft)=>void;onCancel:()=>void;onSave:(item:TripItem)=>void;
}) {
  const [mapOpen,setMapOpen]=useState(false);
  const {item}=draft,[search,setSearch]=useState(false),[issue,setIssue]=useState('');
  const route=useMemo(()=>{
    if(item.routeDraft)return item.routeDraft;
    if(item.routeAtlas && item.body===draft.original?.body && item.title===draft.original.title)return item.routeAtlas.route;
    const plain={...item,routeAtlas:undefined};
    return inferAtlasRoute(item.title,item.body,tripItemMap(plain)) ?? item.routeAtlas?.route;
  },[item,draft.original]);
  function update(patch:Partial<TripItem>) {
    const textChanged=patch.body!==undefined || patch.title!==undefined;
    onChange({...draft,item:{...item,...(textChanged&&{routeDraft:undefined}),...patch}});
  }
  function choose(place:ReadingPlace,_query:string,origin:string) {
    const point=pickedPoint(place,origin==='direct');
    if(!hasPoint(point)){setIssue('这个地点尚无坐标。可联网查找，或直接输入纬度、经度。');return;}
    update({place:{...point,photo:place.photo}});setSearch(false);setIssue('');
  }
  return <form className="qtrip-editor" onSubmit={e=>{e.preventDefault();if(busy || !item.title.trim())return;
    try {if(route)validateAtlasRoute(route);onSave({...item,routeDraft:route&&{...route,title:item.title.trim()}});}
    catch(error){setIssue(error instanceof Error?error.message:'请检查路线。');}}}>
    <header><h3>{draft.original?'编辑条目':'添加条目'}</h3></header>
    <fieldset disabled={busy}>
      <label className="qtrip-edit-title">标题<input autoFocus required value={item.title} placeholder="地点、活动或一条灵感" onChange={e=>update({title:e.target.value})}/></label>
      <label>安排到<select aria-label="安排到" value={draft.to} onChange={e=>onChange({...draft,to:e.target.value})}><option value="ideas">待安排</option>{days.map((day,i)=><option key={day.id} value={day.id}>Day {i+1}{day.title?' · '+day.title:''}</option>)}</select></label>
      <TripRichText key={item.id} value={item.body} disabled={busy} onChange={body=>update({body})}/>
      <RouteConfirmationFields places={places} title={item.title} route={route} onChange={routeDraft=>update({routeDraft})}/>
      <div className="qtrip-editor-field"><strong>地点</strong>
        {item.place&&<div className="qtrip-file"><span><PlaceThumb place={item.place}/>{item.place.label}</span><button type="button" aria-label="移除地点" onClick={()=>update({place:undefined})}><Icon name="close" size={14}/></button></div>}
        {search?<><ReadingPlaceSearch places={places} onDirty={()=>{}} onChoose={choose}/><button type="button" className="qtrip-link" onClick={()=>{setSearch(false);setIssue('');}}>取消查找</button></>:<button type="button" className="qtrip-sub" onClick={()=>setSearch(true)}><Icon name="map-pin" size={15}/>{item.place?'更换地点':'添加地点'}</button>}
        {tripItemMap(item)&&<><button type="button" className="qtrip-link" aria-expanded={mapOpen} onClick={()=>setMapOpen(!mapOpen)}><Icon name="map-pin" size={15}/>{mapOpen?'收起地点预览':'预览地点地图'}</button>{mapOpen&&<TripMap items={[item]}/>}</>}
      </div>
      <div className="qtrip-editor-field"><strong>图片</strong>
        {item.images.map((image,i)=><div className="qtrip-file" key={image.file?.id??image.url??i}><span>{image.file
          ? <MaterialThumbnail source={{file:image.file,storage:image.storageId ?? project,...(image.noteId?{noteId:image.noteId}:{owner:{kind:'trip',itemId:item.id}})}} fallback={<Icon name="picture" size={16}/>}/>
          : safeResourceUrl(image.url).startsWith('https:') && <img src={image.url} alt={image.name} referrerPolicy="no-referrer"/>}{image.name}</span><button type="button" aria-label={'移除 '+image.name} onClick={()=>update({images:item.images.filter((_,j)=>j!==i)})}><Icon name="close" size={14}/></button></div>)}
        {draft.uploads.map((file,i)=><div className="qtrip-file" key={i}><span><Icon name="picture" size={15}/>{file.name}</span><button type="button" aria-label={'移除 '+file.name} onClick={()=>onChange({...draft,uploads:draft.uploads.filter((_,j)=>j!==i)})}><Icon name="close" size={14}/></button></div>)}
        <label className="qtrip-upload"><Icon name="plus" size={15}/>添加图片<input type="file" multiple accept="image/*" aria-label="添加图片" onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';
          if(files.some(f=>!f.type.startsWith('image/'))){setIssue('请选择图片文件。');return;}
          setIssue('');onChange({...draft,uploads:[...draft.uploads,...files]});
        }}/></label>
      </div>
      {issue&&<p role="alert">{issue}</p>}
    </fieldset>
    <footer><button type="button" className="qtrip-sub" onClick={onCancel} disabled={busy}>取消</button><button type="submit" className="qtrip-primary" disabled={busy||!item.title.trim()}>{busy?'保存中…':route?'确认路线并保存':'保存条目'}</button></footer>
  </form>;
}
