// A return on demand is not a fixed departure the passenger can board unannounced.
// Only promote explicit paired times from a single operator paragraph.
const publicURL=value=>{
 try{
  const u=new URL(value);
  return u.protocol==='https:'&&u.hostname.endsWith('.jp')&&!u.search&&!u.username&&!u.password&&!u.port?u.href:''
 }catch{return ''}
};
function stamp(h,m){
 if(Number(h)>=24||Number(m)>=60)return '';
 return h.padStart(2,'0')+':'+m.padStart(2,'0')
}
export function shuttleNotice(raw,url){
 const source=publicURL(url);
 if(!source)return;
 const text=String(raw).replace(/<[^>]*>/g,' ').replace(/&rarr;|&#8594;/g,'→').normalize('NFKC').replace(/\s+/g,'');
 const line=text.match(/[「『]行き[」』](?:JR)?([^「『（(]{2,45}?駅)(\d{1,2})時(\d{1,2})分発[→➡]+[「『]([^「『」』]{2,60})[」』]下車所要時間約(\d{1,3})分/);
 if(!line)return;
 const pos=line.index+line[0].length,back=text.slice(pos,pos+280);
 if(!back.includes(line[1])||!/^「帰り」/.test(back)||!/予約が必要|要予約/.test(back))return;
 const outbound=stamp(line[2],line[3]);
 const slots=[];
 for(const [,dh,dm,bh,bm] of back.matchAll(/(\d{1,2})時(\d{1,2})分(?:発)?\(予約締切(?:は)?(\d{1,2})時(\d{1,2})分(?:まで)?\)/g)){
  const dep=stamp(dh,dm),book=stamp(bh,bm);
  if(!dep||!book||dep<=book||slots.some(v=>v.dep===dep))return;
  slots.push({dep,book});
 }
 const rules=text.slice(Math.max(0,line.index-85),line.index);
 const closed=rules.match(/(?:ため、|※|注[:：])([^。]{2,45})は運休/)?.[1]||'';
 if(!slots.length||!outbound||!+line[5]||line[5]>180)return;
 return {source,station:line[1],stop:line[4],outbound,duration:+line[5],slots,closed,desk:/道の駅スタッフ/.test(back)}
}
export async function enrichShuttles(shape,reader,signal){
 const rows=Array.isArray(shape?.sources)?shape.sources.filter(t=>Array.isArray(t)&&publicURL(t[2])&&/接驳|交通指南|点交通|观景|アクセス|接送|町营|预约巴士|デマンド/.test(t[1])).slice(0,3):[];
 if(!rows.length||signal?.aborted)return [];
 const result=await Promise.allSettled(rows.map(async t=>{
  const page=await reader(t[2],{fullArticle:true});
  if(typeof page?.text!=='string'||signal?.aborted)return;
  return shuttleNotice(page.text,t[2])
 }));
 return result.filter(v=>v.status==='fulfilled'&&v.value).map(v=>v.value)
}
