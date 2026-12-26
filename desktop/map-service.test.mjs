import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {registerMapService} from './app/map-service.mjs';
import {noteMapRequest} from './app/note-google-map.mjs';
import {lookupNoteMapDirections} from './app/note-map-directions.mjs';

test('directions retain a ferry advisory and reject cards without identified endpoints',async()=>{
  const card='  main "路线"\n    link [ref=10]\n      image "步行"\n      container\n        text "15 分钟"\n        text "900 米"\n        text "此路线含有轮渡。"';
  const endpoints='  textbox "出发地 西门" [ref=2]\n  textbox "目的地 东岸" [ref=3]\n';
  const input={origin:'10.2,11.4',destination:'东岸',mode:'walking',structured:true};
  const lookup=snapshot=>lookupNoteMapDirections(input,{findBrowser:()=>'/browser',run:async()=>({
    stdout:'QUANDECK_MAP_RESULT '+JSON.stringify({snapshot})
  })});
  const {summary,answer}=await lookup(endpoints+card);
  assert.equal(summary.options[0].notice,'此路线含有轮渡。');
  assert.equal(new URL(summary.sourceUrl).searchParams.get('origin'),input.origin);
  assert.match(answer,/轮渡/);
  await assert.rejects(lookup(card),/没有返回可用/);
});

test('both settings contracts rotate and clear the same key, passive Mac reads cannot unlock it', async t => {
  const profileDir = await mkdtemp(path.join(tmpdir(), 'quandeck-map-registry-'));
  t.after(() => rm(profileDir, {recursive:true, force:true}));
  let decryptions = 0;
  const safeStorage = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async value => Buffer.from(value).reverse(),
    decryptStringAsync: async bytes => {
      decryptions++;
      return {result:Buffer.from(bytes).reverse().toString()};
    },
  };
  function start() {
    const handlers = new Map();
    const service = registerMapService((name, handler) => handlers.set(name, handler), {
      profileDir, safeStorage, macMaps:true, fetchGuide:async () => { throw Error('Unexpected lookup'); },
    });
    t.after(service.close);
    return (name, ...args) => handlers.get(name)(...args);
  }
  const save = start();
  await save('note-place-configure', 'google', 'synthetic-original');
  assert.deepEqual(await readdir(profileDir), ['google-maps-browser.key']);
  assert.equal((await save('google-maps-status')).configured, true);
  const cold = start();
  await assert.rejects(cold('google-note-map-frame', {from:{label:'样例'},mode:'walking'}));
  assert.equal(decryptions, 0);
  await cold('google-maps-authorize');
  assert.equal(decryptions, 1);
  await Promise.all([cold('google-maps-save', 'synthetic-rotation'), cold('note-place-configure', 'google', '')]);
  assert.deepEqual(await cold('note-place-status'), {google:false, amap:false});
  assert.equal((await cold('google-maps-status')).configured, false);
  assert.deepEqual(await readdir(profileDir), []);
});

test('map operations normalize once and preserve historical single-purpose frames and waypoint order', () => {
  const points = ['西站','公园','东站'].map(label => ({label}));
  const request = {from:points[0], to:points[2], stops:points, mode:'walking'};
  assert.deepEqual(noteMapRequest(request).legs, [
    {from:0,to:1,mode:'walking'}, {from:1,to:2,mode:'walking'},
  ]);
  assert.deepEqual(noteMapRequest({...request, legs:[]}).legs, []);
  for (const [purpose, flag] of Object.entries({guide:'guide',preview:'visual',locate:'matchLocation',search:'lookup',directions:'routeOnly'})) {
    assert.deepEqual(noteMapRequest({...request, purpose}), noteMapRequest({...request,[flag]:true}));
  }
  assert.throws(() => noteMapRequest({...request,purpose:'unknown'}));
  assert.throws(() => noteMapRequest({...request,purpose:'search',guide:true}));
});

test('Settings distinguish a saved map key from denied automatic access',async t=>{
  const profileDir=await mkdtemp(path.join(tmpdir(),'quandeck-map-automatic-'));
  t.after(()=>rm(profileDir,{recursive:true,force:true}));
  const handlers=new Map();
  const service=registerMapService((name,fn)=>handlers.set(name,fn),{
    profileDir,macMaps:true,nativeKeyPath:path.join(profileDir,'unavailable.node'),
    safeStorage:{isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async value=>Buffer.from(value).reverse()},
  });
  t.after(service.close);
  const status={configured:true,automatic:false};
  assert.deepEqual(await handlers.get('google-maps-save')('synthetic-only'),status);
  assert.deepEqual(await handlers.get('google-maps-status')(),status);
  assert.deepEqual(await readdir(profileDir),['google-maps-browser.key']);
  await assert.rejects(handlers.get('google-maps-authorize')());
  assert.deepEqual(await handlers.get('google-maps-status')(),status);
});
