export const automaticRepairActor = 'QuanDeck 自动补齐';
export function repairInstruction(reason: string) {
  return ('请在原会话继续完成已授权的任务并提交新版成果。请补齐以下缺项，验证后附上相应交付物或证据。\n' + reason).slice(0, 5000);
}
