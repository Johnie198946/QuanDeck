import {queueUnownedNoteFiles} from '../../src/data/noteArtworkFiles';
import {atlasFileIds} from '../../src/data/maps/routeAtlasTypes';
import {useContext,useMemo,useState} from 'react';
import {TravelCardActions} from './TravelCardActions';
import {DirectionsCard} from './DirectionsCard';
import {ReadOnlyReceiptRoute} from './ReadOnlyReceiptRoute';
import {InlineReceiptPreview,ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import {useReadingDetail} from './ReadingDetailContext';
import {NoteRoutePreview} from './NoteRouteBlock';
import {resolveGoogleAtlasRoute} from '../../src/data/maps/googleAtlasRoute';
import {hashText} from '../../src/data/contentHash';
import {updateTravelSnapshots} from '../../src/data/noteTravelSnapshots';
import {renderPreparedRouteAtlas,withRouteAtlasGuides} from '../../src/data/maps/routeAtlasArtwork';
import {hasDirections,type AtlasRouteInput} from '../../src/data/maps/confirmedRoute';
import type {NoteRouteVersion} from '../../src/data/maps/noteRouteCards';
import {groundReceiptStops} from '../../src/data/maps/receiptRoutePlaces';
import {Icon} from '../../src/components/ui/Icon';

const pending=new Map<string,Promise<NoteRouteVersion>>();

export function ReceiptRouteCard({route}:{route:AtlasRouteInput}) {
  const inline=useContext(InlineReceiptPreview), note=useContext(ReceiptNote);
  const detail=useReadingDetail();
  if(hasDirections(route))return <DirectionsCard route={route}/>;
  if(detail && route.legs.some(leg=>leg.mode!=='flight' && leg.mode!=='ferry')){
    return <><DirectionsCard route={route}/>{note && !inline &&
      <details className="qnr-route-art"><summary>路线插画</summary><NoteReceiptRoute route={route}/></details>}</>;
  }
  return <>{inline?<ReadOnlyReceiptRoute route={route} note={note}/>:<NoteReceiptRoute route={route}/>}
    <TravelCardActions card={{...route,kind:'route'}}/></>;
}

function NoteReceiptRoute({route}:{route:AtlasRouteInput}) {
  const note=useContext(ReceiptNote), detail=useReadingDetail();
  const noteId=note?.id, region=detail?.headerPlace?.editable ? detail.headerPlace.label : undefined;
  const input=useMemo(()=>({...route,stops:groundReceiptStops(route.stops,region)}),[route,region]);
  // Keep the v2 identity used by existing notes. A new renderer or a newer
  // illustration style must not invalidate the user's saved original.
  const key='receipt-route-v2-'+hashText(JSON.stringify(input));
  const saved=detail?.routeCards?.[key] ?? note?.routeCards?.[key];
  if(!noteId)return <ReadOnlyReceiptRoute route={input}/>;
  return <Preview key={noteId+key} noteId={noteId} input={input} cardKey={key} saved={saved}
    failed={note?.travelSnapshots?.failedRoutes?.[key]}/>;
}

async function draw(noteId:string,key:string,input:AtlasRouteInput,saved?:NoteRouteVersion) {
  const route=await withRouteAtlasGuides(saved?.route??await resolveGoogleAtlasRoute(input));
  const artwork=await renderPreparedRouteAtlas(noteId,route,saved?.artwork);
  const card={...saved,route,artwork};
  try {
    if(!artwork.registeredPlate && new Set(artwork.nodes.filter(node=>node.located).map(node=>node.x+','+node.y)).size<2)
      throw Error('尚未查到足够的地点坐标，请重试绘制。');
    await updateTravelSnapshots(noteId,(snapshots,note)=>{
      (note.routeCards??={})[key]=card;
      if(snapshots.failedRoutes)delete snapshots.failedRoutes[key];
    });
  } catch(error) {
    await queueUnownedNoteFiles(atlasFileIds(artwork));
    throw error;
  }
  return card;
}

function Preview({noteId,input,cardKey,saved,failed}:{
  noteId:string;input:AtlasRouteInput;cardKey:string;saved?:NoteRouteVersion;failed?:boolean;
}) {
  const [card,setCard]=useState<NoteRouteVersion>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function prepare() {
    setBusy(true);setError('');
    const id=noteId+'/'+cardKey;
    let work=pending.get(id);
    if(!work) {
      work=draw(noteId,cardKey,input,saved).catch(async cause=>{
        if(!saved)await updateTravelSnapshots(noteId,snapshots=>{
          (snapshots.failedRoutes??={})[cardKey]=true;
        }).catch(()=>{});
        throw cause;
      }).finally(()=>pending.delete(id));
      pending.set(id,work);
    }
    try {setCard(await work);return true;}
    catch(cause) {setError(cause instanceof Error?cause.message:'路线图暂时无法生成');return false;}
    finally {setBusy(false);}
  }
  if(card||saved)return <><NoteRoutePreview card={(card??saved)!} onRestore={prepare}/>{error&&<small role="alert">{error}</small>}</>;
  return <section className="qca-card qnr-receipt-route-status" aria-label={input.title}>
    <strong><Icon name="map" size={16}/>{input.title}</strong><p>{input.stops.map(s=>s.label).join(' → ')}</p>
    {busy?<small role="status">正在核对地点并绘制路线…</small>:<>
      {error&&<small role="alert">{error}</small>}
      <button type="button" className="qd-link" onClick={prepare}>{error||failed?'重试绘制':'绘制并保存路线'}</button>
    </>}
  </section>;
}
