import {useMemo} from 'react';
import {markNoteReceiptsRead} from '../../../src/data/knowledgeStore';
import {isUnreadReceipt,type ReceiptAnchor,type NoteReceipt} from '../../../src/data/noteReceipts';
import {turnFocus} from '../../../src/data/tripRecheck';
import {tripUpdates} from '../../../src/data/projections/tripUpdates';
import {ActivityInbox,type ActivityItem} from '../NoteReplyInbox';
import {useSidebar} from './StudioInspector';
import {useStudio,message} from './context';
import type {FormatSource} from './FormatPane';

export function TripInbox({anchors,open}:{anchors?:ReceiptAnchor[];open:FormatSource['openReceipt']}){
  const {note,notify}=useStudio(),side=useSidebar();
  const {rows,receipts,turns}=useMemo(()=>{
    const receipts=new Map<string,NoteReceipt>(),turns=new Map<string,string>();
    const rows:ActivityItem[]=[];
    for(const anchor of anchors??[])for(const r of anchor.receipts){
      if(receipts.has(r.id)||r.silent||r.replyTurn?.discarded)continue;
      receipts.set(r.id,r);
      rows.push({id:r.id,at:r.at,heading:r.projectName+' · '+r.kind,unread:isUnreadReceipt(r,note.readReceiptIds),
        title:r.text||r.title||r.kind,where:'查看项目记录'});
    }
    const byId=new Map(note.studio?.turns.map(t=>[t.id,t]));
    const symbols={flights:'airplane',transport:'transit',stay:'bed',food:'fork-knife',saved:'bookmark',explore:'map-pin',
      ideas:'bulb',sources:'attachment',schedule:'calendar',map:'map',bookings:'shopping-bag'} as const;
    for(const {turn,...row} of tripUpdates(note)){
      turns.set(row.id,turn);
      const t=byId.get(turn);
      const category=turnFocus(t)?.scope??t?.bookingFor?.category??t?.updateView;
      rows.push({...row,icon:category?symbols[category]:'message'});
    }
    rows.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
    return {rows,receipts,turns};
  },[anchors,note]);
  function markRead(ids:string[]){
    void markNoteReceiptsRead(note.id,ids).catch(e=>notify(message(e),true));
  }
  return <ActivityInbox rows={rows} markRead={markRead} locate={id=>{
    const receipt=receipts.get(id),turn=turns.get(id);
    if(receipt)open({...receipt,originNoteId:note.id});
    else if(turn)side?.locate(turn);
    if(rows.some(r=>r.id===id&&r.unread))markRead([id]);
  }}/>;
}
