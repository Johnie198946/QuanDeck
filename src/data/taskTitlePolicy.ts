/** Shared by AI naming prompts, structured output schemas and persistence checks. */
export const TASK_TITLE_LIMIT = 20;

export const taskTitleRules = [
  "用需求的原文语言写单行纯文本标题，概括用户真正要做的事。",
  "用动作和具体对象命名。若项目内有相似任务，保留原文中能区分它们的功能、场景或交付物。",
  `最多 ${TASK_TITLE_LIMIT} 个字符，汉字、英文字母、数字、标点和空格都计入。超过时改写成更短的完整短语。`,
  "保留必要的产品名。省略客套、背景、编号、状态前缀、Markdown 格式和句末标点。只写原文有依据的范围。",
  "例如，创建开发任务后按项目同步对应日程，可命名为「按项目同步任务日程」。",
].join("\n");
