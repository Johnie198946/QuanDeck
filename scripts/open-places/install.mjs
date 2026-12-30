// Run with the same standalone Node 24 binary the service should use.
// Installs a private versioned directory. No daemon, global MCP config or port.
import {cpSync,copyFileSync,readFileSync,writeFileSync,mkdirSync,lstatSync,renameSync,existsSync,chmodSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {verify} from './verify.mjs';
import covers from './covers.json' with {type:'json'};

if(Number(process.versions.node.split('.')[0])!==24||!process.argv[2]||!process.argv[3]||!process.argv[4])
  throw Error('Usage: node install.mjs path/to/places.sqlite path/to/npm-ci-dir path/to/node-LICENSE');
const db=resolve(process.argv[2]),deps=resolve(process.argv[3]);
const base=join(homedir(),'.local','share','quandeck','open-places-v1');
const files=['package.json','package-lock.json','server.mjs','overpass.mjs','covers.json'];
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const sqlite=new DatabaseSync(db,{readOnly:true,allowExtension:false});
sqlite.exec('PRAGMA trusted_schema=OFF');
if(sqlite.prepare('PRAGMA user_version').get().user_version!==4||
  sqlite.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Invalid places index');
const sources=sqlite.prepare('SELECT * FROM extracts ORDER BY filename').all();
const {count}=sqlite.prepare('SELECT count(*) AS count FROM features').get();
sqlite.close();
if(!sources.length||!count)throw Error('Empty index');
const lock=join(import.meta.dirname,'package-lock.json');
if(hash(lock)!==hash(join(deps,'package-lock.json')))throw Error('Use npm ci with the reviewed lockfile');
const entries=Object.entries(JSON.parse(readFileSync(lock)).packages).filter(([k])=>k);
for(const [dir,{version}] of entries){
  const info=JSON.parse(readFileSync(join(deps,dir,'package.json')));
  if(info.version!==version)throw Error('Dependency version mismatch');
}
const binary=process.platform==='win32'?'node.exe':'node';
const previews=new Map();
if(process.argv[5])for(const {preview,photo} of Object.values(covers)){
  if(!preview)continue;
  if(!/^[0-9a-f]{64}$/.test(preview)||!photo.credit||!photo.license?.startsWith('https://creativecommons.org/'))
    throw Error('Invalid preview or missing licence');
  const file=preview+'.preview',src=join(resolve(process.argv[5]),file);
  const stat=lstatSync(src);
  if(!stat.isFile()||stat.size>7*1024*1024||hash(src)!==preview)throw Error('Unverified preview');
  previews.set(file,preview);
}
const digest=Object.fromEntries([...files.map(file=>[file,hash(join(import.meta.dirname,file))]),...previews,
  [binary,hash(process.execPath)],['places.sqlite',hash(db)]]);
const revision=createHash('sha256').update(JSON.stringify(digest)).digest('hex');
const dest=join(base,revision);
const ensure=dir=>{
  mkdirSync(dir,{mode:0o700,recursive:true});
  const s=lstatSync(dir);
  if(!s.isDirectory()||process.getuid&&(s.uid!==process.getuid()||(s.mode&0o022)))throw Error('Unsafe destination');
};
ensure(base);
if(!existsSync(dest)){
  const stage=join(base,'.prepare-'+randomUUID());
  ensure(stage);
  for(const file of files)copyFileSync(join(import.meta.dirname,file),join(stage,file));
  for(const [file] of previews)copyFileSync(join(resolve(process.argv[5]),file),join(stage,file));
  copyFileSync(process.execPath,join(stage,binary));
  chmodSync(join(stage,binary),0o700);
  copyFileSync(resolve(process.argv[4]),join(stage,'NODE-LICENSE.txt'));
  copyFileSync(db,join(stage,'places.sqlite'));
  chmodSync(join(stage,'places.sqlite'),0o400);
  cpSync(join(deps,'node_modules'),join(stage,'node_modules'),{recursive:true,verbatimSymlinks:true});
  writeFileSync(join(stage,'DATA.json'),JSON.stringify({sources,count,digest,
    attribution:'© OpenStreetMap contributors · ODbL 1.0',license:'https://www.openstreetmap.org/copyright',
    source:'https://download.geofabrik.de/asia/japan.html'},null,2));
  renameSync(stage,dest);
}
ensure(dest);
for(const [file,sha] of Object.entries(digest))if(hash(join(dest,file))!==sha)throw Error('Install verification failed');
// Exercise the signed runtime and capability negotiation before selecting
// the new revision. An old working pointer survives failures unmodified.
const {readyMs}=await verify({command:join(dest,binary),args:['--no-warnings',join(dest,'server.mjs')]});
const next=join(base,'.selected-'+randomUUID());
writeFileSync(next,revision+'\n',{mode:0o600});
renameSync(next,join(base,'current'));
console.log(JSON.stringify({revision,regions:sources.length,count,previews:previews.size,node:process.versions.node,readyMs,dest}));
