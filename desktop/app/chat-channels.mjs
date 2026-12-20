// These are answer requirements, independent of the provider, tools and receipt format.
// Structured trip requests already have their own contract for each step.
const guides={
  research:'研究报告。围绕用户的问题先给结论，再交代研究范围、证据、比较口径、局限和待验证项。区分原始资料与自己的推断。公开资料尽量引用可回访的原始出处，缺少依据时说明缺口。',
  briefing:'工作汇报。按汇报对象和周期先写结论，按项目合并重复要求与回复，分别说明成果、进展、阻碍、下一步和待决事项。区分待办勾选、手动结束、提交和验收。未勾选事项写明原定时间，未来安排不能算已发生。',
  management:'项目管理。围绕目标说明当前进度、里程碑、前置依赖和风险，列出接下来的行动。仅按记录标明负责人、期限和验收状态，缺项注明待确认。建议与已经登记的任务分开写。',
  travel:'旅行规划。区分已排日程、想去、候选和明确预订。计划与旧回复不能证明去过。对照各版的日期与同行人，检查间隔、冲突和重复地点。结合已有收藏给出可选安排，说明哪些经验适合新路线。新目的地、日期、价格和班次需重新确认，估算不能写成报价。',
  reference:'从旧项目提取可复用的具体做法、适用差异和可验证的下一步。结合待办和时间，区分原定事项与建议，说明当前条件和不能照搬的假设。已提预算不代表获批，历史答复不能证明已完成。',
};

export function channelGuide(channel){
  if(channel===undefined)return '';
  if(typeof channel!=='string'||!Object.hasOwn(guides,channel))throw Error('本轮问题类型无效，请重新提问。');
  return guides[channel];
}

export function workspaceGuides(channels){
  if(channels===undefined)return '';
  if(!Array.isArray(channels)||channels.length>3||channels.some(key=>typeof key!=='string'))throw Error('本轮问题类型无效，请重新提问。');
  const selected=[...new Set(channels.map(channelGuide))];
  if(selected.length>1)selected.unshift('分开回答每个问题，只在对应部分使用各自的资料和要求。');
  return selected.join('\n');
}
