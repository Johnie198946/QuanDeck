import {TaskChoiceRequests} from '../../../ui/workbench/TaskReviewPanel';
import {reportState,reportRound} from '../../data/projections/projectTaskDeliveries';
import {ResultReviewEntry} from '../../../ui/workbench/ResultReviewEntry';
import { useId as useProjectOutcomeId } from 'react';
import { ProjectOutcomeEmpty, ProjectOutcomeIndex, ProjectOutcomeSearch } from '../../../ui/workbench/ProjectOutcomeReview';
import { DeliveryChangeDialog } from "./DeliveryChangeDialog";
import { DeliveryPublication } from "./DeliveryPublication";
import { receiptForSlot } from "../../data/deliveryContract";
import { DeliveryReview } from "./DeliveryReview";
import { deliveryReview } from "../../data/deliveryReview";
import { DeliveryVersionCompare } from "./DeliveryVersionCompare";
import { SpecLineagePanel } from "./SpecLineagePanel";
import { deliveryFocusEvent, requestDeliveryFocus, takeDeliveryFocus } from "./deliveryNavigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DELIVERY_STATE,
  deliveryPresentation,
  deliverySlotDepth,
  deliverySlotEntry,
  deliverySlotKey,
  deliveryRelations,
  deliverySlotPublication,
  type DeliveryScope,
} from "../../data/deliveryPresentation";
import { resultTime } from "../../data/results";
import { useWorkdeck } from "../../state/WorkdeckContext";
import { Icon } from "../ui/Icon";
import { TaskOutputButton } from "../outputs/OutputDialog";
import { ResultDocument } from "./ResultDocument";
import { useResultResize } from "./useResultResize";
import { clearResultFilters, historyCard, matchesResult, ProjectResultIndex, slotCard } from "../projects/projectResultCards";
import "./delivery-map.css";

export function DeliveryMap({ scope = {}, projectBrowser = false, taskFilter, projectSubmit, onSourceTask }: {
  scope?: DeliveryScope; projectBrowser?: boolean; taskFilter?: ReactNode; projectSubmit?: ReactNode; onSourceTask?:(taskId:string,itemId?:string,resultId?:string)=>void;
}) {
  const { snap, openWorkspace, openSourceSession, openProjectDirection } = useWorkdeck();
  const {taskId:scopeTask, workItemId:scopeItem}=scope;
  const view = useMemo(()=>deliveryPresentation(snap,{taskId:scopeTask,workItemId:scopeItem},projectBrowser),[snap,scopeTask,scopeItem,projectBrowser]);
  const [filters,setFilters]=useState(clearResultFilters);
  const cards=useMemo(()=>projectBrowser ? [
    ...view.slots.map(item=>slotCard(snap,item)), ...view.history.map(item=>historyCard(snap,item)),
  ] : [],[snap,view,projectBrowser]);
  const visibleCards=cards.filter(card=>matchesResult(card,filters));
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState(false);
  const [historyId, setHistoryId] = useState("");
  useEffect(() => {
    const focus = () => {
      const id = takeDeliveryFocus(snap.project.id, scope);
      if (!id) return;
      const target = view.slots.find(item => item.id === id || item.artifact?.outputId === id || deliverySlotEntry(snap, item)?.record.id === id);
      if (target) {
        setFilters(clearResultFilters);
        setSelected(deliverySlotKey(target));
        setHistoryId("");
      } else {
        const record = view.history.find(row => row.entry.record.id === id || row.entry.record.outputId === id);
        if (record) {
          setFilters(clearResultFilters);
          setSelected("");
          setHistoryId(record.entry.record.id);
        }
      }
    };
    focus();
    window.addEventListener(deliveryFocusEvent, focus);
    return () => window.removeEventListener(deliveryFocusEvent, focus);
  }, [snap, scope.taskId, scope.workItemId, view]);
  const reviewShelf=projectBrowser && document.documentElement.dataset.workbench === 'desktop';
  const outcomePreviewId=useProjectOutcomeId();
  const reader = useRef<HTMLDivElement>(null);
  const resizeRef = useResultResize();
  const activeCard=visibleCards.find(card=>card.history ? card.key===historyId : !historyId && card.key===selected) ?? visibleCards[0];
  const slot = projectBrowser
    ? !activeCard?.history ? view.slots.find(item=>deliverySlotKey(item)===activeCard?.key) : undefined
    : !historyId ? view.slots.find(item=>deliverySlotKey(item)===selected)??view.slots[0] : undefined;
  const historical = projectBrowser
    ? activeCard?.history ? view.history.find(item=>item.entry.record.id===activeCard.key) : undefined
    : view.history.find(item=>item.entry.record.id===historyId) ?? (!view.slots.length ? view.history[0] : undefined);
  const report = historical?.entry ?? (slot ? deliverySlotEntry(snap, slot) : null);
  const taskId = slot?.taskId ?? historical?.taskId;
  const itemId = slot?.workItemId ?? historical?.entry.record.itemId;
  const task = taskId ? snap.tasks[taskId] : undefined;
  const child = taskId && itemId ? snap.orchestrations?.[taskId]?.items[itemId] : undefined;
  const plan = slot && view.plans.find((item) => item.id === slot.planId);
  const relations = slot
    ? deliveryRelations(slot, view.contributions)
    : { sources: [], targets: [] };
  const publication = slot && deliverySlotPublication(snap, slot, scope);
  const retired = view.plans.flatMap((plan) =>
    plan.slots.filter(
      (item) =>
        item.retired &&
        (!scope.taskId || item.taskId === scope.taskId) &&
        (!scope.workItemId || item.workItemId === scope.workItemId),
    ),
  );
  const receipt = slot && receiptForSlot(slot.artifact, slot);
  const candidates = view.slots.filter((item) => item.state === "candidate").length;
  const revisions = view.slots.filter((item) =>
    ["changes_requested", "stale"].includes(item.state),
  ).length;
  const missing = view.slots.filter((item) =>
    ["empty", "running", "blocked"].includes(item.state),
  ).length;
  const select = (key: string, history = false) => {
    setSelected(history ? "" : key);
    setHistoryId(history ? key : "");
    if (matchMedia("(max-width: 760px)").matches)
      requestAnimationFrame(() => {
        reader.current?.scrollIntoView({
          behavior: (matchMedia("(prefers-reduced-motion: reduce)").matches || reviewShelf && document.documentElement.dataset.motion==="reduced") ? "auto" : "smooth",
          block: "start",
        });
        reader.current?.focus({ preventScroll: true });
      });
  };
  const openTaskResults = () =>
    task &&
    openWorkspace(task.id, {
      view: "results",
      selected: itemId ?? null,
      itemId: itemId ?? null,
      focus: true,
    });
  const atTitle = !!scope.taskId && !projectBrowser && deliveryReview(snap, report?.artifactId)?.reviewable;
  const reviewArtifact=slot?.artifact?.id ?? report?.artifactId;
  const reviewResult=reviewShelf && taskId && report ? {snapshot:snap,taskId,itemId,artifactId:reviewArtifact,result:report,
    onOpenSource:onSourceTask?()=>onSourceTask(taskId,itemId):undefined,
    openRelated:onSourceTask?(projectId:string,id:string)=>{if(projectId===snap.project.id)onSourceTask(id);}:undefined} : undefined;
  const definitionTools = <div className="qd-map-toolbar">
        <div className="qd-map-definition-actions">
          {(view.plans.length > 0 || scope.taskId) && (
            <button type="button" className="qd-link" onClick={() => setEditing(true)}>
              <Icon name={view.slots.length ? "sliders" : "plus"} size={14} />
              {view.slots.length ? "调整交付清单" : "定义交付件"}
            </button>
          )}
          {!view.total && !scope.taskId && (
            <button
              type="button"
              className="qd-link"
              onClick={() => openProjectDirection(snap.project.id)}
            >
              确定项目方向
              <Icon name="arrow-right" size={14} />
            </button>
          )}
        </div>
        <DeliveryPublication scope={scope} />
      </div>;
  const reviewTools = <>
    {!reviewResult && report && !atTitle && <DeliveryReview artifactId={report.artifactId}/>}
    <DeliveryVersionCompare snapshot={snap} taskId={taskId ?? scopeTask} itemId={itemId ?? scopeItem}
      openSource={openSourceSession} tabular={projectBrowser}
      openVersion={reviewShelf && taskId ? artifact=>artifact!==reviewArtifact && <ResultReviewEntry snapshot={snap} taskId={taskId} itemId={itemId} artifactId={artifact}
        openRelated={reviewResult?.openRelated} onOpenSource={onSourceTask?()=>onSourceTask(taskId,itemId):undefined}>查看此版</ResultReviewEntry> : undefined}/>
  </>;
  return (
    <section
      ref={resizeRef}
      className={reviewShelf ? "qd-delivery-map qr-project-outcomes" : "qd-delivery-map"}
      aria-label={scope.taskId ? "任务交付地图" : "项目交付地图"}
    >
      {projectBrowser ? <header className="qm-result-tools"><div><h2>成果</h2><small>{visibleCards.length===cards.length ? cards.length+' 件' : visibleCards.length+' / '+cards.length+' 件'}</small></div>
        {reviewShelf ? <ProjectOutcomeSearch cards={visibleCards} active={activeCard} pick={select}
      query={filters.query} onQuery={query=>setFilters(current=>({...current,query}))}
      focusReader={()=>reader.current?.focus({preventScroll:true})}/> : <label className="qm-result-search"><Icon name="search" size={16}/>
          <input type="search" aria-label="搜索成果" placeholder="搜索任务或成果…" value={filters.query} onChange={event=>setFilters({...filters,query:event.target.value})}/></label>}
        {taskFilter}
        <select aria-label="成果类型" value={filters.kind} onChange={event=>setFilters({...filters,kind:event.target.value})}><option value="">全部类型</option>
          {[...new Set(cards.map(card=>card.kind))].map(kind=><option key={kind}>{kind}</option>)}</select>
        <select aria-label="成果状态" value={filters.state} onChange={event=>setFilters({...filters,state:event.target.value})}><option value="">全部状态</option>
          {[...new Set(cards.map(card=>card.state))].map(state=><option key={state}>{state}</option>)}</select>
        {scopeTask ? <TaskOutputButton taskId={scopeTask} itemId={scopeItem}/> : projectSubmit}
      </header> : <header className="qd-map-summary">
        <div>
          <h2>
            {view.total
              ? `${view.accepted} / ${view.total} 件必需成果已验收`
              : view.slots.length
                ? `${view.slots.length} 件可选成果`
                : view.history.length ? "任务成果" : "先确定要交付什么"}
          </h2>
          {!!view.total && view.optional > 0 && <p>另有 {view.optional} 件可选成果</p>}
        </div>
        {!!view.total && (
          <dl className="qd-map-counts">
            <div>
              <dt>候选</dt>
              <dd>{candidates}</dd>
            </div>
            <div>
              <dt>待补齐</dt>
              <dd>{missing}</dd>
            </div>
            <div>
              <dt>待修改</dt>
              <dd>{revisions}</dd>
            </div>
          </dl>
        )}
      </header>}
      {!projectBrowser && !atTitle && definitionTools}
      {editing && (
        <DeliveryChangeDialog
          scope={scope}
          plans={view.plans}
          initialPlanId={slot?.planId}
          onClose={() => setEditing(false)}
        />
      )}
      {projectBrowser && !visibleCards.length && (reviewShelf ? <ProjectOutcomeEmpty filtered={!!cards.length} clear={()=>setFilters(clearResultFilters)}/> : <p className="qm-record-empty" role="status"><Icon name="box" size={24}/>
        {cards.length ? '没有符合条件的成果' : '还没有成果'}
        {cards.length>0&&<button className="qd-link" type="button" onClick={()=>setFilters(clearResultFilters)}>清除筛选</button>}
      </p>)}
      {(projectBrowser ? visibleCards.length>0 : view.slots.length > 0 || view.history.length > 0) && (
        <div className={reviewShelf ? "qd-map-layout qr-outcome-columns" : "qd-map-layout"}>
          {projectBrowser ? reviewShelf ? <ProjectOutcomeIndex quickReview={reviewResult && <ResultReviewEntry {...reviewResult}>
      <Icon name="expand" size={15}/><span className="qr-calendar-sr">审阅所选成果 {activeCard?.title}</span></ResultReviewEntry>} cards={visibleCards} active={activeCard} pick={select}
      controls={outcomePreviewId} timeZone={snap.project.timeZone}/> : <ProjectResultIndex cards={visibleCards} active={activeCard?.key} pick={select} timeZone={snap.project.timeZone}/> : <nav className="qd-map-index" aria-label="交付件地图">
            {!!view.slots.length && (
              <>
                <h3>
                  交付清单 <span>{view.slots.length}</span>
                </h3>
                <ol>
                  {view.slots.map((item, index) => (
                    <li
                      key={deliverySlotKey(item)}
                      className={`depth-${deliverySlotDepth(item, view.slots)}`}
                    >
                      <button
                        type="button"
                        className={`state-${item.state}`}
                        data-delivery-slot={item.id}
                        data-delivery-plan={item.planId}
                        data-state={item.state}
                        aria-current={
                          slot?.id === item.id && slot.planId === item.planId ? "true" : undefined
                        }
                        onClick={() => select(deliverySlotKey(item))}
                      >
                        <span className="qd-map-number">{String(index + 1).padStart(2, "0")}</span>
                        <span className="qd-map-chapter-title">
                          <strong>{item.title}</strong>
                          {scope.taskId && (
                            <span className="qd-map-owner">
                              {item.workItemId
                                ? `子任务 · ${snap.orchestrations?.[item.taskId]?.items[item.workItemId]?.title ?? "原子任务"}`
                                : "本任务"}
                            </span>
                          )}
                          <small>
                            <i />
                            {DELIVERY_STATE[item.state]}
                            {item.contract?.required === false && " · 可选"}
                          </small>
                        </span>
                        <Icon name={item.artifact ? "chevron-right" : "dot"} size={14} />
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {!!view.history.length && (
              <div className="qd-map-history">
                <h3>
                  {view.slots.length ? "未归入清单的记录" : "交付记录"}{" "}
                  <span>{view.history.length}</span>
                </h3>
                <p>
                  {view.slots.length
                    ? "这些记录保留供查阅，不计入清单完成情况。"
                    : "点开阅读正文与附件。"}
                </p>
                <ol>
                  {view.history.map((item) => (
                    <li key={item.entry.record.id}>
                      <button
                        type="button"
                        aria-current={
                          historical?.entry.record.id === item.entry.record.id ? "true" : undefined
                        }
                        onClick={() => select(item.entry.record.id, true)}
                      >
                        <Icon name="folder" size={15} />
                        <span>
                          <strong>{item.entry.record.title}</strong>
                          <small>
                            {scope.taskId ? resultTime(item.entry.record.at) : item.taskTitle} · {item.entry.status}
                          </small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </nav>}
          <div
            ref={reader}
            tabIndex={-1}
            id={reviewShelf?outcomePreviewId:undefined} className={reviewShelf ? "qd-map-reader qr-outcome-reader" : "qd-map-reader"}
            data-delivery-slot={slot?.id}
            data-delivery-plan={slot?.planId}
            data-state={slot?.state}
            aria-label="选中交付件内容"
          >
            {report && taskId && (
              <ResultDocument
                key={`${slot ? deliverySlotKey(slot) : "history"}:${report.record.id}`}
                entry={report}
                projectReview={!!reviewResult} reviewEntry={reviewResult ? <div className="qr-map-review-entry"><small>{report && reportRound(snap,report)}</small><ResultReviewEntry {...reviewResult}/></div> : atTitle ? <div className="qd-title-review"><DeliveryReview artifactId={report.artifactId} /></div> : undefined}
                taskId={taskId}
                statusLabel={slot ? DELIVERY_STATE[slot.state] : reviewResult && report ? reportState(snap,report) : undefined}
                allowEdit={!slot?.contract}
              />
            )}
            {!report && <header className="qd-map-reader-context">
              <div>
                <span>{historical ? "已有交付" : (plan?.title ?? "交付件")}</span>
                <strong>{slot?.title ?? historical?.entry.record.title}</strong>
              </div>
              {slot && (
                <span className={`qd-map-state state-${slot.state}`}>
                  <i />
                  {DELIVERY_STATE[slot.state]}
                </span>
              )}
            </header>}
            {slot && (
              <div className="qd-map-origin">
                <span>
                  来自 {task?.title ?? "原任务"}
                  {child && <> / {child.title}</>}
                </span>
                {!scope.taskId && task && (
                  <button type="button" onClick={openTaskResults}>
                    任务成果地图
                    <Icon name="arrow-right" size={12} />
                  </button>
                )}
                {slot.sourceSessionId && (
                  <button type="button" onClick={() => openSourceSession(slot.sourceSessionId!)}>
                    来源会话
                    <Icon name="external" size={12} />
                  </button>
                )}
              </div>
            )}
            {slot?.contract && (
              <dl className="qd-map-contract">
                <div>
                  <dt>形式</dt>
                  <dd>
                    {slot.contract.kind === "file" ? "独立文件" : "正文"} ·{" "}
                    {slot.contract.format.toUpperCase()}
                  </dd>
                </div>
                <div>
                  <dt>要求</dt>
                  <dd>{slot.contract.required ? "必需交付" : "可选交付"}</dd>
                </div>
                <div>
                  <dt>验证</dt>
                  <dd>{receipt ? "内容已验证" : "等待有效交付"}</dd>
                </div>
                <div>
                  <dt>清单</dt>
                  <dd>v{plan?.version ?? 1}</dd>
                </div>
                <div>
                  <dt>发布</dt>
                  <dd>
                    {publication
                      ? `v${publication.version}${publication.current ? " 已发布" : " · 待更新"}`
                      : "尚未发布"}
                  </dd>
                </div>
              </dl>
            )}
            {slot?.contract && (
              <details className="qd-map-criteria">
                <summary>验收条件 · {slot.contract.criteria.length}</summary>
                <ol>
                  {slot.contract.criteria.map((criterion, index) => (
                    <li key={index}>{criterion}</li>
                  ))}
                </ol>
              </details>
            )}
            {(relations.sources.length > 0 || relations.targets.length > 0) && (
              <details className="qd-map-contributions">
                <summary>
                  贡献关系 ·{" "}
                  {relations.sources.length
                    ? `${relations.sources.length} 份来源`
                    : `${relations.targets.length} 个上级成果`}
                </summary>
                {relations.sources.length > 0 && (
                  <div>
                    <h3>由这些任务成果组成</h3>
                    {relations.sources.map((source) => (
                      <button
                        type="button"
                        key={deliverySlotKey(source)}
                        onClick={() => {
                          requestDeliveryFocus(
                            snap.project.id,
                            { taskId: source.taskId, workItemId: source.workItemId },
                            source.id,
                          );
                          openWorkspace(source.taskId, {
                            view: "results",
                            selected: source.workItemId ?? null,
                            itemId: source.workItemId ?? null,
                            focus: true,
                          });
                        }}
                      >
                        <span>
                          {source.title}
                          <small>
                            {snap.tasks[source.taskId]?.title} · {DELIVERY_STATE[source.state]}
                          </small>
                        </span>
                        <Icon name="arrow-right" size={14} />
                      </button>
                    ))}
                  </div>
                )}
                {relations.targets.length > 0 && (
                  <div>
                    <h3>贡献到</h3>
                    {relations.targets.map((target) => (
                      <button
                        type="button"
                        key={deliverySlotKey(target)}
                        onClick={() => {
                          if (
                            snap.collaboration?.goalPlans?.[target.planId]?.at(-1)?.scope ===
                            "project"
                          ) {
                            requestDeliveryFocus(snap.project.id, {}, target.id);
                            window.dispatchEvent(new CustomEvent("quandeck:show-results"));
                          } else {
                            requestDeliveryFocus(
                              snap.project.id,
                              { taskId: target.taskId, workItemId: target.workItemId },
                              target.id,
                            );
                            openWorkspace(target.taskId, {
                              view: "results",
                              selected: target.workItemId ?? null,
                              itemId: target.workItemId ?? null,
                              focus: true,
                            });
                          }
                        }}
                      >
                        <span>
                          {target.title}
                          <small>{DELIVERY_STATE[target.state]}</small>
                        </span>
                        <Icon name="arrow-right" size={14} />
                      </button>
                    ))}
                  </div>
                )}
              </details>
            )}
            {slot?.description && <p className="qd-map-expectation">{slot.description}</p>}
            {slot?.missingReason && (
              <p className={`qd-map-reason state-${slot.state}`} role="status">
                <Icon name={slot.artifact ? "alert" : "clock"} size={16} />
                {slot.missingReason}
              </p>
            )}
            {reviewResult && report?.sessionId && <TaskChoiceRequests snapshot={snap} taskId={reviewResult.taskId} itemId={reviewResult.itemId} sessionId={report.sessionId} runId={report.runId}/>}
            {reviewTools}
            {!report && slot ? (
              <section className="qd-map-empty-slot" aria-label={`${slot.title}尚无成果`}>
                <span className="qd-map-empty-mark" aria-hidden="true">
                  <Icon name="folder" size={28} />
                </span>
                <h2>{slot.title}，这里先留白</h2>
                <p>
                  {slot.state === "running"
                    ? "对应任务正在执行，收到真实交付后会自动填入。"
                    : slot.state === "blocked"
                      ? "完成缺少的条件后，对应任务可以继续。"
                      : "还没有与这件交付要求匹配的内容。"}
                </p>
                <div className="qd-map-empty-line" />
                <small>位置已保留 · 收到有效交付后自动归位</small>
                {task && <TaskOutputButton taskId={task.id} itemId={itemId} />}
              </section>
            ) : null}
            {historical && (
              reviewShelf && task ? <div className="qd-map-origin">
              <span>来自 {historical.taskTitle} · {resultTime(historical.entry.record.at)}</span>
              <button type="button" onClick={()=>onSourceTask?onSourceTask(task.id,itemId,report?.record.id):openTaskResults()}>打开来源任务<Icon name="arrow-right" size={12}/></button>
            </div> : <p className="qd-map-history-note">
                {historical.taskTitle} · {resultTime(historical.entry.record.at)}
                。此记录不会填充其他待交付位置。
              </p>
            )}
          </div>
        </div>
      )}
      {atTitle && <details className="qm-result-settings"><summary>交付清单与发布</summary>{definitionTools}</details>}
      {projectBrowser ? <details className="qm-result-settings"><summary>交付清单与项目规范</summary>
        <div className="qd-map-toolbar"><button className="qd-link" type="button" onClick={()=>view.plans.length || scopeTask ? setEditing(true) : openProjectDirection(snap.project.id)}>
          {view.plans.length ? '调整交付清单' : scopeTask ? '定义交付件' : '确定项目方向'}</button><DeliveryPublication scope={scope}/></div>
        <SpecLineagePanel taskKey={slot?.taskKey} artifactId={slot?.artifact?.id}/>
      </details> : <SpecLineagePanel taskKey={slot?.taskKey} artifactId={slot?.artifact?.id}/>}
      {retired.length > 0 && (
        <details className="qd-map-retired">
          <summary>已取消的交付件 · {retired.length}</summary>
          <ul>
            {retired.map((item) => (
              <li key={deliverySlotKey(item)}>
                <strong>{item.title}</strong>
                <span>{item.retired!.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!scope.taskId && view.tasks.length > 0 && (
        <details className="qd-map-task-directory">
          <summary>查看任务成果地图 · {view.tasks.length}</summary>
          <ul>
            {view.tasks.map((item) => (
              <li key={item.taskId}>
                <button
                  type="button"
                  onClick={() => openWorkspace(item.taskId, { view: "results", focus: true })}
                >
                  {item.title}
                  <Icon name="arrow-right" size={14} />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
