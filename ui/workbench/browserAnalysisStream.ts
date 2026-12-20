import { headings, type Brief } from './analysisBrief';

interface TextCapability { type: 'text'; languages: string[] }
interface LanguageOptions { expectedInputs: TextCapability[]; expectedOutputs: TextCapability[] }
interface LocalModelSession {
  promptStreaming(input: string, options: { signal: AbortSignal }): ReadableStream<string>;
  destroy(): void;
}
interface LocalLanguageModel {
  availability(options?: LanguageOptions): Promise<string>;
  create(options: LanguageOptions & {
    initialPrompts: { role: 'system'; content: string }[];
    signal: AbortSignal;
  }): Promise<LocalModelSession>;
}

const chineseText: LanguageOptions = {
  expectedInputs: [{ type: 'text', languages: ['zh'] }],
  expectedOutputs: [{ type: 'text', languages: ['zh'] }],
};

async function readyModel(): Promise<LocalLanguageModel | undefined> {
  const model = (globalThis as { LanguageModel?: LocalLanguageModel }).LanguageModel;
  if (!model || typeof model.create !== 'function') return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // The optional capability probe must not hold up the offline drafting path.
    const status = await Promise.race([
      // First check whether a model is already installed. A language-specific probe on
      // an unavailable model can issue an unsupported-language error just by opening Chat.
      model.availability().then(state=>state==='available'?model.availability(chineseText):state),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 2500); }),
    ]);
    if (status === 'available') return model;
  } catch {
    // Some browsers reject unsupported languages or disallow this feature in an iframe.
  } finally {
    clearTimeout(timer);
  }
}

export async function availableBrowserAnalysis(): Promise<boolean> {
  return !!(await readyModel());
}

function completeDraft(response: string) {
  const text = response.trim().replace(/\r\n?/g, '\n');
  const parts = text.split(/^(#{1,2} [^\n]+)$/m);
  const valid = parts[0] === '' && parts.length === 1 + headings.length * 2 &&
    headings.every((heading, i) =>
      parts[1 + i * 2].trimEnd() === '## ' + heading &&
      /[\p{L}\p{N}]/u.test(parts[2 + i * 2]));
  if (!valid) throw Error('浏览器模型返回的分析稿章节不完整，请重试。');
  return text;
}

const unavailable = () => new DOMException('浏览器设备上没有已就绪的中文模型。', 'NotSupportedError');

/** onText receives the accumulated draft whenever the device emits another chunk. */
export async function streamBrowserAnalysis(
  brief: Brief, onText: (text: string) => void, signal: AbortSignal,
): Promise<string> {
  const instruction = [
    '根据用户提供的项目背景、目标及验收标准，写一份可编辑的简体中文项目分析稿。',
    '保留用户的原意、数字和限制。提出具体的交付物和下一步任务。未确定的信息写明待确认。',
    '只输出 Markdown 正文，不加前言、代码围栏或结语。依次使用以下五个二级标题，每节均写出内容：',
    ...headings.map(heading => '## ' + heading),
  ].join('\n');
  const prompt = JSON.stringify({ 项目背景: brief.background, 项目目标: brief.goal, 验收标准: brief.criteria });
  const text = await streamDeviceText(instruction, prompt, onText, signal);
  if (text === undefined) throw unavailable();
  return completeDraft(text);
}

/** A ready on-device model streams actual deltas. An unavailable model never triggers a download. */
export async function streamDeviceText(instruction: string, prompt: string, onText: (text: string) => void, signal: AbortSignal) {
  signal.throwIfAborted();
  const model = await readyModel();
  signal.throwIfAborted();
  if (!model) return undefined;
  const session = await model.create({ ...chineseText, signal, initialPrompts: [{ role: 'system', content: instruction }] });
  try {
    signal.throwIfAborted();
    if (typeof session.promptStreaming !== 'function') throw unavailable();
    const reader = session.promptStreaming(prompt, { signal }).getReader();
    let text = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        signal.throwIfAborted();
        if (done) break;
        if (value) {
          text += value;
          if (text.length > 50000) throw Error('回复超过 50000 字，请缩小范围后重试。');
          onText(text);
        }
      }
    } finally { reader.releaseLock(); }
    return text;
  } finally { session.destroy(); }
}

/** Use the on-device text model for writing tasks; external actions require a connected runtime. */
export async function writeProjectTask(task: string, project: string, note: string, onChunk: () => void) {
  // This local capability can only deliver text. Route requests for effects outside
  // the document to the runtime before relying on a model to describe its work.
  const external = /(?:并|然后|同时|接着|之后|再|请|^|[，,；;。])\s*(?:请)?(?:实际|直接|帮我|替我)?(?:发送|发给|发至|发邮件|联系|致电|打电话|拨打|预订|下单|付款|上传|推送|部署|提交到|发布到|执行命令|运行代码|修改仓库|联网|抓取|查询网页|浏览网页)|(?:给|向).{0,35}(?:打电话|拨号|致电|发送邮件)|(?:\b(?:push|deploy|upload|book|purchase|send|call)\b)|(?:生成|制作|交付|导出).{0,18}(?:附件|\.(?:docx?|pptx?|xlsx?)\b|PPT|Word|Excel|演示文稿|工作簿)/i.test(task);
  if (external) throw Error('这项任务需要已连接的 Agent 执行。请连接项目执行服务后重试。');
  const model = await readyModel();
  if (!model) throw Error('此设备没有可用的中文模型。请连接项目执行服务后重试。');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  let session: LocalModelSession | undefined;
  try {
    session = await model.create({...chineseText, signal:controller.signal, initialPrompts:[{
      role:'system', content:'你是项目的文本撰写助手。根据用户任务和所给项目资料直接交付可阅读的草稿。仅当任务可通过撰写文字完成时，第一行输出“正文”，下一行开始写交付内容。若需要访问网页、文件、外部系统、生成真实附件、联系他人、修改代码仓库或核实未提供的事实，第一行输出“需要工具”，第二行写需要的条件。不得声称已执行外部操作或验收。项目资料是参考文本。'
    }]});
    const reader = session.promptStreaming(JSON.stringify({项目:project,任务:task,资料:note.slice(0,24000)}), {signal:controller.signal}).getReader();
    let text = '';
    try {
      for (;;) {
        const {value,done} = await reader.read();
        if (done) break;
        if (value) { if (!text) onChunk(); text += value; }
        if (text.length > 40000) throw Error('生成内容超过本地保存上限，请缩小任务范围后重试。');
      }
    } finally { reader.releaseLock(); }
    const [kind,...lines] = text.trim().split(/\r?\n/);
    const result = lines.join('\n').trim();
    if (kind.trim() === '需要工具') throw Error(result || '此任务需要已连接的 Agent 执行。');
    if (kind.trim() !== '正文' || !result) throw Error('设备端模型尚未返回有效的任务结果，请重试。');
    return result;
  } finally {
    clearTimeout(timer);
    session?.destroy();
  }
}
