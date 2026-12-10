import type { CollaborationArtifact, CollaborationCommand, CollaborationSpec } from './collaboration';
import { boundClientInstallRequired, clientInstallRequired, validClientInstallReceipt } from './clientInstallEvidence';
import type { VerifiedDeliveryFile } from './deliveryContract';
import { hashText, stableContent } from './contentHash';
import type { Snapshot } from './types';

type Spec = Pick<CollaborationSpec, 'goal' | 'criteria'>;
type Role = 'before' | 'after' | 'result';
const labels: Record<Role, string> = {before: '改动前实图', after: '改动后实图', result: '实际运行截图'};

export interface CriterionEvidenceReceipt {
  criterionIndex: number;
  role: Role;
  path: string;
  observation: string;
  attachmentId: string;
  name: string;
  mimeType: string;
  sha256: string;
  bytes: number;
  imageSize: {width: number; height: number};
  verifiedAt: string;
}
export interface CriterionVisualReview {
  sourceSessionId: string;
  checkedAt: string;
  criterionIndexes: number[];
  sourceSessionIds?: string[];
  findings?: {criterionIndex:number; observation:string; sourceSessionId:string}[];
}
type Requirement = {index: number; text: string; roles: Role[]};
function fail(message: string, code = 'EVIDENCE_REQUIRED'): never {
  throw Object.assign(new Error(message), {code});
}

// Criteria often contain original note headings, attached reference images or instructions for the executor.
const referenceOnly = (text: string) => !text.trim() || /^\s*(?:!\[[^\]]*\]\([^)]+\)\s*$|(?:源代码|源码|文件夹|方法|执行方式)[：:])/u.test(text);
const visualSurface = /首页|界面|页面|表单|看板|客户端|前端|面板|弹窗|按钮|菜单|布局|排版|字号|字体|样式|工具栏|导航|标签|照片|图片|图像|截图|画面|实图|实拍|实机|实测图|\b(?:UI|screen|screenshots?|layout|button|dialog)\b/iu;
const visualChange = /重新设计|重做|重构|优化|实现|复刻|还原|对齐|改版|调整|改成|改为|改掉|修改|简化|修复|去掉|移除|新增|添加|展示出|不显示|不展示|没显示|看不到|被截断|遮挡|错位|溢出|\b(?:fix|implement|redesign|refactor|restyle)\b/iu;
const explicitImage = /(?:提供|提交|附上|交付|补充|展示|保留|验证|附|给出|需要|使用).{0,15}(?:运行截图|实测图|实图|实拍|实机画面|屏幕截图|截图)|(?:运行|实际|实机|真机|原始|真实).{0,6}(?:截图|界面照片)|(?:provide|attach|capture|include).{0,22}(?:screenshots?|screen captures?)/iu;
const beforeAfter = /(?:改动|修改|更新|修复|调整|优化|改版|实现|重构|变更)?前后.{0,12}(?:效果|对[照比]|截图|界面|图片|变化)|(?:对照|对比|比较).{0,8}(?:改动|修改|更新|修复)?前后|(?:旧版|改前|改动前|修改前).{0,20}(?:新版|改后|改动后|修改后)|(?:验收的)?成果.{0,8}(?:没有|缺少|需要|补充).{0,3}对[比照]|before.{0,12}after/iu;
const designOnly = /(?:只|仅)(?:需要|需|要|交付|提供|做|画|设计|输出).{0,10}(?:原型|设计稿|线框|效果图|示意图|mockup)|(?:无需|不用|禁止|暂不)(?:提交|提供|交付|附上|附)?(?:实际运行|实机|运行)?截图|(?:仅需|只需)(?:要)?(?:文字|解释|说明)|(?:优化|调整|制作|交付)(?:页面|界面)?(?:的)?(?:设计稿|线框稿|原型图)|^(?:请)?(?:解释|说明为什么|分析为什么|why is|explain why)|无需实现|\b(?:mockup|prototype|wireframe) only\b/iu;
function evidenceRoles(text: string, visualGoal = false): Role[] {
  if (referenceOnly(text) || designOnly.test(text)) return [];
  if (beforeAfter.test(text) && (visualGoal || visualSurface.test(text))) return ['before', 'after'];
  if (/(?:改动前|修改前|改前|旧版).{0,6}(?:截图|实图|画面)/u.test(text)) return ['before'];
  if (/(?:改动后|修改后|改后|新版).{0,6}(?:截图|实图|画面)/u.test(text)) return ['after'];
  if (explicitImage.test(text) || text.split(/[。！？；;\n]+/u).some(clause => visualSurface.test(clause) && visualChange.test(clause))) return ['result'];
  return [];
}

export function criterionEvidenceRequirements(spec: Spec): Requirement[] {
  const visualGoal = visualSurface.test(spec.goal);
  const rows = spec.criteria.map((text, index) => ({index, text, roles: evidenceRoles(text, visualGoal)}));
  // A generic acceptance line may omit an explicit evidence request in the goal.
  const goalRoles = evidenceRoles(spec.goal);
  const readOnly = spec.goal.startsWith('独立核对候选 ') && spec.goal.includes('只提供复核意见');
  if (readOnly) return rows.map(row => ({...row,roles:[]}));
  const goalHasPair = goalRoles.includes('before') && goalRoles.includes('after');
  const hasBefore = rows.some(row => row.roles.includes('before'));
  const hasAfter = rows.some(row => row.roles.includes('after'));
  if (goalRoles.length && (!rows.some(row => row.roles.length) || (goalHasPair && (!hasBefore || !hasAfter)))) {
    const target = rows.find(row => !referenceOnly(row.text) && !designOnly.test(row.text) &&
      (visualSurface.test(row.text) || /(?:任务目标|交付内容|原文要求|实际操作|逐项核对|符合要求)/u.test(row.text)));
    const fallback = (goalHasPair ? rows.find(row => row.roles.includes('before') || row.roles.includes('after')) : undefined) ??
      target ?? rows.find(row => !referenceOnly(row.text) && !designOnly.test(row.text));
    if (fallback) fallback.roles = goalRoles;
  }
  return rows;
}

const validSize = (value: VerifiedDeliveryFile['imageSize']) =>
  !!value && [value.width, value.height].every(n => Number.isSafeInteger(n) && n > 0);
const validImage = (file: Pick<CriterionEvidenceReceipt, 'sha256'|'bytes'|'verifiedAt'> & {mimeType?: string; imageSize?: CriterionEvidenceReceipt['imageSize']}) =>
  /^[a-f\d]{64}$/i.test(file.sha256) && Number.isSafeInteger(file.bytes) && file.bytes > 0 &&
  /^image\/(?:png|jpeg|webp)$/.test(file.mimeType ?? '') && validSize(file.imageSize) && Number.isFinite(Date.parse(file.verifiedAt));

function missingRoles(required: Requirement, receipts: CriterionEvidenceReceipt[]) {
  return required.roles.filter(role => !receipts.some(e => e.criterionIndex === required.index && e.role === role));
}

function repeatedImageIssues(receipts: CriterionEvidenceReceipt[], review?: CriterionVisualReview, requireReview = false) {
  const groups = new Map<string,CriterionEvidenceReceipt[]>();
  for (const row of receipts) {
    const group = groups.get(row.sha256) ?? [];
    group.push(row);
    groups.set(row.sha256, group);
  }
  const issues = new Map<number,string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const indexes = group.map(row => row.criterionIndex);
    const observations = group.map(row => row.observation.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu,''));
    let reason = '';
    if (new Set(indexes).size !== indexes.length) reason = '同一要求重复使用了相同图片，前后对照需要两张不同的实图';
    else if (new Set(observations).size !== observations.length) reason = '跨项引用同一图片，需要分别指出各项可见的具体变化';
    else if (requireReview) {
      const sessions = indexes.map(index => {
        const position = review?.criterionIndexes?.indexOf(index) ?? -1;
        return position < 0 ? undefined : review?.sourceSessionIds?.[position];
      });
      if (sessions.some(id => typeof id !== 'string' || !id.trim()) || new Set(sessions).size !== sessions.length)
        reason = '同一画面用于多项要求，缺少各项单独的看图结论';
    }
    if (reason) indexes.forEach(index => issues.set(index,reason));
  }
  return issues;
}

export function verifyCriterionEvidence(spec: Spec, raw: unknown, files: VerifiedDeliveryFile[] = []): CriterionEvidenceReceipt[] {
  const requirements = criterionEvidenceRequirements(spec);
  if (raw !== undefined && (!Array.isArray(raw) || raw.length > 100)) fail('逐项证据必须是至多 100 项的列表。');
  const receipts: CriterionEvidenceReceipt[] = [];
  for (const entry of (raw ?? []) as unknown[]) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail('逐项证据格式无效。');
    const item = entry as Record<string, unknown>;
    const {criterionIndex, role, path, observation} = item;
    if (Object.keys(item).some(key => !['criterionIndex','role','path','observation'].includes(key)) ||
        typeof criterionIndex !== 'number' || !Number.isSafeInteger(criterionIndex) || !requirements[criterionIndex] ||
        (role !== 'before' && role !== 'after' && role !== 'result') ||
        typeof path !== 'string' || !path.trim() || path.length > 4000 ||
        typeof observation !== 'string' || !observation.trim() || observation.length > 2000)
      fail('逐项证据须包含从 0 开始的验收项编号、画面类型、项目内图片路径和实际观察。');
    const file = files.find(f => f.path === path && validImage(f));
    if (!file?.attachmentId || !file.name || !validImage(file))
      fail(`第 ${criterionIndex + 1} 项「${path}」缺少已读取并解码的实际图片。`);
    const sha256 = file.sha256.toLowerCase();
    receipts.push({criterionIndex, role, path, observation: observation.trim(), attachmentId: file.attachmentId,
      name: file.name, mimeType: file.mimeType!, sha256, bytes: file.bytes, imageSize: {...file.imageSize!}, verifiedAt: file.verifiedAt});
  }
  for (const [index, issue] of repeatedImageIssues(receipts)) fail(`第 ${index + 1} 项：${issue}。`);
  const missing = requirements.flatMap(row => {
    const roles = missingRoles(row, receipts);
    return roles.length ? [`第 ${row.index + 1} 项缺少${roles.map(role => labels[role]).join('、')}`] : [];
  });
  if (missing.length) fail(missing.join('；') + '。请逐项补充画面和观察。');
  return receipts;
}

function reviewedIndexes(review: CriterionVisualReview | undefined, criteriaCount: number) {
  if (!review || typeof review.sourceSessionId !== 'string' || !review.sourceSessionId.trim() ||
      !Number.isFinite(Date.parse(review.checkedAt)) || !Array.isArray(review.criterionIndexes) ||
      review.criterionIndexes.some(index => !Number.isSafeInteger(index) || index < 0 || index >= criteriaCount)) return new Set<number>();
  return new Set(review.criterionIndexes);
}

// The existing artifact hash is a public checksum of its body. Bind the independent review to
// the exact artifact, spec, observations and image contents without changing that historical contract.
export function criterionReviewHash(projectId: string, artifact: CollaborationArtifact, spec: Spec & Partial<Pick<CollaborationSpec,'id'|'revision'>>) {
  return hashText(stableContent({
    projectId, id: artifact.id, key: artifact.key, run: artifact.runId, spec: spec.id, revision: spec.revision, bodyHash: artifact.hash,
    goal: spec.goal, criteria: spec.criteria, ...(artifact.prototypeUserReview && {prototypeUserReview:true}), install: artifact.clientInstallReceipt, evidence: artifact.criterionEvidence, review: artifact.criterionVisualReview,
  }));
}

export function assessCriterionEvidence(snapshot: Snapshot, artifact: CollaborationArtifact) {
  const ledger = snapshot.collaboration;
  const task = ledger?.tasks[artifact.key];
  const sub = ledger?.submissions.find(row => row.key === artifact.key && row.artifactId === artifact.id);
  const spec = ledger?.specs.find(row => row.key === artifact.key && row.revision === (sub?.specRevision ?? task?.specRevision));
  const requirements = spec ? criterionEvidenceRequirements(spec) : [];
  const run = artifact.runId ? ledger?.runs[artifact.runId] : undefined;
  const context = run && ledger?.contextPackages.find(entry => entry.id === run.contextPackageId && entry.key === artifact.key);
  const agentTask = task?.owner === 'agent' || !!run;
  const historicalAcceptance = !artifact.criterionReviewHash && !!sub && ledger?.reviews.some(r => r.key === artifact.key &&
    r.submissionId === sub.id && r.verdict === 'accepted');
  const installRequired = agentTask && !!spec && boundClientInstallRequired(snapshot,context || spec);
  const installIndex = installRequired ? (requirements.find(row => clientInstallRequired({goal:row.text, criteria:[]})) ??
    requirements.find(row => !referenceOnly(row.text)) ?? requirements[0])?.index : undefined;
  const applicable = !historicalAcceptance && agentTask && (installRequired || requirements.some(row => row.roles.length > 0));
  const review = reviewedIndexes(artifact.criterionVisualReview, requirements.length);
  const records = artifact.criterionEvidence ?? [];
  const repeated = repeatedImageIssues(records,artifact.criterionVisualReview,true);
  const session = run?.sessionId ? snapshot.sessions[run.sessionId] : undefined;
  const execution = [session?.runtime, ...(session?.previousTurns ?? []).map(turn => turn.runtime)]
    .find(rt => rt?.collaboration?.runId === artifact.runId);
  const inputHashes = new Set(execution?.preparedInputs?.map(input => input.sha256) ?? []);
  const output = artifact.outputId ? snapshot.outputs?.[artifact.outputId] : undefined;
  const outputBound = !!task && output?.taskId === task.taskId && (output.workItemId ?? undefined) === task.workItemId;
  const inputUsedAsResult = (record: CriterionEvidenceReceipt) => record.role !== 'before' && inputHashes.has(record.sha256);
  const verified = records.filter(record => {
    const matches = (f: NonNullable<CollaborationArtifact['attachments']>[number]) => f.id === record.attachmentId &&
      f.name === record.name && f.size === record.bytes && f.type === record.mimeType && f.sha256 === record.sha256;
    return validImage(record) && !inputUsedAsResult(record) && artifact.outputId &&
      artifact.attachments?.some(matches) && (!sub || (outputBound && output?.attachments?.some(matches)));
  });
  const writerIds = [artifact.runId, run?.sessionId, session?.source?.sessionId].filter(Boolean);
  const modelIds = [artifact.criterionVisualReview?.sourceSessionId, ...(artifact.criterionVisualReview?.sourceSessionIds ?? [])];
  const independent = !modelIds.some(id => !!id && writerIds.includes(id));
  const reviewBound = !!spec && !!artifact.criterionReviewHash && artifact.hash === hashText(artifact.body) &&
    artifact.criterionReviewHash === criterionReviewHash(snapshot.project.id, artifact, spec);
  const rows = requirements.map(row => {
    const requiresImage = applicable && !artifact.prototypeUserReview && row.roles.length > 0;
    const requiresInstall = applicable && installIndex === row.index;
    const required = requiresImage || requiresInstall;
    const evidence = verified.filter(receipt => receipt.criterionIndex === row.index);
    const missing = missingRoles(row, evidence);
    const reasons: string[] = [];
    if (requiresImage && missing.length) {
      reasons.push('缺少' + missing.map(role => labels[role]).join('、'));
      if (records.some(r => r.criterionIndex === row.index && inputUsedAsResult(r))) reasons.push('原要求配图只能用作改前参照');
    }
    else if (requiresImage && repeated.has(row.index)) reasons.push(repeated.get(row.index)!);
    else if (requiresImage && (!independent || !reviewBound || !review.has(row.index))) reasons.push('缺少这版画面的独立预验收记录');
    if (requiresInstall && (!validClientInstallReceipt(artifact.clientInstallReceipt) || !reviewBound))
      reasons.push('缺少本机客户端与本次构建一致的安装回执');
    const reason = reasons.join('；');
    return {index: row.index, text: row.text, required, requiresImage, requiresInstall, ready: !reason, reason, evidence};
  });
  return {applicable, ready: rows.every(row => row.ready), rows};
}

export function assertCriterionEvidenceReady(snapshot: Snapshot, artifact: CollaborationArtifact) {
  const rows = assessCriterionEvidence(snapshot, artifact).rows;
  const missing = rows.filter(row => !row.ready);
  if (missing.length) fail(missing.map(row => `第 ${row.index + 1} 项${row.reason}`).join('；'));
  return rows;
}

export type EvidenceFileReader = (projectId:string, attachmentId:string) => Promise<Uint8Array>;
export type ReadableEvidence = {attachmentId:string; sha256:string}[];

/** Recheck the bytes immediately before acceptance. Commands and renderers cannot supply this receipt. */
export async function rereadAcceptanceEvidence(snapshot: Snapshot, command: CollaborationCommand, read?: EvidenceFileReader): Promise<ReadableEvidence> {
  if (command.type !== 'review' || command.payload?.verdict !== 'accepted' || command.projectId !== snapshot.project.id ||
      snapshot.collaboration?.receipts[command.idempotencyKey]) return [];
  const key = command.workItemId ? command.taskId + '::' + command.workItemId : command.taskId;
  const ledger = snapshot.collaboration;
  const task = key && ledger?.tasks[key];
  if (!task || task.status !== 'in_review' || task.version !== command.expectedVersion ||
      task.latestSubmissionId !== command.payload.submissionId) return [];
  const submission = ledger!.submissions.find(row => row.key === key && row.id === task.latestSubmissionId);
  const artifact = ledger!.artifacts.find(a => a.key === key && a.id === submission?.artifactId);
  if (!artifact) return [];
  const evidence = assertCriterionEvidenceReady(snapshot,artifact).filter(row => row.requiresImage).flatMap(row => row.evidence);
  const receipts: ReadableEvidence = [];
  for (const file of new Map(evidence.map(row => [row.attachmentId,row])).values()) {
    if (!read) fail('当前连接无法回读候选截图，请在桌面客户端验收。');
    const bytes = await read(snapshot.project.id,file.attachmentId).catch(() => fail(`无法打开「${file.name}」，请补充本项实际图片。`));
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(bytes))),b => b.toString(16).padStart(2,'0')).join('');
    if (bytes.byteLength !== file.bytes || hash !== file.sha256) fail(`「${file.name}」内容已变化，请重新交付并预验收。`);
    receipts.push({attachmentId:file.attachmentId,sha256:hash});
  }
  return receipts;
}
