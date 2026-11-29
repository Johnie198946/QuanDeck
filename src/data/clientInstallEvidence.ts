import type { CollaborationContext, CollaborationSpec } from './collaboration';
import { hashText } from './contentHash';
import type { Snapshot } from './types';
import { taskSourceDirectory } from './taskSourceDirectory';

export interface ClientInstallReceipt {
  target: 'QuanDeck';
  installedVersion: string;
  installedHash: string;
  buildHash: string;
  beforeHash: string;
  checkedAt: string;
}
type InstallSpec = Pick<CollaborationSpec,'goal'|'criteria'> & {reworkReview?: {note: string}};

// Only installation on the user's own client carries this check. Shipping to someone
// else, drafting release instructions and discussing a hypothetical update have different outcomes.
const local = /(?:本机|本地|本台|这台电脑|我(?:的)?电脑|应用程序(?:目录|文件夹)?)(?:上|里|中)?(?:安装)?的?\s*[「“]?\s*(?:QuanDeck\s*)?(?:客户端|桌面端|Mac\s*端|端|QuanDeck)|本客户端|本桌面端|我(?:自己)?的(?:客户端|桌面端)|local\s+(?:QuanDeck|desktop\s+(?:app|client))|\/Applications\/QuanDeck\.app/iu;
const operation = /更新|升级|替换|重装|安装|装好|\b(?:update|upgrade|install|replace)\b/iu;
const exempt = /(?:不用|不必|无需|暂不|不要|不要求|先不|不再)(?:.{0,8})(?:更新|升级|替换|安装|重装)|(?:只|仅)(?:需|要)?(?:提供|给|交付|输出|设计)?(?:说明|设计稿|原型|步骤|方案)|^(?:假设|假如|如果|若|如何|怎样|怎么|是否|能否|说明如何|解释如何|请解释|how to|if\b)|(?:已经|已)(?:是最新|安装|升级|更新|替换)|(?:客户端|桌面端)(?:更新|安装)(?:流程|教程|文档|说明|机制|按钮|入口|提醒|弹窗)/iu;
function requested(text: string) {
  return text.split(/[。！？；;\n]+/u).some(clause => {
    const part = clause.trim();
    return local.test(part) && operation.test(part) && !exempt.test(part) &&
      !/(?:给|到|替)(?:其他用户|客户的|用户的电脑|同事的|他人|别人)/u.test(part);
  });
}
export function clientInstallRequired(spec: InstallSpec, originalInput = '') {
  if (spec.goal.startsWith('独立核对候选 ') && spec.goal.includes('只提供复核意见')) return false;
  const feedback = spec.reworkReview?.note;
  if (feedback && local.test(feedback) && exempt.test(feedback) && !requested(feedback)) return false;
  return [feedback ?? '',spec.goal,...spec.criteria,originalInput].some(requested);
}
type InstallContext = InstallSpec & Pick<CollaborationContext,'key'> & Partial<Pick<CollaborationContext,'runId'|'userInput'|'discussionTarget'>>;
export function boundClientInstallRequired(snapshot: Snapshot, context: InstallContext) {
  const run = context.runId && snapshot.collaboration?.runs[context.runId];
  if (context.discussionTarget || (run && run.purpose !== 'execution')) return false;
  const pin = context.userInput;
  const input = pin && snapshot.intelligence?.intakes.find(item => item.id === pin.id);
  const original = input && hashText(input.text) === pin!.hash ? input.text : '';
  const task = snapshot.collaboration?.tasks[context.key];
  const directory = task && taskSourceDirectory(snapshot,task.taskId,task.workItemId)?.path;
  const product = [snapshot.project.name,directory?.split(/[\\/]/u).filter(Boolean).at(-1),
    context.goal,...context.criteria,context.reworkReview?.note,original].some(value => value && /QuanDeck/iu.test(value));
  return product && clientInstallRequired(context, original);
}
export function validClientInstallReceipt(receipt: ClientInstallReceipt | undefined) {
  return !!receipt && receipt.target === 'QuanDeck' && typeof receipt.installedVersion === 'string' &&
    receipt.installedVersion.trim().length > 0 && /^[a-f\d]{64}$/i.test(receipt.beforeHash) &&
    /^[a-f\d]{64}$/i.test(receipt.installedHash) && receipt.installedHash === receipt.buildHash &&
    Number.isFinite(Date.parse(receipt.checkedAt));
}
