import {useContext} from 'react';
import {StudioContext} from './context';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';
import type {GoogleNotePoint,PlaceSearchResult} from '../../../src/data/noteMap';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {Icon} from '../../../src/components/ui/Icon';
import {PlaceThumb} from '../map/PlaceVisual';
import {PlaceCover} from './Pictures';
import './trip-place-thumb.css';

// A saved stop can have a personal cover. Resolve it in this note only,
// including in the route diagram, without serializing it into the brief.
export function StopThumb({stop,option}:{stop:ReadingPlace;option?:boolean}){
  const context=useContext(StudioContext);
  const place=stop.placeKey&&context?.places.find(p=>p.key===stop.placeKey);
  const fallback=<PlaceThumb place={stop} option={option} resolve={!option&&!!stop.placeId}/>;
  if(!place)return fallback;
  const saved=place.capture?.album||place.profile.photos.length&&!stop.catalogPhoto||place.profile.photoLinks?.length;
  if(stop.catalogPhoto&&!saved)return fallback;
  return <PlaceCover place={place} placeArt linkedThumb fallback={saved?undefined:fallback}/>;
}

type Props={place?:StudioPlace;point:GoogleNotePoint;thumbnail?:PlaceSearchResult['thumbnail']};
// Cards use the same selected image as the place sheet. A list of search
// results must not create a separate Google iframe for every row.
export function TripPlaceThumb({place,point,thumbnail}:Props){
  const photo=thumbnail&&{...thumbnail,caption:point.label};
  const kind=point.kind||place?.kind;
  const icon=placeIcon(kind,place?.name||point.label);
  const fallback=<PlaceThumb place={{...point,locationType:kind}} photo={photo} option google={!!photo}/>;
  const saved=place&&(place.profile.photos.length||place.capture?.album||place.profile.photoLinks?.length);
  return <span className="qds-result-thumb" aria-hidden="true" data-symbol={icon}>
    {place?<PlaceCover place={place} placeArt fallback={saved?undefined:fallback}/>:fallback}
    <i><Icon name={icon} size={13}/></i>
  </span>;
}
