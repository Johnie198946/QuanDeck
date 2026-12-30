import {alongRouteIdeas,catalogQuery,interests,publicAreas,queryAreas,routeWaypoints} from './travel-query.mjs';

// This vocabulary is the intersection supported by the read-only index.
// Calendar dates, prices, provider keys and URLs are never parameters.
const {lunar,...activities}=interests;
const filters=new Map(Object.entries({...activities,shortwalk:'少走路',quiet:'小众'}));
const vocabulary=[...filters].map(([id,name])=>id+'='+name).join('，');

function permittedAreas(scope){
  const q=scope?.question;
  const along=alongRouteIdeas(q)&&!scope.more;
  if(typeof q!=='string'||q.length<2||q.length>(along?640:110)||
    /[\r\n@]|https?:|个人资料|密码|验证码|密钥|电话|住址|我家|[0-9]{7}|只记|仅记|记下就好|只保存|不用推荐|无需推荐|不要|不想去|不去|别去|排除|避开|除了|禁止|不推荐/iu.test(q))return [];
  if(along&&/[「」“”"‘’]|翻译|改写|引用|复制|提醒|仅本机|护照|订单号|联系人|公司地址|私人/u.test(q))return [];
  const cities=queryAreas(routeWaypoints(q));
  if(cities.length)return cities.length<=(along?8:4)?cities:[];
  // Inherit only a recognised local follow-up. An unknown destination
  // must not silently become the country on the cover of a trip.
  return catalogQuery(q,scope.area)?.cities??[];
}

// Build the prompt and validate the reply against the exact same menu.
// A later turn or a different note cannot reuse or enlarge this authority.
export function placeCommands(scope){
  const permitted=permittedAreas(scope);
  const japan=permitted.filter(city=>publicAreas(city).some(a=>a.country==='日本'));
  const guide=[
    '先结合上下文判断意图。首行只写一个标记，下一行立即给用户正文。只核对你明确推荐的地点用 [[qd:picks]]，按地区找地点才使用下列只读查询。排路线或问走法用 [[qd:route]]，其他咨询或追问用 [[qd:answer]]。',
    permitted.length?
      '本轮可选地区：'+permitted.join('、')+'。只读查询 [[qd:places.v1|地区|条件]]，地区只能照抄上列一项或多项，以顿号分开。条件为 all 或最多三个同时满足的主题代码，以英文逗号分开。'+
      '例如 [[qd:places.v1|'+permitted[0]+'|all]]。问某个季节有什么好玩的用 all，明确只想赏樱才用 sakura。没有花期或实时数据。条件无法准确表达时用 [[qd:picks]]。可用代码为 '+vocabulary+'。':
      '本轮没有可用地区，给出具体地点时用 [[qd:picks]]。',
    japan.length&&'在'+japan.join('、')+'查具体温泉旅馆或餐厅可分别单用 inn 或 dining。单选一个地区。看温泉风景或泡汤用 onsen，不查旅馆。',
    !scope?.more&&permitted.length>0&&'想看同一地区多类地点时用 [[qd:places.v2|地区|主题+主题]]，加号表示分开查、各取候选。选一个地区和两至四个不同主题。吃喝玩乐可用 [[qd:places.v2|'+permitted[0]+'|all+food'+(japan.includes(permitted[0])?'+dining':'')+']]。只记下、排除项和来源限制按原话执行。',
    '标记中不得放原话、私人信息、坐标、网址或检索键。'
  ].filter(Boolean).join('\n');
  function resolve({areas,terms,parallel}){
    if(parallel){
      const parts=terms.split('+');
      if(scope?.more||!permitted.includes(areas)||parts.length<2||parts.length>4||
        new Set(parts).size!==parts.length||parts.some(term=>!/^[a-z]+$/.test(term)))return;
      const groups=parts.map(term=>resolve({areas,terms:term}));
      if(groups.every(Boolean))return {city:areas,groups};
      return;
    }
    if(japan.includes(areas)&&['inn','dining'].includes(terms))
      return {city:areas,publication:terms==='inn'?'温泉':'餐厅'};
    const cities=areas.split('、').map(city=>city==='高山'&&permitted.includes('飞驒高山')&&alongRouteIdeas(scope?.question)?'飞驒高山':city);
    const codes=terms==='all'?[]:terms.split(',');
    if(new Set(cities).size!==cities.length||cities.some(city=>!permitted.includes(city))||
      codes.length>3||new Set(codes).size!==codes.length||codes.some(code=>!filters.has(code)))return;
    const choice={cities,labels:codes.filter(t=>t!=='quiet'),secluded:codes.includes('quiet')};
    // Keep the four-key wire limit. The two pages share the original
    // deadline and progressive rendering path, not a second model call.
    if(cities.length>4)return {city:areas,groups:[{...choice,cities:cities.slice(0,4)},{...choice,cities:cities.slice(4)}]};
    return choice;
  }
  return {guide,resolve};
}
