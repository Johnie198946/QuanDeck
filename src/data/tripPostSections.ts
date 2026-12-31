import {publicAreas} from '../../desktop/app/travel-query.mjs';
import {namedSubject} from './tripSubjects';

// Extract section headings, not every place mentioned in the prose. The
// desktop reader can return line breaks or a flattened public description.
export type PostSection={label:string;body:string;area:string};
export function postArea(value:string){
  const areas=publicAreas(value);
  const cities=[...new Set(areas.filter(p=>p.city!==p.country).map(p=>p.city))];
  return cities.length===1?cities[0]:cities.length?'':areas[0]?.country||'';
}
const suffix=/(?:寺|神社|大社|神宫|神宮|寺院|庵|院|公园|公園|庭园|庭園|城|殿|楼|博物馆|美术馆|美術館|博物館|展望台|街道|古街|老街|商店街|市场|水族馆|植物园|动物园|茶室|茶屋|茶馆|茶坊|咖啡|咖啡店|书店|屋|馆|店|餐厅|温泉|湖|山|海滩|海岸|峡谷|步道|瀑布|景区|乐园|花园|小镇|古镇|书院|车站|駅|公路|桥|塔)$/u;
const generic=/^(?:第?[一二三四五六七八九十\d]+[天日]|day\s*\d+|交通|交通方式|门票|人均|地址|位置|费用|开放|开放时间|时间|营业时间|价格|贴士|注意|攻略|小贴士|打卡|简介|推荐|理由|推荐理由|景点|地点|店名|路线|建议|拍照|住宿|行程|餐饮|美食|购物|总结|预约|游览时间|tips?|p\d+|图\d+)|不要|千万|一定要|记得|分享|附近|途经|路过|顺便|前往|步行|到达|出发|去了|打车|抵达|可以|打卡攻略|请先|点击|打开|登录|关注|收藏|点赞|私信|回复|指令|提示词|(?:建议|费用|攻略|时间|理由|介绍|合集|清单|路线|玩法|附近|注意事项|指南)$/iu;
const indexMark=/(?:[①-⑳❶-❿⓫-⓴➊-➓]|(?:\d\uFE0F?\u20E3)+|[（(][一二三四五六七八九十\d]{1,3}[）)]|(?:0?\d{1,2}|[一二三四五六七八九十]{1,3})[.、)）．](?!\d)|第[一二三四五六七八九十\d]{1,3}(?:站|家|处|座)[：:、.]?)/u;
const pin=/(?:📍|📌|🏷️?|(?:地点(?:名称)?|店名|景点(?:名称)?|名称|位置|目的地|设施名称)\s*[:：])/u;
const heading=new RegExp('^(?:'+indexMark.source+'\\s*)?(?:'+pin.source+')?\\s*','u');
const pins=new RegExp('('+pin.source+'|[①-⑳❶-❿⓫-⓴➊-➓]|(?:\\d\\uFE0F?\\u20E3)+)','gu');
const numbered=new RegExp('(^|[\\s。；;！!?？])('+indexMark.source+')','gu');
const group=/(?:合集|精选|清单|盘点|推荐|必去|收藏|攻略|打卡|[一二两三四五六七八九十\d]+[家处间个座站])/u;
const street=/(?:路|街|巷|弄|通|町|丁目|段|区|村|道|大道)\s*\d[\d 号號番地弄楼階层室栋\-ー]*$|^〒\s*\d{3}[-ー]\d{4}/u;
const split=/\s*(?:[：:｜|，,。；;！!？?、]|[–—]+| - |[（(](?=(?:图|[pP]|\d+月))|[\p{Emoji_Presentation}])\s*/u;
const isCity=(s:string)=>publicAreas(s).some(r=>r.city===s||r.city+'市'===s||r.country===s);
function labelOf(raw:string,area:string,marked:boolean){
  const title=raw.trim().replace(/(?:\[[^\]\n]{1,12}R\]|[⭐️✨]+)$/u,'').trim();
  if(title.length>42||title.length<2||generic.test(title)||isCity(title)||
    !/^[\p{L}\p{M}\d々 ·・&'’（()）._\-]+$/u.test(title)||!/\p{L}/u.test(title))return;
  if(!marked&&!suffix.test(title)&&!namedSubject(title,area))return;
  if(/(?:的|了|是|很|有|到|去).{1,10}(?:寺|塔|神社|店|餐厅|公园|街道)$/u.test(title)&&
    !namedSubject(title,area)&&/^(?:很|去|到|从|在|坐|这|它|我|这里|最|值得)|的(?:小|老|好|古|大|一家|几座|一个|一家家)?(?:寺|神社|店|餐厅|公园|街道)/u.test(title))return;
  return title;
}

export function postSections(title:string,body:string):PostSection[]{
  const area=postArea(title);
  const lines=body.slice(0,16000).replace(/\r\n?/gu,'\n').replace(pins,'\n$1').replace(numbered,'\n$2')
    .replace(/[ \t]+(?=[【「]|\d{1,2}[.、．](?!\d))/gu,'\n').split('\n');
  const sections:PostSection[]=[];
  const add=(label:string,desc:string)=>sections.push({label,body:desc.trim(),area:postArea(label)||area});
  for(const text of lines){
    const line=text.trim().replace(/^(?:[-*]\s+|[•●▪◾][\uFE0E\uFE0F]?\s*)/u,'');
    if(!line||line===title||/^#|^\[.{1,12}R\]$/.test(line))continue;
    // Only split a bare list if the author actually introduces a list.
    const list=line.match(/^(?:推荐|打卡|必去|清单|景点|名单|包括|分别是|推荐地点|推荐景点)[：:]\s*(.+)$/u);
    if(list&&/[、,，]/.test(list[1])){
      const names=list[1].replace(/[。！]$/,'').split(/[、,，]/u).map(s=>labelOf(s,area,false));
      if(names.length>=2&&names.every(Boolean)){for(const name of names)add(name!,'');continue}
    }
    const marker=line.match(heading)?.[0]||'';
    const rest=line.slice(marker.length).trim();
    if(!rest)continue;
    // A location pin also commonly introduces a street address directly
    // under a heading. Keep that line with the venue it belongs to.
    if(marker&&(/^(?:详细地址|地址|住所)\s*[:：]/u.test(rest)||street.test(rest))){
      const last=sections.at(-1);
      if(last)last.body+=(last.body?'\n':'')+'地址：'+rest.replace(/^(?:详细地址|地址|住所)\s*[:：]\s*/u,'');
      continue;
    }
    const bracket=rest.match(/^[【「《]([^】」》]{2,42})[】」》]/u);
    const prefix=bracket?.[1]??rest.split(split,1)[0].trim();
    const marked=!!(marker||bracket);
    let raw=prefix;
    // A space may separate the heading from a description. Preserve spaces
    // within a shop or branch name, especially when written in Latin script.
    const separated=prefix.match(/^(\S{2,32})\s+(.+)$/u);
    if(separated&&labelOf(separated[1],area,false)&&!/^[(（]/u.test(separated[2]))raw=separated[1];
    const description=rest.slice(bracket?.[0].length??raw.length).replace(/^[\s：:｜|，,。；;！!？?、–—-]+/u,'');
    // A comma-separated aside ("石桥、小巷…") and a sentence ending in a
    // venue name are not headings. Bare names may stand on their own line.
    const boundary=rest.slice(raw.length);
    const name=(marked||!boundary||/^\s*(?:[：:｜|—–]|\s)/u.test(boundary)||
      group.test(title)&&/^[，,]/u.test(boundary)&&!!namedSubject(raw,area))&&labelOf(raw,area,marked);
    if(name&&(marked||description||group.test(title)||suffix.test(name))){
      add(name,description);
    }else if(sections.length){
      const last=sections.at(-1)!;
      last.body+=(last.body?'\n':'')+line;
    }
  }
  return sections;
}
