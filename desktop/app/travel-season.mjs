// Snow is a property of the requested view, never inferred from a month.
// Only use an exact Commons category for the matched Wikimedia subject.
export const snowPattern=/下雪|拍雪|看雪|雪地|雪景|雪国|雪國|冬景|冬季|雪中|積雪|雪山|winter|snow/i;
const candidates=/橋|桥|山景|雪|铁路摄影|拍车|観景|观景|展望|风景|瀑布|公园|温泉街|湖泊|雪山|viewpoint|landscape|scenery/i;
const fileIsWinter=title=>/^(File:).+\.(?:jpe?g|png|webp)$/i.test(title)&&/(?:\b(?:winte?r|snow(?:y|ing|fall)?)\b|雪景|雪化粧|雪中|吹雪|冬景|積雪|降雪|冬の)/i.test(title.replace(/_/g,' '))&&!/diagram|map[\s_.-]|図|地図|地圖|卫星图|(?:summer|autumn|spring|fall)\b|夏季|紅葉/i.test(title);
export function chooseSeasonFile(members){
 const options=(members||[]).filter(v=>v.ns===6&&fileIsWinter(v.title));
 options.sort((a,b)=>Number(/train|鉄道|列車/i.test(b.title))-Number(/train|鉄道|列車/i.test(a.title)));
 return options[0]?.title?.slice(5)||''
}
export async function seasonFiles(output,places,get,signal){
 const work=output.filter(v=>/^Q\d{1,11}$/.test(v.entity)&&candidates.test(v.matched+' '+places[v.index]?.[3])).slice(0,3);
 if(!work.length||signal?.aborted)return;
 const wikidata=await get('https://www.wikidata.org/w/api.php?'+new URLSearchParams({action:'wbgetentities',format:'json',ids:work.map(x=>x.entity).join('|'),props:'sitelinks',sitefilter:'commonswiki'}),signal);
 const members=async name=>{
  if(!/^Category:[^|{}\[\]<>#]{2,95}$/.test(name)||signal?.aborted)return [];
  const u='https://commons.wikimedia.org/w/api.php?'+new URLSearchParams({format:'json',formatversion:'2',action:'query',list:'categorymembers',cmtitle:name,cmlimit:'90'});
  return (await get(u,signal)).query?.categorymembers||[]
 };
 for(const place of work){
  const name=wikidata.entities?.[place.entity]?.sitelinks?.commonswiki?.title;
  if(!name)continue;
  const files=await members(name);
  let file=chooseSeasonFile(files);
  if(!file){
   // Only follow one exact object subcategory. Skip related neighbourhoods or lists.
   const sub=files.find(x=>x.ns===14&&/^(?:Category:)(Trains on |Snow at |Winter at |Steam trains on |Winter in |Snow in )/i.test(x.title)&&x.title.endsWith(name.slice(9)));
   if(sub)file=chooseSeasonFile(await members(sub.title))
  }
  if(file&&file.length<230)place.seasonFile=file
 }
}
