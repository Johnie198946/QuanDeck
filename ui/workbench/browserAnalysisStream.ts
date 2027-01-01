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
