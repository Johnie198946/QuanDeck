import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {PlaceOrbit} from '../../../src/components/ui/LoadingState';
import {hasSecret,isLocalOnly} from '../../../src/data/chat/privacy';
import {placeClip,type PlaceDetails} from '../../../src/data/tripPlaceCapture';
import {areaPoint,isAreaPoint} from '../../../src/data/maps/areaReference';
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
  const point=online?row:areaPoint({...row,kind:row.locationType});
  const coordinates=point.lat!=null&&point.lon!=null?point.lat+', '+point.lon:'';
  const catalog=!online&&point.openSource?{...row,lat:point.lat,lon:point.lon,openSource:point.openSource,
    locationType:isAreaPoint(point)?'区域参考':row.locationType}:undefined;
  return {provider:online,address:row.address||'',placeId:row.placeId,coordinates,catalog};
}

type Props={
  name:string;kind?:string;local?:string;region?:string;fixed:boolean;address:string;located:boolean;linkPin?:boolean;
  cover?:ReturnType<typeof useCapturePhotos>['items'][number];reading?:string;
  change:(patch:PlaceDetails)=>void;pick:(patch:PlaceDetails,row:ReadingPlace,photo?:PlaceChoice['photo'])=>void;
};

// A selection occupies the same space as its search field. The map's own
// search box already supplies the query for quick creation.
export function CaptureLocation({name,kind,local,region,fixed,address,located,linkPin,cover,reading,change,pick}:Props){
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
    <span role="status" className={reading&&choosing?'qds-place-reading':'sr-only'}>
      {reading&&choosing&&<PlaceOrbit/>}{reading}
    </span>
    {choosing?<ReadingPlaceSearch picker placesOnly places={empty} region={area} inputLabel="地点名称"
      capture autoFocus={search!==undefined}
      initialQuery={search||''} openInitially
      onDirty={(_,text)=>{
        if(search===undefined)setSearch('');
        if(!fixed)change({name:text,...hasLocation&&clear});
      }}
      onChoose={(row,_,origin,__,thumbnail)=>{
        const result=selectedLocation(row,origin==='online');
        if(!fixed)result.name=result.name||row.label;
        else delete result.name;
        setSearch(undefined);pick(result,row,result.provider?thumbnail:undefined);
      }}/>:
      <div className="qds-where-card" aria-busy={!!reading}>
        <button className="qds-where-main" type="button" aria-label={'更换地点 · '+label} title="搜索在线地点库或 Google 地图"
          onClick={()=>setSearch(local||label)}>
          <span className="qr-place-visual">{reading?<PlaceOrbit/>:cover?<CaptureThumbnail item={cover}/>:<Icon name={placeIcon(kind,label)} size={19}/>}</span>
          <span className="qr-place-name"><strong>{label}</strong>
            {reading?<small aria-hidden="true">{reading}</small>:
              <small title={address}><Icon name="map-pin" size={12}/><span>{address||(linkPin?'已从链接提取坐标':located?'已在地图定位':'搜索地点或在地图定位')}</span></small>}
          </span>
        </button>
        {(!fixed||hasLocation)&&<button className="qds-where-clear" type="button" aria-label={fixed?'移除位置':'清除地点'}
          onClick={()=>{change({...clear,...!fixed&&{name:''}});if(!fixed)setSearch('')}}><Icon name="close" size={15}/></button>}
      </div>}
  </div>;
}
