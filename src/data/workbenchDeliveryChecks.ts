export interface WorkbenchDeliveryContract {
  prompt: string;
  criteria: string[];
  hasPlan?: boolean;
  hasWorkflow?: boolean;
}

const briefHeading = '以用户原始指令为准，结合项目背景和验收方案，交付“输出物”中列明的每项产物，并逐项核对验收标准。项目台账和黑板用于了解上下文，附件原件按执行输入中的路径读取。';

export function frozenWorkbenchContract(prompt: string): WorkbenchDeliveryContract | undefined {
  const lines = prompt.split('\n');
  const index = lines.indexOf(briefHeading);
  if (index < 0) return;
  try {
    const brief = JSON.parse(lines[index + 1]);
    if (!Array.isArray(brief.sections) || !Array.isArray(brief.验收标准) ||
        brief.验收标准.some((value: unknown) => typeof value !== 'string')) return;
    return {prompt: lines.slice(index, index + 2).join('\n'), criteria: brief.验收标准,
      ...(Array.isArray(brief.workflows) && brief.workflows.length && {hasWorkflow:true}),
      hasPlan: brief.sections.some((section: {section?:string} | null)=>section?.section==='验收方案')};
  } catch { return; }
}

export function workbenchCheckInstructions(contract: WorkbenchDeliveryContract) {
  return [
    contract.hasPlan ? '按已有验收方案核对后再提交候选。' : '根据当前目标自行选择验收步骤，实际核对并在成果中说明结果。',
    '输出物逐件写出实际内容及来源。证据缺口只记录可核对的事实，不得代填案例、数值或测试结果。',
    contract.hasPlan && 'result.payload.planCheck 必须说明实际用了验收方案中的哪些步骤、各自的核对结果，以及有哪些步骤未完成和原因。',
    contract.criteria.length && '验收标准按以下序号逐项对照，原文对应的用户验收说明（含详情和标签）一并核实：'+JSON.stringify(contract.criteria.map((criterion,index)=>({index,criterion}))),
    contract.criteria.length && 'result.payload.criterionChecks 必须逐条填写 {index, outcome:"supported"或"missing", evidence:"成果页码、章节、文件位置或具体缺口"}。存在 missing 时也在 unresolved 记录缺口。无法交付时提交 checkpoint 或 blocker；这些自检记录不等于用户验收。',
  ].filter(Boolean).join('\n');
}

export function workbenchCoverage(contract: WorkbenchDeliveryContract | undefined, payload: Record<string, unknown>) {
  const {criterionChecks, planCheck, ...result}=payload;
  if (contract?.hasPlan) {
    if(typeof planCheck!=='string' || planCheck.trim().length<8 || planCheck.length>3000)
      return {error:'候选成果缺少验收方案执行记录，请说明实际核对步骤、结果和未完成事项。'};
    if(typeof result.body!=='string' || !result.body.trim())
      return {error:'验收记录不能替代成果正文，请提交实际成果。'};
    result.body=result.body.trim()+'\n\n## 验收方案执行记录（Agent 自检）\n\n'+planCheck.trim();
  }
  if (!contract?.criteria.length) return {result};
  if (!Array.isArray(criterionChecks) || criterionChecks.length !== contract.criteria.length)
    return {error:'候选成果缺少逐条验收对照，请按冻结的验收标准补齐，无法核实的项注明缺口。'};
  const rows=new Map<number,{outcome:string;evidence:string}>();
  for (const row of criterionChecks) {
    if (!row || !Number.isSafeInteger(row.index) || row.index<0 || row.index>=contract.criteria.length || rows.has(row.index) ||
      !['supported','missing'].includes(row.outcome) || typeof row.evidence!=='string' || !row.evidence.trim() || row.evidence.length>1000)
      return {error:'验收对照必须逐项给出有效序号、核对状态及具体证据位置或缺口。'};
    rows.set(row.index,{outcome:row.outcome,evidence:row.evidence.trim()});
  }
  const missing=[...rows.values()].some(row=>row.outcome==='missing');
  if (missing && (!Array.isArray(result.unresolved) || !result.unresolved.some(value=>typeof value==='string' && value.trim())))
    return {error:'存在未核实的验收项，请在 unresolved 记录缺口，作为部分交付提交。'};
  if (typeof result.body==='string' && result.body.trim()) {
    const lines=contract.criteria.map((criterion,index)=>{
      const row=rows.get(index)!;
      return `${index+1}. **${row.outcome==='supported'?'已给出依据':'待核实'}** · ${criterion.replace(/\s+/g,' ')}\n   ${row.evidence.replace(/\s+/g,' ')}`;
    });
    result.body+='\n\n## 验收标准对照（Agent 自检）\n\n'+lines.join('\n');
  }
  return {result};
}
