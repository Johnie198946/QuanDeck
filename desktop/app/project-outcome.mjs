import {readOutcomeMaterials} from './outcome-materials.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {isAnalysisReceipt} from './assistant-protocol.mjs';

// One worker per project, independent of which view or desktop window is open.
// readProject/readKnowledge/writeKnowledge are synchronous local-store operations.
export function createProjectOutcomeOrganizer({
  domain, readProject, readKnowledge, writeKnowledge, readAttachment, connection, assist, available,
  progress, resume=[], savePending, automatic=true, delay=12_000, schedule=setTimeout, cancel=clearTimeout,
}) {
  const pending=new Map(), running=new Map(), failed=new Map(), offline=new Set(), owners=new Map();
  let projects, stopped=false;

  function clear(id) {
    const queued=pending.get(id);
    if(queued)cancel(queued.timer);
    pending.delete(id);
  }

  function enqueue(id,baseline={}) {
    if(stopped || !automatic || !available(id))return;
    const queued=pending.get(id);
    if(queued)cancel(queued.timer);
    const timer=schedule(()=>{
      if(running.has(id))return; // settlement rearms the latest pending change
      const job=pending.get(id);
      pending.delete(id);
      void run(id,randomUUID(),job).catch(()=>{}); // preserve the last saved edition
    },delay);
    timer?.unref?.();
    pending.set(id,{...(queued??baseline),timer});
  }

  function projectsChanged(snapshots) {
    if(stopped || !automatic)return;
    const next=new Map(snapshots.filter(row=>!row.project.deletedAt).map(row=>[row.project.id,row]));
    for(const [id,snapshot] of next){
      const before=projects?.get(id);
      if(!before)owners.set(domain.projectAnalysisNoteId(id),id);
      // Baseline only on launch. Compare task results after the burst has settled.
      if(projects && snapshot!==before)enqueue(id,{before});
    }
    for(const id of projects?.keys()??[])if(!next.has(id)){
      clear(id);
      running.get(id)?.controller.abort();
      owners.delete(domain.projectAnalysisNoteId(id));
      failed.delete(id);
      offline.delete(id);
    }
    if(!projects && Array.isArray(resume)){
      for(const id of resume)if(next.has(id))enqueue(id);
    }
    projects=next;
  }

  const automaticKey=input=>input.automaticKey??input.sourceKey;
  function needsAutomaticUpdate(job,input,library){
    if(input.awaitingEvidence||input.confirmFiles||!input.sources.length)return false;
    const previous=job.key??(job.before&&automaticKey(domain.outcomeGuideSources(job.before,library)));
    return previous!==automaticKey(input);
  }

  function knowledgeChanged(previous,latest) {
    if(stopped || !automatic)return;
    for(const id of domain.changedOutcomeProjects(previous,latest,owners,projects)){
      if(!available(id))continue;
      const job=pending.get(id);
      if(job?.key){enqueue(id);continue;}
      const snapshot=job?.before??projects?.get(id)??readProject(id);
      if(!snapshot)continue;
      const key=automaticKey(domain.outcomeGuideSources(snapshot,previous));
      if(job)job.key=key;
      enqueue(id,{key});
    }
  }

  function read(id) {
    if(stopped || !available(id))throw Error('项目已移除或正在维护');
    const snapshot=readProject(id);
    if(snapshot?.project.id!==id || snapshot.project.deletedAt)throw Error('项目已移除');
    const library=readKnowledge();
    const owner=domain.projectAnalysisNoteId(id);
    const note=library.notes.find(row=>row.id===owner);
    if(note?.archivedAt || library.deletedNoteIds?.includes(owner))throw Error('项目笔记已移除。');
    return {snapshot,library,note,input:domain.outcomeGuideSources(snapshot,library)};
  }

  // Newly supported originals stay local until the user has seen the actual
  // excerpts. No paths, bytes or attachment ids are accepted from the window.
  const proofFor=(id,input,files)=>createHash('sha256').update(JSON.stringify([id,input.sourceKey,files])).digest('hex');
  async function excerptsFor(id,input,signal){
    if(!readAttachment)throw Error('暂时无法读取项目附件，请稍后再试。');
    const files=await readOutcomeMaterials(input.attachments,(knowledge,fileId)=>readAttachment(id,knowledge,fileId),signal);
    signal?.throwIfAborted();
    return files;
  }
  async function preview(id,signal){
    const {input}=read(id);
    const files=await excerptsFor(id,input,signal);
    if(read(id).input.sourceKey!==input.sourceKey)throw Error('资料已变化，请重新核对。');
    return {proof:proofFor(id,input,files),files,hasText:input.hasText,sourceCount:input.sources.length};
  }

  async function run(id,requestId,job,signal,proof) {
    signal?.throwIfAborted();
    const current=running.get(id);
    if(current){
      const result=await current.done;
      signal?.throwIfAborted();
      return result;
    }
    if(!job)clear(id);
    const {snapshot,library,note,input}=read(id);
    if(job&&input.confirmFiles)return;
    if(input.confirmFiles&&!proof)throw Error('请先核对本次读取的文件，再整理成果笔记。');
    if(!input.sources.length){
      if(job)return;
      throw Error('先收藏项目资料或取得任务结果，再整理成果笔记。');
    }
    if(note?.collectionReview?.held && note.collectionReview.sourceKey===input.sourceKey)
      return {...(note.projectOutcome??note.projectOutcomeDraft),reviewPending:true};
    // A manual refresh may review an existing edition created before comparisons were added.
    // Background updates keep their existing source identity and never relaunch on every startup.
    const needsReview=input.stamps?.size>1 && note?.collectionReview?.sourceKey!==input.sourceKey;
    const retryFiles=!job&&note?.projectOutcome?.coverage?.some(entry=>entry.status==='failed');
    if(note?.projectOutcome?.sourceKey===input.sourceKey && (!needsReview || job)&&!retryFiles)return note.projectOutcome;
    if(job){
      if(failed.get(id)===input.sourceKey)return;
      if(!needsAutomaticUpdate(job,input,library))return;
    }
    const selected=connection();
    if(!selected){
      offline.add(id);
      if(job)return;
      throw Error('请先在设置中连接支持分析的 Agent');
    }
    offline.delete(id);
    const previous=(note?.projectOutcome??note?.projectOutcomeDraft)?.id;
    const controller=new AbortController();
    const lifetime=signal ? AbortSignal.any([controller.signal,signal]) : controller.signal;
    const notify=stage=>progress({projectId:id,requestId,automatic:!!job,stage});
    const done=Promise.resolve().then(async()=>{
      lifetime.throwIfAborted();
      notify('started');
      const ask=async message=>{
        const result=await assist(message,update=>notify(update.stage),{signal:lifetime});
        lifetime.throwIfAborted();
        if(!isAnalysisReceipt(result,message))throw Error('Agent 回复与本次整理请求不匹配');
        return result;
      };
      function readCurrent(){
        const latest=read(id);
        if(latest.input.sourceKey!==input.sourceKey){
          enqueue(id,{key:input.sourceKey});
          throw Error('整理期间项目资料有变化，将按最新资料重新整理。');
        }
        return latest;
      }
      let excerpts;
      if(input.attachments?.length){
        excerpts=await excerptsFor(id,input,lifetime);
        readCurrent();
        if(input.hasText===false&&!excerpts.some(entry=>entry.text))throw Error('没有读到可整理的文字。请检查原件，或添加文字资料。');
      }
      if(proof&&proofFor(id,input,excerpts??[])!==proof)throw Error('资料与刚才的预览不一致，请重新核对。');
      const request={kind:'project-outcome-guide',requestId,projectId:id,tool:selected.tool,
        connectionId:selected.connectionId,timeoutMs:120000,...domain.outcomeGuideRequest(snapshot.project,input,excerpts)};
      let receipt=await ask(request);
      const missing=domain.incompleteCalendarDays(receipt.output);
      if(missing.length){
        readCurrent();
        // Ask for one correction only. Never invent local durations or publish a broken timetable.
        const correction='上次返回的第 '+missing.join('、')+' 天缺少完整日历时段。请重新返回完整的旅行攻略，每项活动必须有 time 起止时间和 timing。依据不足时请估算并标为 estimated。';
        receipt=await ask({...request,requestId:randomUUID(),prompt:correction+'\n'+request.prompt});
        if(receipt.output?.template!=='travel' || domain.incompleteCalendarDays(receipt.output).length)
          throw Error('Agent 未补齐日历的起止时间，请重试。');
      }
      // No await between re-reading the sources and committing into the latest library.
      const latest=readCurrent();
      const guide=domain.readOutcomeGuide(receipt.output,requestId,input);
      if(excerpts?.length)guide.coverage=excerpts.map(({sourceId,name,status,text},i)=>({sourceId,name,status,
        ...(input.fileKeys?.[i]&&{fileKey:input.fileKeys[i],characters:text?.length??0})}));
      const saved=domain.applyProjectOutcome(latest.library,latest.snapshot,previous,guide);
      writeKnowledge(latest.library,id);
      failed.delete(id);
      notify(saved.reviewPending?'review':'saved');
      return saved;
    }).catch(error=>{
      if(!stopped && !lifetime.aborted){
        failed.set(id,input.sourceKey);
        notify('failed');
      }
      throw error;
    }).finally(()=>{
      running.delete(id);
      if(pending.has(id))enqueue(id);
    });
    running.set(id,{controller,done,automatic:!!job});
    return done;
  }

  return {
    projectsChanged, knowledgeChanged,
    preview,
    generate:(id,requestId,signal,proof)=>run(id,requestId,undefined,signal,proof),
    reconnect(){for(const id of offline)enqueue(id);},
    stop(){
      stopped=true;
      // Never replay the entire workspace. Save only pending IDs on a normal Quit,
      // excluding unrelated snapshot churn and projects whose inputs have not changed.
      if(automatic && savePending){
        try{
          const ids=new Set(offline);
          for(const [id,work] of running)if(work.automatic)ids.add(id);
          const library=pending.size ? readKnowledge() : undefined;
          for(const [id,job] of pending){
            const snapshot=readProject(id);
            if(!snapshot || snapshot.project.deletedAt)continue;
            const input=domain.outcomeGuideSources(snapshot,library);
            if(needsAutomaticUpdate(job,input,library))ids.add(id);
          }
          savePending([...ids]);
        }catch(error){console.warn('未能记录待整理项目',error.message);}
      }
      for(const id of pending.keys())clear(id);
      for(const {controller} of running.values())controller.abort();
    },
  };
}
