const tones:Record<string,string>={
  '已完成':'success', '日程已完成':'success', '已记录完成':'success', '已手动完成':'success', '已验收':'success',
  '已回答':'answer', '等待回答':'waiting', '进行中':'active', '补齐中':'active', '排队中':'active', '发送中':'active',
  '受阻':'warning', '等待条件':'warning', '待返工':'warning', '待修改':'warning', '已暂停':'warning',
  '等我授权':'warning', '等我回复':'warning', '等我确认':'warning', '受理待核实':'warning',
  '执行失败':'danger', '执行中断':'danger', '未发送':'danger',
  '回复待确认':'review', '待验收':'review', '需复核':'review', '等我验收':'review', '结果已生成':'review',
  '已确认回复 · 待交付':'active',
};

export function statusTone(label:string) {
  return tones[label] ?? 'neutral';
}
