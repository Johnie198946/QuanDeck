import type {Query,Source,SourceKind} from '../chat/catalog';
import {historySubject,travelIntent} from '../chat/query';
import {chatTripBrief} from '../chat/travel';
import {analysisNoteId} from '../projectAnalysisIdentity';
import type {WorkspaceData} from './chatSources';

export const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const itinerary=/旅行|旅游|行程|度假|游记|游玩|自驾|出游|自由行|过夜|航班|机票|住宿|酒店|好玩的地方|旅程|玩法|游览|想去|徒步|旅馆|民宿|游攻略|接驳|温泉|景点|门票|滑雪|出海|寄存行李|行李寄存|机酒|游船|\b(?:trips?|travel)\b/iu;
const business=/商务|出差|差旅|业务|招商|调研|竞品|研究|产品|测试|开发|设计|评审|会议|会务|展会|客户|需求|研讨|可行性|项目管理|工作汇报|营销|演示|验收|采购|供应商/;
const vacation=(title:string)=>itinerary.test(title)&&!business.test(title);
const recap=/(?:周|月|日|年)(?:报|记录|小结|回顾|总结)$|(?:总结|盘点).{0,12}(?:做了什么|本周工作|本月工作)/;
const dummy=/^(?:\d+|测试(?:记录|项目|笔记|用例)?\d*|未命名(?:项目|笔记)?|test\d*)$/i;
const personal=/日用品|生活用品|个人购物|买菜|家务|洗衣服|修图|[pP](?:几张|一下|照片|图|完)|照片.{0,6}调色/;
const product=/功能|交互|组件|界面|开发|源码|程序|反馈|体验设计|需求分析|实现方案|产品设计|软件|代码|研发|发任务|卡住|程序接口|写回笔记|API\b|界面布局|流程测试/i;
const activity=/^(?:记录进展 · )?(?:[^·]{1,35} · )?(?:正在(?:搜索|读取|查看|执行|调用|运行|生成|分析|编辑|处理|加载|协调|检索|整理资料)|已启动|已开始执行|Agent |搜索网页|读取文件|开始执行)/;
const secondary=/本[周月]做了什么|(?:月|周)已做事项|周记录|汇总回顾|总结.{0,7}做的事情/;
function placeholder(r:Source){
  const text=r.body.replace(/^笔记变化 · /,'').trim();
  return dummy.test(normalize(r.title))&&(!text||dummy.test(normalize(text))||r.status==='open'||r.status==='done')
    ||r.status==='note'&&/^(?:[\d\s]+|[\d\s]*想法)$/.test(text);
}
// A generic history request should not mix a software roadmap or a travel app
// design note into an itinerary. Keep explicit searches and numbered follow-ups.
function tripScope(data:WorkspaceData,rows:Source[]){
  const owners=new Map(data.library.notes.map(n=>[n.id,n]));
  const plans=new Set(data.projects.filter(s=>s.project.outcomeNoteTemplate==='travel'||vacation(s.project.name)).map(s=>s.project.id));
  return rows.filter(r=>{
    if(['trip','place','vault'].includes(r.kind))return true;
    if(['alert','inbox','activity','file'].includes(r.kind)||secondary.test(r.title)||recap.test(r.title))return false;
    const note=owners.get(r.note||'');
    if(r.project&&plans.has(r.project)||note?.projectTripPlan||note?.studio?.kind==='travel')return true;
    if(vacation(r.title)||r.kind==='memory')return true;
    const title=note?.title||r.title;
    if(product.test(title)||business.test(title)||dummy.test(normalize(title))||/^日程待办/.test(title))return false;
    const text=r.body.slice(0,700);
    return vacation(title)||/历史推荐 · |历史路线 · |历史候选航班|已录入航段/.test(text)||
      !product.test(text)&&(itinerary.test(text)||/去.{1,20}怎么走|步行|乘车|地铁|打车|公交|步道|往返|换乘|观光|度假/.test(text));
  });
}
/** Classify by the owning notebook or project first. A mention of a flight in a business note is insufficient. */
export function workScope(data:WorkspaceData,q:Query,rows:Source[],warnings:string[]){
  if(q.focus?.length||q.notes?.length||q.projectIds?.length)return rows;
  if(q.kind==='travel'&&!q.term&&!/所有记录|全部记录|包括工作/.test(q.text))return tripScope(data,rows);
  if(q.kind!=='summary'&&q.kind!=='reference')return rows;
  const general=q.kind==='summary'||/工作|项目|方案|业务|成果/.test(q.text);
  if(!general||travelIntent(q.term||'')||/包含旅行|包括旅行|含旅行|包括行程|包含行程|包括生活|工作和生活|所有记录|全部记录|所有项目|全部项目/.test(q.text))return rows;
  const trips=new Set(data.library.notes.filter(n=>n.projectTripPlan||n.studio?.kind==='travel'||vacation(n.title)).map(n=>n.id));
  const projects=new Set(data.projects.filter(p=>p.project.outcomeNoteTemplate==='travel'||trips.has(analysisNoteId(p.project.id))
    ||vacation(p.project.name)).map(p=>p.project.id));
  const titles=new Map(data.library.notes.map(n=>[n.id,n.title]));
  let travel=0,noise=0;
  const result=rows.filter(r=>{
    if(r.project&&projects.has(r.project)||r.note&&trips.has(r.note)||r.kind==='trip'||r.kind==='place'||
      !r.project&&vacation(r.title)){
      travel++;
      return false;
    }
    const broad=q.kind==='reference'&&!q.term;
    if(!r.project&&!business.test(r.title)&&!q.term&&personal.test(r.title))return false;
    if(broad&&r.kind==='answer'&&!r.project){
      const owner=titles.get(r.note||'')||'';
      if(dummy.test(normalize(owner))||/流程测试|地图测试/.test(owner)||secondary.test(r.title)||recap.test(r.title)||
        r.travel&&!business.test(owner)&&!business.test(r.title)&&!product.test(r.title))return false;
    }
    if(broad&&r.kind==='note'&&(!r.body.replace(/!\[[^\]]*\]\([^)]*\)/g,'').trim()||secondary.test(r.title)||
      /^日程待办/.test(r.title)||
      !business.test(r.title)&&personal.test(r.body.slice(0,200))))return false;
    if(!q.term&&(placeholder(r)||r.status==='note'&&recap.test(r.title)||
      q.kind==='reference'&&(r.kind==='report'&&r.status!=='open'||r.kind==='activity'||r.kind==='inbox'||r.kind==='file'&&!r.body.trim()||
        dummy.test(normalize(r.projectName||''))||recap.test(r.title)&&r.kind==='note'))){
      noise++;
      return false;
    }
    return true;
  });
  if(q.kind==='summary'&&!q.term&&(travel||noise)){
    const out=[travel&&travel+' 条旅行相关记录',noise&&noise+' 条汇总或占位记录'].filter(Boolean);
    warnings.push('工作范围排除了 '+out.join('、')+'。可指定项目或说“包括所有记录”。');
  }
  return result;
}

// Regional names in a question can refer to city-level plans. This is a search alias list, never proof of a visit.
const regions:Record<string,string[]>={
  东亚:['日本','韩国','中国','东京','首尔','大阪','京都'],
  东南亚:['泰国','新加坡','马来西亚','越南','柬埔寨','印度尼西亚','菲律宾','老挝','曼谷','清迈','吉隆坡','巴厘岛'],
  中东:['阿联酋','沙特','卡塔尔','阿曼','约旦','科威特','巴林','迪拜','阿布扎比','多哈','利雅得'],
  欧洲:['法国','德国','英国','意大利','瑞士','西班牙','荷兰','巴黎','伦敦','罗马','米兰','柏林'],
  北美:['美国','加拿大','墨西哥','纽约','旧金山','洛杉矶','多伦多','温哥华'],
  日本:['东京','京都','大阪','札幌','冲绳','九州','北海道','名古屋','福冈','奈良','横滨','神户'],
  阿联酋:['迪拜','阿布扎比','沙迦'],泰国:['曼谷','清迈','普吉岛','甲米','苏梅岛','芭提雅'],
};
export function travelTerms(s:string){
  const parts=s.split(/、|以及|和|与|还有|或者/).map(t=>t.trim());
  const terms=parts.every(t=>t.length>=2)?parts:[s];
  return [...new Set(terms.flatMap(t=>[t,...regions[t]||[]]))];
}
export function travelLinks(rows:Source[],q:Query,terms:string[]){
  const linked=new Set<string>(),target=new Set<string>();
  if(q.kind!=='travel'||q.focus?.length)return {linked,target};
  const subject=historySubject(q.text);
  const destination=subject!==q.text?chatTripBrief(q.text).destination:'';
  const usable=destination.length>=2&&!/一些|参考|新的|以前|之前|计划|推荐|考虑|建议|需要/.test(destination);
  for(const r of rows){
    if(!r.note||r.kind!=='trip'||r.status==='原行程'||r.status==='待安排')continue;
    const name=normalize(r.title+' '+(r.projectName||''));
    if(q.term&&terms.some(t=>name.includes(normalize(t))))linked.add(r.note);
    if(usable&&name.includes(normalize(destination)))target.add(r.note);
  }
  return {linked,target};
}

const workWeights:Partial<Record<SourceKind,number>>={
  decision:9,memory:8,delivery:8,progress:7,note:7,review:6,task:5,plan:4,project:4,clip:4,answer:3,shelf:3,chat:3,idea:2,
};
export function evidenceWeight(r:Source,q:Query,today:string){
  if(q.kind==='summary'){
    if(['accepted','done','block','decision','revision','failed','waiting','open','reopened'].includes(r.status||''))return 10;
    if(['manual','submission','withdrawn','cancelled'].includes(r.status||''))return 9;
    if(r.status==='note'&&/研究|复盘|竞品|策划|分析|调研|总结|需求/.test(r.title)&&
      r.body.replace(/!\[[^\]]*\]\([^)]*\)/g,'').length>52)return 8.5;
    if(r.status==='progress'&&r.target.page==='notes'||r.status==='reply')return 8;
    if(r.status==='note'&&r.body.replace(/!\[[^\]]*\]\([^)]*\)/g,'').length>32)return 7;
    if(r.status==='progress'||r.status==='request')return 4;
    return 1;
  }
  if(q.kind==='reference'){
    if(r.status==='open'&&r.due){
      const days=(Date.parse(r.due.slice(0,10))-Date.parse(today))/86400000;
      return days>=-14&&days<=30?10:4;
    }
    if(r.kind==='note'&&/测试$/.test(r.title)&&!q.term)return -1;
    if(r.status==='accepted')return 11;
    if(r.status==='reply')return 10;
    if(r.kind==='note'&&/尚未获批|不应预设|仅限演示|不代表.{0,10}(?:具备|成交|获批)/.test(r.body))return 10;
    if(r.status==='用户要求')return 3;
    if(r.kind==='note'&&(r.body.trim().length<22||/^日程待办/.test(r.title)))return 1;
    return workWeights[r.kind]||0;
  }
  if(q.kind==='travel'){
    if(r.itinerary)return 13;
    if(r.visit&&r.status==='想去')return 12.5;
    if(r.status==='想去')return 12;
    if(r.status==='原行程')return 9;
    if(r.status==='待安排')return -10;
    if(r.status==='原出行条件')return 7;
    if(r.kind==='place')return 5;
    if(r.kind==='note'&&business.test(r.title))return -2;
    return r.kind==='trip'?6:2;
  }
  return 0;
}

const taskGroup=(r:Source)=>r.target.page==='projects'&&r.target.taskId?
  [r.target.id,r.target.taskId,r.target.itemId].join(':'):r.target.page==='notes'&&r.target.todoId?
    r.target.id+':'+r.target.todoId:r.note||r.project||r.title;
/** Preserve all matches and pagination. Surface the best evidence per subject before repeated edits and agent turns. */
export function distribute(rows:Source[],q:Query){
  if(q.focus?.length||!['summary','reference','travel'].includes(q.kind))return rows;
  const seen=new Map<string,number>();
  const ranked=rows.map((r,index)=>{
    const subject=taskGroup(r);
    const key=q.kind==='travel'?r.itinerary||r.status==='想去'?r.id:r.note||r.project||r.title:
      q.kind==='summary'?subject+':'+r.status:subject;
    const n=seen.get(key)||0;
    seen.set(key,n+1);
    // A real reply remains useful evidence after a task is manually closed.
    // Execution pings and duplicate requests should not displace that reply.
    const repeat=q.kind==='summary'&&r.status==='progress'&&activity.test(r.body)?n+5:
      q.kind==='reference'&&r.kind==='idea'&&!q.term?n+2:
      q.kind==='travel'&&r.status==='待安排'?1000:
      q.kind==='travel'&&['原行程','想去'].includes(r.status||'')?Math.floor(n/3):n;
    return {r,index,rank:repeat};
  });
  // Low-value placeholders must not displace substantive repeat evidence.
  ranked.sort((a,b)=>a.rank-b.rank||a.index-b.index);
  return ranked.map(v=>v.r);
}
