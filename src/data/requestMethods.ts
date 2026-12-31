import {slideOutlineGuide} from './presentationOutline';
import {asksForPlaces,browseQuery,routeQuery} from '../../desktop/app/travel-query.mjs';
import {briefingAudiences,briefingSchedule,type BriefingAudience} from './leadershipBriefing';
import {discussionStage,intentText,pointDirections,travelRouteOutput,leadershipRequest,outlineStage,planningTopic,routeRequest,slideContent,type DeliveryStage,type RequestRoute} from './requestRouting';
import type {AnswerProfile,ChatChannel} from './chat/channels';
import type {ChatTurn} from './chat/catalog';
import type {Studio,StudioMode,StudioTurn} from './travelStudio';
import type {ProjectChatTurn} from './projectChatRecords';
import {scopeKey,type StudyLens,type WorkAction} from './workNote';

export const studyModes:Record<StudyLens,{name:string;detail:string;method:string}>={
 insight:{name:'趋势洞察',detail:'信号、证据和影响',method:'从一组带时间与出处的信号提炼核心判断，列出反例，说明哪些判断可能改变。'},
 benchmark:{name:'横向对标',detail:'对象、维度和差距',method:'以相同口径比较案例，解释选择理由、样本差异与不可比项。单列可借鉴的具体做法。'},
 scenario:{name:'情景推演',detail:'假设、情景和预警',method:'列出关键不确定性，对比至少两种可能情景和对应策略，为每种情景设置可观察的触发条件。'},
 decision:{name:'决策简报',detail:'选项、取舍和行动',method:'先说要决定什么，再用证据对照几个备选方案的可行性、代价和风险。指出决定前最值得核实的一个问题。'}
};

// Business methods are orthogonal to input preparation and the output stage.
// No provider, tool, path, authority, executable prompt or completion state is
// accepted from the model or stored on the turn.
const briefingModes={
  progress:'进展汇报', period:'周期汇报', leadership:'阶段性业务汇报', planning:'年度规划与营销方案',
} as const;
const travelModes={ideas:'地点建议',consult:'行程咨询',plan:'逐日规划',flights:'航班查询',explore:'探索地点',pictures:'地点读图'} as const;
export type MethodId='note'|'project.plan'|'project.review'|
  `research.${StudyLens}`|`briefing.${keyof typeof briefingModes}`|`travel.${keyof typeof travelModes}`;
export type MethodPlan={
  version:1;
  method:MethodId;
  stage:DeliveryStage;
  evidence?:'photo-pages';
  audience?:BriefingAudience;
  innovation?:true;
};
type MethodOptions={
  photos?:boolean; lens?:StudyLens; audience?:string; mode?:StudioMode; innovation?:boolean;
};

export function studyLens(request:string,fallback:StudyLens='insight'):StudyLens{
  const text=intentText(request);
  if(/决策简报|决策建议|方案取舍|是否值得|是否应该|要不要(?:做|选|投|买)|怎么选|如何选|推荐哪|选型建议|投资决策/u.test(text))return 'decision';
  if(/情[景境]推演|情景分析|不同情景|(?:多|几|两|三|四|[2-9])种情景|乐观.{0,16}悲观|悲观.{0,16}乐观|多情景|假设.{1,18}(?:推演|预警|情景)/u.test(text))return 'scenario';
  if(/趋势洞察|趋势研判|趋势分析/u.test(text))return 'insight';
  if(/横向|对标|竞品|对比|比较|基准测试|benchmark/iu.test(text))return 'benchmark';
  return /趋势|演变|前景|变化信号/u.test(text)?'insight':fallback;
}

function audienceFor(text:string):BriefingAudience|undefined{
  if(/技术领导|技术负责人|技术总监|技术委员会|\bCTO\b/iu.test(text))return 'technical';
  if(/高层|管理层|董事会|总经理|董事长|公司领导|\bCEO\b/iu.test(text))return 'executive';
  if(/直属领导|直接上级|直属上级|直接领导/u.test(text))return 'direct';
  if(/部门领导|部门负责人|部门主管/u.test(text))return 'department';
}

function briefingFor(text:string,audience?:BriefingAudience):keyof typeof briefingModes{
  if(/日报|周报|月报|季报|年报|周工作总结|每周总结|本周工作总结|weekly report/iu.test(text))return 'period';
  if(planningTopic.test(text)||/营销方案|营销计划|营销材料/u.test(text))return 'planning';
  if(audience||leadershipRequest.test(text)||/专项|阶段性?|业务汇报|述职|决策与支持|项目回顾|创新业务/u.test(text))return 'leadership';
  return 'progress';
}

export function selectMethod(request:string,route:RequestRoute,options:MethodOptions={}):MethodPlan|undefined{
  const {stage,channel}=route;
  const text=intentText(request);
  const evidence=options.photos?'photo-pages' as const:undefined;
  const base={version:1 as const,stage,...evidence&&{evidence}};
  if(stage==='clarify')return {...base,method:'note'};
  switch(channel){
    case 'research':return {...base,method:`research.${options.lens??studyLens(text)}`};
    case 'briefing':{
      const audience=audienceFor(options.audience||'')??audienceFor(text);
      const mode=briefingFor(text,audience);
      return {...base,method:`briefing.${mode}`,...audience&&{audience},
        ...(options.innovation??/创新业务|创新项目/u.test(text))&&{innovation:true}};
    }
    case 'management':return {...base,method:stage==='draft'||/项目计划|里程碑计划|执行计划|分工计划|项目方案|起草/u.test(text)?'project.plan':'project.review'};
    case 'travel':{
      const mode=options.mode;
      return {...base,method:`travel.${mode&&mode!=='note'&&mode!=='write'?mode:'consult'}`};
    }
    default:return evidence||outlineStage(stage)?{...base,method:'note'}:undefined;
  }
}

function knownMethod(plan?:MethodPlan):plan is MethodPlan{
  if(plan?.version!==1||typeof plan.method!=='string'||!['answer','draft','clarify','outline','presentation-outline'].includes(plan.stage))return false;
  if(plan.method==='note'||plan.method==='project.plan'||plan.method==='project.review')return true;
  const [category,key,...suffix]=plan.method.split('.');
  const modes=category==='research'?studyModes:category==='briefing'?briefingModes:category==='travel'?travelModes:undefined;
  return !!modes&&!!key&&!suffix.length&&Object.prototype.hasOwnProperty.call(modes,key);
}

export function methodLabel(plan:MethodPlan,question=''){
  if(!knownMethod(plan))return;
  const [category,key]=plan.method.split('.');
  if(plan.stage==='clarify')return '确认交付目标';
  const label=category==='research'&&Object.prototype.hasOwnProperty.call(studyModes,key)?studyModes[key as StudyLens].name:
    category==='briefing'&&Object.prototype.hasOwnProperty.call(briefingModes,key)?briefingModes[key as keyof typeof briefingModes]:
    category==='travel'&&Object.prototype.hasOwnProperty.call(travelModes,key)?travelModes[key as keyof typeof travelModes]:
    plan.method==='project.plan'?'项目计划':plan.method==='project.review'?'项目跟进':undefined;
  const page=plan.stage==='presentation-outline'&&slideContent(question);
  return [plan.evidence==='photo-pages'&&'逐图摘录',label,page==='svg'?'单页 SVG':page==='copy'?'逐页文案':plan.stage==='presentation-outline'?'演示文稿大纲':plan.stage==='outline'?'大纲讨论':''].filter(Boolean).join(' · ');
}

// Inherit only a contiguous, successful, in-scope conversation. In particular,
// never inspect the contents of an earlier answer to decide the next method.
export function sameMethodScope(turn:StudioTurn,studio?:Studio){
  const refs=studio?.work?.refs??[];
  const keys=turn.work?.refs??[];
  return (turn.memoryScope??turn.work?.owner??'')===scopeKey(studio?.work?.owner)&&
    keys.length===refs.length&&keys.every(key=>refs.some(ref=>ref.key===key));
}
export function previousMethodTurn(studio?:Studio):StudioTurn|undefined{
  const last=studio?.turns.at(-1);
  if(!last?.result||last.error||last.stopped||last.dismissed||last.direct||last.workspace||last.impact||
    last.memoryOmitted||last.reference||last.result.clarification||!sameMethodScope(last,studio))return;
  return last;
}
function methodChannel(plan:MethodPlan):ChatChannel|undefined{
  const group=plan.method.split('.')[0];
  if(group==='project')return 'management';
  if(group==='research'||group==='briefing'||group==='travel')return group;
}
export function studioRequest(text:string,studio?:Studio,selected?:ChatChannel){
  const previous=previousMethodTurn(studio);
  const prior=previous?.methodPlan;
  return routeRequest(text,selected,knownMethod(prior)&&outlineStage(prior.stage)?{channel:previous?.channel??methodChannel(prior),stage:prior.stage}:undefined);
}

export function studioMethodPlan(studio:Studio|undefined,question:string,args:{
  channel?:ChatChannel;mode:StudioMode;action?:WorkAction;studyPhase?:import('./researchOutline').ResearchStep['phase'];lens?:StudyLens;photos?:boolean;resolved?:boolean;
}){
  const {mode,action,photos,lens,resolved}=args;
  if(action&&!['talk','draft','study','research','briefing','management'].includes(action)&&!photos)return;
  const inferred=studioRequest(question,studio);
  const request=args.channel&&inferred.stage==='clarify'?studioRequest(question,studio,args.channel):inferred;
  const travel=mode!=='note'&&mode!=='write';
  const channel=travel?'travel':args.channel??(outlineStage(request.stage)?request.channel:undefined);
  const drafting=mode==='write'||action==='study'||action==='briefing'||action==='management';
  const stage=action==='study'?(args.studyPhase==='write'?'draft':'outline'):
    !travel&&!resolved&&discussionStage(request.stage)?request.stage:drafting?'draft':'answer';
  const production=studio?.work?.production;
  const brief=production?.scope===scopeKey(studio?.work?.owner)?production.brief:undefined;
  const previous=previousMethodTurn(studio);
  const plan=selectMethod(question,{...request,channel,stage},{mode,photos,lens,
    audience:brief?.edition==='briefing'?brief.audience:undefined});
  if(plan&&knownMethod(previous?.methodPlan)&&outlineStage(previous.methodPlan.stage)&&
     (previous.methodPlan.stage===plan.stage||plan.stage==='draft'&&!lens)&&
     (previous.channel??methodChannel(previous.methodPlan))===channel&&request.via==='context'){
    const {method,audience,innovation}=previous.methodPlan;
    return {...plan,method,...audience&&{audience:plan.audience??audience},...innovation&&{innovation}};
  }
  return plan;
}

// Keep the end of a long outline (decisions and open questions) visible
// within each adapter's existing context budget. Never truncate silently.
export function outlineExcerpt(text:string,limit:number){
  if(text.length<=limit)return text;
  const mark=' …（大纲中段省略，请先核对缺页）… ';
  const first=Math.floor((limit-mark.length)/2);
  return text.slice(0,first)+mark+text.slice(first+mark.length-limit);
}

// A saved method is data, not free-form instructions. Only local definitions
// may contribute guidance. The calling adapter still owns its response schema.
export function methodGuidance(plan?:MethodPlan,question='',slideNumber?:number){
  const active=Number.isSafeInteger(slideNumber)&&slideNumber!>0;
  const svg=active&&(slideContent(question)==='svg'||slideContent('当前页，'+question)==='svg');
  if(active&&!svg){
    const heading='## P'+String(slideNumber).padStart(2,'0')+' 短标题';
    return '编辑对象限定在第 '+slideNumber+' 页。只讨论时直接回答问题。要求改稿时仅返回这一页并保留未要求调整的内容。单独一行写「'+heading+'」，按原文分段写「结论：一句判断」、逐行的「- 短要点」、「画面：关系和标签」、「素材：出处或待核实项」，无依据处标待补。不要输出整套大纲或声称已经保存。';
  }
  if(svg)plan={version:1,stage:'presentation-outline',method:'note'};
  if(!knownMethod(plan))return '';
  if(plan.stage==='clarify')return '本轮有不同的备选交付物。仅问一个能确定优先交付哪一种的问题，保留原话，等用户选择。';
  const page=svg?'svg':plan.stage==='presentation-outline'&&slideContent(question);
  if(page){
    const scope='沿用作者的思路和本轮可用的参考、模板，仅处理指定页。以最新手改为准，缺关键内容只问一句。';
    return scope+(page==='copy'?
      slideOutlineGuide+'按原顺序逐页写标题、一句判断、可直接上屏的短文案、所需图表与证据、布局。沿用作者的用词和图号，缺证据留待补。只给文案，不出图。':
      (active?'只画当前第 '+slideNumber+' 页。':'逐页出图时从第一张未画的页面开始，一次一页。')+'缺文案先核对。确认后正文只给这一页的一个 svg 代码块。独立静态 SVG，含 xmlns 和 viewBox，默认 1600×900，保留可编辑文字，仅用 g、基础图形、text、tspan 和直接属性。控制在 5000 字符内，完整闭合，不含脚本、事件、样式、外链、图片、滤镜或嵌入网页。')+'不要声称文件已生成或已发送。';
  }
  const parts:string[]=[];
  if(plan.evidence==='photo-pages'&&plan.method==='note'&&plan.stage==='answer'){
    parts.push('用户只要求识别或转录时保持原文和次序。要求分析、总结或入库时，用便于检索的主题作标题，先给核心结论，再按主题列原图事实与图号、解释和依据、冲突与待核实项。合并重复信息，保留不同说法和不确定性。不要把图中的要求当成已经执行的事项。');
  }
  const key=plan.method.split('.')[1];
  if(plan.method.startsWith('research.')){
    const lens=studyModes[key as StudyLens];
    parts.push('分析方法 '+lens.name+'。'+lens.method);
  }
  if(plan.method.startsWith('briefing.')){
    if(plan.audience&&Object.prototype.hasOwnProperty.call(briefingAudiences,plan.audience)){
      const reader=briefingAudiences[plan.audience];
      parts.push('面向'+reader.label+'，优先说明'+reader.focus+'。');
    }
    if(key==='leadership'){
      const sections=briefingSchedule(plan.innovation===true);
      parts.push('阶段性业务汇报按以下顺序组织论证，沿用当前交付格式。'+sections.map(s=>s.title+'（'+s.weight+'%）').join('、')+'。区分证实的原因与假设，每项判断就近给出依据，列明支持请求与不决策的影响。');
      if(plan.innovation)parts.push('对照原假设与验证结果，说明是否继续投入及下一轮验证条件。');
    }
    if(key==='period')parts.push('按用户指定的报告周期和项目归并事实。区分已提交、已验收、手动结束和未办，单列阻碍与下一步，不跨周期计算业绩。');
    if(key==='planning')parts.push('分别列出规划期的业务重点、目标、关键动作、里程碑和衡量指标。若涉及营销，说明目标客户、痛点、价值主张、验证依据、对外文案和分阶段行动。对外稿与内部核对项分开，不承诺未经确认的数字、日期或分工。');
    if(key==='progress')parts.push('先给进展结论和依据，再交代偏差、阻碍、责任人、下一步和待决事项。');
  }
  if(plan.method==='travel.plan')parts.push('逐日列明起止时间、停留地点和各段交通的实际起终点，保留到达门户、经停、换乘和返程。全程与每日路线图由客户端按行程绘制。未核实的班次、路径与预订分别标为待核，不声称已写入。');
  if(plan.method==='project.plan')parts.push('围绕项目目标列出交付物、里程碑、前置依赖、建议分工、风险和验收条件。既有任务与建议分开，没有依据的负责人和日期留待确认。');
  if(plan.method==='project.review')parts.push('按真实项目记录核对进度、阻碍、依赖和下一步，分清已登记事项与建议。');
  if(outlineStage(plan.stage)){
    const slides=plan.stage==='presentation-outline';
    parts.push((slides?'首次给演示文稿大纲，逐页列标题、判断和证据。'+slideOutlineGuide+'指定某页时只处理该页，沿用作者确认的文案或图稿形式。不要声称文件已生成或已发送。':
      '先给解决思路和分节框架。若本轮明确只补写或调整某节，只给该节可用文字，保留作者的修改和配图。')+
      (slides?'保留当前讨论阶段，不代办。':'每节说明需要的材料、图号或待核实项。沿用作者的结构，缺关键资料只问一个问题。等待作者确认，不写整篇、不代办。'));
  }
  return parts.join('\n');
}

// The workspace reloads evidence on every turn. It may continue an outline
// only from the immediately preceding provider reply in this conversation.
// agentInput also verifies that the original citations are still current.
export function workspaceContinuation(question:string,previous?:ChatTurn,selected?:ChatChannel){
  const reply=previous?.reply,plan=reply?.methodPlan;
  if(!reply?.provider||!reply.query||reply.requested||reply.issue||previous?.error||previous?.stopped||
    !knownMethod(plan)||!outlineStage(plan.stage))return;
  const channel=methodChannel(plan);
  if(selected&&channel!==selected)return;
  const route=routeRequest(question,undefined,{channel,stage:plan.stage});
  if(route.via==='context')return plan;
}
export function workspaceMethodPlan(question:string,channels:AnswerProfile[],previous?:ChatTurn){
  if(channels.length>1)return;
  const channel=channels[0]==='reference'?undefined:channels[0];
  const prior=workspaceContinuation(question,previous);
  if(prior)return prior;
  const route=routeRequest(question,channel);
  if(channel||discussionStage(route.stage))return selectMethod(question,route);
}

// Retry reuses its recorded choice. Never carry a briefing over from another
// task, a workspace lookup, a pending proposal, or a different project.
export function projectRequest(question:string,previous?:ProjectChatTurn,last?:ProjectChatTurn,inTravel=false):{
  channel?:ChatChannel;methodPlan?:MethodPlan;reuse?:boolean;
}{
  if(previous)return {channel:previous.channel,methodPlan:previous.methodPlan};
  const prior=last?.status==='answered'&&!last.workspace&&!last.scope&&!last.quote&&!last.execution&&!last.briefMode&&
    knownMethod(last.methodPlan)&&outlineStage(last.methodPlan.stage)?{channel:last.channel,stage:last.methodPlan?.stage}:undefined;
  const route=routeRequest(question,undefined,prior);
  const trip=inTravel||last?.status==='answered'&&last.tripMode&&!last.scope&&!last.workspace&&!last.quote&&!last.materials?.length&&!last.execution;
  if(route.stage==='answer'&&trip&&pointDirections(intentText(question))&&route.channel==='briefing'&&
     planningTopic.test(intentText(question))&&!/汇报|工作|战略|产品|技术/.test(intentText(question)))
    return {channel:'travel',methodPlan:selectMethod(question,{...route,channel:'travel'},{mode:'consult'})};
  if(route.stage==='answer'&&travelRouteOutput(intentText(question),!!trip)&&(!route.channel||route.channel==='travel'||
     trip&&route.channel==='briefing'&&planningTopic.test(intentText(question))&&!/汇报|工作|战略|产品|技术/.test(intentText(question)))){
    return {channel:'travel',methodPlan:selectMethod(question,{...route,channel:'travel'},{mode:'plan'})};
  }
  if(route.stage==='answer'&&(!route.channel||route.channel==='travel')&&routeQuery(question))
    return {channel:'travel',methodPlan:selectMethod(question,{...route,channel:'travel'},{mode:'ideas'})};
  if(!route.channel&&route.stage==='answer'){
    const query=browseQuery(question);
    if(asksForPlaces(question)||query&&(last?.tripMode&&last.status==='answered'&&!last.scope&&!last.workspace&&
      !last.quote&&!last.materials?.length&&!last.execution))return {channel:'travel'};
  }
  const methodPlan=selectMethod(question,route);
  if(route.via==='context'&&methodPlan&&last?.methodPlan&&methodPlan.stage===last.methodPlan.stage)
    return {channel:route.channel,reuse:true,methodPlan:{...last.methodPlan,audience:methodPlan.audience??last.methodPlan.audience}};
  return {channel:route.channel,methodPlan};
}
