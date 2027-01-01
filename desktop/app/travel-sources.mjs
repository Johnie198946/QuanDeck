// Narrow the current Agent-approved menu. This function grants neither
// permission to start a lookup nor permission to use a metered provider.
// The shared cloud index has no exact key for these categories. They
// must not be widened to sightseeing, night views, or a generic market.
export const additionalTopics=Object.freeze({
  nightlife:'夜生活',shopping:'购物',entertainment:'娱乐项目',park:'公园',
  bar:'酒吧',mall:'购物中心',gift:'礼品店',department:'百货商店',amusement:'游乐园',cafe:'咖啡店'
});
export function additionalPlaceTopics(q){
  return [
    /酒吧/u.test(q)?'bar':/夜生活/u.test(q)&&'nightlife',
    /购物中心|(?<!百货)商场/u.test(q)&&'mall',/百货(?:商店|公司|店|商场)/u.test(q)&&'department',
    /礼品店/u.test(q)&&'gift',/购物(?!中心)|逛街/u.test(q)&&'shopping',
    /游乐园|游乐场|主题乐园|主题公园/u.test(q)?'amusement':
      /娱乐(?:项目|场所|活动|和|与|、|，|,|推荐|[?？]|$)/u.test(q)&&'entertainment',
    /咖啡(?:厅|馆|店)/u.test(q)&&'cafe',/(?<!主题)公园/u.test(q)&&'park'
  ].filter(Boolean);
}
const owner='(?:(?:我(?:们)?|自己|本人)(?:自己)?的?|自建的?){0,2}';
const catalog='(?:云(?:端|服务器)?(?:地点)?(?:数据库|库)|共享地点库|地点库)';
const labels={
  cloud:'(?:quandeck(?:的?'+catalog+')?|'+catalog+'|cloud)(?:mcp)?',
  open:'(?:(?:本地|本机)(?:的?开源)?(?:数据库|地点库|库|索引|地图|数据|mcp|openstreetmap|osm|(?=和|与|及|或|、|[+，。,.！?？]|$))|openstreetmap|osm|开源(?:数据库|库|地图|数据|mcp))(?:mcp)?',
  google:'(?:google(?:maps|places|地图)?|谷歌(?:地图|地点)?)(?:mcp)?',
  web:'(?:浏览器|网页|官网|egolite|tripadvisor|猫途鹰|web)'
};
const names=Object.keys(labels);
const any='(?:'+Object.values(labels).join('|')+')';
const source=owner+any;
const list=source+'(?:(?:和|与|、|\\+|及|或|还有|以及|and|or)'+source+'){0,4}';
const include='(?:只|仅|限于|仅限|专门|必须|only)(?:允许|需要|能|用|使用|通过|查|从|看|参考|要|查询|根据|在|搜|限|依赖|采用|调用|走|use|using|search|from){0,4}';
const deny="(?:不|别|勿|禁用|禁止|排除|拒绝|跳过|无需|不要|避免|不允许|不能|不得|without|except|don't|don’t|donot|no|never|skip|exclude)"+
  '(?:想|要|再|使用|查|用|从|通过|访问|参考|搜索|连接|调用|调|看|走|查询|接入|依赖|use|using|search|from){0,4}';
const remote='(?:联网|上网|访问网络|连接网络|外网|外部网络|互联网)';
const providers=value=>new Set([...value.matchAll(new RegExp(any,'giu'))].map(([s])=>
  names.find(key=>new RegExp('^'+labels[key]+'$','iu').test(s))));
const veto=new RegExp(deny+'(?:'+list+'|'+remote+')','giu');
const allowedList=new RegExp(include+'('+list+')','giu');
const trailingList=new RegExp('('+list+')(?:only|就行|即可|就可以)','iu');
const deniedList=new RegExp(deny+'('+list+')','giu');
const offline=new RegExp(deny+remote+'|离线|断网|没有网络|无网络|无网模式|offline|nointernet|withoutinternet','iu');
const unrecognized=new RegExp(include+'(?:[^，。！？,.;]{1,12}(?:数据源|数据库|来源|官网|网站|平台|mcp|云库)|trip\\.com|携程|百度|高德|大众点评|小红书|[a-z]{3,})','iu');

export function photoPolicy(question){
  const scope=placeSources(question);
  const text=typeof question==='string'?question.normalize('NFKC').replace(/\s+/gu,''):'';
  if(!text||!scope.open||scope.localOnly||!scope.web||scope.explicit||/仅文字|只需文字|只要文字|不用配图|无图模式|不带图|纯文字|no(?:images?|photos?)\b/iu.test(text)||
    /(?:别|不|无需|禁止|不用|不要|无需再)(?:要|使用|用|再|通过|从|联网|显示|查找|加载|补充|查询|看|查|搜|补|配){0,4}(?:图|照片|实景|外部|街景|wikimedia|commons|wikidata|mapillary|维基)/iu.test(text))return false;
  return true;
}

// Ignore only complete source vetoes for the destination menu. A veto of
// a place, activity or itinerary still closes the entire menu.
export function withoutSourceVetoes(q){
  return q.normalize('NFKC').replace(/\s+/gu,'').replace(veto,'');
}

export function placeSources(question=''){
  const q=typeof question==='string'?question.normalize('NFKC').toLowerCase().replace(/\s+/gu,''):'';
  const constraints=[...q.matchAll(allowedList)].map(m=>m[1]);
  const suffix=q.match(trailingList)?.[1];
  if(suffix)constraints.push(suffix);
  const only=constraints.length>0;
  const restrictions=constraints.map(providers);
  const excluded=new Set();
  for(const [,listValue] of q.matchAll(deniedList))
    for(const name of providers(listValue))excluded.add(name);
  // "只用本地地图和云库" allows both named sources. An independent
  // offline veto still wins, as does a second, narrower restriction.
  const machine=/(?:只|仅)(?:查询|搜索|使用|查|搜|用)?本机(?!地图|地点库|数据库|库|数据|的?开源|mcp|osm|openstreetmap|和|与|及|或|还有|以及|、|\+)/iu;
  const localOnly=offline.test(q)||machine.test(q)||/仅本机(?!和|与|及|、|\+)|只在本机|仅在本地|只用本地(?:查|搜)/u.test(q);
  const unknown=!only&&unrecognized.test(q);
  const allow=name=>!unknown&&!excluded.has(name)&&(!localOnly||name==='open')&&restrictions.every(s=>s.has(name));
  return {cloud:allow('cloud'),open:allow('open'),google:allow('google'),web:allow('web'),
    localOnly,explicit:only||localOnly||unknown,wantsGoogle:allow('google')&&new RegExp(labels.google,'iu').test(q)};
}
