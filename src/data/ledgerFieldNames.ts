/** Scalar names have stable keys in exports. Metrics are repeatable and keep
 * units, baseline and observations separate from the expected value. */
export const fieldGroups=[
  ['背景与边界',[
    ['problem','业务问题'],['trigger','启动原因'],['audience','服务对象'],['baseline','现状'],
    ['partners','协作方'],['inScope','范围内'],['outOfScope','范围外'],
  ]],
  ['目标与交付',[
    ['outcome','预期变化'],['deliverable','交付物'],['format','交付格式'],['acceptance','验收口径'],
    ['reviewer','验收人'],['milestone','里程碑'],['due','时间窗口'],
  ]],
  ['资源与约束',[
    ['resources','可用资源'],['budget','预算上限'],['dependency','外部依赖'],['constraints','限制条件'],
    ['risk','风险'],['assumptions','待核实假设'],['privacy','使用边界'],
  ]],
  ['补充与变更',[
    ['requester','提出人'],['change','变更内容'],['reason','变更原因'],['impact','影响范围'],
    ['replaces','替代内容'],['evidence','核对依据'],['followup','待解决问题'],
  ]],
] as const;
export const fieldNames=new Map<string,string>(fieldGroups.flatMap<readonly [string,string]>(group=>group[1]));
export const metricNames={name:'指标',baseline:'基线',target:'目标值',unit:'单位',due:'截止',actual:'实测值',evidence:'数据来源'};
export type Metric=Record<keyof typeof metricNames,string>;
export const blankMetric=():Metric=>({name:'',baseline:'',target:'',unit:'',due:'',actual:'',evidence:''});
