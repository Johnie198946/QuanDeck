import {nameIdentity} from '../../desktop/app/travel-place-names.mjs';
import {photoPolicy} from '../../desktop/app/travel-sources.mjs';
import {appendPlacePhotos,publicCover} from './placePreview';
import {sameTripRequest} from './tripContinuity';
import type {Studio,StudioResult} from './travelStudio';
import type {PlacePhotoAddition} from './tripAtlas';

type Receipt=Pick<StudioResult,'noteId'|'requestId'|'revision'>;

// A late image can fill an empty public card only. A spelling match alone
// cannot bind the reply. Both the original source and the live row must agree.
export function attachPlacePhotos(studio:Studio,receipt:Receipt,additions:PlacePhotoAddition[]){
  const turn=studio.turns.at(-1),result=turn?.result;
  if(!turn?.dialogue||studio.kind!=='travel'||turn.stopped||turn.dismissed||turn.error||
    !sameTripRequest(studio,turn)||turn.id!==receipt.requestId||!result||result.requestId!==turn.id||
    result.noteId!==receipt.noteId||result.revision!==receipt.revision||
    !result.catalog?.providers?.includes('open')||result.catalog.partial==='denied')return;
  const base=turn.expansion?studio.turns.slice(0,-1).reverse().find(t=>!t.expansion):turn;
  if(!base||base.stopped||base.dismissed||!sameTripRequest(studio,base))return;
  if(!photoPolicy(base.question))return;
  const {profiles,sources,places}=result.shape;
  for(const item of additions.slice(0,12)){
    if(!/^https:\/\/www\.openstreetmap\.org\/(?:node|way|relation)\/[1-9]\d*$/.test(item.source))continue;
    const refs=sources.filter(s=>s[2]===item.source);
    if(refs.length!==1)continue;
    const matches=places.filter(row=>row[5].split(',').includes(refs[0][0]));
    if(matches.length!==1)continue;
    const [row]=matches,profile=profiles.find(p=>p.id===row[0]);
    if(!profile?.catalogAt||profile.localPicturesOnly||profile.mapMarker||row[2]!==item.region||
      ![row[1],row[6]].some(v=>v&&nameIdentity(v,row[2])===nameIdentity(item.name,item.region)))continue;
    if(item.photo&&!item.photo.localOnly&&!profile.albumLoaded&&!profile.photos.length&&publicCover(item.photo)){
      appendPlacePhotos(profile,profiles,[item.photo],true);
      if(profile.photos.length&&item.photoSource&&/^https:\/\/[^/?#]+\/[^ ]+$/u.test(item.photoSource)&&
        !profile.links.some(([,url])=>url===item.photoSource))profile.links.push(['照片来源',item.photoSource]);
    }
    if(!profile.streetScene&&item.scene&&/^https:\/\/www\.mapillary\.com\/app\/\?pKey=[1-9]\d{3,21}$/.test(item.scene.page)&&
      item.scene.license==='https://creativecommons.org/licenses/by-sa/4.0/'&&item.scene.lic==='CC BY-SA 4.0'&&item.scene.credit){
      const {page,caption,credit,lic,license}=item.scene;
      profile.streetScene={page,caption,credit,lic,license};
    }
  }
}
