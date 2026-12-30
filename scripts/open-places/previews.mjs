// Optional local, licensed previews only. No remote request by the installed MCP.
// Run from the repository with its isolated browser launcher on macOS.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {withIsolatedPage} from '../../tests/fixtures/isolated-chromium.mjs';
import covers from './covers.json' with {type:'json'};

if(process.platform!=='darwin'||!process.argv[2])throw Error('Usage on macOS: node previews.mjs output/directory');
const dir=resolve(process.argv[2]);
await mkdir(dir,{recursive:true,mode:0o700});
function reviewedLicence({lic,license}){
  const terms={'CC0':'publicdomain/zero/1.0','Public domain':'publicdomain/mark/1.0'};
  const match=/^CC (BY(?:-SA)?) (2\.[05]|3\.0|4\.0)$/.exec(lic);
  const path=match?'licenses/'+match[1].toLowerCase()+'/'+match[2]:Object.hasOwn(terms,lic)&&terms[lic];
  return path&&license?.replace(/\/$/,'')==='https://creativecommons.org/'+path;
}
const reviewed=Object.values(covers).filter(({photo:p})=>p.credit&&reviewedLicence(p)&&
  /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(p.page)&&
  /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/[^?#]+\.jpe?g$/i.test(p.url));
const files=[];
for(const row of Object.values(covers)){
  if(!row.preview)continue;
  assert(reviewed.includes(row),'Reviewed preview is missing its origin or licence');
  const same=files.find(f=>f.photo.url===row.photo.url);
  if(!same)files.push(row);
  else assert.deepEqual([row.photo,row.preview],[same.photo,same.preview],'Conflicting preview bindings');
}
assert(files.length>0);
const allow=new Set(files.map(r=>r.photo.url));
await withIsolatedPage({serviceWorkers:'block'},async page=>{
  await page.route('**/*',r=>allow.has(r.request().url())?r.continue({headers:{...r.request().headers(),accept:'image/jpeg'}}):r.abort());
  await page.setContent('<meta charset="utf-8">');
  let failures=0;
  for(const {photo:{url,credit,lic},preview} of files)try{
    const response=page.waitForResponse(r=>r.url()===url&&r.status()===200,{timeout:23000});
    const [r,dimensions]=await Promise.all([response,page.evaluate(async src=>{
      const img=new Image();
      img.crossOrigin='anonymous';
      img.referrerPolicy='no-referrer';
      img.src=src;
      await img.decode();
      return [img.naturalWidth,img.naturalHeight];
    },url)]);
    const type=r.headers()['content-type']?.split(';')[0];
    assert(['image/jpeg','image/webp'].includes(type));
    assert(dimensions[0]>=200&&dimensions[1]>=120&&dimensions[0]*dimensions[1]<=48000000);
    const bytes=await r.body();
    assert(bytes.length>=4000&&bytes.length<=7*1024*1024);
    assert(type==='image/jpeg'?bytes.subarray(0,3).toString('hex')==='ffd8ff':
      bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP');
    const hash=createHash('sha256').update(bytes).digest('hex');
    if(preview)assert.equal(hash,preview,'The reviewed file has changed. Review its content and licence again.');
    await writeFile(join(dir,hash+'.preview'),bytes,{flag:'wx',mode:0o600});
    console.log(JSON.stringify({url,hash,type,dimensions,credit,lic,size:bytes.length}));
  }catch(e){failures++;console.error('Unverified preview',url,e.message)}
  assert.equal(failures,0);
});
