import {useState} from 'react';
import {tripItemPlaces,type TripDay,type TripItem} from '../../src/data/tripPlan';
import {Icon} from '../../src/components/ui/Icon';
import {ReadingPlaceSearch} from './ReadingPlaceSearch';
import type {ReadingPlace} from './readingPlace';
import {TripMap} from './TripMap';
import {hasPoint} from './map/PlaceMap';

export interface TripItemDraft {
  item:TripItem; original?:TripItem; from:string; to:string; uploads:File[];
}
export function TripItemEditor({draft,days,places,busy,onChange,onCancel,onSave}:{
  draft:TripItemDraft;days:TripDay[];places:ReadingPlace[];busy:boolean;
  onChange:(next:TripItemDraft)=>void;onCancel:()=>void;onSave:()=>void;
}) {
  const [mapOpen,setMapOpen]=useState(false);
  const {item}=draft,[search,setSearch]=useState(false),[issue,setIssue]=useState('');
  function update(patch:Partial<TripItem>) {onChange({...draft,item:{...item,...patch}});}
  function choose(place:ReadingPlace) {
    if(!hasPoint(place)){setIssue('这个地点尚无坐标。可联网查找，或直接输入纬度、经度。');return;}
    update({place:{label:place.label,lat:place.lat,lon:place.lon}});setSearch(false);setIssue('');
  }
  return <form className="qtrip-editor" onSubmit={e=>{e.preventDefault();if(!busy && item.title.trim())onSave();}}>
    <header><h3>{draft.original?'编辑条目':'添加条目'}</h3></header>
    <fieldset disabled={busy}>
      <label>标题<input autoFocus required value={item.title} placeholder="地点、活动或一条灵感" onChange={e=>update({title:e.target.value})}/></label>
      <label>安排到<select aria-label="安排到" value={draft.to} onChange={e=>onChange({...draft,to:e.target.value})}><option value="ideas">待安排</option>{days.map((day,i)=><option key={day.id} value={day.id}>Day {i+1}{day.title?' · '+day.title:''}</option>)}</select></label>
      <label>详情<textarea rows={5} value={item.body} placeholder="时间、交通、花费、备选方案或参考链接" onChange={e=>update({body:e.target.value})}/></label>
      <div className="qtrip-editor-field"><strong>地点</strong>
        {item.place&&<div className="qtrip-file"><span><Icon name="pin" size={15}/>{item.place.label}</span><button type="button" aria-label="移除地点" onClick={()=>update({place:undefined})}><Icon name="close" size={14}/></button></div>}
        {search?<><ReadingPlaceSearch inline places={places} onDirty={()=>{}} onChoose={choose}/><button type="button" className="qtrip-link" onClick={()=>{setSearch(false);setIssue('');}}>取消查找</button></>:<button type="button" className="qtrip-sub" onClick={()=>setSearch(true)}><Icon name="pin" size={15}/>{item.place?'更换地点':'添加地点'}</button>}
        {tripItemPlaces(item).length>0&&<><button type="button" className="qtrip-link" aria-expanded={mapOpen} onClick={()=>setMapOpen(!mapOpen)}><Icon name="pin" size={15}/>{mapOpen?'收起地点预览':'预览地点地图'}</button>{mapOpen&&<TripMap items={[item]}/>}</>}
      </div>
      <div className="qtrip-editor-field"><strong>图片</strong>
        {item.images.map((image,i)=><div className="qtrip-file" key={image.file?.id??image.url??i}><span><Icon name="picture" size={15}/>{image.name}</span><button type="button" aria-label={'移除 '+image.name} onClick={()=>update({images:item.images.filter((_,j)=>j!==i)})}><Icon name="close" size={14}/></button></div>)}
        {draft.uploads.map((file,i)=><div className="qtrip-file" key={i}><span><Icon name="picture" size={15}/>{file.name}</span><button type="button" aria-label={'移除 '+file.name} onClick={()=>onChange({...draft,uploads:draft.uploads.filter((_,j)=>j!==i)})}><Icon name="close" size={14}/></button></div>)}
        <label className="qtrip-upload"><Icon name="plus" size={15}/>添加图片<input type="file" multiple accept="image/*" aria-label="添加图片" onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';
          if(files.some(f=>!f.type.startsWith('image/'))){setIssue('请选择图片文件。');return;}
          setIssue('');onChange({...draft,uploads:[...draft.uploads,...files]});
        }}/></label>
      </div>
      {issue&&<p role="alert">{issue}</p>}
    </fieldset>
    <footer><button type="button" className="qtrip-sub" onClick={onCancel} disabled={busy}>取消</button><button type="submit" className="qtrip-primary" disabled={busy||!item.title.trim()}>{busy?'保存中…':'保存条目'}</button></footer>
  </form>;
}
