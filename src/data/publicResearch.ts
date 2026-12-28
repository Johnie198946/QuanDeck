import type {CollaborationSubmission} from './collaboration';
import type {Snapshot} from './types';

/** Only public, read-only research within the user's original assignment can run in the background. */
export type PublicResearch = {state:'queued'|'sending'|'sent'|'interrupted'|'exhausted'};

function researchTopic(text:string): 'photos'|'flights'|undefined {
  if (/(?:照片|配图|地点图片)/u.test(text) && /(?:地点|站点|景点|行程|路线|POI)/iu.test(text)) return 'photos';
  if (/(?:航班|机票|票价|比价)/u.test(text) && /(?:等待|等候|交回|未查|未核|待查|待核|补核|查询|补入|重叠|未返回|缺少|待补)/u.test(text)) return 'flights';
}

export function gapStatements(gaps:string[]) {
  return gaps.flatMap(gap=>gap.split(/[；;。\n]+|[，,](?=\s*(?:另外|同时|还有|以及))/u).map(part=>part.trim()).filter(Boolean));
}

export function researchableGaps(goal:string, gaps:string[]) {
  if (!gaps.length || /(?:不要|禁止|不允许|不得|不可)(?:上网|联网|搜索|外查)|仅(?:限|使用)(?:所给|所附|本地)资料/iu.test(goal)) return [];
  return gapStatements(gaps).filter(gap=>{
    if (needsUserDecision(gap)) return false;
    const kind=researchTopic(gap);
    return kind==='photos' ? /(?:旅行|行程|路线|旅游|地点|导览|景点|配图|照片)/u.test(goal) :
      kind==='flights' && /(?:航班|机票|航空|飞往|飞日本|飞大阪|机场|票价)/u.test(goal);
  });
}

export function needsUserDecision(gap:string) {
  return /(?:用户|人工|你|您|旅客|本人).{0,8}(?:决定|选择|提供|同意|确认|授权|许可)|(?:需要|等待|请输入).{0,7}(?:密码|凭证|验证码|授权|付费|付款)|(?:返程机场|出发日期|同行人数|预算|个人偏好).{0,4}(?:待定|未定|待确认|未确认)|私人照片|个人照片|身份证|护照/u.test(gap);
}

export const tripFlightInstructions=[
  '用户允许联网查票时，可优先使用已连接的 Trip.com 官方 MCP（trip 的 search_flights 或官方插件），按源端工具说明调用。只传公开查询条件，不传笔记、身份、联系方式或订单，不下单。',
  '以工具实际参数为准。公共服务按 route 填 IATA，dates 填出发和返程日期范围，tripType 为 OW 或 RT。传入 passengers、cabin 和 filters.nonstopOnly。未列出 search_flights 时不要调用或重试。',
  '核对实际机场、当地日期时间、直飞要求和去返程。每个方案单列在 quandeck-travel 的 flights 卡里。MCP 票价是缓存参考价，在该项标 source 为 trip-mcp，只填 referenceFare（price、currency、priceBasis 写明 Trip.com 缓存和人数口径、sourceUrl 用返回的公开 HTTPS 页面），不当成实时可订总价。无公开链接时只保留可核实的时刻。不要编造网址或转发会话链接。',
  '明确未配置时可说明「Trip.com MCP 未接入」，不要自行安装。服务未开放 search_flights、网络错误、权限或无匹配航班不等于未配置。尊重用户指定的来源和联网范围。'
].join('');
export const flightBrowserInstructions='仅当用户需要查询机票、航班选择或核价时，'+tripFlightInstructions+'需要核价或补充班次时，请使用浏览器打开航空公司或订票网站，按指定日期、航线、人数、舱等操作查询并展开当天结果，逐班核对含税价、币种、计价口径、查询时间和来源链接。等结果列表的价格加载，未核实最终总价也请保留对应班次的网页参考价。按页面币种区分日元和人民币，未说明人数口径时写网页展示价，不自行乘人数。不要使用 Agent Reach 代替浏览器查价，不能把搜索摘要、时刻表或日历起价当成具体航班报价。浏览器不可用、需要授权或未能取得票价时，说明原因和未覆盖的航线，保留已查到的班次。无需定位时手动输入城市，不代授权、不下单。遵守用户指定的查询范围和联网限制。';

export const lookupInstructions='本任务范围内的公开资料由你自行查证。地点缺实景照片时，优先用 ego lite（先运行 ego-browser skill 读取本机用法）打开地点官网或有明确使用许可的图库，核对地点、图像地址和来源，选可展示的照片，附上来源或署名；不要用生成图冒充实景。'+flightBrowserInstructions+'其他任务也在查同一条信息时，直接查证，不要等待或预订。若来源不可用，换一个公开来源尝试后，写明具体哪项仍未找到、查过哪里。只在确实需要用户提供个人信息、作决定或授权时提问。';

export function plainDeliveryIssue(raw:string) {
  const text=raw.trim();
  if (!text) return text;
  if (/already has an active writer|THREAD_BUSY/iu.test(text)) return '原会话还在处理上一条请求。等它结束后，可以在这项任务里继续。';
  if (/planCheck|WORKBENCH_CRITERIA_REQUIRED|验收方案执行记录/u.test(text)) return 'Agent 还没说明它核对过哪些要求、查到了什么。可以让它把核对结果补进成果。';
  if (/sourceIds|REFERENCE_INVALID|SOURCE_NOT_IN_CONTEXT/u.test(text)) return '有一处引用还无法对应到这项任务的资料。需要 Agent 重新核对出处。';
  if (/STALE_CLAIM|SCOPE_MISMATCH|VERSION_CONFLICT|REVIEW_TARGET_STALE/u.test(text)) return '任务或成果已经更新，请打开最新一版查看。';
  if (/SCHEMA_INVALID|idempotencyKey|structured submission|PAYLOAD_TOO_LARGE/u.test(text)) return '这次回复没能保存为正式成果。原回复还在任务记录里，可以让 Agent 重新提交。';
  if (/Error invoking remote method|^Error:|\n\s+at\s+/u.test(text)) return '这次操作没有成功。请在任务里重试，已有成果仍可查看。';
  if (researchTopic(text)==='photos' && /(?:暂缺|缺少|占位|待补|缺图)/u.test(text)) {
    const count=text.match(/(\d+)\s*(?:个|处|张)/u)?.[1];
    if (count && /\d+\s*(?:个|处)\s*(?:地点|景点|站点)/u.test(text)) return '行程里还有 '+count+' 个地点没有照片。';
  }
  if (researchTopic(text)==='flights' && /(?:对方|比价任务|task-[\w-]+)/u.test(text) && /(?:待|未|等|重叠)/u.test(text)) {
    const subject=text.match(/^([^，。：；、\n]{1,40}?)(?=航班|航线|与同项目|与 task-)/u)?.[1]?.trim();
    return (subject && !/task-|UUID/iu.test(subject) ? subject+'航线' : '这部分航班')+'还没有核对完，这一版缺少相应的查询结果。';
  }
  return text.replace(/\b(?:task|submission|session|artifact-version|run|context)-[a-f\d]{8}-[a-f\d-]{27,}\b/giu, match=>match.startsWith('task-')?'另一项任务':'相关记录')
    .replace(/\b(?:result\.payload\.)?unresolved\b/g,'未完成事项').replace(/\bcriterionChecks\b/g,'逐项核对结果');
}

export function publicResearchStatus(snapshot:Snapshot, sub?:CollaborationSubmission) {
  if (!sub?.publicResearch || !sub.runId) return;
  const sessionId=snapshot.collaboration?.runs[sub.runId]?.sessionId;
  const session=sessionId ? snapshot.sessions[sessionId] : undefined;
  const state=sub.publicResearch.state;
  if (state==='exhausted') return 'Agent 又查了一次，以上内容仍未核实。你可以按现状验收。';
  if (state==='interrupted' || session && ['paused','failed','cancelled','archived'].includes(session.status)) return '补查已中断。你可以先验收已有内容，也可以在任务里要求继续。';
  if (state==='queued') return '已安排 Agent 继续补查。你可以先验收这一版。';
  if (session?.status==='waiting_permission') return '补查需要工具授权。你可以在任务面板查看请求，也可以先验收这一版。';
  if (state==='sending') return '正在向原 Agent 发送补查要求。你可以先验收这一版。';
  return session?.status==='waiting_reply' ? '补查要求已送达，尚未收到新版成果。你可以先验收这一版。' : 'Agent 正在补查，已有内容可以先验收。';
}
