import assert from 'node:assert/strict';
import {getEizanDepartures} from '../src/data/eizanTimetable';
const q=(date:string,board='出町柳駅',alight='贵船口站')=>getEizanDepartures({board,alight,date});
const weekday=q('2026-12-04')!;
assert.equal(weekday.departures.length,54);
assert.deepEqual(weekday.departures.slice(0,3),['05:42','06:12','06:28']);
assert.ok(!weekday.departures.includes('05:34')); // For Yase; no Kibuneguchi stop
assert.ok(!weekday.departures.includes('05:54')); // Terminates at Ichihara
assert.match(weekday.source,/453_file_path1/);
const weekend=q('2026-12-05','Kibuneguchi Station','Demachiyanagi')!;
assert.equal(weekend.departures.length,67);
assert.deepEqual(weekend.departures.slice(0,3),['05:52','06:33','06:53']);
assert.match(q('2026-11-23')!.source,/454_file_path1/);
assert.ok(q('2026-12-11'));
for (const date of ['2026-12-12','2026-11-31','2027-02-08','2026-11-08'])assert.equal(q(date),undefined);
assert.equal(q('2026-12-04','京都站','贵船口站'),undefined);
console.log('PASS Eizan service dates, destinations, direction and public holiday timetable');
