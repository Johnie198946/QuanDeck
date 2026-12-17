import type {ReceiptPlace} from './receiptPlaces';
import type {StayPhoto} from './stayInfo';

// Public reference material, like the station landmark index. No offers, user
// queries or availability. Never infer a match from a city or a nearby hotel.
interface Reference extends ReceiptPlace {
  aliases:string[]; area:string; locationSource:string; sourceUrl:string;
}
function image(site:string,section:string,url:string,kind:StayPhoto['kind'],caption:string):StayPhoto {
  return {kind,caption,url:new URL(url,site).href,sourceUrl:new URL(section,site).href};
}
const hatoya='https://kyoto-hatoya.jp/',yu='https://yuzanso.co.jp/',togetsu='https://www.togetsutei.co.jp/',ryoku='https://ryokusuitei.com/';
const top='wp-content/themes/hatoya-zuihokaku/images/top/';
const yuImages='wp/wp-content/themes/yuzanso/assets/img/';
const references:Reference[]=[
  {name:'京湯元 ハトヤ瑞鳳閣',aliases:['ハトヤ瑞鳳閣','京都温泉 京湯元 ハトヤ瑞鳳閣','京湯元瑞凤阁','Kyoto Hot Spring Hatoya Zuihokaku Hotel'],
    area:'京都・琵琶湖',address:'京都市下京区南不動堂町802',lat:34.9868644,lon:135.7550026,
    locationSource:hatoya+'access/',sourceUrl:hatoya,stay:{
      room:'和室、和洋室和转角双床房可选。看重日式氛围可先比较榻榻米和床铺。',
      spring:'natural',bath:'自有京都温泉，大浴场设半露天浴池。',roomBath:'仅部分房型带温泉浴池',amenities:['半露天浴池','馆内咖啡厅'],meals:'有日式料理。用餐地点和包含的餐次随方案变化。',
      access:'京都站步行可达',photos:[
        image(hatoya,'room/','wp-content/uploads/cornertwin-1.jpg','room','转角双床房'),
        image(hatoya,'room/','wp-content/uploads/washitsu-1.jpg','room','和室'),
        image(hatoya,'/',top+'hotspring2.jpg','bath','京都温泉'),
        image(hatoya,'/',top+'food1.jpg','meal','料理示例'),
      ]}},
  {name:'里湯昔話 雄山荘',aliases:['雄山荘','雄山庄','おごと温泉 雄山荘','Satoyu Mukashibanashi Yuzanso'],
    area:'京都・琵琶湖',address:'滋賀県大津市雄琴1-9-28',lat:35.09105,lon:135.8922,
    locationSource:'https://mapcarta.com/32806580',sourceUrl:yu,stay:{
      room:'有和室、和洋室和带露天浴池的客房。湖景和浴池依房型而定。',
      spring:'natural',bath:'公共浴场使用雄琴温泉。',roomBath:'露天浴池水源需按房型核实',amenities:['露天浴场','车站接驳','免费停车'],meals:'近江食材料理，早晚餐是否包含请看所选套餐。',
      access:'雄琴温泉站可安排接驳',photos:[
        image(yu,'room/',yuImages+'room/satoyama_wayou_slide_01.jpg','room','和洋室'),
        image(yu,'hotspring/',yuImages+'hotspring/hotspring_img01.jpg','bath','露天浴场'),
        image(yu,'meal/',yuImages+'meal/meal_img02.jpg','meal','近江牛食材'),
      ]}},
  {name:'嵐山温泉 渡月亭',aliases:['渡月亭','京都嵐山温泉 渡月亭','岚山温泉 渡月亭','Togetsutei'],
    area:'京都・琵琶湖',address:'京都市西京区嵐山中尾下町54-4 · 碧川閣',lat:35.01121,lon:135.67779,
    locationSource:'https://mapcarta.com/ja/N9536440917',sourceUrl:togetsu,stay:{
      room:'碧川阁图示房型为八叠和室加双床，窗边可看岚山。',spring:'natural',bath:'秀山阁大浴场使用岚山温泉。碧川阁住客可经地下通道前往。',
      roomBath:'图示客房露天浴池为非温泉水',amenities:['桧木内浴池','信乐烧露天浴池（图示房型）'],
      meals:'有京会席与和式早餐方案。',access:'渡月桥南侧，地图标记碧川阁',photos:[
        image(togetsu,'room/hekisenkaku01.html','room/img/h2_photol_2.jpg','room','碧川阁 · 临窗和室'),
        image(togetsu,'room/hekisenkaku01.html','room/img/h2_photol_3.jpg','room','碧川阁 · 卧室'),
        image(togetsu,'room/hekisenkaku01.html','room/img/h2_photol_1.jpg','bath','碧川阁 · 客房露天浴池，非天然温泉水'),
        image(togetsu,'food/','food/img/3_photo2l_16.jpg','meal','京料理示例'),
      ]}},
  {name:'びわこ緑水亭',aliases:['琵琶湖绿水亭','琵琶湖緑水亭','Biwako Ryokusuitei'],
    area:'京都・琵琶湖',address:'滋賀県大津市雄琴6-1-6',lat:35.08832827,lon:135.8939142,
    locationSource:ryoku+'access/',sourceUrl:ryoku,stay:{
      room:'临琵琶湖，部分客房有露台和专用露天浴池。',spring:'natural',bath:'大浴场使用雄琴天然温泉。',roomBath:'部分房型带露天温泉',amenities:['庭院足浴','桶式桑拿','免费 Wi-Fi','免费停车','免费接送班车'],
      meals:'有会席晚餐和日式早餐方案，也有只含早餐的方案。',access:'雄琴温泉站有接送服务',photos:[
        image(ryoku,'/','_src/95082445/room_manyo_preview.jpg','room','万叶客房'),
        image(ryoku,'/','_src/95082447/room_manyo_roten.jpg','bath','万叶客房露天浴池'),
        image(ryoku,'food/Commitment.html','_src/95080693/zeisai.jpg','meal','前菜示例'),
      ]}},
];

const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s・·-]+/gu,'');
export function stayReference(place:ReceiptPlace) {
  if(!place.sourceUrl)return;
  let host:string;
  try{host=new URL(place.sourceUrl).hostname.replace(/^www\./,'');}catch{return;}
  return references.find(entry=>new URL(entry.sourceUrl).hostname.replace(/^www\./,'')===host &&
    [entry.name,...entry.aliases].some(alias=>normalize(alias)===normalize(place.name)) &&
    (place.lat===undefined || (Math.abs(entry.lat!-place.lat)<.003 && Math.abs(entry.lon!-place.lon!)<.003)));
}
export function withStayReference(place:ReceiptPlace):ReceiptPlace {
  const match=stayReference(place);
  if(!match)return place;
  // An explicit reply owns its facts and prices. A conflicting facility
  // description must not acquire an affirmative flag just from this directory.
  const known=match.stay!;
  const existing=place.stay;
  return {...place,address:place.address || match.address,lat:place.lat??match.lat,lon:place.lon??match.lon,
    stay:{...(!existing && !/(?:非|不[是含]|没有|无|未确认).{0,5}[温溫]泉/u.test(place.description||'')?known:{}),
      ...existing,photos:existing?.photos?.length ? existing.photos : known.photos}};
}

export function nearbyStays(places:ReceiptPlace[]):ReceiptPlace[] {
  if(places.length!==2 || places.some(p=>p.stay))return [];
  const matched=places.map(stayReference);
  const area=matched[0]?.area;
  if(!area || matched.some(place=>place?.area!==area) || new Set(matched).size!==places.length)return [];
  return references.filter(entry=>entry.area===area && !matched.includes(entry)).slice(0,5-places.length);
}
