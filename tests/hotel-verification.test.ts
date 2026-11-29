import assert from 'node:assert/strict';
import { appendHotelVerification, remainingHotelCandidates, updateHotelGroupStay } from '../src/data/hotelVerification';
import { isInspirationBoard, type InspirationBoard } from '../src/data/inspirationCanvas';
import { emptyCanvasMethod } from '../src/data/canvasMethod';

const summary = {conditions:['温泉'], total:3, matched:1, unknown:2,
  items:[{name:'候选甲', facts:['温泉']}], pendingItems:[{name:'候选乙', facts:['温泉']},{name:'候选甲', facts:['价格']}]};
const board: InspirationBoard = {nodes:[{noteId:'source', x:0, y:0, resultCard:{expectation:'酒店', result:{
  by:'workflow', status:'partial', text:'核实住宿资料', at:'2026-01-01T10:00:00Z', sources:[], filtered:summary
}}}], links:[]};
const original = structuredClone(board.nodes[0]);
const ids = appendHotelVerification(board, 'source');
assert.equal(ids.length,2);
assert.equal(board.nodes.length, 5);
assert.equal(board.links.length, 4);
assert.deepEqual(board.nodes[0], original);
assert.equal(isInspirationBoard(board), true);
assert.equal(remainingHotelCandidates(board,'source').length,0);
assert.equal(appendHotelVerification(board,'source').length,0);
const stay = {checkIn:'2027-01-03', checkOut:'2027-01-04', adults:2, rooms:1};
const other = {...emptyCanvasMethod('custom'), hotelCheck:{name:'另一组'}};
board.nodes.push({noteId:'other', x:10, y:1200, methodCall:other});
updateHotelGroupStay(board,ids[0],stay);
assert.deepEqual(board.nodes.find(card=>card.noteId===ids[1])?.methodCall?.hotelCheck?.stay, stay);
assert.equal('stay' in other.hotelCheck, false);
updateHotelGroupStay(board,ids[0],undefined);
assert.equal(board.nodes.find(card=>card.noteId===ids[1])?.methodCall?.hotelCheck?.stay, undefined);
console.log('hotel verification branches, isolation and shared stay passed');
