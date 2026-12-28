import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {atlasGuideKey,atlasPreview,guideAlbum,guideForPlace,type AtlasGuide,type GuidePage} from '../src/data/atlasGuide';
import type {StudioPlace} from '../src/data/travelStudio';

const folder='src/data/atlasGuides';
const pages=readdirSync(folder).filter(f=>/^[a-f0-9]\.json$/.test(f));
assert.equal(pages.length,16);
const previews=new Set<string>();
let guideCount=0,withGallery=0;
for(const file of pages){
  const page:GuidePage=JSON.parse(readFileSync(folder+'/'+file,'utf8'));
  for(const [id,guide] of Object.entries(page)){
    assert.equal(file[0],id[0]);
    assert.ok(guide.name&&guide.reason&&guide.choice&&guide.stops&&guide.stops.length>=2);
    assert.ok(guide.references.length&&guide.references.every(([label,url])=>label&&new URL(url).protocol==='https:'));
    assert.match(guide.checked,/^\d{4}-\d\d-\d\d$/);
    for(const photo of guide.photos){
      assert.ok(photo.credit&&photo.license&&photo.lic&&photo.caption);
      assert.match(photo.page,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      assert.match(photo.license,/^https:\/\/creativecommons\.org\//);
      const preview=atlasPreview(photo);
      assert.ok(preview&&existsSync('public/travel/'+preview+'.webp'),guide.name);
      previews.add(preview);
    }
    const album=guideAlbum([],guide.photos);
    assert.equal(album.length,guide.photos.length);
    assert.ok(album.length<=7);
    if(album.length)withGallery++;
    guideCount++;
  }
}
assert.ok(guideCount>=1400&&withGallery>1380&&previews.size>5000);

const id='a'.repeat(64);
const photo={url:'https://www.t-react.com/quandeck/v1/travel/media/'+id+'.webp',credit:'credit',page:'https://example.org/one',caption:'one'};
const source='https://example.org/source';
const guide:AtlasGuide={name:'示例',region:'示例地区',source,checked:'2026-12-28',photos:[],references:[]};
const place={name:guide.name,region:guide.region,point:{},profile:{catalogAt:123,photos:[photo]},sources:[['id','label',source]]} as unknown as StudioPlace;
const page={[id]:guide};
assert.equal(guideForPlace(place,page),guide);
for(const partial of [{name:'同名街区'},{region:'另一个地区'},{sources:[]},{point:{personalPin:true}},{profile:{photos:[photo]}}])
  assert.equal(guideForPlace({...place,...partial} as StudioPlace,page),undefined);
assert.equal(atlasGuideKey({...place,profile:{...place.profile,photos:[]}}),undefined);
const original=[photo];
assert.equal(guideAlbum(original,[photo,{...photo,url:'file:///local.jpg'}]).length,1);
const extra=Array.from({length:9},(_,i)=>({...photo,page:'https://example.org/p'+i,url:'https://example.org/z'+i+'.jpg'}));
assert.equal(guideAlbum(original,extra).length,8);
assert.equal(original.length,1);
assert.equal(atlasPreview({...photo,url:'https://example.org/no.jpg',preview:'../private'}),undefined);
