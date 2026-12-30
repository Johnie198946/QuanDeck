import path from 'node:path';
import { createMapKeyFile } from './map-key-file.mjs';
import { readAmap } from './trip-amap.mjs';

const providers = ['google','amap'];
// Request only fields shown in the current view. The higher Text Search
// tier requires a second explicit opt-in, never the mere presence of a key.
const baseFields='places.id,places.displayName,places.formattedAddress,places.location';
const placeFields=',places.attributions,places.primaryTypeDisplayName,places.businessStatus,places.accessibilityOptions.wheelchairAccessibleEntrance';
const ratingFields=',places.rating,places.userRatingCount,places.priceLevel,places.currentOpeningHours.openNow,places.regularOpeningHours.weekdayDescriptions';
function checkProvider(provider) {
  if (!providers.includes(provider)) throw Error('未知地图服务');
}

// Keys stay in the main process. Only a configured flag and requested place results cross IPC.
export function createNotePlaceSearch(directory, vault, fetcher = fetch, googleKey) {
  const files = new Map(providers.map(id=>[id,createMapKeyFile(path.join(directory,'note-map-'+id+'.key'),vault)]));
  function keyFile(provider) {
    checkProvider(provider);
    return files.get(provider);
  }
  return {
    async readAmapLink(input,request){
      if(!keyFile('amap').exists())return;
      return readAmap(input,await keyFile('amap').read({allowUnlock:false}),request);
    },
    googleLegacyKey(options) { return keyFile('google').read(options); },
    configured() { return Object.fromEntries(providers.map(id => [id, keyFile(id).exists()])); },
    configure(provider, value) {
      const file = keyFile(provider);
      if (typeof value === 'string' && value.length <= 256 && !/[\r\n\x00]/.test(value) && !value.trim()) file.clear();
      else return file.save(value);
    },
    async search(provider, text, options) {
      checkProvider(provider);
      if (typeof text !== 'string' || !text.trim() || text.length > 200) throw Error('请输入不超过 200 字的地点或地址。');
      const secret = (provider==='google' && await googleKey?.read(options)) || await keyFile(provider).read(options);
      if (!secret) throw Error('请先配置此地图服务的 API Key。');
      const budget = AbortSignal.timeout(8500);
      const signal = options?.signal ? AbortSignal.any([budget,options.signal]) : budget;
      signal.throwIfAborted();
      const query = text.trim();
      let response;
      if (provider === 'google') {
        const fusion=options?.fusion===true,ratings=fusion&&options.ratings===true;
        response = await fetcher('https://places.googleapis.com/v1/places:searchText', {method:'POST',signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
          headers:{'Content-Type':'application/json','X-Goog-Api-Key':secret,'X-Goog-FieldMask':baseFields+(fusion?placeFields:'')+(ratings?ratingFields:'')},
          body:JSON.stringify({textQuery:query,languageCode:'zh-CN',pageSize:5})});
        if (!response.ok) throw Object.assign(Error('Google 地图查询失败，请检查网络、Key 权限和服务配额。'),{status:response.status});
        const data = await response.json();
        return (data.places ?? []).filter(p => typeof p?.id === 'string' && typeof p.displayName?.text==='string' && p.displayName.text).slice(0,5).map(p => {
          const url = new URL('https://www.google.com/maps/search/');
          url.search = new URLSearchParams({api:'1',query:p.displayName.text,query_place_id:p.id}).toString();
          return {label:p.displayName.text,placeId:p.id,...(Number.isFinite(p.location?.latitude) && Number.isFinite(p.location?.longitude) ? {lat:p.location.latitude,lon:p.location.longitude} : {}),address:p.formattedAddress || undefined,url:url.href,
            ...fusion&&{attributions:p.attributions??[],category:p.primaryTypeDisplayName?.text,status:p.businessStatus,
              accessible:p.accessibilityOptions?.wheelchairAccessibleEntrance},
            ...ratings&&{rating:p.rating,count:p.userRatingCount,price:p.priceLevel,
              openNow:p.currentOpeningHours?.openNow,hours:p.regularOpeningHours?.weekdayDescriptions}};
        });
      }
      if (query.length > 80) throw Error('高德地图关键词最多 80 字。');
      const endpoint = new URL('https://restapi.amap.com/v5/place/text');
      endpoint.search = new URLSearchParams({key:secret,keywords:query,page_size:'5'}).toString();
      response = await fetcher(endpoint,{signal,redirect:'error'});
      if (!response.ok) throw Error('高德地图查询失败，请检查网络、Key 权限和服务配额。');
      const data = await response.json();
      if (data.status !== '1') throw Error('高德地图未接受查询，请检查 Web 服务 Key 和配额。');
      return (data.pois ?? []).filter(p => typeof p.name === 'string' && typeof p.location === 'string' && /^-?[\d.]+,-?[\d.]+$/.test(p.location)).slice(0,5).map(p=>{
        const url = new URL('https://uri.amap.com/marker');
        url.search = new URLSearchParams({position:p.location,name:p.name,coordinate:'gaode',src:'QuanDeck'}).toString();
        // Preserve GCJ-02 on the provider link, without drawing it as a WGS84 pin.
        return {label:p.name,address:[p.pname,p.cityname,p.adname,p.address].filter(v=>typeof v==='string' && v).filter((v,i,a)=>i===a.indexOf(v)).join(''),url:url.href};
      });
    }
  };
}
