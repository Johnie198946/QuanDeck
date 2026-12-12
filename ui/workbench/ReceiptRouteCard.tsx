import {queueUnownedNoteFiles} from '../../src/data/noteArtworkFiles';
import {atlasFileIds} from '../../src/data/maps/routeAtlasTypes';
import {useContext,useEffect,useMemo,useRef,useState} from 'react';
import {ReadOnlyReceiptRoute} from './ReadOnlyReceiptRoute';
import {InlineReceiptPreview,ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import {useReadingDetail} from './ReadingDetailContext';
import {NoteRoutePreview} from './NoteRouteBlock';
import {resolveGoogleAtlasRoute} from '../../src/data/maps/googleAtlasRoute';
import {loadItineraryDiagram,loadRouteAtlasPreview,renderPreparedRouteAtlas,routeAtlasKey,withRouteAtlasGuides} from '../../src/data/maps/routeAtlasArtwork';
import type {AtlasRouteInput} from '../../src/data/maps/confirmedRoute';
import type {NoteRouteVersion} from '../../src/data/maps/noteRouteCards';
import {groundReceiptStops} from '../../src/data/maps/receiptRoutePlaces';
import {Icon} from '../../src/components/ui/Icon';

const pending=new Map<string,Promise<NoteRouteVersion>>();

export function ReceiptRouteCard({route}:{route:AtlasRouteInput}) {
  const inline=useContext(InlineReceiptPreview), note=useContext(ReceiptNote);
  return inline ? <ReadOnlyReceiptRoute route={route} note={note}/> : <NoteReceiptRoute route={route}/>;
}

function NoteReceiptRoute({route}:{route:AtlasRouteInput}) {
  const note=useContext(ReceiptNote), detail=useReadingDetail();
  const noteId=note?.id, region=detail?.headerPlace?.editable ? detail.headerPlace.label : undefined;
  const input=useMemo(()=>({...route,stops:groundReceiptStops(route.stops,region)}),[route,region]);
  const signature=JSON.stringify(input);
  const [state,setState]=useState<{signature:string;card?:NoteRouteVersion;refreshed?:boolean;error?:string}>();
  const [attempt,setAttempt]=useState(0);
  const latest=useRef({cards:detail?.routeCards,save:detail?.stageRouteCard,commit:detail?.commitPlace,input});
  latest.current={cards:detail?.routeCards,save:detail?.stageRouteCard,commit:detail?.commitPlace,input};
  useEffect(()=>{
    if(!noteId)return;
    let active=true;
    async function prepare(id:string) {
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature));
      const key='receipt-route-v2-'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      if(!active)return;
      const saved=latest.current.cards?.[key];
      if(saved)setState({signature,card:saved});
      const request=id+'/'+key, input=latest.current.input;
      let work=pending.get(request);
      if(!work){
        work=(async()=>{
          const route=await withRouteAtlasGuides(saved?.route??await resolveGoogleAtlasRoute(input));
          if(saved && saved.artwork.key===await routeAtlasKey(route)){
            try {
              await Promise.all([loadRouteAtlasPreview(saved.artwork),loadItineraryDiagram(saved.artwork)]);
              return saved;
            } catch { /* Restore an archived note whose original PNG is missing. */ }
          }
          const artwork=await renderPreparedRouteAtlas(id,route,saved?.artwork);
          if(!artwork.registeredPlate && new Set(artwork.nodes.filter(node=>node.located).map(node=>node.x+','+node.y)).size<2){
            await queueUnownedNoteFiles(atlasFileIds(artwork));
            throw Error('尚未查到足够的地点坐标，请重试绘制。');
          }
          return {...saved,route,artwork};
        })().finally(()=>pending.delete(request));
        pending.set(request,work);
      }
      const card=await work;
      if(active){
        const previous=latest.current.cards?.[key]?.artwork;
        if(previous?.key!==card.artwork.key || previous.file.id!==card.artwork.file.id || previous.diagram?.file.id!==card.artwork.diagram?.file.id){
          latest.current.save?.(key,card);
          await latest.current.commit?.();
        }
        if(active)setState({signature,card,refreshed:Boolean(saved&&saved!==card)});
      } else {
        await queueUnownedNoteFiles(atlasFileIds(card.artwork));
      }
    }
    void prepare(noteId).catch(e=>{if(active)setState(previous=>previous?.signature===signature&&previous.card?previous:{signature,error:e instanceof Error?e.message:'路线图暂时无法生成'});});
    return ()=>{active=false;};
  },[noteId,signature,attempt]);
  const current=state?.signature===signature?state:undefined;
  if(current?.card)return <NoteRoutePreview key={current.refreshed?1:0} card={current.card}/>;
  return <section className="qca-card qnr-receipt-route-status" aria-label={input.title}>
    <strong><Icon name="map" size={16}/>{input.title}</strong><p>{input.stops.map(s=>s.label).join(' → ')}</p>
    <small role="status">{current?.error||'正在核对地点并绘制路线…'}</small>
    {current?.error&&<button type="button" className="qd-link" onClick={()=>{setState(undefined);setAttempt(n=>n+1);}}>重试绘制</button>}
  </section>;
}
