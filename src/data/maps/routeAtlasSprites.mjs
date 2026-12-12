// Resolve the bundled, reviewed illustrations for file:// Electron builds and the web dev server.
const spriteUrls = import.meta.glob('../../assets/route-landmarks/*.webp', { eager: true, query: '?url', import: 'default' });
const plates = import.meta.glob('../../assets/driving-routes/*.webp', { eager: true, query: '?url', import: 'default' });
const decoding = new Map();

function loadImage(key, url) {
  if (decoding.has(key)) return decoding.get(key);
  if (!url) throw Error('本机缺少地标插画素材：' + key);
  const image = new Image();
  image.src = url;
  const promise = image.decode().then(() => image).catch(error => {
    decoding.delete(key);
    throw error;
  });
  decoding.set(key, promise);
  return promise;
}

export function loadAtlasSprite(key) {
  return loadImage(key, spriteUrls['../../assets/route-landmarks/' + key + '.webp']);
}

export function loadDrivingPlate(filename) {
  return loadImage(filename, plates['../../assets/driving-routes/' + filename]);
}

const landscapes=import.meta.glob('../../assets/route-landscapes/*.webp',{eager:true,query:'?url',import:'default'});
const recipes=import.meta.glob('../../assets/route-landscapes/*.json',{eager:true,import:'default'});
export const landscapeSeeds=Object.entries(recipes).map(([file,recipe])=>({...recipe,id:file.split('/').at(-1).replace(/\.json$/,'')}));
export function loadLandscapeSeed(id){
  return loadImage('geography/'+id,landscapes['../../assets/route-landscapes/'+id+'.webp']);
}

const itineraryPlates=import.meta.glob('../../assets/receipt-scenes/*-corridor.webp',{eager:true,query:'?url',import:'default'});
export function loadItineraryPlate(id){
  return loadImage('itinerary/'+id,itineraryPlates['../../assets/receipt-scenes/'+id+'.webp']);
}
