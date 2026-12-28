import {randomUUID} from 'node:crypto';
import {readTravelReceipt} from '../../desktop/app/travel-receipt.mjs';

const title='年度培训计划与会议照片摘录';
export const original='开场环节有三位讲师。';

export function photoWorkNote(){
  const at=new Date().toISOString(),id=randomUUID(),requestId=randomUUID();
  const attachments=Array.from({length:12},(_,i)=>({
    id:randomUUID(),type:'image/heic',name:'课件-'+(i+1)+'.heic',size:(i%3?1350:4900)*1024,
  }));
  const photoPages=attachments.map((f,i)=>({
    fileId:f.id,number:i+1,method:'vision',text:'第 '+(i+1)+' 页。'+'按月核对课程和场地。'.repeat(110),
  }));
  const answer=['# 年度培训计划',original,...Array.from({length:10},(_,i)=>[
    '## 第 '+(i+1)+' 组',
    '### 材料与人员',
    '需要提前**确认报名人数**，核对资料。〔图 '+(i+1)+'〕',
    '| 环节 | 内容 |\n|---|---|\n| 开场 | 介绍流程 |\n| 体验 | 现场演示 |',
    ...Array.from({length:5},(_,j)=>'事项 '+(i+1)+'-'+(j+1)+'。'+'记录每个环节的时间和注意事项。'.repeat(6)),
  ].join('\n\n'))].join('\n\n');
  const body=[answer,'## 原始说明与照片',title,...photoPages.flatMap((p,i)=>[
    '图 '+p.number+'　'+p.text,'!['+attachments[i].name+'](attachment:'+p.fileId+')',
  ])].join('\n\n');
  const turn={id:requestId,mode:'note',at,question:title,applied:true,
    media:{photoBrief:'notes',imageIds:attachments.map(f=>f.id)},
    result:{mode:'note',requestId,noteId:id,revision:1,sourceIds:[id+'@1'],at,raw:answer,stats:[],
      shape:readTravelReceipt({answer}),photoPages}};
  return {id,title,body,revision:2,attachments,history:[],expansions:[],createdAt:at,updatedAt:at,
    studio:{kind:'note',seed:title,turns:[turn],favorites:[],clips:[],work:{refs:[]}}};
}
