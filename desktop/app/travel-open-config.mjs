// The installed revision is a digest, never a shell argument, URL or path
// chosen by a renderer, model, note or downloaded MCP tool description.
import {homedir} from 'node:os';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {lstatSync,readFileSync} from 'node:fs';

function owned(path,directory=false){
  const s=lstatSync(path);
  return (directory?s.isDirectory():s.isFile())&&
    (!process.getuid||s.uid===process.getuid()&&!(s.mode&0o022));
}
export function openPlaceCommand(){
  try{
    const base=join(homedir(),'.local','share','quandeck','open-places-v1');
    const pointer=join(base,'current');
    if(!owned(base,true)||!owned(pointer)||lstatSync(pointer).size>66)return;
    const version=readFileSync(pointer,'ascii').trim();
    if(!/^[0-9a-f]{64}$/.test(version))return;
    const dir=join(base,version);
    const binary=process.platform==='win32'?'node.exe':'node';
    if(!owned(dir,true)||!owned(join(dir,'node_modules'),true)||
      ![binary,'server.mjs','overpass.mjs','covers.json','package-lock.json','places.sqlite','DATA.json'].every(n=>owned(join(dir,n))))return;
    return {command:join(dir,binary),args:['--no-warnings',join(dir,'server.mjs')]};
  }catch{return undefined}
}

// Reviewed public previews ship with the client, independently of
// the selected immutable snapshot. Require the original ID, local spelling,
// compatible Wikidata identity and the reviewed location before binding.
let localCovers;
function bundled(){
  if(localCovers)return localCovers;
  for(const location of ['./dist/travel/open-images/','../../public/travel/open-images/']){
    const root=new URL(location,import.meta.url);
    try{
      const json=new URL('manifest.json',root);
      if(lstatSync(json).size>64*1024)continue;
      const covers=JSON.parse(readFileSync(json,'utf8'));
      return localCovers={root,covers};
    }catch{/* Some distributions omit the optional previews. */}
  }
  return localCovers={covers:{}};
}

export function reviewedPreview(source,name,xy,entity){
  const entry=bundled().covers[source];
  if(!entry?.photo||entry.name!==name||entity&&entry.entity!==entity||
    Math.hypot(xy[0]-entry.point[0],xy[1]-entry.point[1])>.0004)return;
  return entry.photo;
}

// Only the licensed, reviewed version of the exact Commons URL may satisfy
// a preview. No renderer-supplied filenames, paths, MIME types or bytes.
export async function openPlacePreview(url,signal){
  if(typeof url!=='string'||!/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(url))return;
  const local=bundled();
  const cover=Object.values(local.covers).find(row=>row.photo?.url===url);
  if(cover?.photo.credit&&cover.photo.license?.startsWith('https://creativecommons.org/')&&/^[a-f0-9]{64}$/.test(cover.preview)){
    try{
      const file=new URL(cover.preview+'.jpg',local.root);
      if(!lstatSync(file).isFile()||lstatSync(file).size>1024*1024)return;
      const bytes=await readFile(file,{signal});
      if(bytes.subarray(0,3).toString('hex')==='ffd8ff'&&createHash('sha256').update(bytes).digest('hex')===cover.preview)
        return 'data:image/jpeg;base64,'+bytes.toString('base64');
    }catch{signal?.throwIfAborted()}
  }
  const config=openPlaceCommand();
  if(!config)return;
  const root=dirname(config.command),manifest=join(root,'covers.json');
  try{
    if(lstatSync(manifest).size>256*1024)return;
    const covers=JSON.parse(await readFile(manifest,{encoding:'utf8',signal}));
    const item=Object.values(covers).find(row=>row.photo?.url===url);
    if(!item?.photo.credit||!item.photo.license?.startsWith('https://creativecommons.org/')||
       !/^[0-9a-f]{64}$/.test(item.preview))return;
    const file=join(root,item.preview+'.preview');
    if(!owned(file)||lstatSync(file).size>7*1024*1024)return;
    const bytes=await readFile(file,{signal});
    if(createHash('sha256').update(bytes).digest('hex')!==item.preview)return;
    const type=bytes.subarray(0,3).toString('hex')==='ffd8ff'?'image/jpeg':
      bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP'?'image/webp':'';
    if(type)return 'data:'+type+';base64,'+bytes.toString('base64');
  }catch{signal?.throwIfAborted()}
}
