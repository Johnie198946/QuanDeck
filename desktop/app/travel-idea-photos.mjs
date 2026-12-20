import {createHash} from 'node:crypto';
import {gallery,coverAlternatives} from './travel-evidence.mjs';
import {subjectPhotos} from './travel-albums.mjs';
import {publicName} from './travel-locations.mjs';
import {readTravelReceipt,publicLink} from './travel-receipt.mjs';
import {galleryLead,galleryPage,pagePhotos,pictureCandidates,travelPicture,pool,
  gatherGalleries,checkCandidates,separateAlbums} from './travel-gallery.mjs';

const bounded=(signal,ms)=>AbortSignal.any([signal,AbortSignal.timeout(ms)]);

// Parallel across places, serial within a place. A successful cover ends
// that worker immediately, before any other file or article is requested.
export async function gatherIdeaCovers(shape,media,signal,progress=()=>{},
  {known=[],late=false,nativeImage,picture=travelPicture,alternate=coverAlternatives,page=galleryPage,lookup=gallery}={}){
  const taken=[...known],hashes=new Set(),results=[];
  await pool(shape.places.slice(0,24),4,signal,async row=>{
    const [id,name,region,,,,local]=row;
    const profile=shape.profiles.find(p=>p.id===id);
    if(!profile)return;
    const aliases=profile.aliases.filter(publicName);
    const {wiki,candidates}=galleryLead(row,profile,media);
    const tried=[];
    async function first(list){
      const valid=subjectPhotos(list,row,aliases,!!wiki?.precise);
      for(const candidate of pictureCandidates(valid,[...taken,...tried]).slice(0,2)){
        if(signal.aborted||tried.length>=5)return false;
        tried.push(candidate);
        const {url,page,caption,credit,license,lic}=candidate;
        try{
          const data=await picture(url,bounded(signal,3000));
          if(!data||signal.aborted||!pictureCandidates([candidate],taken).length)continue;
          if(nativeImage){
            const {width,height}=nativeImage.createFromDataURL(data).getSize();
            if(width<200||height<120||width*height>48000000)continue;
          }
          const hash=createHash('sha256').update(data).digest('hex');
          if(hashes.has(hash))continue;
          hashes.add(hash);
          const photo={url,page,caption:caption||name,credit:credit||new URL(page).hostname,license,lic};
          taken.push(photo);
          results.push({id,photos:[photo]});
          progress(results.length,id,photo);
          return true;
        }catch{/* Try another verified source for this place only. */}
      }
      return false;
    }
    if(!late&&await first(candidates))return;
    // Look up the exact display name while the original-language article
    // is being checked. Slow pages must not starve the second spelling.
    const translated=!late&&name!==local&&publicName(name)&&(!region||publicName(region))?
      lookup([[...row.slice(0,6),name]],bounded(signal,3600)).catch(()=>[]):undefined;
    const ids=new Set([profile.sources,row[5]].join(',').split(','));
    const pages=[...new Set([...shape.sources.filter(s=>ids.has(s[0])).map(s=>s[2]),...profile.albums||[]])];
    for(const url of pages.filter(u=>publicLink(u)&&!/\.(?:wikipedia|wikimedia)\.org$/.test(new URL(u).hostname)).slice(0,2)){
      if(signal.aborted)return;
      const article=await page(url,bounded(signal,3200)).catch(()=>null);
      if(article&&await first(pagePhotos(article,row,aliases)))return;
    }
    if(signal.aborted||!publicName(name)||region&&!publicName(region))return;
    // A later official page can also supply a new spelling. Don't repeat
    // identical public queries or search by the traveller's description.
    const alias=aliases.find(s=>s!==local&&s!==name);
    if(late&&!alias)return;
    const query=row.slice(0,7);
    query[6]=late?alias:publicName(local)?local:name;
    const other=await alternate(query,aliases,wiki,bounded(signal,3600)).catch(()=>[]);
    if(await first(other)||signal.aborted||late||name===query[6])return;
    query[6]=name;
    if(translated)await first(galleryLead(query,undefined,await translated).candidates);
  });
  return results;
}

// The renderer supplies identifiers only. Resolve the public subject from
// the saved turn and verify it again if a newer receipt arrived meanwhile.
function selected(input,readNote){
  const {noteId,turnId,placeId}=input;
  const note=readNote(noteId);
  const turn=note?.studio?.turns.find(t=>t.id===turnId);
  const result=turn?.result??turn?.candidates;
  const row=result?.shape.places.find(p=>p[0]===placeId);
  const profile=result?.shape.profiles.find(p=>p.id===placeId);
  if(!row||!profile||note.archivedAt||note.id!==noteId||!(result.mode==='ideas'||result.coverOnly&&['consult','explore'].includes(result.mode))||turn.mode!==result.mode||result.noteId!==noteId||
     result.requestId!==turnId||!result.sourceIds?.includes(noteId+'@'+result.revision))throw Error('地点已更改或移除。');
  const key=JSON.stringify([result.revision,row[1],row[2],row[6]]);
  return {result,row,profile,key};
}

export async function loadIdeaAlbum(input,{signal,readNote,probe,lookup=gallery,collect=gatherGalleries}){
  signal.throwIfAborted();
  const {result,row,profile,key}=selected(input,readNote);
  const shape=readTravelReceipt({places:[row],profiles:[profile],sources:result.shape.sources,start:result.shape.start});
  const item=shape.profiles[0];
  if(!item||item.id!==input.placeId)throw Error('地点无效。');
  const stop=bounded(signal,24000);
  const known=result.shape.profiles.flatMap(p=>p.photos);
  const existing=item.photos.length;
  item.photos=[];
  const match=result.ground?.media?.find(m=>m.id===item.id);
  const media=match?[match]:await lookup(shape.places,bounded(stop,5000)).catch(()=>[]);
  signal.throwIfAborted();
  const [album]=await collect(shape,media,stop,undefined,{
    perPlace:Math.max(0,8-existing),rank:rows=>pictureCandidates(rows,known)
  });
  signal.throwIfAborted();
  if(album?.id===item.id){
    item.photos=pictureCandidates(album.photos,known);
    item.candidates=pictureCandidates(album.candidates??[],[...known,...item.photos]);
    if(item.photos.length+existing<5&&!stop.aborted)await checkCandidates([item],probe,new Map());
    separateAlbums(shape);
  }
  signal.throwIfAborted();
  const current=selected(input,readNote);
  if(current.key!==key)throw Error('地点已更改或移除。');
  const photos=pictureCandidates(item.photos,current.result.shape.profiles.flatMap(p=>p.photos))
    .slice(0,Math.max(0,8-current.profile.photos.length));
  return {requestId:input.requestId,noteId:input.noteId,turnId:input.turnId,placeId:input.placeId,photos};
}
