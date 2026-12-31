import {localValues} from '../integration/protectedStorage';
import {hasSecret,isLocalOnly} from './chat/privacy';
import {hashText} from './contentHash';
import type {StudioPlace} from './travelStudio';
import type {PlaceDetails,PostPlace} from './tripPlaceCapture';
import type {PostSelection} from './placePhotoMatch';

// One unsubmitted link per card. Do not put the caption, file bytes,
// temporary gallery keys, map results or a permission to merge in storage.
type LinkDraft={url:string;edits:PlaceDetails;preview?:PlaceDetails;entries?:PostPlace[];selection?:PostSelection};
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
function selectionOnly(value?:PostSelection):PostSelection|undefined{
  if(!value)return;
  const manual=Object.fromEntries(Object.entries(value.manual??{}).filter(([id,images])=>
    digest(id)&&(images===null||Array.isArray(images)&&images.every(digest))));
  const matches=Array.isArray(value.matches)?value.matches.filter(m=>digest(m?.photo)&&(!m.place||digest(m.place))&&
    Number.isInteger(m.confidence)&&m.confidence>=0&&m.confidence<=100&&['none','sign','landmark','context'].includes(m.cue))
    .map(({photo,place,confidence,cue})=>({photo,place,confidence,cue,reason:''})):undefined;
  const scope=value.matched;
  const matched=matches&&scope&&digest(scope.album)&&Array.isArray(scope.places)&&scope.places.every(digest)
    ?{album:scope.album,places:scope.places}:undefined;
  return {manual,...matches&&{matches,matched},...value.all&&['none','shared'].includes(value.all)&&{all:value.all},
    skip:Array.isArray(value.skip)?value.skip.filter(digest):[]};
}
const prefix=(id:string)=>'quandeck.trip-place-draft.v1.'+hashText(id)+'.';
export function placeDraftKey(id:string,owner:string,brief:number,place?:StudioPlace){
  return prefix(id)+hashText(JSON.stringify([owner,brief,place?.key,place?.turn,place?.profile.id,place?.capture?.version]));
}
function listText(input?:PostPlace[]){
  if(!Array.isArray(input))return;
  return input.flatMap(item=>{
    const name=item?.fields?.name,area=item?.subject?.area;
    if(typeof name!=='string'||typeof area!=='string'||!name||name.length>130||area.length>60||hasSecret(name+area)||isLocalOnly(name+area)||/[:<>]/u.test(name+area))return [];
    // postId uses the public branch address. Dropping it on a failed
    // refresh would collapse two branches and lose their separate choices.
    const fields=textOnly(item.fields),address=item.fields.address;
    if(typeof address==='string'&&address.length<=260&&!hasSecret(address)&&!isLocalOnly(address)&&
      !/[<>]|(?:https?|file|data):/iu.test(address))fields.address=address;
    return [{fields:{name,...fields},subject:{area,labels:[name]}}];
  });
}
export function forgetPlaceDrafts(id:string){
  if(typeof localStorage==='undefined')return;
  const start=prefix(id);
  for(const key of Object.keys(localStorage))if(key.startsWith(start))localStorage.removeItem(key);
}
function textOnly(input?:PlaceDetails){
  const output:PlaceDetails={};
  for(const key of ['title','intro','hours','fee','transport','tips'] as const){
    const value=input?.[key];
    if(typeof value==='string'&&value.length<=500&&!hasSecret(value)&&!isLocalOnly(value)&&!/(?:https?|file|data):/iu.test(value))output[key]=value;
  }
  return output;
}

// Compare the previous value on a delayed read or save. Another editor may
// have opened a different link for the same card in the meantime.
export function openPlaceDraft(key:string){
  let raw:string|null=null;
  let draft:LinkDraft|undefined;
  try{
    raw=localValues.getItem(key);
    const value=raw&&JSON.parse(raw);
    if(value&&typeof value.url==='string')draft={url:value.url,edits:textOnly(value.edits),preview:value.preview&&textOnly(value.preview),
      entries:listText(value.entries),selection:selectionOnly(value.selection)};
  }catch{/* An unreadable draft must not prevent manual editing. */}
  return {draft,write(next?:LinkDraft){
    try{
      const data=next?JSON.stringify({url:next.url,edits:textOnly(next.edits),preview:next.preview&&textOnly(next.preview),
        entries:listText(next.entries),selection:selectionOnly(next.selection)}):null;
      if(raw===data)return true;
      if(localValues.getItem(key)!==raw)return false;
      if(data===null)localStorage.removeItem(key);
      else localValues.setItem(key,data);
      raw=data;
      return true;
    }catch{return false}
  }};
}
