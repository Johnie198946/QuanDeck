/** Keep order stable for existing capture drafts. */
export const studioIntents=[
  {label:'记下灵感',hint:'从一张白纸开始',kind:'灵感笔记',placeholder:'写下一闪而过的想法…'},
  {label:'做研究报告',hint:'从数据到结论',kind:'研究报告',placeholder:'你在研究什么？已有哪些数据或资料？'},
  {label:'规划旅行',hint:'从想法到出发',kind:'旅行手册',placeholder:'想到哪里，想怎么玩？时间、兴趣或一张照片里的地点都可以…'},
  {label:'准备工作汇报',hint:'从进展到下一步',kind:'工作汇报',placeholder:'告诉我做了什么、进展和需要协调的事…'}
] as const;
export const noteFormats=studioIntents.map(o=>o.kind).filter(kind=>kind!=='旅行手册');
