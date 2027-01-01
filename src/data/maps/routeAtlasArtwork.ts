import { blobFromBytes } from '../blobFromBytes';
import {desktopHost} from '../../integration/desktop';
import { saveNoteArtworkFiles } from '../noteArtworkFiles';
import { readNoteFilePreview } from '../noteFilePreview';
import {usableAtlasTrack,type AtlasArtwork} from './routeAtlasTypes';
export type { AtlasArtwork } from './routeAtlasTypes';
import { validateAtlasRoute, type AtlasRouteInput, type GoogleAtlasLeg } from './confirmedRoute';
import { layoutRouteAtlas,sharedLandmarkPortraits } from './routeAtlasLayout';
import {independentGrounding} from './atlasOpenRoute';
import {registerLandscapeSeed} from './atlasLandscapeSeed';
import { archivedLandscapePreview,paintRouteAtlas } from './routeAtlasPainting';

// Bump when the palette, layout, bundled plates, or composition algorithm changes.
export const routeAtlasStyleVersion = 'illustrated-itinerary/2';

function routeEvidence(result?:GoogleAtlasLeg) {
  if(!result)return;
  return [result.status,result.originPlaceId,result.destinationPlaceId,result.coordinates,
    result.distanceMeters,result.durationSeconds,result.steps.map(step=>[step.mode,step.service,step.coordinates])];
}

export async function routeAtlasKey(route: AtlasRouteInput): Promise<string> {
  const input = [
    routeAtlasStyleVersion, route.title, route.season ?? '', route.instructions ?? '',
    route.stops.map(stop => [stop.id, stop.label, stop.kind, stop.landmark, stop.motif,
      stop.lat, stop.lon, stop.placeId, stop.source,stop.originPoint?.label,stop.originPoint?.lat,stop.originPoint?.lon,stop.originPoint?.region]),
    route.legs.map(leg => [leg.from, leg.to, leg.mode, leg.label, leg.minutes,routeEvidence(leg.google),
      leg.alternatives?.map(service => [service.mode, service.label, routeEvidence(service.google)]) ?? []]),
  ];
  const positions=route.stops.flatMap(s=>s.address||s.openSource||s.personalPin?[[s.id,s.address,s.openSource,s.personalPin]]:[]);
  if(positions.length)input.push(JSON.stringify(positions));
  const guides=route.stops.flatMap(stop=>stop.travelGuide?[[stop.id, stop.travelGuide.revision]]:[]);
  if(guides.length)input.push(JSON.stringify(guides));
  if(sharedLandmarkPortraits(route.stops).some(Boolean))input.push('shared-landmark-portraits/1');
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

const rendering = new Map<string, Promise<AtlasArtwork>>();

export async function ensureRouteAtlas(noteId: string, route: AtlasRouteInput, previous?: AtlasArtwork): Promise<AtlasArtwork> {
  if (!noteId) throw Error('请先保存行程笔记。');
  validateAtlasRoute(route);
  route=await withRouteAtlasGuides(route);
  return renderPreparedRouteAtlas(noteId,route,previous);
}

export async function withRouteAtlasGuides(route:AtlasRouteInput):Promise<AtlasRouteInput> {
  const lookup=typeof window==='undefined' ? undefined : desktopHost()?.atlasArtGuides;
  if(lookup) {
    const stops=route.stops.map(({label,googleName,searchName,lat,lon,landmark,placeId,address,originPoint})=>({label,googleName,searchName,lat,lon,landmark,placeId,address,originPoint,activity:route.instructions?.split(/[。；;\n]/).find(part=>part.includes(label))}));
    const guides=await lookup({stops,season:route.season}).catch(()=>[]);
    route={...route,stops:route.stops.map((stop,i)=>guides[i] ?
      {...stop,travelGuide:guides[i],landmark:stop.landmark||guides[i].feature} : stop)};
  }
  return route;
}

export async function renderPreparedRouteAtlas(noteId:string,route:AtlasRouteInput,previous?:AtlasArtwork):Promise<AtlasArtwork> {
  const key = await routeAtlasKey(route);
  const identity = JSON.stringify([noteId, key]);
  const existing = rendering.get(identity);
  if (existing) return existing;
  const pending = (async (): Promise<AtlasArtwork> => {
    const enabled=previous?.geography && await desktopHost()?.atlasArtStatus?.().then(s=>s.enabled).catch(()=>false);
    const geo=previous?.geography;
    const missingTrack=geo && route.legs.some((leg,i)=>[leg,...leg.alternatives??[]].some((service,option)=>
      !usableAtlasTrack(geo.tracks.find(t=>t.leg===i&&t.option===option),service.mode==='flight')));
    const availableSeed=geo?.recipe&&!geo.landscapeSeed&&geo.illustration!=='generated' && registerLandscapeSeed(geo.recipe.parameters,geo.recipe.style,(await import('./routeAtlasSprites.mjs')).landscapeSeeds);
    // When the desktop provider isn't connected, confirming the same
    // day again must not replace a complete saved pair with a new fallback.
    // The file checks below still repair either missing image.
    const reusable=!availableSeed && (!geo || !desktopHost() || (geo.terrain==='complete'&&!missingTrack&&!(enabled&&geo.model==='disabled')&&geo.illustration!=='failed'&&!geo.sceneFailures));
    if (previous?.diagram?.geometry==='network-v1' && previous.version === 1 && previous.key === key && previous.noteId === noteId && reusable) {
      // A plan may have been restored or moved without its binary. A new confirmation repairs it.
      try {
        await loadRouteAtlasArtwork(previous);
        await loadItineraryDiagram(previous);
        return previous;
      } catch { /* Render the original route again. */ }
    }
    const reference=layoutRouteAtlas(route);
    const grounding=reference.registeredPlate?undefined:await independentGrounding(route);
    const paper=grounding?layoutRouteAtlas(route,grounding):reference;
    const png=await paintRouteAtlas(route,paper,key,grounding);
    const {renderConfirmedItineraryDiagram}=await import('./confirmedItineraryDiagram');
    const {png:diagramPng,...diagramLayout}=await renderConfirmedItineraryDiagram(route,paper,png);
    const [file,diagramFile]=await saveNoteArtworkFiles([
      new File([png],'route-atlas-'+key+'.png',{type:'image/png'}),
      new File([diagramPng],'itinerary-'+key+'.png',{type:'image/png'}),
    ]);
    return {version:1,key,noteId,file,...paper,diagram:{...diagramLayout,file:diagramFile,geometry:'network-v1'}};
  })();
  rendering.set(identity, pending);
  try { return await pending; }
  finally { rendering.delete(identity); }
}

export async function loadRouteAtlasArtwork(artwork: AtlasArtwork): Promise<Blob> {
  return readAtlasPng(artwork.noteId,artwork.file);
}

export async function loadItineraryDiagram(artwork: AtlasArtwork): Promise<Blob> {
  if (artwork.diagram?.geometry!=='network-v1') throw Error('请重新确认路线以生成按地理轨迹绘制的行程图。');
  return readAtlasPng(artwork.noteId,artwork.diagram.file);
}

async function readAtlasPng(noteId:string,file:AtlasArtwork['file']) {
  const preview = await readNoteFilePreview(noteId, file);
  if (preview.kind !== 'image' || preview.mime !== 'image/png' || !preview.bytes?.length)
    throw Error('本机缺少这张行程插画，请重新确认路线以恢复。');
  return blobFromBytes(preview.bytes, 'image/png');
}

const previewCache=new Map<string,Promise<{blob:Blob;seed?:string}>>();
export async function loadRouteAtlasPreview(artwork:AtlasArtwork){
  const key=artwork.noteId+'/'+artwork.file.id;
  let preview=previewCache.get(key);
  if(!preview){
    preview=loadRouteAtlasArtwork(artwork).then(blob=>{
      if(!artwork.geography?.recipe||artwork.geography.landscapeSeed||artwork.geography.illustration==='generated')
        return {blob,seed:artwork.geography?.landscapeSeed};
      return archivedLandscapePreview(artwork,blob);
    }).catch(error=>{previewCache.delete(key);throw error;});
    previewCache.set(key,preview);
    if(previewCache.size>8)previewCache.delete(previewCache.keys().next().value!);
  }
  return preview;
}
