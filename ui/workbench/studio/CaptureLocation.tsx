import {useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {hasSecret,isLocalOnly} from '../../../src/data/chat/privacy';
import {placeClip,type PlaceDetails} from '../../../src/data/tripPlaceCapture';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';
import {ReadingPlaceSearch} from '../ReadingPlaceSearch';
import type {PlaceChoice} from '../placeSuggestions';
import {CaptureThumbnail,type useCapturePhotos} from './CapturePhotos';
import '../reading-place-picker.css';

const empty:ReadingPlace[]=[];
const clear:PlaceDetails={address:'',coordinates:'',placeId:undefined,provider:false};
function selectedLocation(row:ReadingPlace,online:boolean):PlaceDetails{
  // Use the same marker-only parser as a paste in the outer search box.
  // Maps URLs also contain a camera position, which is not a venue.
  if(row.url&&!online){
    const {fields}=placeClip(row.url);
    return {...clear,...fields};
  }
  const coordinates=row.lat!=null&&row.lon!=null?row.lat+', '+row.lon:'';
  return {provider:online,address:row.address||'',placeId:row.placeId,coordinates};
}

type Props={
  name:string;local?:string;region?:string;fixed:boolean;address:string;located:boolean;
  cover?:ReturnType<typeof useCapturePhotos>['items'][number];
  change:(patch:PlaceDetails)=>void;pick:(patch:PlaceDetails,row:ReadingPlace,photo?:PlaceChoice['photo'])=>void;
};

// A selection occupies the same space as its search field. The map's own
// search box already supplies the query for quick creation.
export function CaptureLocation({name,local,region,fixed,address,located,cover,change,pick}:Props){
  const [search,setSearch]=useState<string>();
  const area=region&&region.length<=40&&!hasSecret(region)&&!isLocalOnly(region)&&/^[\p{L}\p{M}· -]+$/u.test(region)?region:'';
  const label=name.trim();
  const hasLocation=located||!!address;
  const choosing=search!==undefined||!label;
  return <div className="qds-capture-where" onKeyDown={e=>{
    if(e.key==='Escape'&&search!==undefined&&!e.nativeEvent.isComposing){
      e.preventDefault();e.stopPropagation();setSearch(undefined);
    }
  }}>
    {choosing?<ReadingPlaceSearch picker placesOnly places={empty} region={area} inputLabel="地点名称"
      googleOnly autoFocus={search!==undefined}
      initialQuery={search||''} openInitially
      onDirty={(_,text)=>{
        if(search===undefined)setSearch('');
        if(!fixed)change({name:text,...hasLocation&&clear});
      }}
      onChoose={(row,_,origin,__,thumbnail)=>{
        const result=selectedLocation(row,origin==='online');
        if(!fixed)result.name=result.name||row.label;
        else delete result.name;
        setSearch(undefined);pick(result,row,thumbnail);
      }}/>:
      <div className="qds-where-card">
        <button className="qds-where-main" type="button" aria-label={'更换地点 · '+label} title="在 Google 地图选择地点"
          onClick={()=>setSearch(local||label)}>
          <span className="qr-place-visual">{cover?<CaptureThumbnail item={cover}/>:<Icon name="map-pin" size={19}/>}</span>
          <span className="qr-place-name"><strong>{label}</strong>
            <small title={address}><Icon name="map-pin" size={12}/><span>{address||(located?'已在地图定位':'在 Google 地图选择位置')}</span></small>
          </span>
        </button>
        {(!fixed||hasLocation)&&<button className="qds-where-clear" type="button" aria-label={fixed?'移除位置':'清除地点'}
          onClick={()=>{change({...clear,...!fixed&&{name:''}});if(!fixed)setSearch('')}}><Icon name="close" size={15}/></button>}
      </div>}
  </div>;
}
