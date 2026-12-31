import {directLookup} from './travel-name-lookup.mjs';
import {additionalTopics,additionalPlaceTopics,placeSources,withoutSourceVetoes} from './travel-sources.mjs';
import {alongRouteIdeas,catalogQuery,interests,publicAreas,queryAreas,routeWaypoints,travelRecordOnly} from './travel-query.mjs';

// This vocabulary is the intersection supported by the read-only index.
// Calendar dates, prices, provider keys and URLs are never parameters.
const {lunar,...activities}=interests;
const filters=new Map(Object.entries({...activities,shortwalk:'少走路',quiet:'小众'}));
const vocabulary=[...filters].map(([id,name])=>id+'='+name).join('，');

function permittedAreas(scope,direct){
  const q=scope?.question;
  const along=alongRouteIdeas(q)&&!scope.more;
  if(typeof q!=='string'||q.length<2||q.length>(along?640:110)||travelRecordOnly(q)||
    /[\r\n@]|https?:|个人资料|密码|验证码|密钥|电话|住址|我家|[0-9]{7}|只记|仅记|不用推荐|无需推荐|不想去|不去|别去|避开|除了|不推荐/iu.test(q)||
    /不要|排除|禁止/iu.test(withoutSourceVetoes(q)))return [];
  if(along&&/[「」“”"‘’]|翻译|改写|引用|复制|提醒|仅本机|护照|订单号|联系人|公司地址|私人/u.test(q))return [];
  if(direct)return [direct.area];
  const cities=queryAreas(routeWaypoints(q));
  if(cities.length)return cities.length<=(along?8:4)?cities:[];
  // Inherit only a recognised local follow-up. An unknown destination
  // must not silently become the country on the cover of a trip.
  return catalogQuery(q,scope.area)?.cities??[];
}

// An explicit venue type cannot be widened by a generic marker. A mall
// is not a gift shop and a café inside a park is not two independent lists.
function venueMenu(question,city){
  const types=additionalPlaceTopics(question);
  if(!types.length)return;
  const labels=catalogQuery(question,city);
  const terms=(labels?.labels??[]).filter(t=>t!=='garden'||!/公园/u.test(question)||/庭园|园林|庭院/u.test(question));
  const other=terms.map(t=>t==='food'&&/餐厅|餐馆/u.test(question)?'dining':t);
  if(!terms.length&&/景点|吃喝玩乐/u.test(question))other.push('all');
  if(/吃喝玩乐/u.test(question))other.push('food','dining');
  const names=[...new Set([...other,...types])];
  if(labels?.secluded||names.length>4||/附近|周边|里(?:面)?的|内的|无障碍|轮椅|营业中|现在开门/u.test(question)||
    names.length>1&&!/和|与|及|、|还有|以及|也想|另外|分别|[+]/u.test(question))return [];
  return names;
}

// A request for one known place or its photo can be shorter than a generic
// recommendation. This only makes a menu available, never starts a read.
export function requestsNamedLookup(scope,question){
  if(!scope||scope.more||scope.question!==question||typeof question!=='string'||question.length>100||
    !/(?:^(?:(?:只查本机地图|只查云库|只查\s*OpenStreetMap|禁止联网|离线|断网)[，,\s]*)?(?:请|帮我|我想)?(?:查一下|查查|查询|查|搜索|搜|找一下)|的(?:照片|实景)[。！!？?]*$)/iu.test(question))return false;
  const direct=directLookup(question,scope.area);
  return !!direct&&permittedAreas(scope,direct).includes(direct.area);
}

// Build the prompt and validate the reply against the exact same menu.
// A later turn or a different note cannot reuse or enlarge this authority.
export function placeCommands(scope){
  const direct=scope&&!scope.more&&directLookup(scope.question,scope.area);
  const permitted=permittedAreas(scope,direct);
  const stops=direct&&direct.area===permitted[0]&&direct.items;
  const japan=permitted.filter(city=>publicAreas(city).some(a=>a.country==='日本'));
  const allowed=placeSources(scope?.question);
  const extra=japan.length>0&&(allowed.open||allowed.google);
  const venues=japan.length===1&&permitted.length===1?venueMenu(scope.question,japan[0]):undefined;
  const extraGuide=extra&&'在日本也可从本机地图或已启用的 Google Places 分别查 '+
    Object.entries(additionalTopics).map(([id,label])=>id+'='+label).join('，')+'。不用于交集。';
  const guide=[
    '先结合上下文判断意图。首行只写一个标记，下一行立即给用户正文。只核对你明确推荐的地点用 [[qd:picks]]，按地区找地点才使用下列只读查询。排路线或问走法用 [[qd:route]]，其他咨询或追问用 [[qd:answer]]。',
    permitted.length?
      '本轮可选地区：'+permitted.join('、')+'。只读查询 [[qd:places.v1|地区|条件]]，地区只能照抄上列一项或多项，以顿号分开。条件为 all 或最多三个同时满足的主题代码，以英文逗号分开。'+
      '例如 [[qd:places.v1|'+permitted[0]+'|all]]。问某个季节有什么好玩的用 all，明确只想赏樱才用 sakura。没有花期或实时数据。条件无法准确表达时用 [[qd:picks]]。可用代码为 '+vocabulary+'。':
      '本轮没有可用地区，给出具体地点时用 [[qd:picks]]。',
    extraGuide,
    japan.length&&'在'+japan.join('、')+'查具体温泉旅馆或餐厅可分别单用 inn 或 dining。单选一个地区。看温泉风景或泡汤用 onsen，不查旅馆。',
    permitted.length>0&&'想看同一地区多类地点时用 [[qd:places.v2|地区|主题+主题]]，加号表示分开查、各取候选。选一个地区和两至四个不同主题。吃喝玩乐可用 [[qd:places.v2|'+permitted[0]+'|all+food'+(japan.includes(permitted[0])?'+dining':'')+']]。只记下、排除项和来源限制按原话执行。',
    '标记中不得放原话、私人信息、坐标、网址或检索键。'
  ].filter(Boolean).join('\n');
  function resolve({areas,terms,parallel},part=false){
    if(stops&&terms==='named'&&!parallel&&!part&&areas===direct.area)
      return {city:areas,groups:[{city:areas,named:stops.map(p=>p.name),primary:direct.primary,...direct.approximate&&{approximate:true}}]};
    if(stops)return;
    if(venues&&!part){
      const requested=parallel?terms.split('+'):[terms];
      if(!extra||!venues.length||venues.length!==requested.length||!venues.every(t=>requested.includes(t)))return;
    }
    if(parallel){
      const parts=terms.split('+');
      if(!permitted.includes(areas)||parts.length<2||parts.length>4||
        new Set(parts).size!==parts.length||parts.some(term=>!/^[a-z]+$/.test(term)))return;
      const groups=parts.map(term=>resolve({areas,terms:term},true));
      if(groups.every(Boolean))return {city:areas,groups};
      return;
    }
    if(extra&&japan.includes(areas)&&Object.hasOwn(additionalTopics,terms))return {city:areas,subject:terms};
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
  // Show the concrete syntax for this menu instead of biasing every request
  // toward the first generic example. No example authorizes a read.
  let compact;
  if(!scope?.more&&permitted.length===1&&!alongRouteIdeas(scope.question)){
    const city=permitted[0],q=scope.question,labels=catalogQuery(q,scope.area);
    const terms=[...labels?.labels??[],...labels?.secluded?['quiet']:[]];
    const mixed=/吃喝玩乐|吃喝玩樂|(?:吃|餐|美食).{0,9}(?:游玩|景点|去处|玩乐)|(?:游玩|景点|玩乐).{0,9}(?:餐|美食|小吃)/u.test(q);
    const code=terms.every(t=>filters.has(t))&&terms.length<=3?terms.join(','):'';
    const moreTopics=venues??[];
    const parallel=venues?moreTopics.length>1:mixed;
    const sample=(parallel?'places.v2|':'places.v1|')+city+'|'+
      (venues?moreTopics.join('+'):mixed?'all+food'+(japan.length?'+dining':''):code||'all');
    if(resolve({areas:city,terms:sample.split('|')[2],parallel})){
      compact={example:'[[qd:'+sample+']]',venues:!!venues,guide:venues?
        '本轮可选地区：'+city+'。仅有下方这一条地点查询能完整表达条件，直接使用，勿改代码。仅咨询或澄清用 [[qd:answer]]。':[
        '本轮可选地区：'+city+'。只选一条标记，条件必须用代码。',
        '吃喝玩乐等多类需求用 places.v2，加号连接同地区 2 至 4 个不同主题，分开查。单个主题用 places.v1，交集用英文逗号，最多 3 项。all 是综合景点。'+
          (japan.length?'餐厅名录用 dining，温泉旅馆名录用 inn。':''),
        '主题代码 '+vocabulary+'。无法按条件查库时用 [[qd:picks]]，不放宽条件。仅咨询、澄清或记录用 [[qd:answer]]，路线用 [[qd:route]]。'
      ].filter(Boolean).join('\n')};
    }
  }
  if(stops){
    const example='[[qd:places.v1|'+direct.area+'|named]]';
    compact={example,city:direct.area,venues:true,named:stops.map(p=>p.name),primary:direct.primary,approximate:!!direct.approximate,guide:'本轮可选地区：'+direct.area+'。只查已核对的完整名称及关联点 '+stops.map(p=>p.name).join('、')+'。不同地点分别定位，不互用照片。仅讨论、澄清或记录用 [[qd:answer]]。'};
  }
  return {guide:stops?compact.guide+' 使用 '+compact.example+'。':guide,resolve,compact,allowedArea:area=>permitted.includes(area),localMenu:japan.length>0,localArea:area=>area!=='日本'&&japan.includes(area)};
}
