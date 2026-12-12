import locations from './receiptRoutePlaces.json';
import type {AtlasStop} from './confirmedRoute';

const normalize=(name:string)=>name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
/** Regional aliases from the authored note and independently identified OpenStreetMap features. */
export function groundReceiptStops(stops:AtlasStop[],region?:string):AtlasStop[] {
  return stops.map(stop=>{
    if(stop.lat!==undefined && stop.lon!==undefined)return stop;
    const context=normalize(stop.region||region||'');
    const label=normalize(stop.label);
    for(const [city,catalog] of Object.entries(locations)){
      const names=[city,...catalog.aliases].map(normalize);
      if(!names.some(name=>context.includes(name)||label.includes(name)))continue;
      const place=catalog.places.find(p=>p.names.some(alias=>normalize(alias)===label));
      if(place)return {...stop,lat:place.lat,lon:place.lon,source:place.source,region:city,kind:stop.kind||place.kind,
        searchName:place.names[0]+', '+city,landmark:stop.landmark||place.landmark,
        originPoint:{label:place.name,lat:place.lat,lon:place.lon,region:city}};
    }
    return stop.region||!region?stop:{...stop,region};
  });
}
