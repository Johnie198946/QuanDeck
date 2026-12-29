import path from 'node:path';
import { createMapKeyFile } from './map-key-file.mjs';
import { registerRouteArtService } from './route-art-service.mjs';
import { lookupNoteMapPlaces, lookupNoteMapDirections } from './note-map-directions.mjs';
import { macMapKeyAccess } from './mac-map-key.mjs';
import { createGoogleMapsPilot } from './google-maps-pilot.mjs';
import { createPlaceGuide } from './note-place-guide.mjs';
import { createNotePlaceSearch } from './note-place-search.mjs';
import {createMerchantReader} from './trip-map-merchant.mjs';
import {createMapImporter,googleDetails,openMapLink} from './trip-map-import.mjs';

/** Register via the main process's trusted-sender dispatcher. Passive map reads never request Mac authorization. */
export function registerMapService(handle, {
  profileDir, safeStorage, nativeKeyPath, openExternal, fetchGuide, findBrowser, compressMapPhoto, rememberVenue, catalog,
  macMaps = process.platform === 'darwin',
}) {
  registerRouteArtService(handle,{profileDir,safeStorage});
  const keyFile = path.join(profileDir, 'google-maps-browser.key');
  const automaticAccess = nativeKeyPath ? macMapKeyAccess(nativeKeyPath, keyFile) : undefined;
  const mapsKey = createMapKeyFile(keyFile, safeStorage, { automaticAccess });
  const notePlaces = createNotePlaceSearch(profileDir, safeStorage, fetch, mapsKey);
  const configured = () => mapsKey.exists() || notePlaces.configured().google;
  const readNoteMapKey = async () => {
    const passive = { allowUnlock: !macMaps };
    return await mapsKey.read(passive) || notePlaces.googleLegacyKey(passive);
  };
  // Serialize user-initiated changes so a late authorization cannot restore a cleared key.
  let mapChange = Promise.resolve();
  const changeMapSettings = edit => {
    const result = mapChange.then(edit);
    mapChange = result.catch(()=>{});
    return result;
  };
  async function mapStatus() {
    const hasKey = configured();
    let automatic = !macMaps;
    if (hasKey && macMaps) automatic = await mapsKey.hasAutomaticAccess();
    return {configured:hasKey, automatic};
  }
  const googleMapsPilot = createGoogleMapsPilot({ openExternal });
  handle('google-maps-status', mapStatus);
  const saveGoogleKey = key => changeMapSettings(async () => {
    await mapsKey.save(key);
    await googleMapsPilot.close();
    // Saving the encrypted key and granting automatic access are separate operations.
    // If macOS denies the second one, report the saved key and let Settings offer retry.
    try { await mapsKey.authorizeAutomatic(); }
    catch { return {configured:configured(), automatic:false}; }
    return mapStatus();
  });
  handle('google-maps-save', saveGoogleKey);
  handle('google-maps-authorize', () => changeMapSettings(async () => {
    if (!mapsKey.exists()) {
      const legacy = await notePlaces.googleLegacyKey({retry:true});
      if (!legacy) throw Error('请先保存 Google 地图密钥。');
      await mapsKey.save(legacy);
    }
    await mapsKey.authorizeAutomatic();
    if (!automaticAccess) await mapsKey.read({retry:true});
    return mapStatus();
  }));
  const clearGoogleKey = () => changeMapSettings(async () => {
    await mapsKey.clearAutomatic();
    await notePlaces.configure('google', '');
    await googleMapsPilot.close();
    return { configured:false, automatic:false };
  });
  handle('google-maps-clear', clearGoogleKey);
  handle('google-maps-pilot', async legs => {
    const key = await readNoteMapKey();
    if (!key) throw Error('请先在地图服务设置中保存 Google Maps API Key。');
    return googleMapsPilot.open(key, legs);
  });
  handle('google-note-map-frame', async input => googleMapsPilot.frame(await readNoteMapKey(), input));
  handle('note-place-status', () => ({...notePlaces.configured(), google: configured()}));
  handle('note-place-configure', async (provider, key) => {
    // Older settings clients write through the same serialized Google credential owner.
    if (provider === 'google') {
      if (typeof key === 'string' && key.length <= 256 && !/[\r\n\x00]/.test(key) && !key.trim()) await clearGoogleKey();
      else await saveGoogleKey(key);
    } else await notePlaces.configure(provider, key);
  });
  const placeGuide=createPlaceGuide(fetchGuide, readNoteMapKey);
  handle('note-place-guide',placeGuide);
  handle('note-place-search', (provider,query) => notePlaces.search(provider,query,{allowUnlock:!macMaps}));
  handle('note-atlas-web-directions', async input => {
    if(!input || !['driving','walking','transit','bicycling'].includes(input.mode) ||
      [input.origin,input.destination].some(value=>typeof value!=='string' || !value.trim() || value.length>240))
      throw Error('路线地点或交通方式无效。');
    const result=await lookupNoteMapDirections({...input,structured:true},{findBrowser});
    return result.summary;
  });
  handle('note-place-ego-search', query => lookupNoteMapPlaces(query, {findBrowser}));
  const importer=createMapImporter({
    browse:input=>openMapLink(input,findBrowser),
    google:place=>googleDetails(place,readNoteMapKey,fetchGuide),
    amap:input=>notePlaces.readAmapLink(input,fetchGuide),
    fetcher:fetchGuide,compress:compressMapPhoto,profileDir,merchant:createMerchantReader(),rememberVenue,catalog,
  });
  handle('trip-map-link',importer.read);
  handle('trip-map-photos',importer.gallery);
  // Passive public suggestions use the same Google place service as the
  // picker. Never ask the user to unlock anything for a background lookup.
  async function publicPlaces(query,signal){
    if(configured()){
      const rows=await notePlaces.search('google',query,{allowUnlock:false}).catch(()=>[]);
      if(rows.length)return rows;
    }
    signal.throwIfAborted();
    return lookupNoteMapPlaces(query,{findBrowser});
  }
  return { publicPlaces,close: () => googleMapsPilot.close() };
}
