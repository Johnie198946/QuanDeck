import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
// This is the install catalogue, not a restriction on tools in normal conversations.
// Only identifiers cross the bridge. Neither prompts nor command lines come from notes or web content.
export const tools = [
  {
    id: 'ego-lite', name: 'Ego Lite', summary: '查阅网页、核对来源和操作页面', icon: 'link',
    url: 'https://lite.ego.app/', probe: ['ego-browser', 'skill'], version: /\[ego-browser:skill\] end of guide v([\w.-]+)/i,
    names: /ego[- ]?(?:lite|browser)/iu, check: '读取浏览器操作指南，不打开网页',
    note: '首次启动需要你完成引导。测试只读取命令行指南，不接触登录资料。'
  },
  {
    id: 'ffmpeg', name: 'FFmpeg', summary: '读取视频信息、抽帧和转换格式', icon: 'play',
    url: 'https://ffmpeg.org/download.html', probe: ['ffmpeg', '-version'], version: /^ffmpeg version ([\w.+-]+)/im,
    names: /ffmpeg|ffprobe/iu, check: '核对 FFmpeg 和 ffprobe 的版本',
    companion: ['ffprobe', '-version'], companionVersion: /^ffprobe version ([\w.+-]+)/im
  },
  {
    id: 'pandoc', name: 'Pandoc', summary: '转换 Word、HTML 和 Markdown 文档', icon: 'document',
    url: 'https://pandoc.org/installing.html', probe: ['pandoc', '--version'], version: /^pandoc ([\d.]+)/im,
    names: /pandoc/iu, check: '用一行示例文字测试 Markdown 转换',
    sample: { args: ['-f','markdown','-t','html'], input: '**QuanDeck**\n', output: '<p><strong>QuanDeck</strong></p>' }
  },
  {
    id: 'ripgrep', name: 'ripgrep', summary: '在大量文本和代码中快速定位关键词', icon: 'search',
    url: 'https://github.com/BurntSushi/ripgrep', probe: ['rg', '--version'], version: /^ripgrep ([\d.]+)/im,
    names: /ripgrep|rg/iu, check: '在示例文本里检索一个关键词',
    sample: { args: ['--no-config','-F','QuanDeck','-'], input: 'one\nQuanDeck\ntwo\n', output: 'QuanDeck' }
  },
  {
    id: 'jq', name: 'jq', summary: '筛选、检查和整理 JSON 数据', icon: 'sliders',
    url: 'https://jqlang.org/download/', probe: ['jq', '--version'], version: /^jq-([\w.+-]+)/im,
    names: /jq/iu, check: '从示例 JSON 中读取指定字段',
    sample: { args: ['-r','.name'], input: '{"name":"QuanDeck"}\n', output: 'QuanDeck' }
  }
];

// Only an explicit missing-command signal creates a suggestion. A failed website,
// package permission, network outage or unrelated absence does not imply a missing CLI.
export function reportedMissing(text) {
  if (typeof text !== 'string') return;
  for (const line of text.slice(-6000).split(/[\n。；]/u)) {
    if (/(?:\bif\b|例如|假如|如果|示例|已经安装|已装好|权限不足|permission denied|access denied|timed? out|web_extract|HTTP\s*[45]\d\d|ENOTFOUND)/iu.test(line)) continue;
    if (/(?:没有|缺少|未配置|未安装|找不到)(?:可用的?)?(?:网页|网页浏览|浏览器|联网搜索)(?:工具|能力)|\bno (?:web browsing|browser|web search) tools? (?:available|installed)\b/iu.test(line)) return tools[0];
    if (/https?:\/\//iu.test(line)) continue;
    for (const tool of tools) {
      const token = '(?<![\\w-])(?:' + tool.names.source + ')(?:\\.exe)?(?![\\w.-])';
      const sep = '[\\s‘’“”\'"~:：`()「」【】<>▪*\\[\\]-]*';
      if (new RegExp('(?:command not found|no such command|missing (?:command|executable)|找不到(?:命令|工具|可执行文件)?|未安装|缺少|没有安装|缺少工具)' + sep + token +
        '|' + token + sep + '(?:(?:is |was )?(?:not (?:installed|found|recognized)|missing)|command not found|ENOENT|未安装|未找到|命令不存在|不是内部或外部命令|尚未安装|没有安装|不存在|未被识别)' +
        '|(?:spawn|execFile)\\s+' + token + '\\s+ENOENT', 'iu').test(line)) return tool;
    }
  }
}

async function binary(name, platform, env, home) {
  const windows = platform === 'win32';
  const dirs = [path.join(home,'.local','bin'), path.join(home,'.cargo','bin'),
    ...(windows ? [path.join(home,'AppData','Local','Microsoft','WinGet','Links'),path.join(home,'scoop','shims'),
      path.join(home,'AppData','Local','Pandoc'),path.join(env.ProgramFiles || 'C:\\Program Files','Pandoc')]
      : ['/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin']),
    ...(env.PATH || '').split(path.delimiter)];
  for (const dir of new Set(dirs)) {
    if (!path.isAbsolute(dir) || path.resolve(dir) === process.cwd() || /(?:^|[\\/])(?:node_modules|\.git)(?:[\\/]|$)/.test(dir)) continue;
    const file = path.join(dir, name + (windows ? '.exe' : ''));
    try {
      await access(file, windows ? constants.F_OK : constants.X_OK);
      const resolved = await realpath(file);
      const info = await stat(resolved);
      if (info.isFile()) return { file, signature: [resolved, info.ino, info.size, info.mtimeMs] };
    } catch { /* Continue through standard installation directories. */ }
  }
}

// Passive detection uses filesystem metadata only. Never execute a program to decide whether to ask.
export async function locateTool(tool, {platform=process.platform,env=process.env,home=homedir()}={}) {
  const bins = await Promise.all([tool.probe, tool.companion].filter(Boolean).map(([name])=>binary(name,platform,env,home)));
  if (!bins.every(Boolean)) return null;
  return {
    files: bins.map(bin=>bin.file),
    stamp: createHash('sha256').update(JSON.stringify(bins.map(bin=>bin.signature))).digest('hex')
  };
}

async function execute(file, args, input = '') {
  const result = run(file, args, { cwd: homedir(), windowsHide: true, timeout: 12000, maxBuffer: 1024*1024, shell: false });
  result.child.stdin.on('error', () => {});
  result.child.stdin.end(input);
  return (await result).stdout;
}
export async function verifyTool(tool, found, executeProbe=execute) {
  if (!found) throw Error('找不到完整的命令行工具。请检查安装目录，必要时重新启动 QuanDeck。');
  const version = (await executeProbe(found.files[0],tool.probe.slice(1))).match(tool.version)?.[1];
  if (!version) throw Error('工具返回了无法识别的版本。');
  if (tool.companion && !(await executeProbe(found.files[1],tool.companion.slice(1))).match(tool.companionVersion))
    throw Error('配套程序未通过检查。');
  if (tool.sample && (await executeProbe(found.files[0],tool.sample.args,tool.sample.input)).trim() !== tool.sample.output)
    throw Error('示例数据测试失败。');
  return version;
}

export function toolRequest(tool, action, nonce) {
  const instructions = action === 'install'
    ? '用户已确认在本机为当前 Agent 安装这一项工具。先检查是否已有可用版本，已有则直接复用。缺失时请按官方说明或系统可信包管理器进行常规安装，核对来源和包名。不要顺带升级、卸载软件或改动项目。'
    : '用户只请求检查现有安装。不要安装、升级软件或修改配置。';
  const check = [tool.probe,tool.companion].filter(Boolean).map(flags=>flags.join(' ')).join(' 和 ');
  return [
    'QuanDeck 工具库 · ' + tool.name + ' · 官方来源 ' + tool.url,
    instructions, '沿用原生授权流程。需要管理员权限、登录、首次引导或额外的许可时请交给用户决定，不代替用户确认。不要读取私人资料。',
    '请在你当前的执行环境中实际运行 ' + check + '。' + (tool.id==='ego-lite'?'只读取指南末尾的版本，不打开网页或浏览器，不导入任何个人资料。':''),
    '请只返回一行检测回执。运行成功时将 VERSION 替换为实际版本号（只写首个命令的版本号，去掉 v 或 jq- 前缀）。',
    'QD_TOOL_' + nonce + ' OK VERSION',
    '否则返回 QD_TOOL_' + nonce + ' 加一个状态码。需要用户操作写 USER，未安装写 MISSING，权限拒绝写 DENIED，其他错误写 FAILED。'
  ].join('\n');
}

export function parseFeedback(message, nonce) {
  const match = typeof message === 'string' && message.trim().replace(/^`([^`]+)`$/, '$1')
    .match(/^QD_TOOL_([0-9a-f-]{36}) (OK|USER|DENIED|MISSING|FAILED)(?: ([\w.+-]{1,80}))?$/u);
  if (!match || match[1] !== nonce || (match[2]==='OK') !== !!match[3]) return {code:'INVALID'};
  return {code:match[2], version:match[3]};
}
