import assert from 'node:assert/strict';
import {flightProsePlans} from '../src/data/flightProsePlans';

const prose='2029年5月2日去程 SQ123 SIN 08:10 → HKG 12:00，5月8日返程 SQ124 HKG 14:00 → SIN 18:00。往返含税 CNY 2200。';
const plan=(s:string)=>flightProsePlans(s)?.plans[0];
const first=plan(prose)?.result;
assert.equal(first?.date,'2029-05-02');
assert.equal(first?.returnDate,'2029-05-08');
assert.equal(first?.offers[0].price,2200);
assert.equal(first?.offers[0].currency,'CNY');
assert.equal(first?.offers[0].segments?.[0].number,'SQ123');
assert.equal(first?.offers[0].returnSegments?.[0].number,'SQ124');
assert.match(first?.offers[0].priceBasis||'',/往返.*含税/);
const list=plan([
  '**往返总价** 人民币 ¥2,200/人',
  '- 去程 2029-05-02 SQ 123 新加坡 08:10 → 香港 12:00',
  '- 返程 2029-05-08 SQ124 香港 23:10 → 新加坡 次日 03:00',
  '[来源](https://example.org/flights)',
].join('\n'));
assert.equal(list?.result.offers[0].returnSegments?.[0].arrival,'2029-05-09T03:00');
assert.equal(list?.result.offers[0].sourceUrl,'https://example.org/flights');
assert.equal(list?.result.offers[0].currency,'CNY');
const named=plan(prose.replace('CNY 2200','2200 CNY').replace('SIN 08:10','新加坡（SIN） 08:10').replace('HKG 12:00','香港国际机场(HKG) 12:00'));
assert.equal(named?.result.from,'SIN');
assert.equal(named?.result.offers[0].price,2200);
assert.equal(plan(prose.replace('CNY 2200','人民币 2200 元'))?.result.offers[0].currency,'CNY');
const english=plan('Round trip total HK$2,400.\n1. Outbound: SQ123 May 2, 2029 from SIN at 08:10 to HKG at 12:00.\n2. Return: SQ124 May 8, 2029 HKG 14:00 to SIN 18:00.');
assert.equal(english?.result.offers[0].price,2400);
assert.equal(english?.result.offers[0].currency,'HKD');
const single='One-way 2029-05-02 SQ123 SIN 22:10 -> HKG 02:00 (+1). Fare USD 128.50.';
const one=plan(single)?.result;
assert.equal(one?.offers[0].arrival,'2029-05-03T02:00');
assert.equal(one?.offers[0].price,128.5);
assert.equal(one?.offers[0].returnSegments,undefined);
for(const bad of [
  prose.replace('往返含税','返程票价'), prose.replace('CNY','¥'), prose.replace('SQ124',''),
  prose.replace('HKG 12:00','12:00'), prose.replace('5月8日','5月32日'), prose.replace('5月8日','5月1日'),
  prose.replace('2029年',''),prose.replace('08:10','25:00'),prose.replace('SIN 18:00','SZX 18:00'),
  prose.replace('去程','去程 CNY 1100'),prose.replace('SQ124','备选 SQ124'), prose.replace('SQ124','SQ125 或 SQ124'),
  prose.replace('含税','含税差价'),prose.replace('2200','2200起'),prose.replace('2200','2200-3200'),
  single.replace('Fare','Baggage fee'), prose.replace('SIN 08:10','香港（SIN） 08:10'),
  single.replace(' (+1)',''),single.replace('(+1)','(+2)'),single.replace('One-way','Round trip'),
  '~~~\n'+prose+'\n~~~', '> '+prose, prose+'\n'+single,
])assert.equal(flightProsePlans(bad),undefined,bad);
