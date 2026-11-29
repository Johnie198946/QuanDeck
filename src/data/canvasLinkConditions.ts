export const canvasConditionLabels = {
  lte: '小于等于', gte: '大于等于', eq: '等于', contains: '包含', isTrue: '是', isFalse: '否',
} as const;
export type CanvasConditionOperator = keyof typeof canvasConditionLabels;

export type CanvasLinkCondition =
  | {field: string; operator: 'lte' | 'gte'; value: number}
  | {field: string; operator: 'eq' | 'contains'; value: string}
  | {field: string; operator: 'isTrue' | 'isFalse'; value?: never};

export const HOTEL_LINK_CONDITIONS: readonly CanvasLinkCondition[] = [
  {field: '每晚价格（人民币）', operator: 'lte', value: 2000},
  {field: '温泉', operator: 'isTrue'},
  {field: '含早餐', operator: 'isTrue'},
];

export function isCanvasLinkCondition(value: unknown): value is CanvasLinkCondition {
  if (!value || typeof value !== 'object' || !('field' in value) ||
      typeof value.field !== 'string' || !value.field.trim() || !('operator' in value)) return false;
  switch (value.operator) {
    case 'lte':
    case 'gte':
      return 'value' in value && typeof value.value === 'number' && Number.isFinite(value.value);
    case 'contains':
    case 'eq':
      return 'value' in value && typeof value.value === 'string' && value.value.trim().length > 0;
    case 'isTrue':
    case 'isFalse':
      return !('value' in value);
    default:
      return false;
  }
}

export function formatCanvasCondition(condition: CanvasLinkCondition): string {
  if (condition.operator === 'isTrue') return condition.field;
  if (condition.operator === 'isFalse') return condition.field + ' · 否';
  const symbol = {lte: '≤', gte: '≥', eq: '=', contains: '包含'}[condition.operator];
  if (condition.field === '每晚价格（人民币）' && typeof condition.value === 'number') {
    return '每晚 ' + symbol + ' ¥' + condition.value.toLocaleString('zh-CN');
  }
  return condition.field + ' ' + symbol + ' ' + condition.value;
}
