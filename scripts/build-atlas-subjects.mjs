// The renderer can find one packaged album without loading every guide.
// Only a subject and its bucket are indexed, never tickets, pins or photos.
import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {articleAlias,destinationArea} from '../desktop/app/travel-query.mjs';

const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const subjects=[];
for(const row of read('ui/workbench/map/landmarks/catalog.json')){
  const {label,region,aliases}=row;
  const country=destinationArea(region)?.country;
  if(!country)throw Error('Unknown landmark area: '+region);
  subjects.push([label,country+'·'+region,'',...aliases]);
}
const files=readdirSync(new URL('../src/data/atlasGuides/',import.meta.url)).sort();
for(const file of files){
  for(const guide of Object.values(read('src/data/atlasGuides/'+file))){
    if(!guide.photos.some(p=>p.preview&&p.credit&&p.license&&existsSync(new URL('../public/travel/'+p.preview+'.webp',import.meta.url))))continue;
    const {name,region}=guide;
    const alias=articleAlias(new URL(guide.source));
    // A reviewed local alias (e.g. 东京铁塔 / 东京塔) already identifies
    // this subject; a second index row would make both names ambiguous.
    if(subjects.some(row=>!row[2]&&row[1]===region&&(row[0]===name||row.slice(3).includes(name))))continue;
    subjects.push([name,region,file[0],...alias&&alias!==name?[alias]:[]]);
  }
}
const dest=new URL('../src/data/atlasSubjects.json',import.meta.url);
const data='[\n'+subjects.map(entry=>'  '+JSON.stringify(entry)).join(',\n')+'\n]\n';
// Git may check out a text file with CRLF on Windows. Preserve every
// other byte of the generated index, including row order and final newline.
export function checkSubjectIndex(text){
  if(text.replaceAll('\r\n','\n')!==data)throw Error('Refresh subject index with node scripts/build-atlas-subjects.mjs');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.includes('--check'))checkSubjectIndex(readFileSync(dest,'utf8'));
  else writeFileSync(dest,data);
  console.log('Packaged photo subjects:',subjects.length);
}
