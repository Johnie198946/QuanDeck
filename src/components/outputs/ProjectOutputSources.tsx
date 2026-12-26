import {useMemo} from 'react';
import {currentOutcomeText} from '../../data/guideChapter';
import {fileSize,readOutputBlob} from '../../data/outputFiles';
import {analysisNoteId} from '../../data/projectAnalysisIdentity';
import {deliveryOriginals} from '../../data/projections/projectDeliverables';
import type {Snapshot} from '../../data/types';
import {desktopHost} from '../../integration/desktop';
import {useKnowledgeLibrary} from '../knowledge/useKnowledgeLibrary';

type Original=ReturnType<typeof deliveryOriginals>[number];
const originalKey=(row:Original)=>JSON.stringify([row.itemId,row.file.id]);

async function copyOriginal(project:string,row:Original) {
  const host=desktopHost();
  const {file}=row;
  if(file.size>25*1024*1024)throw Error('每个文件最多 25 MB');
  if(host&&!host.readDeliveryOriginal)throw Error('请更新桌面客户端后再选择项目原件');
  const bytes=host?Uint8Array.from(await host.readDeliveryOriginal!(project,row.itemId,file.id)).buffer:
    await (await readOutputBlob(row.storage,file.id)).arrayBuffer();
  if(bytes.byteLength!==file.size)throw Error('原件大小已变化，请重新选择');
  if(file.sha256){
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      value=>value.toString(16).padStart(2,'0')).join('');
    if(hash!==file.sha256.toLowerCase())throw Error('原件内容已变化，请重新选择');
  }
  // Files stay in memory until the user saves. Draft deletion can never
  // delete an original or change the bytes of a previous delivery.
  return new File([bytes],file.name,{type:file.type});
}

type Props={
  snapshot:Snapshot;busy:boolean;
  append:(title:string,text:string)=>void;
  attach:(file:Promise<File>)=>void;
};

export function ProjectOutputSources({snapshot,busy,append,attach}:Props){
  const {library,ready}=useKnowledgeLibrary();
  const {project}=snapshot;
  const note=library.notes.find(row=>row.id===analysisNoteId(project.id)&&!row.archivedAt);
  const guide=useMemo(()=>currentOutcomeText(note),[note]);
  const presentation=(project.outcomeNoteTemplate??note?.projectOutcome?.template)==='briefing'?
    note?.projectBriefing?.presentation:undefined;
  const rows=useMemo(()=>deliveryOriginals(snapshot,library),[snapshot,library]);
  if(!ready||(!guide?.text&&!presentation?.html&&!rows.length))return null;
  function select(value:string){
    if(!value||busy)return;
    if(value==='guide'&&guide?.text)return append(guide.title,guide.text);
    if(value==='presentation'&&presentation?.html)
      return attach(Promise.resolve(new File([presentation.html],presentation.name,{type:'text/html'})));
    const row=rows.find(item=>originalKey(item)===value);
    if(row)attach(copyOriginal(project.id,row));
  }
  return <div className="qd-output-reuse">
    <select value="" disabled={busy} aria-label="从项目选取" onChange={event=>select(event.target.value)}>
      <option value="">从项目选取…</option>
      {guide?.text&&<option value="guide">追加成果笔记 · {guide.title}</option>}
      {presentation?.html&&<option value="presentation">演示稿 · {presentation.name}</option>}
      {!!rows.length&&<optgroup label="项目原件">{rows.map(row=>
        <option key={originalKey(row)} value={originalKey(row)} disabled={row.file.size>25*1024*1024}>
          {row.file.name} · {fileSize(row.file.size)}{row.file.size>25*1024*1024?'（超过 25 MB）':''}
        </option>)}</optgroup>}
    </select>
    <span>保存副本，原件不变</span>
  </div>;
}
