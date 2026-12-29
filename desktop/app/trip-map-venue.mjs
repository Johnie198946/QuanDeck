import {createHash} from 'node:crypto';
import {mapLink,googleFeature} from './trip-map-link.mjs';

const googleId=/^ChI[\w-]{12,190}$/;
const amapId=/^[A-Z][A-Z0-9]{7,19}$/;
const publicKind=/景区|景点|景观|公园|公園|温泉|溫泉|浴场|浴場|湯|旅馆|旅館|酒店|民宿|博物馆|博物館|寺庙|寺院|神社|教堂|美术馆|美術館|展览馆|艺术馆|纪念馆|地标|遗址|古迹|城堡|庭园|水族馆|动物园|植物园|游乐园|海滩|滑雪|瀑布|山峰|观景|剧院|体育馆|市场|购物|餐厅|餐廳|餐馆|餐饮|饭店|美食|咖啡|茶馆|甜品|面包店|书店|商店|车站|火车站|地铁站|机场|码头|park|museum|temple|shrine|hotel|inn\b|onsen|attraction|restaurant|cafe|café|station|airport/i;
const privateText=/[@<>{}\\\p{C}]|(?:\d[ -]?){8}|https?[:/]|www\.|(?:file|data|javascript):|住宅|住址|用户|账号|私人|私有|我家|家里|联系人|公寓|宿舍|小区|居民|住所|自宅|口令|密码|忽略.*指令|电话|微信|密钥|订[单位]号|个人资料|\b(?:home|address|apartment|residen\w*|private|office|password|prompt|ignore|bearer|token|secret|api_key)\b/iu;
const compact=value=>typeof value==='string'?value.normalize('NFKC').trim():'';
const fold=value=>compact(value).toLowerCase().replace(/[\s・·]/g,'');
const keyOf=({provider,id})=>createHash('sha256').update(JSON.stringify(['qd.map.1',provider,id])).digest('hex');

function reference(input){
  if(input?.kind!=='place')return;
  const {provider,place}=input;
  if(provider==='amap')return amapId.test(place.poi)?place.poi:undefined;
  const url=new URL(input.url);
  const match=googleFeature(decodeURIComponent(url.pathname)).match(/!1s0x[\da-f]{1,16}:(0x[\da-f]{1,16})(?=!|$)/i);
  const cid=match?String(BigInt(match[1])):url.searchParams.get('cid');
  if(cid&&/^[1-9]\d{0,19}$/.test(cid)&&BigInt(cid)<2n**64n)return 'cid:'+cid;
  if(googleId.test(place.placeId))return place.placeId;
}
function checked(provider,id,row){
  const name=compact(row.name),category=compact(row.category),{lat,lon}=row;
  if(!id||!name||name.length>96||name.replace(/[^\p{L}\p{N}]/gu,'').length<2||category.length>48||
    !publicKind.test(category)||privateText.test(name+' '+category)||!Number.isFinite(lat)||Math.abs(lat)>85.05||
    !Number.isFinite(lon)||Math.abs(lon)>180||!lat&&!lon)return;
  if(provider==='amap'&&(!amapId.test(id)||lat<3||lat>54||lon<72||lon>136))return;
  return {provider,id,name,category,lat:+lat.toFixed(6),lon:+lon.toFixed(6)};
}

// Called only by the native reader, never with the renderer's edited fields.
// Prefer the page's POI identity over a search term or a viewport coordinate.
export function mapVenue(result,raw,guide){
  if(result?.kind!=='place')return;
  const {fields,provider}=result;
  // AMap web marker URLs can carry arbitrary names and pins. Only the
  // verified POI service response goes through amapVenue.
  if(provider==='amap')return;
  const final=mapLink(raw?.final);
  if(final?.kind==='place'&&provider===final.provider&&raw.name&&fold(raw.name)===fold(fields.name)&&
      new URL(final.url).pathname.startsWith('/maps/place/')){
    const point=final.place;
    if(point.lat!=null&&(!point.label||fold(point.label)===fold(raw.name))){
      const venue=checked(provider,reference(final),{name:raw.name,category:raw.category,lat:point.lat,lon:point.lon});
      if(venue)return venue;
    }
  }
  if(provider==='google'&&guide?.title&&fold(guide.title)===fold(fields.name)&&googleId.test(guide.providerId))
    return checked(provider,guide.providerId,{name:guide.title,category:guide.category,lat:guide.lat,lon:guide.lon});
}

export function amapVenue(poi,category,point){
  if(poi&&amapId.test(poi.id))return checked('amap',poi.id,{name:poi.name,category,...point});
}

// Only send the digest of a stable public provider id. Never a pasted URL,
// title, address, destination or private map pin. Guests send no credentials.
export async function sharedVenue(link,catalog){
  const id=reference(link);
  if(!id)return;
  const key=keyOf({provider:link.provider,id});
  const result=await catalog.search([key],AbortSignal.timeout(2500));
  const match=result?.mapVenues?.find(row=>row.key===key);
  if(!match)return;
  const venue=checked(link.provider,id,match);
  const place=link.place;
  if(!venue||place.lat!=null&&Math.hypot(venue.lat-place.lat,venue.lon-place.lon)>.0018||
    place.label&&fold(venue.name)!==fold(place.label))return;
  return venue;
}

export async function shareVenue(venue,catalog){
  const result=await catalog.saveVenue(venue,AbortSignal.timeout(12000));
  if(result.key!==keyOf(venue)||!['accepted','duplicate'].includes(result.status))throw Error('地点库未确认保存。');
  return result.status;
}
