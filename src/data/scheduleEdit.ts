/** Calendar blocks reserve time without changing the semantics of a reminder or its deadline. */
export function checkSlot(minutes:number,dayEnd:boolean) {
  if(!Number.isInteger(minutes)||minutes<0||minutes>1440||(dayEnd&&minutes!==0))
    throw Error('日历时长需要在一天以内，全天待办无需时长。');
}
export interface ScheduleEdit {
  reservation?:{minutes:number; expected:number};
  expectedTitle: string;
  expectedAt: number;
  title: string;
  at: number;
  dayEnd: boolean;
  timeChanged: boolean;
}

export function checkScheduleEdit(edit: ScheduleEdit, title: string, at: number, reserved=0) {
  if(edit?.reservation){
    checkSlot(edit.reservation.minutes,edit.dayEnd);
    if(reserved!==edit.reservation.expected)throw Error('时长已更新，请重新打开日程再编辑。');
  }
  if (!edit || typeof edit.title !== 'string' || !edit.title.trim() || /[\r\n]/.test(edit.title))
    throw Error('请填写日程标题');
  if (!Number.isFinite(new Date(edit.at).getTime()) || typeof edit.at !== 'number' ||
      typeof edit.dayEnd !== 'boolean' || typeof edit.timeChanged !== 'boolean' || (!edit.timeChanged && edit.at !== at))
    throw Error('请检查日程日期和时间');
  if (edit.expectedTitle !== title || edit.expectedAt !== at) throw Error('日程刚有变更，请重新打开后再编辑');
}
