import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {checkSubjectIndex} from './build-atlas-subjects.mjs';
import {checkAtlasEditions,checkGuidePhotos} from './reviewed-card-photos.mjs';
import {openPlacePreview} from '../desktop/app/travel-open-config.mjs';

const root=new URL('../',import.meta.url);
const read=file=>readFileSync(new URL(file,root));
const json=file=>JSON.parse(read(file));

test('reviewed cloud editions have an exact local file, author, source, version and matching terms',async()=>{
  const rows=json('public/travel/atlas-credits.json'),{assets}=json('scripts/release-assets.json');
  assert(rows.length&&rows.some(r=>r.name==='贵船神社')&&rows.some(r=>r.name==='修学院离宫'));
  checkAtlasEditions(rows,assets);
  for(const entry of rows){
    const data=await openPlacePreview(entry.photo.url);
    const id=entry.photo.url.split('/').at(-1).split('.')[0];
    assert.equal(data,'data:image/webp;base64,'+read('public/travel/'+id+'.webp').toString('base64'));
  }
  const [row]=rows;
  for(const bad of [{name:'同城其他景点'},{sha256:'0'.repeat(64)},{revision:0},{photo:{...row.photo,credit:''}},
    {photo:{...row.photo,license:'https://creativecommons.org/publicdomain/mark/0.0/'}}])
    assert.throws(()=>checkAtlasEditions([{...row,...bad}],assets),/Invalid Atlas/);
  assert.throws(()=>checkAtlasEditions([row,row],assets),/Invalid Atlas/);
  const old=rows.find(r=>r.name==='清西陵');
  assert.equal(old.photo.lic,'CC BY-SA 1.0');
  for(const patch of [{lic:'CC BY 1.0'},{license:'https://creativecommons.org/licenses/by-sa/2.0/'}]){
    assert.throws(()=>checkAtlasEditions([{...old,photo:{...old.photo,...patch}}],assets),/Invalid Atlas/);
  }
});

test('saved Atlas photos reuse the exact packaged edition offline and reject lookalikes',async()=>{
  const id='4a73124be726680baa1cff713c4252ac6a18eab60bf70e8ab12dd83ec12dbec0';
  const url='https://www.t-react.com/quandeck/v1/travel/media/'+id+'.jpg';
  const preview='data:image/webp;base64,'+read('public/travel/'+id+'.webp').toString('base64');
  assert.equal(await openPlacePreview(url),preview);
  for(const wrong of [url+'?source=ref',url+'#photo',url.replace('www.',''),url.replace(id,'0'.repeat(64)),
      url.replace(id,'../'+id),url.replace('.jpg','.svg'),url.replace('https','http')])
    assert.equal(await openPlacePreview(wrong),undefined);
  await assert.rejects(openPlacePreview(url,AbortSignal.abort()),{name:'AbortError'});
});

test('one reviewed guide, public license, release digest and native offline preview per image',async()=>{
  const rows=json('desktop/app/travel-guide-photos.json');
  const {assets}=json('scripts/release-assets.json');
  checkGuidePhotos(rows,assets);
  for(const {photo,preview} of rows){
    const data=await openPlacePreview(photo.url);
    assert.equal(data,'data:image/jpeg;base64,'+read('public/travel/open-images/'+preview+'.jpg').toString('base64'));
  }
  const row=rows.find(r=>r.region.startsWith('日本·'));
  for(const extra of [{kind:'同名分店'},{source:'https://example.org/'},{preview:'0'.repeat(64)},
    {photo:{...row.photo,credit:''}},{photo:{...row.photo,license:'https://creativecommons.org/'}}])
    assert.throws(()=>checkGuidePhotos([{...row,...extra}],assets),/Unverified guide photo/);
  assert.throws(()=>checkGuidePhotos([row,row],assets),/Unverified guide photo/);
  const mall=rows.find(r=>r.map);
  for(const extra of [{point:[]},{point:[135,35]},{authority:''},{municipality:''},{checked:''}])
    assert.throws(()=>checkGuidePhotos([{...mall,map:{...mall.map,...extra}}],assets),/Unverified guide photo/);
  assert.throws(()=>checkGuidePhotos([{...mall,map:undefined}],assets),/Unverified guide photo/);
  const gifts=rows.filter(r=>r.kind==='礼品店');
  assert.deepEqual(gifts.map(r=>r.local).sort(),['亀戸梅屋敷','堀商店']);
  for(const gift of gifts){
    const other=gifts.find(r=>r!==gift);
    for(const patch of [{source:other.source},{local:other.local},{map:{...gift.map,point:other.map.point}},
      {map:{...gift.map,authority:other.map.authority}},{map:{...gift.map,municipality:other.map.municipality}}])
      assert.throws(()=>checkGuidePhotos([{...gift,...patch}],assets),/Unverified guide photo/);
  }
  const edition=rows.find(q=>q.replaces);
  for(const patch of [{name:'另一座博物馆'},{replaces:undefined},{replaces:{...edition.replaces,point:[139,35]}},
    {photo:{...edition.photo,credit:'另一位作者'}},{photo:{...edition.photo,caption:edition.name+' · 另一张照片'}}])
    assert.throws(()=>checkGuidePhotos([{...edition,...patch}],assets),/Unverified guide photo/);
});

test('a newly packaged restaurant image cannot switch branches or directory publications',()=>{
  const dining=json('desktop/app/travel-guide-photos.json').filter(row=>row.publication);
  const a=dining.find(row=>row.name==='六厘舍 东京站店');
  const b=dining.find(row=>row.name==='金子半之助 日本桥总本店');
  assert.ok(a&&b&&a.publication!==b.publication);
  function verify(row){
    const recordSha256=createHash('sha256').update(JSON.stringify(row)).digest('hex');
    checkGuidePhotos([row],[{category:'travel-photograph',path:'public/travel/open-images/'+row.preview+'.jpg',
      sha256:row.preview,recordSha256}]);
  }
  verify(a);
  verify(b);
  for(const patch of [{publication:a.publication},{publication:undefined},{source:b.source.replace('1','2')},
      {name:a.name},{kind:'商店'},{local:a.local},{region:a.region},{map:{}}])
    assert.throws(()=>verify({...b,...patch}),/Unverified guide photo/);
});

test('Windows checkouts may change newlines but cannot change or drop a photo subject',()=>{
  const lf=read('src/data/atlasSubjects.json').toString('utf8').replaceAll('\r\n','\n');
  const crlf=lf.replaceAll('\n','\r\n');
  checkSubjectIndex(lf);
  checkSubjectIndex(crlf);
  const rows=crlf.split('\r\n');
  assert.throws(()=>checkSubjectIndex(crlf.replace('["','["changed-')),/Refresh subject index/);
  assert.throws(()=>checkSubjectIndex(rows.toSpliced(1,1).join('\r\n')),/Refresh subject index/);
  assert.throws(()=>checkSubjectIndex(crlf.trimEnd()),/Refresh subject index/);
});

test('the offline subject index follows the shipped guides and credited landmark gallery',()=>{
  const stdout=execFileSync(process.execPath,['scripts/build-atlas-subjects.mjs','--check'],{cwd:fileURLToPath(root),encoding:'utf8'});
  const subjects=json('src/data/atlasSubjects.json');
  assert.equal(stdout.trim(),'Packaged photo subjects: '+subjects.length);
  const keys=new Set(subjects.map(([name,region])=>name+'|'+region));
  assert.equal(keys.size,subjects.length);
  const folder='ui/workbench/map/landmarks/';
  const catalog=json(folder+'catalog.json');
  assert.equal(subjects.filter(row=>!row[2]).length,catalog.length);
  for(const photo of catalog){
    assert.ok(photo.credit&&photo.license&&photo.licenseUrl&&photo.source,photo.label);
    assert.match(photo.source,/^https:\/\//u);
    assert.match(photo.licenseUrl,/^https:\/\//u);
    assert.match(photo.image,/^[a-z0-9-]+\.jpg$/u);
    assert.equal(read(folder+photo.image).readUInt16BE(),0xffd8,photo.label);
  }
});
