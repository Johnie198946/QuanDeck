// Templates are stable document identifiers. Persist the sentence and the chosen
// layout, never a generated preview or measured screen coordinates.
export const cardGroups = { trip: '旅行', research: '研究报告', work: '工作汇报', basic: '基础' } as const;
export type CardGroup = keyof typeof cardGroups;
export const templates = {
  visit: {
    group: 'trip',
    name: '游玩地点',
    tone: 'apricot',
    example: '2月6日上午到岚山游玩',
    hint: '地点、日期与时段',
  },
  day: {
    group: 'trip',
    name: '每日行程',
    tone: 'iris',
    example: '2月6日上午逛岚山竹林，中午在渡月桥散步，下午去金阁寺',
    hint: '分时段排列地点',
  },
  ticket: {
    group: 'trip',
    name: '航班机票',
    tone: 'blue',
    example: '2月5日搭 HX616，香港 02:40 飞大阪 07:15',
    hint: '起降地与航班时间',
  },
  stay: {
    group: 'trip',
    name: '住宿安排',
    tone: 'iris',
    example: '2月5日入住京都祇园的酒店，住 2 晚，想离八坂神社近一些',
    hint: '住处、晚数与偏好',
  },
  food: {
    group: 'trip',
    name: '餐饮计划',
    tone: 'honey',
    example: '2月5日中午在京都站附近吃午餐，想尝试汤豆腐',
    hint: '用餐地点与口味',
  },
  route: {
    group: 'trip',
    name: '路线串联',
    tone: 'blue',
    example: '关西机场 → 京都站 → 八坂神社',
    hint: '按顺序连接各站',
  },
  cost: {
    group: 'trip',
    name: '旅行预算',
    tone: 'rose',
    example: '交通 360 元，住宿 2200 元，餐饮 450 元',
    hint: '按币种汇总支出',
  },
  measure: {
    group: 'research',
    name: '数据对比',
    tone: 'blue',
    example: '单笔开户用时从 18 分钟降至 11 分钟，样本 40 笔',
    hint: '原值、现值与差额',
  },
  options: {
    group: 'research',
    name: '方案对照',
    tone: 'iris',
    example: '方案 A：到店核验，现场补材料；方案 B：线上预审，现场只需确认',
    hint: '并排比较备选方案',
  },
  sample: {
    group: 'research',
    name: '样本与口径',
    tone: 'apricot',
    example: '样本 40 笔开户记录，计时从提交材料到受理完成，不含排队时间',
    hint: '数量、范围与方法',
  },
  voice: {
    group: 'research',
    name: '访谈摘录',
    tone: 'rose',
    example: '客户回访：“要是出门前就知道少了哪份材料，我就不用再跑一趟。”',
    hint: '保留原话与说话人',
  },
  claim: {
    group: 'research',
    name: '结论与依据',
    tone: 'honey',
    example: '初步判断：预审能缩短到店时间。依据：试点中现场补件减少。待验证：高峰期是否也有效？',
    hint: '分清事实与推测',
  },
  verify: {
    group: 'research',
    name: '验证清单',
    tone: 'blue',
    example: '验证清单：统一计时起点；剔除中途离场样本；分别复核工作日和周末',
    hint: '逐项核对假设',
  },
  brief: {
    group: 'work',
    name: '项目回顾',
    tone: 'apricot',
    example: '开户体验优化：完成首轮试点，客户能在到店前核对资料。下一步：复核高峰时段用时。',
    hint: '日报 · 成果与下一步',
  },
  milestone: {
    group: 'work',
    name: '推进节点',
    tone: 'blue',
    example: '12月14日确认需求，12月16日完成试点，12月17日收集反馈',
    hint: '周报 · 项目时间线',
  },
  change: {
    group: 'work',
    name: '方案变化',
    tone: 'iris',
    example: '原计划现场核验，因为高峰期排队、客户多次往返，改为线上预审',
    hint: '周报 · 原因与新方案',
  },
  digest: {
    group: 'work',
    name: '交付与进展',
    tone: 'rose',
    example: '交付：首版开户指引；进展：试点扩展到两个网点；跟进：补充异常案例',
    hint: '月报 · 分组摘要',
  },
  accept: {
    group: 'work',
    name: '验收进度',
    tone: 'blue',
    example: '本月共 12 项，已验收 8 项，待复核 3 项，进行中 1 项',
    hint: '月报 · 数量与占比',
  },
  action: {
    group: 'work',
    name: '后续行动',
    tone: 'honey',
    example: '后续行动：回访两位客户；补齐对照样本；和网点确认试点时间',
    hint: '行动项与完成情况',
  },
  support: {
    group: 'work',
    name: '决策与支持',
    tone: 'rose',
    example: '需要支持：协调东区网点提供样本。待决策：是否扩大试点范围？',
    hint: '列出待拍板的问题',
  },
  memo: {
    group: 'basic',
    name: '想法摘记',
    tone: 'honey',
    example: '灵感：把客户进门前最常问的三个问题，做成一张卡片。',
    hint: '保留一句原话',
  },
  schedule: {
    group: 'basic',
    name: '日程记录',
    tone: 'blue',
    example: '12月18日下午和设计团队开评审会',
    hint: '日期与时段',
  },
  todo: {
    group: 'basic',
    name: '待办清单',
    tone: 'iris',
    example: '待办：核对回访表；整理访谈纪要',
    hint: '仅在笔记中勾选',
  },
} as const;
export type TemplateId = keyof typeof templates;
export const templateIds = Object.keys(templates) as TemplateId[];
export const isTemplate = (key: unknown): key is TemplateId =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(templates, key);
export const isChecklist = (id: TemplateId) => id === 'todo' || id === 'action' || id === 'verify';
