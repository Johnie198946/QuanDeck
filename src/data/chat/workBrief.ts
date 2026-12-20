import type {Citation,Reading} from './catalog';
import {citation,distinct,insight,label,paragraphs,plain,section,short} from './evidenceText';

function point(r:Citation){
  const t=r.target;
  if(t.page==='notes'&&t.todoId)return t.id+':'+t.todoId;
  if(t.page==='projects'&&t.taskId)return [t.id,t.taskId,t.itemId].join(':');
  return r.note||r.id;
}
const ms=(r:Citation)=>r.eventTime||Date.parse(r.date)||0;
const when=(r:Citation)=>r.date.slice(5).replace('-','/');
const title=(r:Citation)=>[r.projectName&&r.projectName!==r.title&&short(r.projectName,36),label(r,85)].filter(Boolean).join(' · ');
const activity=/^(?:正在(?:搜索|读取|查看|执行|调用|运行|生成|分析|编辑|处理|加载|协调|检索|整理资料)|已启动|已开始执行|Agent |搜索网页|读取文件|开始执行)/;

/** Group by task or todo, never by a shared title. Evidence may contain both earlier obstacles and a later resolution. */
export function workBrief({matches:rows,summary,query}:Reading){
  const cite=citation(rows);
  const pick=(...kinds:string[])=>rows.filter(r=>kinds.includes(r.status||''));
  const recent=(list:Citation[])=>distinct([...list].sort((a,b)=>ms(b)-ms(a)),point);
  const status=recent(pick('done','accepted','manual','submission','waiting','block','revision','cancelled','reopened','discarded','withdrawn','failed'));
  const changes=(...names:string[])=>status.filter(r=>names.includes(r.status||''));
  const extra=(r:Citation,n=70)=>{
    const text=insight(r,n);
    return text?'。'+text:'';
  };
  const progress=recent(pick('progress').filter(r=>insight(r)&&!insight(r).split(' · ').some(s=>activity.test(s))));
  const done=changes('done','accepted').slice(0,9).map(r=>{
    const p=progress.find(v=>point(v)===point(r));
    const what=r.status==='accepted'?'验收通过':r.target.page==='notes'?'已勾选':'标记完成';
    return when(r)+' '+what+' · '+title(r)+extra(r,60)+(p?'。'+when(p)+' 进展 · '+insight(p,76):'')+' '+cite(r,p);
  });
  const discussions=recent(pick('reply').filter(r=>insight(r)&&!activity.test(insight(r))));
  const byProject=new Map<string,Citation[]>();
  for(const r of changes('manual')){
    const k=r.projectName||'任务';
    byProject.set(k,[...byProject.get(k)||[],r]);
  }
  const manual=Array.from(byProject,([project,items])=>plain(project)+' · '+items.slice(0,6).map(r=>{
    const p=progress.find(v=>point(v)===point(r));
    const example=!p&&discussions.find(v=>point(v)===point(r)&&/建议|方案|候选|条件|提议|待确认|待核实/.test(insight(v))&&!/已隐藏|已更新为|场景图片/.test(insight(v)));
    return label(r,40)+(p?'（记录进展 · '+insight(p,72)+'）':example?'（历史回复 · '+insight(example,72)+'）':'')+' '+cite(r,p,example||undefined);
  }).join('、')
    +(items.length>6?'等 '+items.length+' 项':''));
  const ended=new Set(status.map(point));
  const pending=recent(pick('open')).sort((a,b)=>(a.due||'~').localeCompare(b.due||'~'));
  const joined=new Set([...ended,...pending.map(point)]);
  const replies=discussions.filter(r=>!ended.has(point(r))&&!!insight(r));
  const current=progress.filter(r=>!joined.has(point(r))&&!replies.some(v=>point(v)===point(r)));
  const detail=(r:Citation)=>(r.status==='reply'?when(r)+' 历史回复 · ':'')+title(r)+extra(r,123)+' '+cite(r);
  const changedNotes=distinct(pick('note','idea').filter(r=>{
    const text=insight(r);
    return text.length>=14&&!/^(?:日程待办|未命名)/.test(r.title)&&!rows.some(v=>v.note===r.note&&['open','done'].includes(v.status||''));
  }),r=>r.note||r.title);
  const notices=changes('block','revision','waiting','reopened','failed','cancelled','discarded','withdrawn');
  const tasks=distinct(pick('created','started','plan','milestone','request','repair','closed')
    .filter(r=>!joined.has(point(r))&&![...current,...replies].some(v=>point(v)===point(r))),point);
  const follow=pending.slice(0,10).map(r=>{
    const due=r.due,late=due&&query.period&&due.slice(0,10)<query.period.end;
    const p=progress.find(v=>point(v)===point(r));
    return (due?(late?'原定 ':'')+due+' · ':'')+label(r,111)+(p?'。'+when(p)+' 进展 · '+insight(p,90):'')+' '+cite(r,p);
  });
  const blocks=[
    section('已完成与验收',done),
    done.length>0&&changes('done').some(r=>r.target.page==='notes')&&'勾选表示待办已关闭，相关评审结论与审批结果以原始记录为准。',
    section('手动结束，未验收',manual),
    section('已提交，待核对验收',changes('submission').slice(0,5).map(detail)),
    section('项目进展与讨论', [...current,...replies].slice(0,8).map(detail)),
    section('决定与判断',pick('decision').slice(0,5).map(detail)),
    section('补充研究与记录',changedNotes.slice(0,4).map(detail)),
    section('受阻、退回与状态变更',notices.slice(0,6).map(detail)),
    section('待跟进 · 截至报告期末未勾选',follow),
    section('计划与要求',tasks.slice(0,4).map(detail)),
  ];
  return paragraphs([summary,...blocks,!blocks.some(Boolean)&&section('记录',rows.slice(0,6).map(detail))]);
}

function recommendation(topic:string,focus:Citation,rows:Citation[]){
  const cite=citation(rows);
  const subject=label(focus,52);
  const context=topic+' '+subject+' '+insight(focus);
  const marketing=/获客|活动策划|营销|引流|伙伴活动|工作坊|workshop/i;
  if(marketing.test(context)){
    // A reminder to follow up is not a record of how an event was run.
    const material=rows.filter(r=>r!==focus&&r.status!=='waiting'&&marketing.test(r.title+' '+r.excerpt));
    const plan=material.find(r=>/场景|演示|demo|案例/i.test(r.excerpt));
    const limits=[focus,...material].find(r=>/不应预设|不能预设|尚未开放|仅限演示|尚不支持|未获批|只(能|是).{0,12}(?:展示|演示|demo)/i.test(r.excerpt));
    const limited=limits&&plain(limits.excerpt).split(/(?<=[。！？])|…+\s*/u).find(t=>/不应预设|不能预设|尚未开放|仅限演示|尚不支持|未获批|只能/.test(t));
    const review=material.find(r=>/转化|会后|线索|复盘|客户反馈|跟进客户/.test(r.excerpt));
    return [
      ...(limited?['先确认可公开范围。原记录提到“'+short(limited.replace(/^…\s*/,''),90)+'” '+cite(limits)]:[]),
      '先试一场小型活动。沿用「'+subject+'」里的思路，选一类客户和一个能现场验证的问题，用同一份邀请材料测试两个触达渠道。 '+cite(focus),
      '建议用 45 分钟验证需求，前 10 分钟收集问题，中间 20 分钟演示一个完整场景，最后 15 分钟请参与者描述自己的需求和验证条件。演示内容先经确认，不预设客户能注册或试用。'+(plan?' 可从「'+label(plan,38)+'」挑素材。 '+cite(plan):''),
      '会后 48 小时内按渠道记录到场人数、明确需求和约到下一次交流的人数。预约和商机分开统计，再根据每个有效预约的成本决定是否扩大。'+(review?' 对照「'+label(review,38)+'」复盘。 '+cite(review):''),
    ];
  }
  if(/价[格钱]|成本|报价|费用|预算/.test(context))return [
    '参考「'+subject+'」重建同口径对照表，列出规格、用量、时长、币种和来源日期。 '+cite(focus),
    '分别计算低、中、高用量，标出最影响总成本的一项。旧价格仅用于对照，先核实库存、有效期和附加费用再定预算。',
  ];
  if(/评审|调研|竞品|选型|方案|设计|研究/.test(context))return [
    '把「'+subject+'」中的关键判断改写成一个待验证问题。列出沿用方案与一个替代方案，用同一案例比较。 '+cite(focus),
    '评审前准备一页对照，包括证据日期、适用条件、差异和风险。评审时只确定取舍、负责人和复查日期。',
  ];
  return ['先从「'+subject+'」提取一项可验证的交付标准，标出这次改变的条件。 '+cite(focus),
    '先做一个最小样例，找一位实际使用者验收。记录通过项、分歧和下一次验证时间，再安排其余工作。'];
}

function nextSteps(rows:Citation[]){
  const cite=citation(rows);
  const open=distinct(rows.filter(r=>r.due&&r.status==='open').sort((a,b)=>a.due!.localeCompare(b.due!)),point);
  const deadlines=new Map<string,Citation[]>();
  for(const r of open.slice(0,6)){
    const day=r.due!.slice(0,10);
    deadlines.set(day,[...deadlines.get(day)||[],r]);
  }
  const simultaneous=[...deadlines].filter(([,items])=>items.length>1).map(([date,items])=>
    date+' 有 '+items.length+' 项待办。逐项核对交付内容和验收人，可以复用的证据只准备一份，分别确认完成状态。 '+cite(...items));
  return [...simultaneous,...open.slice(0,6).map(r=>{
    const action=/到场|现场|调研|访谈|考察/.test(r.title)?'事前列好待验证问题和验收条件，现场记录实测结果和负责人。':
      /评审|评议|评估/.test(r.title)?'先做一页评审稿，列明本轮需要决定的取舍、证据和未解决问题。':
      /案例|样板|客户|视频|演示|demo/i.test(r.title)?'用一个客户场景串起演示、对照材料和预期结果，先核对可展示范围。':
      /汇报|报告|总结/.test(r.title)?'把判断、证据和下一步分栏，向相关方核实后再交稿。':
      '先核实当前状态，补齐交付标准和下一步责任人。';
    return r.due+' · '+label(r,75)+' '+cite(r)+'\n  建议'+action;
  })];
}

export function workReference({matches:rows,query,summary}:Reading){
  const cite=citation(rows);
  const examples=rows.filter(r=>['memory','decision','answer','delivery','progress','note','task','review','plan','vault','clip'].includes(r.kind)
    &&insight(r).length>=8&&!/^(?:日程待办|未命名)/.test(r.title));
  const pool=examples.length?examples:rows;
  const top=distinct(pool,r=>r.project||r.note||r.id);
  const actionable=pool.filter(r=>/建议|关键|优先|判断|对照|验证|测试|比较|结论|需要|经验|下一步/.test(insight(r))
    &&!/更新为视觉|截图|查看附件|已隐藏|正在协调/.test(insight(r)));
  const head=actionable.find(r=>r.status==='reply'||r.kind==='decision'||r.kind==='memory')||actionable[0]||top[0];
  const prior=distinct([head,...top],r=>r.project||r.note||r.id).slice(0,6).map(r=>{
    const kind=r.status==='reply'?'历史回复':r.status==='accepted'?'曾验收通过':r.kind==='note'?'笔记':'记录';
    const quote=insight(r,118);
    return (r.date?r.date+' ':'')+kind+' · '+title(r)+(quote?'。'+quote:'')+' '+cite(r);
  });
  const caution=rows.filter(r=>r.kind==='review'&&['block','revision'].includes(r.status||'')).slice(0,2);
  return paragraphs([summary,section('这次可以怎么做 · 建议草案',recommendation(query.text,head,rows)),
    section('未勾选事项 · 原定时间与下一步建议',nextSteps(rows)),
    section('可复用的项目与笔记',prior),
    section('复用前检查原来的问题是否已解决',caution.map(r=>title(r)+' · '+insight(r,80)+' '+cite(r)))]);
}
