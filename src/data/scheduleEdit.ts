export interface ScheduleEdit {
  expectedTitle: string;
  expectedAt: number;
  title: string;
  at: number;
  dayEnd: boolean;
  timeChanged: boolean;
}

export function checkScheduleEdit(edit: ScheduleEdit, title: string, at: number) {
  if (!edit || typeof edit.title !== 'string' || !edit.title.trim() || /[\r\n]/.test(edit.title))
    throw Error('请填写日程标题');
  if (!Number.isFinite(new Date(edit.at).getTime()) || typeof edit.at !== 'number' ||
      typeof edit.dayEnd !== 'boolean' || typeof edit.timeChanged !== 'boolean' || (!edit.timeChanged && edit.at !== at))
    throw Error('请检查日程日期和时间');
  if (edit.expectedTitle !== title || edit.expectedAt !== at) throw Error('日程刚有变更，请重新打开后再编辑');
}
