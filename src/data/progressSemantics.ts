import {mentionedDay} from './noteTodoDue';

// Classify what has changed, separately from whose work it might belong to.
// A reply answers "waiting for a response", not "waiting for approval".
const transitions=[
  {
    kind:'availability',
    result:/有(?:时间|空|档期)[了啦]|(?:腾|空|挤|抽)出(?:了(?:时间|空档|档期)|(?:时间|空档|档期)[了啦])|(?:时间|档期|时段)(?:已(?:经)?)?(?:定下来|确定|确认|敲定|空出来|腾出来)[了啦]|(?:能|可以)抽(?:身|空)了|(?:现在|终于)?方便了|(?:排期|时间)定了/u,
    pending:/(?:看|等|待|问|协调|取决于|还没|尚未)[^,。;!\n]{0,10}(?:时间|档期|有空|空档|方便)|(?:时间|档期)[^,。;!\n]{0,5}(?:未定|没定|没确认|待定|待确认|再定|再安排)|抽不开身|还没空|没时间|时间不合适/u,
    reason:'之前在等时间',
  },
  {
    kind:'approval',
    result:/(?:同意|批准|点头|拍板|松口|批下来|通过)[了啦]|(?:已获|已拿到)批准/u,
    pending:/(?:等|待|还没|尚未)[^,。;!\n]{0,10}(?:同意|批准|审批|点头|拍板|批复|签字)|审批中/u,
    reason:'之前在等审批',
  },
  {
    kind:'response',
    result:/(?:回复|答复|回信|回消息|回电话|回电|有回音)[了啦]/u,
    pending:/(?:等|待|还没|尚未)[^,。;!\n]{0,10}(?:回复|答复|回信|回消息|回电话|回电|消息|回音)/u,
    reason:'之前在等回复',
  },
  {
    kind:'arrival',
    result:/(?:已经|刚刚?)?(?:抵达|到场|到齐|到现场|到了现场|到位)[了啦]|(?:已经|终于)到了/u,
    pending:/(?:等|待|还没|尚未)[^,。;!\n]{0,10}(?:到场|抵达|到位|到现场|过来|到齐)|(?:才到|到场后|到齐后|到了再)/u,
    reason:'之前在等到场',
  },
] as const;
type Change=typeof transitions[number];
const person=/老板|领导|上司|上级|老总|客户|甲方|乙方|供应商|厂商|同事|负责人|馆长|老师|经理|主任/u;
const pronoun=/(?<!其)他们?|她们?|对方|那边/u;
const activities=[
  new RegExp('演示|展示|汇报|过目|想看|(?:给|让)(?:'+person.source+'|'+pronoun.source+'|大家)(?:看看?|瞧瞧?)','u'),
  /开会|见面|面谈|碰面|会面|会议/u,
  /到访|来访|拜访|调研|参观/u,
  /评审|审稿|走查|审核/u,
];
const prospective=/预计|估计|暂定|准备|打算|计划|希望|想看|争取|才能|最早|最快|待安排/u;
const closed=/不再需要|已取消|取消了|已结束|结束了|已(?:经)?完成|完成了|已(?:经)?(?:演示|汇报|展示)(?:过|完|了)|无需再/u;

function roleOf(text:string){
  const name=person.exec(text)?.[0];
  return name&&/^(老板|领导|上司|上级|老总)$/u.test(name)?'上级':name;
}
function concepts(text:string){
  return {role:roleOf(text),activity:activities.find(a=>a.test(text))};
}

/** Constant work with respect to the library size, including while typing. */
export function continuationSignal(text:string){
  if(text.length>240||!/[了啦已]/u.test(text)||!person.test(text)&&!pronoun.test(text))return;
  // An assumed or denied result does not resolve the earlier dependency.
  if(/如果|假如|要是|假设|倘若|万一|并未|还没|尚未|(?:没(?:有)?|不再|不|未)(?:有?时间|有?空|有?档期|方便|同意|批准|通过|点头|回|答复|到场|抵达)/u.test(text))return;
  return transitions.find(rule=>rule.result.test(text));
}

/** Keep new subject names for the regular lookup. Only a statement with an
 * implicit subject can fall back to resolving a prior dependency. */
export function continuationSubject(text:string,change:Change){
  let subject=text.replace(change.result,' ');
  for(const activity of activities)subject=subject.replace(activity,' ');
  return subject.replace(person,' ').replace(pronoun,' ')
    .replace(/可以|安排|终于|现在|已经|时间|刚刚|那边|这次|这下|能够|继续|一下|有空|腾出|档期|这边|下个(?=周|星期|礼拜)|那天|咱们|推进|进行|搞定|按原计划|这件事|之前的|接下来/gu,' ')
    // A fragment consisting solely of auxiliaries and particles (e.g.
    // 能让, 能做个) carries no new subject. Keep entire names intact.
    .replace(/\p{Script=Han}+/gu,word=>/^[再也就能让可以来去做给把为个一了的下上这那件事它都啦吧好]+$/u.test(word)?' ':word);
}

export function progressChange(text:string,change:Change,writtenOn:string){
  return {...concepts(text),change,day:mentionedDay(text,writtenOn),reference:pronoun.test(text)};
}
export type ProgressChange=ReturnType<typeof progressChange>;

/** Compare only the latest authored update and its stated next step. Resolve
 * an estimate in the clause it belongs to, not the first date in the message. */
export function pendingCondition(text:string,change:Change){
  if(!person.test(text)&&!activities.some(a=>a.test(text)))return;
  // Keep the original characters so the matched clause can be quoted.
  const clauses=text.split(/[,，。;；!！\n]/u).reverse();
  for(const clause of clauses){
    if(closed.test(clause)||change.result.test(clause))return;
    const waiting=change.pending.test(clause);
    if(!waiting&&!(change.kind==='availability'&&prospective.test(clause)))continue;
    const {role,activity}=concepts(clause);
    // A forecast needs its own activity. An earlier sentence may concern
    // another event on the same day, even when the same person is involved.
    if(!waiting&&!activity)return;
    return {clause,waiting,role:role??roleOf(text),activity:activity??activities.find(a=>a.test(text))};
  }
}
