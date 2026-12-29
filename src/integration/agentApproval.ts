import { TOOL_LABELS, type ToolId } from './contracts';
import type { AgentApprovalSettingsSnapshot } from './desktop';

export const approvalLabels = { manual: '人工逐次审批', ai: 'AI 决策', full: '完全放开' };
export const toolLabel = (tool: string) => TOOL_LABELS[tool as ToolId] ?? tool;

export function approvalSummary({mode, agents}: AgentApprovalSettingsSnapshot) {
  if (!mode) {
    const grants = agents.filter(row => !row.inheritsSource && row.mode !== 'manual')
      .map(row => toolLabel(row.tool) + ' 使用「' + approvalLabels[row.mode] + '」');
    return '尚未统一设置，沿用各 Agent 原有授权。' + (grants.length ? grants.join('，') + '。' : '');
  }
  if (mode === 'full') return '全部工具已设为「完全放开」。具体范围取决于各 Agent，系统或工具仍可能要求确认。';
  const manual = agents.filter(row => row.mode !== mode).map(row => toolLabel(row.tool));
  return '全部工具已设为「' + approvalLabels[mode] + '」。' +
    (manual.length ? manual.join('、') + ' 仍需人工审批。' : '');
}
