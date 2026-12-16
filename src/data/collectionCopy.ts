import type {ProjectCollectionItem} from './projections/projectSpaceCollection';

export type CopyRow = {name:string; text:string; area?:string};
export type CollectionCopy = {
  title:string;
  summary?:string;
  rows?:CopyRow[];
  stays?:boolean;
  paragraphs?:string[];
};
type Material=Pick<ProjectCollectionItem,'title'|'text'|'source'|'files'|'flight'|'quoteId'|'answerSnapshot'|'tripMap'>;

const lodging=/旅馆|酒店|民宿|旅店|旅舍|山庄|住宿|宾馆|旅館|ホテル|民泊|客栈|\b(?:hotel|inn|ryokan|hostel)\b/iu;
const areaPattern=/^(?:位于|坐落在|在|靠近)?([\p{L}·]{1,15}?(?:温泉(?:乡)?|老街|古城|古镇|车站|市中心|商圈|海滩|街区|景区|湖畔|城区|駅|机场))(?=一带|附近|周边|的|旁|内|[，,。；、\s]|$)/u;
const richContent=/https?:\/\/|<\/?[a-z!]|==|[|\x60]|~~|__|\]\(|^\s*>|^\s*(?:---+|\*\*\*+)\s*$/imu;
const listMarker=/^(?:[-+*]\s+|\d+(?:[.)]\s+|、\s*))/u;
const titleMarker=/^#{1,6}\s+/u;
const dates=/\d+\s*月\s*\d+\s*日.{0,6}(?:出发|去程).{0,20}\d+\s*月\s*\d+\s*日.{0,4}(?:回|返)/u;

function labelled(line:string):CopyRow|undefined {
  // Accept a bold name, but keep links, formatted body text and sections in the original reader.
  const value=line.replace(listMarker,'').replace(/^\*\*([^*]+?)\*\*/u,'$1');
  if(titleMarker.test(value) || /[*_]/u.test(value))return;
  const match=value.match(/^([^：:\n，。！？；,;!?]{1,60})(?:：|:\s+)\s*(.+)$/u);
  if(!match || !/\p{L}/u.test(match[1]))return;
  const name=match[1].trim(),text=match[2].trim();
  if(!text)return;
  return {name,text,area:areaPattern.exec(text)?.[1]};
}

function shortlist(rows:CopyRow[],title:string|undefined):CollectionCopy {
  const areas=[...new Set(rows.flatMap(row=>row.area?[row.area]:[]))];
  const stays=rows.some(row=>lodging.test(row.name+' '+row.text)) &&
    rows.filter(row=>lodging.test(row.name)||row.area||/旅馆|客房|私汤|露天浴池|民宿|宾馆/u.test(row.text)).length>rows.length/2 &&
    rows.some(row=>!!row.area||lodging.test(row.name));
  return {
    title:title || (stays ? rows.length+' 家住宿备选' : rows[0].name+'等 '+rows.length+' 项'),
    summary:stays && areas.length>1 ? areas.join(' · ') : rows.map(row=>row.name).join(' · '),
    rows,stays,
  };
}

// Presentation only. Never change the source identity, citation, text or AI input.
export function collectionCopy(item:Material):CollectionCopy {
  const {title,text}=item;
  if(item.flight || item.tripMap || item.answerSnapshot?.cards?.length || item.files?.length || item.quoteId ||
    item.source==='result' || item.source==='chat' || !text || text.length>32000 || richContent.test(text))return {title};
  const lines=text.trim().split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if(!lines.length || lines.length>200)return {title};
  const first=lines[0];
  const automatic=title===first || title.length===100 && first.startsWith(title);
  const heading=lines.length>1 && (first===title || first.replace(titleMarker,'')===title) &&
    !labelled(first) && first.length<60 && !/[。！？]$/u.test(first);
  const content=heading ? lines.slice(1) : lines;
  const entries=content.map(labelled);
  if(entries.length>=2 && entries.every((row):row is CopyRow=>!!row)){
    return shortlist(entries,heading ? title.replace(titleMarker,'') : automatic ? undefined : title);
  }

  if(item.answerSnapshot || lines.some(line=>titleMarker.test(line)||listMarker.test(line)||/[*_]/u.test(line)))return {title};
  if(automatic && !heading) {
    const quoted=first.match(/^(?:你想的|你说的|你提到的|你记得的|我推荐的|这家).{0,12}?[「“《]([^”」》]{2,42})[」”》]/u)?.[1];
    if(quoted)return {title:quoted,summary:lines[1]||first,paragraphs:lines,stays:lodging.test(first)};
    if(dates.test(first))return {title:'出发与返程日期',summary:first,paragraphs:lines};
  }
  if(automatic && lines.length===1 && first.length<=42)return {title:first,summary:'',paragraphs:[]};
  const lead=first.match(/^([^，。；！？,;!?]{4,32})[，。；！？,;!?]/u)?.[1];
  return {title:automatic && !heading && first.length>42 ? lead||'笔记摘录' : title,
    summary:content.join(' '),paragraphs:content};
}
