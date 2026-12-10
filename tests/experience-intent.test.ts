import assert from "node:assert/strict";
import {
  classifyExperienceIntent,
  equivalentExperienceRule,
  experienceSearchTerms,
  matchExperienceHint,
} from "../src/data/experienceIntent";

const kinds = (text: string, context?: Parameters<typeof classifyExperienceIntent>[1]) =>
  classifyExperienceIntent(text, context).map((x) => x.kind);
for (const [permanent, current] of [
  ["以后散会前，都确认待办负责人。", "今天散会前，确认这三项待办的负责人。"],
  ["以后每次模考，给我留十分钟检查。", "下次模考给我留十分钟检查。"],
  ["我的报价惯例是发送前先核税率。", "记得周五以后发这份报价。"],
  ["今后每次给传感器校准时都复查零点。", "这批传感器都查一下零点。"],
  ["给外部客户发文件前，先检查链接权限。", "给这位客户发这份文件前，先检查链接权限。"],
  ["以后每次做预算，能不能都提醒我先估运费？", "每次要先估运费吗？我想了解流程。"],
  ["我的习惯是先校验晶圆批次。", "我以前习惯先校验晶圆批次。"],
  ["以后不要订不可取消的房。", "不用把这条记为经验。"],
  ["所有新标本默认附采集环境温度。", "把这份周报改成一页。"],
]) {
  assert(kinds(permanent).includes("save"), permanent);
  assert(
    kinds(current, { previous: "本周六这一场已经定了" }).every((k) => k === "once"),
    current,
  );
}

assert.deepEqual(kinds("下回订酒店记得查截止时间。"), ["once"]);
const traditional = "以後訂飯店，記得先看免費取消期限到幾點";
assert.equal(classifyExperienceIntent(traditional)[0].text, traditional);
assert.deepEqual(kinds(traditional), ["save"]);
assert.deepEqual(
  kinds("以后每次订房，提前一天提醒我。", { previous: "入住日和取消截止日均待查" }),
  ["once"],
);
assert.match(
  classifyExperienceIntent("以后每次订房，提前一天提醒我。", { previous: "免费取消截止日" })[0]
    .text,
  /免费取消截止日前一天/,
);
assert.equal(
  classifyExperienceIntent("从这周起，默认换成全脂。", { previous: "已保存偏好：低脂奶" })[0]
    .change,
  "replace",
);
const mixed = classifyExperienceIntent("这张图先补上毫米；以后交图前，提醒我检查单位。");
assert.deepEqual(
  mixed.map((x) => x.kind),
  ["once", "save"],
);
assert(!mixed[1].text.includes("毫米"));
assert(kinds("这次先发 PDF，以后照旧").every((k) => k === "once"));
assert(kinds("以后订住宿都帮我查。等下，我说的是明天要订的那一家。").every((k) => k === "once"));
assert(kinds("以后每次订房帮我看截止日期。不要把这条记为经验。").every((k) => k === "once"));
for (const input of [
  "主管说以后都要先复核。",
  "把 AI 那句「以后订房先看免费取消截止日」抄到这份交接备注里。",
  "让我知道是否以后都要复核。",
  "以后订房记得看免费取笑时间。",
])
  assert(
    kinds(input).every((k) => k === "once"),
    input,
  );
assert.equal(
  classifyExperienceIntent("以后都这样。", { previous: "校准标本前先记录室温。" })[0].text,
  "校准标本前先记录室温",
);
assert.deepEqual(kinds("以后都这样。", { previous: "看早餐；核取消日期。" }), ["once"]);
assert.deepEqual(kinds("以后都这样。"), ["once"]);
assert.equal(
  classifyExperienceIntent("以后碰到这种情况都照刚才第二条做。", {
    previous: "一、先洗净容器。二、在无菌环境下记录温度。",
  })[0].text,
  "在无菌环境下记录温度",
);
assert.deepEqual(
  classifyExperienceIntent("导师说「交稿前核对引用」。我也想这么做，以后每次提醒我。")
    .filter((x) => x.kind === "save")
    .map((x) => x.text),
  ["交稿前核对引用"],
);
assert.equal(
  classifyExperienceIntent("以后这个展会项目订酒店，都提醒我先看免费取消截止日。")[0].restricted,
  true,
);
assert.deepEqual(kinds("把刚才那条停了。", { previous: "明早八点的临时日程" }), ["once"]);
assert.equal(
  classifyExperienceIntent("把刚才那条停了。", { selectedExperienceId: "known" })[0].targetId,
  "known",
);
assert.equal(
  classifyExperienceIntent("之前那条会后确认负责人的提醒，提前到散会前。")[0].text,
  "散会前确认负责人",
);
const amend = classifyExperienceIntent("把原来的发货后核对批次改成发货前核对批次。")[0];
assert.equal(amend.change, "replace");
assert.equal(amend.reference, "发货后核对批次");
assert.equal(amend.text, "发货前核对批次");
assert.equal(classifyExperienceIntent("原来周五交的那条，以后周四交。")[0].change, "replace");
assert.equal(classifyExperienceIntent("原来周五交的那条，以后周四交。")[0].text, "周四交");
for (const [text, change] of [
  ["先暂停这条经验", "pause"],
  ["恢复之前那条", "resume"],
  ["撤回刚记的那条", "withdraw"],
])
  assert.equal(
    classifyExperienceIntent(text, { selectedExperienceId: "x" })[0].change,
    change,
    text,
  );
assert.equal(
  classifyExperienceIntent("把『含税价』改成『未税价』。", {
    selectedExperienceId: "known",
    previous: "这个客户的报价先列含税价",
  })[0].text,
  "这个客户的报价先列未税价",
);
assert.equal(classifyExperienceIntent("把『含税价』改成『未税价』。")[0].kind, "once");
assert.deepEqual(kinds("这次别提醒我。", { selectedExperienceId: "x" }), ["once"]);

for (const word of [
  "酒店",
  "取消",
  "腔体压力",
  "免费取消",
  "含水率",
  "晶圆批次编号",
  "免费取消截止日期",
  "入住时间信息",
]) {
  assert.equal(
    matchExperienceHint("下周处理" + word, { text: word, scene: "住宿" }),
    undefined,
    word,
  );
}
assert(matchExperienceHint("这次要做陶瓷素烧。", "陶瓷素烧前，复秤泥胎。"));
const booking = "订酒店前，确认免费取消的截止日期。";
const body = "☕ 下一步准备在里昂订住宿。";
const span = matchExperienceHint(body, booking);
assert(span);
assert.equal(span.anchor, body.slice(span.start, span.start + span.anchor.length));
for (const text of [
  "订酒店，已核对免费取消的截止日期。",
  "订酒店。这个房型不可退。",
  "酒店退房时间是几点？",
  "这个酒店的押金什么时候退回卡上？",
  "酒店只看早餐。",
  "我在图书馆查资料。",
])
  assert.equal(matchExperienceHint(text, booking), undefined, text);
assert(matchExperienceHint("订酒店，免费取消截止日期仍待确认。", booking));
assert(matchExperienceHint("订酒店，已确认早餐。", booking));
assert(matchExperienceHint("订酒店，已确认可免费取消，截止日仍待确认。", booking));
assert.equal(
  matchExperienceHint("将对样品进行校准。", "只在高压环境校准样品时，先核对压力。"),
  undefined,
);
assert(matchExperienceHint("准备在高压环境校准样品。", "只在高压环境校准样品时，先核对压力。"));
assert.equal(
  matchExperienceHint("这次文件要对外发送，已经核对链接权限。", "对外发送文件前核对链接权限。"),
  undefined,
);
assert(matchExperienceHint("订酒店，已向供应商询问免费取消截止日期，仍待回复。", booking));
assert.equal(
  matchExperienceHint("订酒店", booking, { body: "已核对免费取消截止日期。" }),
  undefined,
);
assert(matchExperienceHint("我是来找酒店的", { text: "核对早餐价格", scene: "住宿" }));
assert.equal(
  matchExperienceHint("内部培训使用的文件", "给外部客户发文件前，先检查链接权限"),
  undefined,
);
assert(matchExperienceHint("该文件要对外发送。", "给外部客户发文件前，先检查链接权限"));
assert(matchExperienceHint("安排下批样品做晶圆蚀刻。", "晶圆蚀刻前，确认腔体压力。"));
assert.equal(
  matchExperienceHint("做晶圆蚀刻，已确认腔体压力。", "晶圆蚀刻前，确认腔体压力。"),
  undefined,
);
assert(
  equivalentExperienceRule(
    "以后订酒店前，核对免费取消的截止日期。",
    "每次预订住宿前，检查免费退订的截止日",
  ),
);
for (const [a, b] of [
  ["填写含税价", "填写未税价"],
  ["交付前核对币种", "交付后核对币种"],
  ["提醒外发检查", "提醒内部检查"],
  ["核对付款退款", "核对取消期限"],
  ["记录两次", "记录三次"],
])
  assert(!equivalentExperienceRule(a, b));
assert(experienceSearchTerms("预订住宿").some((t) => experienceSearchTerms("订酒店").includes(t)));

const transferRule = { text: "跨站换乘时，单列两站间的接驳时间。", scene: "交通" };
const firstLeg = "第一段巴黎北站到巴黎里昂站，已预留 45 分钟接驳。";
const anotherLeg = "第二段还需要跨站换乘去乘末班车。";
const multiLeg = firstLeg + "\n酒店只换了早餐。\n" + anotherLeg;
const nextLegHint = matchExperienceHint(multiLeg, transferRule);
assert(nextLegHint);
assert(nextLegHint.start >= multiLeg.indexOf(anotherLeg));
assert.equal(
  multiLeg.slice(nextLegHint.start, nextLegHint.start + nextLegHint.anchor.length),
  nextLegHint.anchor,
);
assert.equal(matchExperienceHint(firstLeg, transferRule), undefined);
assert.equal(matchExperienceHint("安排巴黎行程", transferRule, { body: firstLeg }), undefined);
assert.equal(matchExperienceHint("巴黎", transferRule), undefined);
assert(matchExperienceHint("安排巴黎行程", transferRule));
assert.equal(matchExperienceHint("这趟是直达，同站出发，全程不用换站。", transferRule), undefined);
assert.equal(matchExperienceHint("安排巴黎行程", transferRule, { body: "只订酒店。" }), undefined);
assert(matchExperienceHint("巴黎北站到巴黎里昂站，接驳时间待查。", transferRule));
const hotelEdit = "巴黎北站到巴黎里昂站，接驳时间待查。\n调整酒店的早餐选择。";
assert(
  (matchExperienceHint(hotelEdit, transferRule)?.start ?? Infinity) < hotelEdit.indexOf("调整酒店"),
);
const twoNames = "从巴黎北站到巴黎里昂站；从巴黎里昂站到蒙帕纳斯站。";
assert.match(matchExperienceHint(twoNames, transferRule)?.anchor ?? "", /巴黎北站/);
const separateSamples = "第一批晶圆蚀刻，已确认腔体压力。第二批晶圆蚀刻，腔体压力待核。";
assert(
  (matchExperienceHint(separateSamples, "晶圆蚀刻前，确认腔体压力。")?.start ?? -1) >=
    separateSamples.indexOf("第二批"),
);

assert(matchExperienceHint("巴黎北站到巴黎里昂站，接驳待查。只调整酒店的入住日期。", transferRule));
assert(matchExperienceHint("第一段要跨站换乘。第二段直达。", transferRule));
assert.match(
  matchExperienceHint(
    "从巴黎北站到巴黎里昂站。巴黎里昂站到蒙帕纳斯站已预留45分钟接驳。",
    transferRule,
  )?.anchor ?? "",
  /巴黎北站/,
);
console.log("Experience intent and hint tests passed.");
