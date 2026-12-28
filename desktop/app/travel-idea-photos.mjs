import {createHash} from 'node:crypto';
import {gallery,coverAlternatives,regionalCovers} from './travel-evidence.mjs';
import {subjectPhotos} from './travel-albums.mjs';
import {coverQueries} from './travel-cover-browser.mjs';
import {publicName} from './travel-locations.mjs';
import {readTravelReceipt,publicLink} from './travel-receipt.mjs';
import {galleryLead,galleryPage,pagePhotos,pictureCandidates,travelPicture,pool,
  gatherGalleries,checkCandidates,separateAlbums} from './travel-gallery.mjs';

const bounded=(signal,ms)=>AbortSignal.any([signal,AbortSignal.timeout(ms)]);

// Some public sites serve the renderer a delayed or unusable hotlink.
// The same pinned reader as the local image viewer can verify the original.
// A content type, image tag or cached thumbnail alone is never sufficient.
export async function nativeCover(candidates,nativeImage,signal,picture=travelPicture){
  if(!nativeImage)return;
  const stop=bounded(signal,6500);
  for(const photo of candidates.slice(0,2)){
    if(stop.aborted)return;
    try{
      const data=await picture(photo.url,stop);
      if(stop.aborted||!data)continue;
      const {width,height}=nativeImage.createFromDataURL(data).getSize();
      if(width>=200&&height>=120&&width*height<=48000000)return photo;
    }catch{/* A different published photo may still be readable. */}
  }
}

async function displayCover(probe,url,page,signal){
  if(signal.aborted)return false;
  const stop=bounded(signal,8000);
  const cancelled=Promise.withResolvers();
  const end=()=>cancelled.resolve();
  stop.addEventListener('abort',end,{once:true});
  try{
    const flags=await Promise.race([probe([[url,page]]),cancelled.promise]);
    return !stop.aborted&&Array.isArray(flags)&&flags.length===1&&flags[0]===true;
  }finally{stop.removeEventListener('abort',end)}
}

// The agent and the album can finish in either order. Share a single
// lookup for each id in this request, including batches from "More".
export function ideaRegions(signal,read=regionalCovers){
  const pending=new Map();
  return async rows=>{
    const fresh=rows.filter(row=>!pending.has(row[0]));
    if(fresh.length&&!signal.aborted){
      const batch=read(fresh,bounded(signal,4800)).catch(()=>new Map());
      for(const [id] of fresh)pending.set(id,batch.then(found=>found.get(id)));
    }
    return new Map(await Promise.all(rows.map(async ([id])=>[id,await pending.get(id)])));
  };
}

// Parallel across places, serial within a place. A successful cover ends
// that worker immediately, before any other file or article is requested.
export async function gatherIdeaCovers(shape,media,signal,progress=()=>{},
  {known=[],late=false,nativeImage,offers,probe,picture=travelPicture,alternate=coverAlternatives,page=galleryPage,regional=ideaRegions(signal)}={}){
  const taken=[...known],hashes=new Set(),results=[];
  let batch;
  await pool(shape.places.slice(0,24),4,signal,async row=>{
    const [id,name,region,,,,local]=row;
    const profile=shape.profiles.find(p=>p.id===id);
    if(!profile)return;
    const aliases=profile.aliases.filter(publicName);
    const {wiki,candidates}=galleryLead(row,profile,media);
    const tried=[];
    async function first(list,published=false){
      const valid=subjectPhotos(list,row,aliases,!!wiki?.precise);
      for(const candidate of pictureCandidates(valid,[...taken,...tried]).slice(0,2)){
        if(signal.aborted||tried.length>=5)return false;
        tried.push(candidate);
        const {url,page,caption,credit,license,lic}=candidate;
        try{
          let data;
          try{
            data=await picture(url,bounded(signal,3000));
            if(!data)continue;
          }
          catch{
            // Only a photo tied to this place's publication can use the
            // normal renderer check. A URL or an album page is never a hit.
            if(!published||!probe||signal.aborted)continue;
            if(!await displayCover(probe,url,page,signal))continue;
          }
          if(signal.aborted||!pictureCandidates([candidate],taken).length)continue;
          if(data&&nativeImage){
            const {width,height}=nativeImage.createFromDataURL(data).getSize();
            if(!Number.isFinite(width*height)||width<200||height<120||width*height>48000000)continue;
          }
          const hash=createHash('sha256').update(data||url).digest('hex');
          if(hashes.has(hash))continue;
          hashes.add(hash);
          const photo={url,page,caption:caption||name,credit:credit||new URL(page).hostname,license,lic};
          taken.push(photo);
          results.push({id,photos:[photo]});
          progress(results.length,id,photo,!data);
          return true;
        }catch{/* Try another verified source for this place only. */}
      }
      return false;
    }
    if(!late&&await first(candidates))return;
    // One regional lookup per batch of missing public subjects. Do not
    // re-query these names when the agent later supplies publisher pages.
    if(!late&&!wiki&&!signal.aborted)batch??=regional(shape.places.filter(r=>
      !galleryLead(r,shape.profiles.find(p=>p.id===r[0]),media).candidates.length));
    const ids=new Set([profile.sources,row[5]].join(',').split(','));
    const pages=[...new Set([...shape.sources.filter(s=>ids.has(s[0])).map(s=>s[2]),...profile.albums||[]])];
    const offer=offers?.get(id);
    if(offer?.photo&&pages.includes(offer.photo.page)&&await first([offer.photo],true))return;
    for(const url of pages.filter(u=>publicLink(u)&&!/\.(?:wikipedia|wikimedia)\.org$/.test(new URL(u).hostname)).slice(0,2)){
      if(signal.aborted)return;
      const article=await page(url,bounded(signal,3200)).catch(()=>null);
      if(article&&await first(pagePhotos(article,row,aliases),true))return;
    }
    if(offer?.backup&&pages.includes(offer.source)&&!signal.aborted){
      const backup=offer.backup;
      const article=await page(backup.page,bounded(signal,3200)).catch(()=>null);
      if(await first(article?pagePhotos(article,row,aliases):[backup],true))return;
    }
    if(signal.aborted||!publicName(name)||region&&!publicName(region))return;
    const scope=!wiki&&batch?(await batch).get(id):undefined;
    if(!late&&scope?.photo&&await first([scope.photo]))return;
    // A later official page can also supply a new spelling. Don't repeat
    // identical public queries or search by the traveller's description.
    const alias=aliases.find(s=>s!==local&&s!==name);
    const areas=[...new Set([region,...scope?.regions||[],offer?.city].filter(publicName))];
    if(late&&!alias&&!offer?.city)return;
    const query=row.slice(0,7);
    query[6]=late&&alias?alias:publicName(local)?local:name;
    if(signal.aborted)return;
    const other=await alternate(query,aliases,wiki,bounded(signal,3600),areas).catch(()=>[]);
    await first(other);
  });
  return results;
}

// The renderer supplies identifiers only. Resolve the public subject from
// the saved turn and verify it again if a newer receipt arrived meanwhile.
function selected(input,readNote){
  const {noteId,turnId,placeId}=input;
  const note=readNote(noteId);
  if(typeof turnId==='string'&&turnId.startsWith('map:')){
    const p=note?.studio?.userPlaces?.find(v=>v.turn===turnId&&v.key===turnId&&v.profile?.id===placeId);
    // Rebuild a public query from the stored selection, never from renderer
    // arguments, a private address, a note body, or pasted clipboard content.
    if(note?.id!==noteId||note.archivedAt||note.studio?.kind!=='travel'||!p?.added?.lookup||p.added.hidden||
       p.point?.personalPin||p.name!==p.point?.label||p.local!==p.name||!Array.isArray(p.profile.photos))
      throw Error('地点已更改或移除。');
    const row=[placeId,p.name,p.region,'地点','','',p.name,null,null,'',''];
    if(!coverQueries(row))throw Error('请先核对公开地点和城市。');
    const profile={id:placeId,photos:p.profile.photos};
    const result={shape:{profiles:[profile],places:[row],sources:[],start:''}};
    const key=JSON.stringify([turnId,row,p.point.placeId,p.point.lat,p.point.lon,p.profile.address]);
    return {result,row,profile,key,preview:false,sources:[]};
  }
  const turn=note?.studio?.turns.find(t=>t.id===turnId);
  const result=turn?.result??turn?.candidates;
  const row=result?.shape.places.find(p=>p[0]===placeId);
  const profile=result?.shape.profiles.find(p=>p.id===placeId);
  const list=result?.mode==='ideas'||result?.coverOnly&&['consult','explore'].includes(result.mode);
  // A saved itinerary may display a cover without importing a gallery
  // into the approved receipt. Only use the original public place row.
  const preview=!list&&input.coverOnly===true&&note?.studio?.kind==='travel'&&turn?.result&&
    !turn.work&&!turn.reference&&['plan','consult','explore'].includes(result.mode);
  if(!row||!profile||note.archivedAt||note.id!==noteId||turn.mode!==result.mode||result.noteId!==noteId||
     (input.coverOnly===true&&(turn.stopped||turn.dismissed))||(!list&&(!preview||!coverQueries(row)))||
     result.requestId!==turnId||!result.sourceIds?.includes(noteId+'@'+result.revision))throw Error('地点已更改或移除。');
  const refs=new Set([row[5],profile.sources].join(',').split(',').filter(Boolean));
  const sources=(result.shape.sources??[]).filter(s=>refs.has(s[0])).map(s=>s[2]);
  const key=JSON.stringify([result.mode,!!preview,result.revision,row[1],row[2],row[3],row[6],profile.address,input.coverOnly===true?null:sources]);
  return {result,row,profile,key,preview,sources};
}

// Race a small number of distinct publisher images. Only a positive
// renderer decode comes back to the receipt. A search hit alone never does.
async function browserLead(row,known,signal,search,probe,sources){
  if(!search||!probe)return;
  const photos=await search(row,signal,known,async (found,reading)=>{
    const candidates=pictureCandidates(subjectPhotos(found,row),known);
    const sites=new Set();
    const leads=candidates.filter(p=>!sites.has(p.credit)&&sites.add(p.credit));
    const choices=[...leads,...candidates.filter(p=>!leads.includes(p))].slice(0,3);
    const winner=new AbortController();
    const stop=bounded(AbortSignal.any([reading,winner.signal]),4200);
    try{
      return await Promise.any(choices.map(async photo=>{
        if(!await displayCover(probe,photo.url,photo.page,stop))throw Error('图片不可用');
        return [photo];
      }));
    }catch{return []}
    finally{winner.abort()}
  },sources).catch(()=>[]);
  if(!signal.aborted&&photos.length)return {id:row[0],photos};
}

// Albums for an unsaved lookup can only use places from this window's last
// public receipt. Keep no question, conversation, credentials or note body.
export function discoveryAlbums(){
  const windows=new WeakMap();
  return {
    keep(sender,result){
      const {noteId,requestId,mode,shape,revision,sourceIds,ground}=result;
      const {places,profiles,sources,start}=shape;
      const receipt={noteId,requestId,mode,revision,sourceIds,shape:{places,profiles,sources,start},ground};
      windows.set(sender,{id:noteId,studio:{kind:'travel',turns:[{id:requestId,mode,result:receipt}]}});
    },
    read(sender,id,library){
      if(library.deletedNoteIds?.includes(id))return;
      const saved=library.notes.find(n=>n.id===id);
      if(saved)return saved.archivedAt?undefined:saved;
      const current=windows.get(sender);
      if(current?.id===id)return current;
    },
    close(sender,requestId){
      if(windows.get(sender)?.studio.turns[0].id===requestId)windows.delete(sender);
    }
  };
}

// A tile can finish decoding in a separate album request before the public
// article check ends. Accept only that native result, bound to this window,
// turn and exact location. Never read a user-saved photo from the note.
export function createTurnCovers(){
  const active=new Map();
  const key=(window,note,turn)=>JSON.stringify([window,note,turn]);
  const subject=([id,name,region,kind,,,local])=>JSON.stringify([id,name,region,kind,local]);
  return {
    begin(window,{noteId,requestId}){
      const id=key(window,noteId,requestId),photos=new Map();
      active.set(id,photos);
      return {
        read:row=>photos.get(subject(row)),
        close(){
          if(active.get(id)===photos)active.delete(id);
          photos.clear();
        },
      };
    },
    capture(window,{noteId,turnId}){
      const photos=active.get(key(window,noteId,turnId));
      if(photos)return (row,photo)=>{
        if(active.get(key(window,noteId,turnId))===photos)photos.set(subject(row),photo);
      };
    },
  };
}

export async function loadIdeaAlbum(input,{signal,readNote,probe,nativeImage,searchCovers,onCover,lookup=gallery,collect=gatherGalleries,cover=gatherIdeaCovers}){
  signal.throwIfAborted();
  const {result,row,profile,key,preview,sources}=selected(input,readNote);
  const shape=readTravelReceipt({places:[row],profiles:[profile],sources:result.shape.sources,start:result.shape.start});
  const item=shape.profiles[0];
  if(!item||item.id!==input.placeId)throw Error('地点无效。');
  const single=input.coverOnly===true;
  const stop=bounded(signal,single?13000:24000);
  const known=result.shape.profiles.flatMap(p=>p.photos);
  const existing=item.photos.length;
  item.photos=[];
  const match=result.ground?.media?.find(m=>m.id===item.id);
  const media=match?[match]:single?[]:await lookup(shape.places,bounded(stop,5000)).catch(()=>[]);
  signal.throwIfAborted();
  let album;
  if(single){
    album=await browserLead(row,known,stop,searchCovers,probe,sources);
    if(!album&&!stop.aborted)[album]=await cover(shape,media,stop,undefined,{known,probe,nativeImage});
  }else{
    [album]=await collect(shape,media,stop,undefined,{
      perPlace:Math.max(0,8-existing),rank:rows=>pictureCandidates(rows,known)
    });
  }
  signal.throwIfAborted();
  if(album?.id===item.id){
    item.photos=pictureCandidates(album.photos,known);
    item.candidates=pictureCandidates(album.candidates??[],[...known,...item.photos]);
    if(!single&&item.photos.length+existing<5&&!stop.aborted)await checkCandidates([item],probe,new Map());
    separateAlbums(shape);
  }
  signal.throwIfAborted();
  const current=selected(input,readNote);
  // An article can arrive during a cover decode. Keep the result if the
  // subject and all original sources are still present on this exact turn.
  if(current.key!==key||sources.some(s=>!current.sources.includes(s)))throw Error('地点已更改或移除。');
  const photos=pictureCandidates(item.photos,current.result.shape.profiles.flatMap(p=>p.photos))
    .slice(0,single?1:Math.max(0,8-current.profile.photos.length));
  if(single&&!preview&&photos.length)onCover?.(row,photos[0]);
  return {requestId:input.requestId,noteId:input.noteId,turnId:input.turnId,placeId:input.placeId,photos,...preview&&{previewOnly:true}};
}
