import {isAnalysisReceipt} from './assistant-protocol.mjs';

export async function findGuidePhotos({domain,connection,read,assist,projectId,ids,requestId,signal}){
  if(typeof projectId!=='string'||!projectId||projectId.length>200)throw Error('项目无效。');
  const selected=connection();
  if(!['codex','claude'].includes(selected?.tool))throw Error('请先连接支持公开网页查询的 Codex 或 Claude。');
  async function current(){
    signal.throwIfAborted();
    const {snapshot,library}=await read(projectId);
    if(snapshot?.project.id!==projectId||snapshot.project.deletedAt)throw Error('找不到原项目。');
    signal.throwIfAborted();
    return domain.guidePhotoQuery(snapshot,library,ids);
  }
  const query=await current();
  const request={kind:'guide-photos',requestId,projectId,connectionId:selected.connectionId,
    tool:selected.tool,timeoutMs:120000,...domain.venuePhotoRequest(query)};
  const result=await assist(request,undefined,{signal});
  signal.throwIfAborted();
  if(!isAnalysisReceipt(result,request)||result.webLookupCompleted!==true)
    throw Error('本次没有可确认的网页查询结果，已保留原配图。');
  if(JSON.stringify(query)!==JSON.stringify(await current()))throw Error('地点有变化，请重新选择。');
  return domain.readVenuePhotos(result.output,query);
}
