import {destinationArea} from '../../../desktop/app/travel-query.mjs';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';
import {areaCover,catalogPhoto,publicSource} from '../../../src/data/maps/placeMedia';
import {useTripPlaces} from '../useTripPlaces';
import {PlaceThumb} from './PlaceVisual';

// Note links contain no thumbnails. Restore only an exact public source
// or a known area. Never send the user's free text or personal pin.
export function SavedPlaceThumb({place}:{place:ReadingPlace}){
  const area=destinationArea(place.label);
  let question='';
  const source=publicSource(place.openSource);
  if(!place.personalPin&&!place.catalogPhoto){
    if(source){
      try{
        const title=decodeURIComponent(new URL(source).pathname.slice(6)).replace(/_/g,' ');
        if(!/^Q\d+$/.test(title))question=title;
      }catch{/* malformed external reference */}
    }else if(area&&!place.placeId)question=area.city;
  }
  const {rows}=useTripPlaces(question);
  const exact=source&&rows.find(r=>r.source===source&&r.point&&r.point[0]===place.lon&&r.point[1]===place.lat);
  const cover=exact?catalogPhoto(exact.photo):area&&!source?areaCover(question,rows):undefined;
  return <PlaceThumb place={cover?{...place,catalogPhoto:cover}:place}/>;
}
