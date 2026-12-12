import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {importTravelScenes,importTravelLandmarks,travelLandmarkImage,travelLandmarksForStops} from './app/travel-landmark-library.mjs';
test('local travel guides match their own location, retain artwork across imports and seasons, and roll back a failed batch',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE images (key TEXT PRIMARY KEY,kind TEXT,origin TEXT,created INTEGER,bytes BLOB)');
  const original={id:'synthetic-park',label:'北园',region:'本地',aliases:['North Park'],lat:12,lon:30,
    feature:'池塘与石桥',activity:'沿岸步行。',artSeason:'autumn',bytes:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=','base64')};
  try {
    importTravelLandmarks(db,[original]);importTravelLandmarks(db,[original]);
    const find=(label,lat,lon,season)=>travelLandmarksForStops(db,[{label,lat,lon}],season)[0];
    const guide=find('North Park',12,30,'秋季');
    assert.equal(guide.activity,original.activity);
    assert.equal(travelLandmarkImage(db,guide,'秋季').image,original.bytes.toString('base64'));
    assert.equal(find('North Park',0,0),null);
    assert.equal(find('North Park'),null);
    assert.equal(find('北园',12,30,'冬季').hasImage,false);
    assert.equal(travelLandmarkImage(db,guide,'冬季'),undefined);
    assert.throws(()=>importTravelLandmarks(db,[{...original,feature:'修改'},{...original,activity:''}]));
    assert.equal(find('北园').feature,original.feature);
    const other={...original,id:'other',lat:40,lon:50,label:'另一座北园'};
    importTravelLandmarks(db,[other]);assert.equal(find('North Park',40,50).id,other.id);
    importTravelLandmarks(db,[{...original,feature:'另一条步道',aliases:['North Garden']}]);
    assert.equal(find('North Park',12,30),null);
    assert.equal(travelLandmarkImage(db,guide,'秋季'),undefined);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM images').get().n,1);
  } finally {db.close();}
});

test('activity scenes are reusable across notes, season-specific and disambiguated before drawing',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE images (key TEXT PRIMARY KEY,kind TEXT,origin TEXT,created INTEGER,bytes BLOB)');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=','base64');
  const place={placeId:'kodai',label:'高台寺',region:'日本',lat:35,lon:135.8,aliases:['Kodai-ji'],
    anchor:'https://example.org/kodai',scenes:[
      {id:'temple',activity:'寺院',feature:'殿堂',isDefault:true,bytes:png},
      {id:'sakura',activity:'夜樱',feature:'方丈前的枝垂樱',keywords:['赏夜樱'],season:'spring',bytes:Buffer.concat([png,Buffer.from('spring')])},
      {id:'momiji',activity:'夜枫',feature:'卧龙池红枫倒影',keywords:['红叶','赏枫'],season:'autumn',bytes:Buffer.concat([png,Buffer.from('fall')])},
    ]};
  const guide=(stop,season)=>travelLandmarksForStops(db,[stop],season)[0];
  try {
    importTravelScenes(db,[place]);
    const spring=guide({label:'高台寺（夜樱）'},'春');
    const fall=guide({label:'Kodai-ji',lat:35,lon:135.8,activity:'赏枫'},'秋');
    assert.equal(spring.id,'scene:sakura');
    assert.equal(fall.id,'scene:momiji');
    assert.equal(spring.anchor.source,place.anchor);
    assert.notEqual(travelLandmarkImage(db,spring).key,travelLandmarkImage(db,fall).key);
    assert.equal(guide({label:'高台寺',landmark:'另一份笔记看夜樱'}).revision,spring.revision);
    assert.equal(guide({label:'高台寺',lat:100,lon:10}),null);
    const homonym={...place,placeId:'another',lat:null,lon:null,anchor:undefined,scenes:[{...place.scenes[0],id:'another-default'}]};
    importTravelScenes(db,[homonym]);
    assert.equal(guide({label:'高台寺'}),null);
    assert.equal(guide({label:'高台寺',lat:35,lon:135.8}).id,'scene:temple');
    assert.equal(guide({label:'高台寺',lat:10,lon:20}),null);
    const local={...homonym,placeId:'station',label:'河畔旅馆',aliases:['Riverside House'],localities:['飞驒市','Hida'],
      scenes:[{...place.scenes[0],id:'local'}]};
    importTravelScenes(db,[local]);
    const verifiedStop={label:'河畔旅馆',googleName:'Riverside House',lat:36.2,lon:137.2,placeId:'verified-test-place',address:'Hida City, Gifu, Japan'};
    assert.equal(guide(verifiedStop).id,'scene:local');
    assert.equal(guide({...verifiedStop,address:'Otsu, Japan'}),null);
    assert.equal(guide({...verifiedStop,placeId:undefined}),null);
    const dog={...local,placeId:'dog-park',label:'秋田犬之里',aliases:[],scenes:[
      {...place.scenes[0],id:'dog-default',activity:'秋田犬之里'},
      {...place.scenes[0],isDefault:false,id:'dog-visit',activity:'近观秋田犬',keywords:['秋田犬']},
    ]};
    importTravelScenes(db,[dog]);
    assert.equal(guide({label:'秋田犬之里'}).id,'scene:dog-default');
    assert.equal(guide({label:'秋田犬之里',activity:'看秋田犬'}).id,'scene:dog-visit');
    assert.equal(guide({label:'Riverside House',googleName:'Riverside House'}),null);
    importTravelScenes(db,[place]);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM images').get().n,3);
    assert.throws(()=>importTravelScenes(db,[{...place,scenes:[{...place.scenes[0],feature:'changed'},{...place.scenes[0],bytes:null}]}]));
    assert.equal(guide({label:'高台寺',lat:35,lon:135.8}).feature,'殿堂');
  } finally {db.close();}
});
