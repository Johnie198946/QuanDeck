import { emptyCanvasMethod } from './canvasMethod';
import {
  NODE_HEIGHT, NODE_WIDTH, type CanvasIdea, type InspirationBoard,
  type InspirationNode, type NodeCapability, type NodeConfiguration,
} from './inspirationCanvas';

interface TravelStep {
  title: string;
  capability: NodeCapability;
  component: string;
  detail: string;
  input: string;
  output: string;
  standard: string;
  sourceSection: string;
  column: number;
  row: number;
}

const steps = {
  intent: {
    title: '旅行期待', capability: 'plan', component: '路线规划',
    detail: '先写下最想体验的事，再补会影响安排的条件。',
    input: '目的地、想看的画面、已有预订',
    output: '本次期待、可用天数、同行与行李条件',
    standard: '区分已确认条件与待问事项。只询问会改变选择的问题。',
    sourceSection: '先看心动画面 再轻问期待', column: 0, row: 1,
  },
  discover: {
    title: '候选与收藏', capability: 'research', component: '资料检索',
    detail: '展开周边候选，用当季实景图和具体体验帮助取舍。',
    input: '旅行期待、出行季节、用户提供的线索',
    output: '注明来源的地点影集、用户收藏清单',
    standard: '主动补查当地案内与实访资料。保留来源、季节与收藏状态。',
    sourceSection: '先做加法 再让用户收藏', column: 1, row: 1,
  },
  map: {
    title: '地图与分日', capability: 'plan', component: '路线规划',
    detail: '核对收藏点的真实位置和相互交通，决定日期与住宿区域。',
    input: '收藏、往返边界、出行天数',
    output: '分日方向、住宿区域、值得保留或舍弃的地点',
    standard: '按门到门耗时比较可行路线，给出取舍，待用户选定。',
    sourceSection: '发现和总体分日', column: 2, row: 1,
  },
  hotel: {
    title: '酒店', capability: 'hotel', component: '比较筛选',
    detail: '按预算、位置和温泉偏好比较同日期、同人数的房型。',
    input: '住宿区域、入住日期、人数、行李与住宿偏好',
    output: '备选房型、含餐总价、预订入口及待确认事项',
    standard: '核实房态、实景图、天然温泉与普通浴场、接送及最晚入住。分清候选、已选与已订。',
    sourceSection: '城市酒店承接休息与次日出发', column: 3, row: 1,
  },
  visits: {
    title: '游玩与交通', capability: 'plan', component: '路线规划',
    detail: '从当晚酒店倒推返程，再安排游玩、寄存和换乘。',
    input: '分日地点、酒店位置、接驳与入住截止',
    output: '逐段交通、可用游玩时间、正常及最晚返回方案',
    standard: '核实旅行日班次、末班和行李路径，预留连续的自由活动时间。',
    sourceSection: '先保证玩得从容 再安排交通与最晚返回', column: 4, row: 0,
  },
  meals: {
    title: '餐食与预约', capability: 'research', component: '资料检索',
    detail: '先核房价含哪些餐，再沿当天路线补齐缺餐。',
    input: '酒店含餐方案、饭点、当天路线与饮食偏好',
    output: '缺餐时段、沿途备选、价格与预约状态',
    standard: '核对营业、末单与实际座位；固定晚餐必须能赶上。',
    sourceSection: '明确订含早还是不含早', column: 4, row: 2,
  },
  review: {
    title: '整程复核', capability: 'check', component: '检查确认',
    detail: '把交通、饭点、费用和预约放在一起，检查冲突与兜底。',
    input: '逐日安排、入住与晚餐截止、费用和已确认预订',
    output: '费用总账、风险清单、可执行的备选和需要用户决定的取舍',
    standard: '改酒店或改日期后复查所有受影响的日程。末班、晚餐和入住要能逐段衔接。',
    sourceSection: '检查风险与兜底', column: 5, row: 1,
  },
  deliver: {
    title: '主表与每日详情', capability: 'plan', component: '整理输出',
    detail: '把确认后的方案写进同一份行程主表和逐日详情。',
    input: '已选方案、导航、预订凭据、风险与备选',
    output: '行程主表、每日详情、预算与来源',
    standard: '日期、酒店、餐食、导航与费用一致；未核实项清楚标出。',
    sourceSection: '交付完整主表及每日详情', column: 6, row: 1,
  },
} satisfies Record<string, TravelStep>;

type StepKey = keyof typeof steps;
const connections: [StepKey, StepKey, string, string][] = [
  ['intent', 'discover', '出行期待', '依据本次期待去找景点与体验，保留用户没有提到的周边候选。'],
  ['discover', 'map', '收藏地点', '把收藏地标在地图上，按相互交通、停留时间与季节决定取舍。'],
  ['map', 'hotel', '日期与区域', '在分日选定的区域，按真实入住日期、人数及房型查房。'],
  ['hotel', 'visits', '接驳与入住', '用酒店接送、寄存与最晚入住时间倒推当天游玩与返回。'],
  ['hotel', 'meals', '含餐与饭点', '依据所选房型含餐及开餐时段，决定哪些餐需外食或预约。'],
  ['visits', 'review', '交通与时窗', '核对换乘、步行、末班及旅馆前台截止能否连续衔接。'],
  ['meals', 'review', '预约与餐费', '将实际饭点、预约状态及费用纳入逐日时间表和总账。'],
  ['review', 'deliver', '确认的方案', '将用户确认的取舍同步到主表及受影响的每日详情，保留风险和备选。'],
];

function stepIdea(step: TravelStep): CanvasIdea {
  return {
    title: step.title, detail: step.detail, origin: 'manual',
    method: {
      component: step.component, input: step.input, output: step.output, standard: step.standard,
      quote: step.sourceSection, sourceTitle: '行前规划方法与验收标准',
    },
  };
}

export function createHotelIdea(): CanvasIdea {
  return stepIdea(steps.hotel);
}

export function createHotelConfiguration(): NodeConfiguration {
  return { capability: 'hotel', onsen: 'prefer' };
}

/** Each use makes an independent sketch, with no trip, quote or reservation prefilled. */
export function createJapanTravelWorkflow(): InspirationBoard {
  const ids = new Map<StepKey, string>();
  const nodes: InspirationNode[] = [];
  for (const key of Object.keys(steps) as StepKey[]) {
    const step = steps[key];
    const noteId = crypto.randomUUID();
    ids.set(key, noteId);
    nodes.push({
      noteId, x: 64 + step.column * (NODE_WIDTH + 108), y: 64 + step.row * (NODE_HEIGHT + 56),
      idea: stepIdea(step),
      ...(key === 'discover' && {methodCall:{...emptyCanvasMethod('google-search'), query:'奈良井宿 観光案内 観光協会', output:'当地案内名称、官方来源、开放时间及值得收藏的地点'}}),
      ...(key === 'visits' && {methodCall:{...emptyCanvasMethod('google-transit'), origin:'大阪站，日本', destination:'京都站，日本', output:'按地图显示的日期和出发时段列出公共交通线路、发到时刻、换乘站及耗时'}}),
      configuration: key === 'hotel' ? createHotelConfiguration() : { capability: step.capability },
    });
  }
  const links = connections.map(([from, to, label, detail]) => ({
    id: crypto.randomUUID(), from: ids.get(from)!, to: ids.get(to)!, label,
    detail,
    reverseDetail: '',
  }));
  const guideId = crypto.randomUUID();
  nodes.push({
    noteId: guideId, x: 64, y: 64,
    idea: { origin: 'manual', title: '奈良井宿官方案内', detail: '观光协会发布的地图与当地案内，可替换为这次旅行的资料。' },
    dataset: {sources:[{id:crypto.randomUUID(),kind:'link',url:'https://www.naraijuku.com/map/'}]},
  });
  links.push({ id:crypto.randomUUID(), from:guideId, to:ids.get('discover')!, label:'官方案内', detail:'阅读协会资料下载页，查找适用的案内名称和原版入口。', reverseDetail:'' });
  return { nodes, links };
}
