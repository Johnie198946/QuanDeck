import assert from 'node:assert/strict';
import {collectionSections,recoverCollectionText} from '../src/data/collectionReading';
import type {NoteExpansion} from '../src/data/knowledgeNotes';

const answer='## 海湾线\n\n**东门** 上车。\n\n| 出发时段 | 发车时间 |\n| --- | --- |\n| 早间 | 08:00、09:00 |\n| 午后 | 13:00 |\n\n[时刻表](https://example.org)';
const source={answer} as NoteExpansion;
const flat='海湾线\n东门 上车。\n出发时段发车时间早间08:00、09:00午后13:00\n时刻表';
assert.equal(recoverCollectionText(flat,[source]),answer);
assert.equal(recoverCollectionText(flat,[source,source]),flat);
assert.equal(recoverCollectionText(flat.slice(0,-2),[source]),flat.slice(0,-2));
assert.equal(recoverCollectionText(flat,[]),flat);
assert.deepEqual(collectionSections(answer)[1].departures,[['早间','08:00、09:00'],['午后','13:00']]);
assert.equal(collectionSections(answer+'\n\n'+answer).filter(row=>row.departures).length,2);
assert.equal(collectionSections(answer.replace('13:00','未核实')).length,1);
assert.equal(collectionSections('~~~\n'+answer+'\n~~~').length,1);
