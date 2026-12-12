import {atlasPlaces} from './atlasPlaces';
import {officialAtlasService} from './officialAtlasService';
import type {AtlasRouteInput,AtlasStop} from './confirmedRoute';
import type {Point} from './itineraryDiagramInk';

// Anchors, label positions and surveyed visual cues refer to this particular illustrated plate.
// The itinerary, its order and chosen services still come from the confirmed route.
export interface PlateStop {id:string;name:string;feature:string;pin:Point;label:Point}
export interface RegisteredDiagramPlate {
  asset:string; width:number;height:number;region:string;stops:PlateStop[];paths:Point[][];serviceLabels?:{leg:number;pin:Point;label:Point}[];
}
const ids=['rinn-gion-hanatouro','gion-shijo','demachiyanagi-keihan','demachiyanagi-eizan','kibuneguchi','eiden-kibuneguchi-bus','kibune-bus','kifune-shrine'];
const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase().replace(/\s/g,'');
function identifies(stop:AtlasStop,id:string) {
  const known=atlasPlaces.find(p=>p.id===id);
  if(!known)return false;
  const names=[known.label,...known.aliases,known.searchName].filter((v):v is string=>!!v).map(normalize);
  const location=stop.originPoint || stop;
  if(location.lat!=null && location.lon!=null && known.lat!=null && known.lon!=null &&
    (Math.abs(known.lat-location.lat)>.004 || Math.abs(known.lon-location.lon)>.004))return false;
  return stop.id===id || [stop.label,stop.originPoint?.label,stop.searchName].some(s=>s && names.includes(normalize(s)));
}
export function registeredItineraryPlate(route:AtlasRouteInput):RegisteredDiagramPlate|undefined {
  if(route.stops.length!==ids.length || !route.stops.every((p,i)=>identifies(p,ids[i])))return;
  const modes=['walking','rail','walking','rail','walking','bus','walking'];
  if(!route.legs.every((leg,i)=>leg.mode===modes[i]))return;
  const labels=route.legs.map(leg=>leg.label||leg.google?.steps.find(s=>s.mode===leg.mode&&s.service)?.service||'');
  if(!/京阪|京坂|keihan/i.test(labels[1]) || !/叡山|睿山|eizan/i.test(labels[3]) || !officialAtlasService(route,route.legs[5]))return;
  return plate;
}
const plate:RegisteredDiagramPlate={
  asset:'gion-kifune-corridor',
  region:'京都',width:1536,height:1024,
  stops:[
    {id:ids[0],name:'Rinn 祇園花とうろ',feature:'花见小路的町屋',pin:[191,973],label:[460,957]},
    {id:ids[1],name:'祇园四条',feature:'四条大桥 · 鸭川',pin:[672,672],label:[520,812]},
    {id:ids[2],name:'出町柳 · 京阪下车',feature:'鸭川汇流与河中跳石',pin:[565,625],label:[320,499]},
    {id:ids[3],name:'出町柳 · 叡山上车',feature:'叡山电车地面月台',pin:[724,614],label:[906,719]},
    {id:ids[4],name:'贵船口站',feature:'叡山电车 · 山间小站',pin:[1037,438],label:[781,308]},
    {id:ids[5],name:'叡電貴船口駅前',feature:'换乘京都巴士 33 号',pin:[1138,478],label:[1287,603]},
    {id:ids[6],name:'贵船 · 巴士下车',feature:'夏季川床与流水素面',pin:[1248,369],label:[900,125]},
    {id:ids[7],name:'贵船神社',feature:'朱红灯笼石阶',pin:[1334,348],label:[1235,68]},
  ],
  serviceLabels:[{leg:1,pin:[607,644],label:[403,590]}],
  paths:[
    [[246,961],[305,931],[344,899],[394,869],[409,852],[401,827],[380,803],[365,767],[358,733],[334,706],[325,686],[396,682],[524,674],[625,673]],
    [[655,661],[641,653],[624,648],[608,644],[584,636]],
    [[582,620],[603,618],[633,618],[661,621],[684,624],[703,620]],
    [[772,605],[822,586],[846,572],[862,547],[877,532],[894,521],[915,512],[963,496],[994,481],[1015,464]],
    [[1049,448],[1061,465],[1064,481],[1081,483],[1110,478]],
    [[1116,478],[1095,479],[1080,471],[1086,453],[1100,445],[1141,433],[1170,425],[1186,415],[1191,405],[1194,390],[1207,378],[1234,370]],
    [[1260,367],[1274,359],[1294,353],[1310,350]],
  ],
};
