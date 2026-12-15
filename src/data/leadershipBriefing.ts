export const briefingSections = [
  {
    title: '核心结论',
    question: '现在到底怎么样？',
    guidance: '先给总体判断，点明核心成果、目标达成情况和影响最大的阻塞点。',
    pages: '1页',
    weight: 10,
  },
  {
    title: '目标与背景',
    question: '为什么要做这件事？',
    guidance: '简述业务背景和痛点，界定本阶段要解决的问题、预期目标和成功标准。',
    pages: '1页',
    weight: 10,
  },
  {
    title: '进展与成果',
    question: '做成了什么？',
    guidance: '围绕关键里程碑交代任务进展，用同口径的前后数据或事实说明实际成果和业务价值。',
    pages: '3–4页',
    weight: 30,
  },
  {
    title: '分析与洞察',
    question: '发现了什么？',
    guidance: '解释实践发现和目标偏差，区分已验证的根因与待验证的假设，指出潜在机会和可复用的经验。',
    pages: '2–3页',
    weight: 25,
  },
  {
    title: '后续行动',
    question: '接下来怎么做？',
    guidance: '说明工作方向，按优先级将关键问题逐一对应到任务、责任人、时间节点和预期产出。',
    pages: '1–2页',
    weight: 15,
  },
  {
    title: '决策与支持',
    question: '需要我做什么？',
    guidance: '区分团队可自行解决和待领导拍板的事项，比较备选方案，给出推荐理由、资源诉求和推迟决策的影响。',
    pages: '1页',
    weight: 10,
  },
];

export function briefingSchedule(innovation = false) {
  const schedule = briefingSections.map(section => ({...section}));
  if (innovation) {
    const [, , progress, insights] = schedule;
    [progress.weight, insights.weight] = [insights.weight, progress.weight];
  }
  return schedule;
}

export const briefingAudiences = {
  executive: {label: '公司高层', focus: '战略价值、商业收益、投入产出、重大决策'},
  department: {label: '部门领导', focus: '目标达成、业务成果、跨部门协同、资源投入'},
  direct: {label: '直属领导', focus: '任务进度、执行质量、具体问题、下一步计划'},
  technical: {label: '技术领导', focus: '技术可行性、性能表现、方案取舍、技术风险'},
} as const;
export type BriefingAudience = keyof typeof briefingAudiences;

// Examples illustrate phrasing only. They must never appear in an empty project or count as evidence.
const examples = [
  '核心目标已达成，规模化推广仍有两个阻塞点。',
  '当前有三个业务问题，本阶段优先解决其中两个。',
  '接入周期从 5 天缩短至 1 天。',
  '试点发现业务接入成本是推广的主要瓶颈。',
  '下阶段优先降低接入成本，月底完成验证。',
  '建议选方案 A，需协调两个部门共同参与。',
];

export function briefingInstructions(audience: BriefingAudience = 'department', innovation = false): string {
  const {label, focus} = briefingAudiences[audience];
  return [
    '仅工作汇报（briefing）采用以下阶段性业务汇报标准，适用于项目、阶段性工作和专项业务汇报。',
    '面向' + label + '，优先说明' + focus + '。',
    'body 用 Markdown，按顺序原样使用下面六个二级标题，每节必须有正文。括号中的页数和占比是 20 分钟汇报的篇幅建议，无需写进标题。',
    '例句仅示范写法，严禁把示例当作项目事实。重要判断就近引用资料编号。资料不足时标明缺口和核实建议，不虚构数据、责任人、日期或已达成的共识。',
    ...briefingSchedule(innovation).map(({title, question, guidance, pages, weight}, i) =>
      '## 0' + (i + 1) + ' ' + title + '\n' +
      '（' + pages + '，' + weight + '%）' + question + guidance + '例句「' + examples[i] + '」'),
    '材料充足时，「进展与成果」「分析与洞察」「后续行动」可按建议页数用 ### 三级标题划分可直接演示的分主题小节。每页一个判断和相应证据，材料不足时不要凑页。',
    (innovation ? '本次按创新型业务汇报，' : '本次按标准权重分配篇幅。若材料涉及 AI LAB、TokenOps 等创新型业务，在建议篇幅内') +
      '加重「分析与洞察」篇幅，精简任务明细。对照原假设和验证结果，说明哪些判断成立、哪些被推翻、是否值得继续投入以及下一阶段的验证条件。',
    '详细技术原理、原始数据、测试报告和任务台账如有需要放在文末独立的「## 附录」中。',
    '交付前自查五项。结论能否直接读懂？证据能否支撑每项重要判断？洞察能否解释原因？行动能否覆盖每个关键问题？决策是否明确区分自行解决与需领导拍板的事项？无待决事项时据实说明。',
  ].join('\n');
}

const sectionIndex = new Map<string, number>(briefingSections.map(({title}, index) => [title, index]));
const heading = /^ {0,3}#{1,2}[ \t]+(.+)/;
const ordinal = /^[（(]?(?:\d+|[一二三四五六七])[）)、.．]?\s*/;

function content(lines: string[]): string {
  // Preserve the indentation of code and the spaces that indicate Markdown hard breaks.
  let start = 0, end = lines.length;
  while (start < end && !lines[start].trim()) start++;
  while (end > start && !lines[end - 1].trim()) end--;
  return lines.slice(start, end).join('\n');
}

export function splitBriefing(body: string) {
  const intro: string[] = [];
  const sections = briefingSections.map((): string[] => []);
  const appendix: string[] = [];
  let current = intro;
  let fence = '';
  for (const line of body.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
    } else if (marker) {
      fence = marker[1];
    } else {
      const title = heading.exec(line)?.[1].trim().replace(/#+$/, '').trim()
        .replace(/^\*\*|\*\*$/g, '').replace(ordinal, '').replace(/^\*\*/, '');
      if (title) {
        const index = sectionIndex.get(title);
        const next = title === '附录' ? appendix : index === undefined ? undefined : sections[index];
        if (next) {
          current = next;
          if (current.length) current.push('');
          continue;
        }
      }
    }
    current.push(line);
  }
  return {intro: content(intro), sections: sections.map(content), appendix: content(appendix)};
}

export function isCompleteBriefing(body: string): boolean {
  return splitBriefing(body).sections.every(section => section.trim().length > 0);
}
