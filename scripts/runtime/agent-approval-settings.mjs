// Modes describe the native adapter configuration. Only trusted desktop settings
// may select a mode; imported projects, prompts and run payloads cannot.
const manual = ['manual'];
const nativeModes = ['manual', 'ai', 'full'];
const adapters = new Map([
  ['codex', nativeModes], ['workbuddy', nativeModes], ['claude', nativeModes],
  ['hermes', manual], ['antigravity', manual], ['dsh', manual],
]);
const storeKey = tool => tool === 'codex' ? 'runtime.codexApprovalMode' : 'runtime.' + tool + 'ApprovalMode';

export function createAgentApprovalSettings(store) {
  // An untouched relay inherits the provider's own defaults. A saved manual
  // choice, including a change back from full access, must be sent explicitly.
  const selected = tool => {
    const modes = adapters.get(tool);
    if (!modes) return;
    const stored = store.read(storeKey(tool), undefined);
    if (stored === undefined) return;
    return modes.includes(stored) ? stored : 'manual';
  };
  const get = tool => selected(tool) ?? 'manual';
  return {
    get, selected,
    list: () => Array.from(adapters, ([tool, modes]) => ({ tool, mode: get(tool), supportedModes: [...modes],
      ...(tool === 'codex' && selected(tool) === undefined ? {inheritsSource: true} : {}) })),
    set(tool, mode) {
      if (!adapters.get(tool)?.includes(mode)) throw new Error('这个 Agent 不支持所选的工具授权方式。');
      store.write(storeKey(tool), mode);
    },
  };
}

export function verifyNativeMode(agent, mode, received) {
  const expected = nativeCliPermissionMode(mode);
  // Older manual-mode clients do not report their effective mode.
  if (received === expected || (received == null && mode === 'manual')) return;
  throw new Error(agent + ' 没有确认所选的工具授权方式。请检查本机版本或在设置中选择人工审批。');
}

export function nativeCliPermissionMode(mode) {
  if (mode === 'full') return 'bypassPermissions';
  if (mode === 'ai') return 'auto';
  if (mode === 'manual') return 'default';
  throw new Error('请在设置里选择有效的工具授权方式。');
}
