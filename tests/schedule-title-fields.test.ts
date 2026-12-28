import assert from 'node:assert/strict';
import {scheduleTitleFields} from '../src/data/noteTodoDue';

// Monday evening. A clock on its own must stay on the selected calendar day,
// even when the same time has already passed today.
const now = new Date(2026, 11, 28, 21, 47);
for (const [text, expected] of [
  ['今天下午4点钟项目启动会', {day:'2026-12-28',time:'16:00'}],
  ['碰头会安排在明天下午四点半', {day:'2026-12-29',time:'16:30'}],
  ['后天上午九点零五分确认', {day:'2026-12-30',time:'09:05'}],
  ['下周一下午两点一刻讨论', {day:'2027-01-04',time:'14:15'}],
  ['星期四 １８：０５ 取件', {day:'2026-12-31',time:'18:05'}],
  ['明早八点在3号会议室', {day:'2026-12-29',time:'08:00'}],
  ['明早9点 3-5 人开会', {day:'2026-12-29',time:'09:00'}],
  ['明天14:00人事培训', {day:'2026-12-29',time:'14:00'}],
  ['周四下午四点零五集合', {day:'2026-12-31',time:'16:05'}],
  ['12.31下午四点碰头', {day:'2026-12-31',time:'16:00'}],
  ['12.30 中午12点在3号会议室', {day:'2026-12-30',time:'12:00'}],
  ['一个钟头后交稿', {day:'2026-12-28',time:'22:47'}],
  ['今晚十点半交稿', {day:'2026-12-28',time:'22:30'}],
  ['今天下午4点钟2楼开会', {day:'2026-12-28',time:'16:00'}],
  ['12月31号晚上十二点', {day:'2027-01-01',time:'00:00'}],
  ['1月2日早上7点半出发', {day:'2027-01-02',time:'07:30'}],
  ['2027-02-03 09:30-10:30 例会', {day:'2027-02-03',time:'09:30'}],
  ['2027.2.3 16:00', {day:'2027-02-03',time:'16:00'}],
  ['2028/02/29 中午十二点', {day:'2028-02-29',time:'12:00'}],
  ['半小时后取件', {day:'2026-12-28',time:'22:17'}],
  ['明天交稿', {day:'2026-12-29'}],
  ['周三下午讨论', {day:'2026-12-30'}],
  ['明天16:', {day:'2026-12-29'}],
  ['今天 13:7', {day:'2026-12-28'}],
  ['去会场 14:23', {time:'14:23'}],
  ['早上8点 3楼碰面', {time:'08:00'}],
  ['下午四点三刻', {time:'16:45'}],
  ['3:30 PM', {time:'15:30'}],
  ['08:15-09:30 早会', {time:'08:15'}],
  ['凌晨零点', {time:'00:00'}],
] as const) assert.deepEqual(scheduleTitleFields(text,now),expected,text);

for (const text of [
  '', '核对清单', '梳理三点建议', '讨论第2点', '下午', '项目v1.2.3', '3-5人开会', '3-5日内完成',
  '换乘2号线', '3号楼集合', '图片裁成16:9', '9:16画幅', '1:1沟通', '准备30分钟的演示',
  '参考 https://example.test/2027-01-01/16:30', '2027-02-29 10:00', '2月30日开会',
  '26:00', '25点钟', '15:79', '24:01', '16:', '19:5', '上午15点',
]) assert.deepEqual(scheduleTitleFields(text,now),{},text);

assert.deepEqual(scheduleTitleFields('半小时后',new Date(2026,11,31,23,50)),{day:'2027-01-01',time:'00:20'});
assert.deepEqual(scheduleTitleFields('明天上午九点',new Date(2026,2,7,23,50)),{day:'2026-03-08',time:'09:00'});
console.log('Schedule title fields preserve independent defaults and resolve explicit local dates and clocks.');
