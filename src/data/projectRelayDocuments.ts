import {projectLedgerTable,renderLedgerTable} from './projectLedgerTable';
import {closureLabel} from './taskClosure';
import {agendaRows,agendaSections,appointmentRows,appointmentSections} from './projections/projectAgendaMemory';
import type { buildProjectRelayMemory } from './projectRelayMemory';

type Memory = ReturnType<typeof buildProjectRelayMemory>;

const ledgerSections: Record<string, string> = {
  appointments:'关联日程',agendaProgress:'日程进展',
  automatic:'自动整理与来源',dimensions:'业务字段与指标', fieldsHistory:'业务字段修订', outputLinks:'输入输出对应关系', useHistory:'人工核对记录',
  origins:'项目建档与版本', subprojects:'子项目', recentNoteReplies: '最近的笔记任务回复', project: '项目资料', members: '协作成员', tasks: '任务要求', pastRequirements: '历史要求',
  humanRequirements: '要求与约束', humanPreferences: '用户偏好', sharedDecisions: '共同决策',
  plans: '设计与讨论', projectSpec: '来源与版本', notebook: '归入项目的笔记与研讨',
  artifacts: '成果版本', outputs: '其他输出物', files: '附件与用途', submissions: '提交记录',
  reviews: '验收记录', handoffs: '交接记录', transfers: '交接去向', checkpoints: '进度记录',
  executions: '执行历史', observations: '复盘观察', lessons: '项目经验', annotations: '反馈', workChanges: '分工变动',
};

function record(value: unknown): string {
  // Indented JSON preserves multi-line values, field provenance and identifiers when opened as Markdown.
  return JSON.stringify(value, null, 2).split('\n').map(line => '    ' + line).join('\n');
}

export function projectRelayDocuments({ledger, blackboard}: Memory,table=projectLedgerTable({ledger,blackboard})) {
  const labels: Record<string, string> = { recheck_delivery:'待复核与阻塞', resolve_blocker:'待复核与阻塞', review_delivery:'待验收', revise_delivery:'待修改',
    answer_question:'答复问题', decide_permission:'确认权限', resume_when_ready:'恢复执行',
    continue_work:'继续推进',confirm_reply:'确认回复',check_remaining_work:'核对剩余工作',inspect_failure:'查看失败原因', clarify_scope:'明确任务要求', start_work:'开始执行', await_progress:'等待进展' };
  const sections = Object.entries(ledger).filter(([,value]) => value != null && (!Array.isArray(value) || value.length));
  const book = ['# ' + ledger.project.name + ' · 项目台帐', renderLedgerTable(table), ...sections.map(([name,value]) => {
    if (name !== 'tasks') return '## ' + (ledgerSections[name] ?? name) + '\n\n' + record(value);
    return '## 任务要求\n\n' + ledger.tasks.map(task => ['### ' + task.title +
      (task.archived ? ' · 已归档' : '') + (task.manualClosure ? ' · '+closureLabel(task.manualClosure) : ''), record(task)].join('\n\n')).join('\n\n');
  })];
  const grouped = new Map<string, string[]>();
  const tasks = new Map(ledger.tasks.map(task => [task.key, task.title]));
  for (const row of blackboard.tasks) {
    const label = labels[row.next] ?? row.next;
    const lines = grouped.get(label) ?? [];
    lines.push('- ' + (tasks.get(row.key) ?? row.key) + ' · ' + row.key + ' · ' + row.assignedTo + (row.blocker ? ' · ' + row.blocker : '') +
      '\n\n' + record(row));
    grouped.set(label, lines);
  }
  const progress=agendaRows(ledger.agendaProgress??[],ledger.subprojects,ledger.project.timeZone);
  const board = ['# ' + ledger.project.name + ' · 协作黑板',
    ...appointmentSections(appointmentRows(ledger.appointments??[],progress,ledger.subprojects,ledger.project.timeZone)),
    ...agendaSections(progress),
    ...[...grouped].map(([label,lines]) => '## ' + label + '\n\n' + lines.join('\n\n'))];
  const {tasks: _tasks, ...otherItems} = blackboard;
  const boardSections: Record<string, string> = {openDecisions:'待定事项', confirmedDecisions:'已确认的要求与决定', chosenOptions:'已选方案'};
  for (const [key, value] of Object.entries(otherItems)) {
    if (Array.isArray(value) && value.length) board.push('## ' + (boardSections[key] ?? key) + '\n\n' + record(value));
  }
  if (board.length === 1) board.push('目前没有待协调事项。');
  return {ledger:book.join('\n\n'),blackboard:board.join('\n\n')};
}
