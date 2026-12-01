import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';

const providers = ['google','amap'];
function checkProvider(provider) {
  if (!providers.includes(provider)) throw Error('未知地图服务');
}

// Keys stay in the main process. Only a configured flag and requested place results cross IPC.
export function createNotePlaceSearch(directory, vault, fetcher = fetch) {
  function keyFile(provider) {
    checkProvider(provider);
    return path.join(directory, 'note-map-' + provider + '.key');
  }
  function key(provider) {
    try { return vault.decryptString(readFileSync(keyFile(provider))); }
    catch (error) { if (error.code === 'ENOENT') return ''; throw Error('无法读取地图密钥，请重新配置。'); }
  }
  return {
    configured() { return Object.fromEntries(providers.map(id => [id, !!key(id)])); },
    configure(provider, value) {
      const file = keyFile(provider);
      if (typeof value !== 'string' || value.length > 256 || /[\r\n\x00]/.test(value)) throw Error('地图密钥格式有误。');
      if (!value.trim()) { rmSync(file,{force:true}); return; }
      if (!vault.isEncryptionAvailable() || (process.platform === 'linux' && vault.getSelectedStorageBackend?.() === 'basic_text')) throw Error('系统密钥存储不可用。');
      const temp = file + '.' + randomUUID();
      try {
        writeFileSync(temp,vault.encryptString(value.trim()),{flag:'wx',mode:0o600});
        renameSync(temp,file);
      } finally { rmSync(temp,{force:true}); }
    },
    async search(provider, text) {
      checkProvider(provider);
      if (typeof text !== 'string' || !text.trim() || text.length > 200) throw Error('请输入不超过 200 字的地点或地址。');
      const secret = key(provider);
      if (!secret) throw Error('请先配置此地图服务的 API Key。');
      const signal = AbortSignal.timeout(8500);
      const query = text.trim();
      let response;
      if (provider === 'google') {
        response = await fetcher('https://places.googleapis.com/v1/places:searchText', {method:'POST',signal,redirect:'error',
          headers:{'Content-Type':'application/json','X-Goog-Api-Key':secret,'X-Goog-FieldMask':'places.id,places.displayName,places.formattedAddress'},
          body:JSON.stringify({textQuery:query,languageCode:'zh-CN',pageSize:5})});
        if (!response.ok) throw Error('Google 地图查询失败，请检查网络、Key 权限和服务配额。');
        const data = await response.json();
        return (data.places ?? []).filter(p => typeof p.id === 'string' && p.displayName?.text).slice(0,5).map(p => {
          const url = new URL('https://www.google.com/maps/search/');
          url.search = new URLSearchParams({api:'1',query:p.displayName.text,query_place_id:p.id}).toString();
          return {label:p.displayName.text,address:p.formattedAddress || undefined,url:url.href};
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
