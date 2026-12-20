import {suggestBrief} from './tripBrief';
import {readableDocument} from './documentText';
import type {KnowledgeNote} from './knowledgeNotes';
import {travelIntent,type Studio} from './travelStudio';

const isIdea=(s:string)=>travelIntent(s.replace(/旅行社|旅行者|旅行箱/g,''))||/^(?:从.{1,10}(?:出发|去))?[\p{L}·]{1,14}[，,、\s](?:共|全程)?[0-9一二三四五六七八九十两]{1,3}\s*天|出差|去.{1,18}(?:参展|出席|参加.*会)|去.{1,12}(?:看雪|玩雪|拍照)/u.test(s);

// Only used when the author explicitly chooses “规划旅行”. A short, dated
// journey can identify itself by its endpoints without naming an activity.
function hasJourney(text:string){
  if(!/(?:从|由)\s*[\p{L}· ]{1,24}?(?:去|到|出发去|前往|飞往)\s*[\p{L}· ]{1,24}/u.test(text)||
     !/往返|抵达|航站楼|机场|搭乘|返程|客运|公共交通|坐车|自驾|乘车|坐火车|出游/.test(text))return false;
  const brief=suggestBrief(text);
  return !!brief.destination&&!!(brief.start||brief.days);
}

// A report's publication date and subject do not describe a trip. Only promote
// travel ideas, never the unedited text of a completed work edition.
export function tripSource(text:string,note?:KnowledgeNote,typedTrip=false){
 const prompt=text.trim();
 if(!note)return {idea:prompt};
 const title=note.title.trim(),body=readableDocument(note.body).trim();
 const reference=title||'未命名笔记';
 if(prompt&&(typedTrip||isIdea(prompt)||hasJourney(prompt)))return {idea:prompt,reference};
 if(!note.studio?.work?.edition&&body.length<=6000){
   if(isIdea(body.slice(0,240))||hasJourney(body.slice(0,240)))return {idea:body};
   if(isIdea(title)&&title.length<=80&&body.length+title.length<6000)
     return {idea:[title,body].filter(Boolean).join('\n')};
 }
 return {idea:'',reference};
}

// Use the same linked material as “添加素材”. Keep it out of the travel
// question and the date/destination parser, including after another turn.
export function tripMaterials(clips:Studio['clips'],addNote?:KnowledgeNote):Studio['clips']{
 if(!addNote||clips.some(clip=>clip.noteRef===addNote.id))return clips;
 return [...clips,{id:crypto.randomUUID(),title:addNote.title||'未命名笔记',url:'',
   body:readableDocument(addNote.body).slice(0,2000),noteRef:addNote.id,addedAt:addNote.updatedAt}];
}
