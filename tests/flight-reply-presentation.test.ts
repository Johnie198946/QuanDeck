import assert from 'node:assert/strict';
import {flightReplyPresentation} from '../src/data/flightReplyPresentation';

const intro=[
  '目前有两种直飞方案。',
  '按 **2031 年 5 月 12 日出发，5 月 18 日返程，2 位成人商务舱** 查询，均为人民币含税价。',
].join('\n');

const comparisons=[
  '## 机票价格对比',
  '| 去程 | 返程 | 合计/人 | 备注 |',
  '|---|---|---:|---|',
  '| 首尔 → 上海 | 上海 → 首尔 | **¥5,050** | ⭐ 往返直飞 |',
  '| 首尔 → 上海 | 北京 → 首尔 | ¥4,050 | 去程中转 |',
  '| 首尔 → 上海 | 北京 → 首尔 | ¥5,500 | ⭐ 全程直飞 |',
  '| 新加坡 → 上海 | 上海 → 新加坡 | ¥8,600 | 不含行李 |',
  '| 新加坡 → 上海 | 北京 → 新加坡 | ¥7,400 | 未核实 |',
].join('\n');

const first=[
  '### 方案 X｜最低直飞，¥5,050',
  '示例航空，往返直飞。',
  '| 日期 | 航班号 | 起飞 | 到达 |',
  '| --- | --- | --- | --- |',
  '|5月12日| XY 152 | 首尔仁川 09:05 | 上海浦东 11:00 |',
  '|5月18日| XY153 | 上海浦东 22:15 | 首尔仁川 次日 01:30 |',
  '',
  '另可选 22:30 起飞，次日到达。',
  '[往返查询](https://example.org/round?days=12_18)',
].join('\n');

const second=[
  '### 方案 Y｜上海进、北京出，¥5,500',
  '| 日期 | 航班 | 出发 | 到达 | 票价 |',
  '| --- | --- | --- | --- | --- |',
  '|5月12日| XY152 | ICN 09:05 | PVG 11:00 | ¥2,100 |',
  '|5月18日| 9X56 | 北京大兴 09:15 | ICN 12:15 | ¥3,300 |',
  '',
  '- **¥3,750**，北京首都 14:00 → 首尔 17:20。',
  '[去程](https://example.org/out) · [回程](https://example.org/back)',
].join('\n');

const advice=[
  '## 我的建议',
  '也可选 **14:00 返程，总价 ¥5,850**。',
  '贵 ¥350，不过返程更轻松。',
  '需要注意：',
  '- 低价仅剩少量库存。',
  '- 需要另购行李。',
  '- 异地进出按两张单程相加，未锁价。',
  '**优先考虑较晚的返程。**',
].join('\n');

const md=[intro,comparisons,first,second,advice].join('\n\n');
const parsed=flightReplyPresentation(md)!;
assert.equal(parsed.comparisons.length,5);
assert.equal(parsed.comparisons[1].note,'去程中转');
assert.equal(parsed.comparisons[0].fare,'¥5,050');
assert.equal(parsed.summary,'目前有两种直飞方案。');
assert.match(parsed.conditions!,/人民币含税/);
assert.equal(parsed.plans.length,2);
const [a,b]=parsed.plans;
assert.deepEqual([a.title,b.title],['方案 X｜最低直飞','方案 Y｜上海进、北京出']);
assert.deepEqual([a.result.adults,a.result.cabin,a.result.date,a.result.returnDate],[2,3,'2031-05-12','2031-05-18']);
assert.equal(a.result.offers.length,1);
const [x,y]=[a.result.offers[0],b.result.offers[0]];
assert.deepEqual([x.price,x.currency,x.priceBasis,x.stops],[5050,'CNY','每人含税 · 往返',0]);
assert.deepEqual([x.airline,x.flightNumber,x.returnSegments?.[0].arrival],['示例航空','XY152','2031-05-19T01:30']);
assert.equal(x.sourceUrl,'https://example.org/round?days=12_18');
assert.match(a.notes.join('\n'),/22:30/);
assert.deepEqual(b.legFares,['¥2,100','¥3,300']);
assert.deepEqual([y.price,y.currency,y.priceBasis,y.stops],[5500,'CNY','每人含税 · 两张单程',0]);
assert.deepEqual([y.segments?.[0].to,y.returnSegments?.[0].from,y.returnSegments?.[0].number],['PVG','PKX','9X56']);
assert.equal(y.sourceUrl,undefined);
assert.deepEqual(b.sources.map(s=>s.url),['https://example.org/out','https://example.org/back']);
assert.match(b.notes[0],/¥3,750.*14:00/);
assert.equal(parsed.caveats.length,3);
assert.match(parsed.recommendation!,/14:00.*¥5,850.*\n.*¥350.*\n优先/);
assert.ok(!parsed.recommendation?.includes('库存'));
assert.equal(flightReplyPresentation(comparisons)?.plans.length,0);
assert.equal(flightReplyPresentation(md.replace('9X56','待确认'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('方案 Y｜上海进、北京出，¥5,500','方案 Y'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('北京大兴','北京'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('全程直飞','未知'))?.plans[1].result.offers[0].stops,undefined);
assert.equal(flightReplyPresentation(md.replace('次日 01:30','次日 25:15'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('5月18日','2月30日'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('2031 年',''))?.plans.length,0);
assert.equal(flightReplyPresentation(md.replace(/example.org/g,'person@example.org'))?.plans[0].sources.length,0);
assert.equal(flightReplyPresentation(md.replace('https://example.org/out','javascript:test'))?.plans[1].sources.length,1);
assert.equal(flightReplyPresentation(['~~~md',md,'~~~'].join('\n')),undefined);
assert.equal(flightReplyPresentation('巴士报价\n'+comparisons.replace('机票','客车')),undefined);
assert.equal(flightReplyPresentation('未发现有符合条件的航班。'),undefined);
assert.equal(flightReplyPresentation(md.replace('¥5,500\n| 日期','差价 ¥5,500\n| 日期'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('人民币含税价','含税价'))?.plans.length,0);
assert.equal(flightReplyPresentation(md.replace('北京大兴','PEK/PKX'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('PVG 11:00','PVG 11:00 或 12:00'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('2031 年','2030 年或 2031 年'))?.plans.length,0);
assert.equal(flightReplyPresentation(md.replace('5月18日| 9X56','5月08日| 9X56'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('https://example.org/out','javascript:test'))?.plans[1].result.offers[0].sourceUrl,undefined);

// Carry only a unique explicit airline name within this reply. Other quotes and
// unrelated replies must not change the airline, legs or flight numbers.
assert.equal(y.airline,'示例航空');
assert.equal(y.segments?.[0].airline,'示例航空');
assert.equal(y.returnSegments?.[0].airline,'9X');
const sameAirline=md.replace('9X56','XY134');
const shared=flightReplyPresentation(sameAirline)!.plans[1].result.offers[0];
assert.equal(shared.returnSegments?.[0].airline,'示例航空');
assert.equal(shared.returnSegments?.[0].number,'XY134');
const ambiguous=sameAirline.replace('¥5,500\n| 日期','¥5,500\n其他航空，往返直飞。\n| 日期');
assert.equal(flightReplyPresentation(ambiguous)?.plans[1].result.offers[0].airline,'XY');
assert.equal(flightReplyPresentation([intro,second].join('\n'))?.plans[0].result.offers[0].airline,'XY');
assert.equal(flightReplyPresentation(md.replace('最低直飞','单程特价'))?.plans.length,1);
assert.equal(flightReplyPresentation(md.replace('最低直飞','返程价'))?.plans.length,1);
console.log('Verified separate round-trip flight plans, comparison-only fares, caveats, airline attribution and open-jaw options.');

assert.deepEqual(parsed.plans.map(p=>p.comparisonIndex),[0,2]);
const independent=[
  '## One-way flights',
  'Flight no. | From | To | Date | Departs | Arrives | Price (USD) | Source',
  '---|---|---|---|---|---|---|---',
  'AX110 | HKG | BKK | 2032-04-05 | 11:00 | 14:10 | 155 | [A](https://example.org/a)',
  'AX116 | HKG | BKK | 2032-04-05 | 20:40 | 01:30 +1 | 175 | [B](https://example.org/b)',
].join('\n');
const singles=flightReplyPresentation(independent)!.plans;
assert.equal(singles.length,2);
assert.equal(singles[0].result.offers[0].price,155);
assert.equal(singles[1].result.offers[0].arrival,'2032-04-06T01:30');
assert.equal(singles[1].result.offers[0].returnSegments,undefined);
assert.equal(singles[1].result.offers[0].sourceUrl,'https://example.org/b');
assert.equal(flightReplyPresentation(independent.replace('One-way','Round trip')),undefined);
const grouped=[
  '编号 | 方向 | 日期 | 航班号 | 航线 | 起降时间 | 总价',
  '---|---|---|---|---|---|---',
  'X | 返程 | 2031-08-19 | FX105 | PVG → ICN | 09:00-10:45 | CNY 2300',
  'Y | 去程 | 2031-08-13 | ZY302 | HKG → ICN | 08:00-13:00 | CNY 2600',
  'X | 去程 | 2031-08-11 | FX103 | ICN → PVG | 17:00-19:10 | CNY 2300',
  'Y | 返程 | 2031-08-19 | ZY305 | ICN → HKG | 12:00-14:00 | CNY 2600',
].join('\n');
const groupedPlans=flightReplyPresentation(grouped)!.plans;
assert.deepEqual(groupedPlans.map(p=>p.result.offers[0].flightNumber),['FX103','ZY302']);
assert.equal(groupedPlans[1].result.offers[0].returnSegments?.[0].number,'ZY305');
assert.equal(flightReplyPresentation(grouped.replace('2300','2301'))!.plans.length,1);
assert.equal(flightReplyPresentation(grouped.replace('总价','票价')),undefined);
const compact=[
  '| Option | Outbound flight | Return flight | Total |',
  '|---|---|---|---|',
  '| Morning | 2030-03-07 AB101 ICN 07:00 → PVG 09:00 | 2030-03-09 AB108 PVG 11:00 → ICN 14:15 | EUR 298 |',
].join('\n');
assert.equal(flightReplyPresentation(compact)?.plans[0].result.offers[0].price,298);
assert.equal(flightReplyPresentation(compact.replace('AB108','pending'))?.plans.length,0);
assert.equal(flightReplyPresentation(independent.replace('USD','日元'))?.plans[0].result.offers[0].currency,'JPY');
assert.equal(flightReplyPresentation(independent.replace('USD','港元'))?.plans[0].result.offers[0].currency,'HKD');
console.log('Verified English columns, separate one-way rows, multi-plan grouping, explicit fare units and packed outbound/return cells.');

const timetable=[
  '## 2032 年 7 月 16 日 HKG → KIX',
  '|航班号|起降时间|价格|','|---|---|---|',
  '| HX-200 | 08:05–12:15 | 暂无报价 |',
  '| UO 202 | 09:00–13:20 | HK$201 |',
  '| 暂无 |未确认| HK$99 |',
  '| HX204 | 22:55–01:15 +1 | — |',
].join('\n');
const timed=flightReplyPresentation(timetable)?.plans;
assert.deepEqual(timed?.map(p=>[p.result.date,p.result.offers[0].airline,p.result.offers[0].price]),[
  ['2032-07-16','香港航空',undefined],['2032-07-16','香港快运',201],['2032-07-16','香港航空',undefined],
]);
assert.equal(timed?.[2].result.offers[0].arrival,'2032-07-17T01:15');
assert.equal(flightReplyPresentation(timetable.replace('HKG','SZX 或 HKG')),undefined);
assert.equal(flightReplyPresentation(timetable.replace('HKG','2032-08-07 HKG')),undefined);
assert.equal(flightReplyPresentation(timetable.replace('价格|','票价|').replace('HK$201','¥201'))?.plans[1].result.offers[0].price,undefined);
assert.equal(flightReplyPresentation(timetable.replace('2032 年','')),undefined);
