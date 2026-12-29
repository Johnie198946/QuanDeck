// Modes describe the native adapter configuration. Only trusted desktop settings
// may select a mode; imported projects, prompts and run payloads cannot.
const nativeModes = ['manual', 'ai', 'full'];
const directModes = ['manual', 'full'];
const legacyGrants = new Set(['codex', 'workbuddy', 'claude']);
const adapters = new Map([
  ['codex', nativeModes], ['workbuddy', nativeModes], ['claude', nativeModes],
  ['hermes', directModes], ['antigravity', directModes], ['dsh', directModes],
]);
const sharedKey = 'runtime.agentApprovalMode';

export function createAgentApprovalSettings(store) {
  const shared = () => {
    const value = store.read(sharedKey, undefined);
    return value === undefined || nativeModes.includes(value) ? value : 'manual';
  };
  // Never promote an old individual grant on upgrade. Before the first shared
  // choice, only the original three adapters could have a non-manual mode.
  function resolve(tool, mode) {
    const modes = adapters.get(tool);
    if (!modes) return;
    if (mode !== undefined) return modes.includes(mode) ? mode : 'manual';
    const stored = store.read('runtime.' + tool + 'ApprovalMode', undefined);
    if (stored === undefined) return;
    return legacyGrants.has(tool) && modes.includes(stored) ? stored : 'manual';
  }
  function read() {
    const mode = shared();
    const agents = Array.from(adapters, ([tool, modes]) => {
      const value = resolve(tool, mode);
      return { tool, mode: value ?? 'manual', supportedModes: [...modes],
        ...(tool === 'codex' && value === undefined && { inheritsSource: true }) };
    });
    return { mode, agents };
  }
  return {
    read,
    selected(tool, scope) {
      const mode = shared();
      // Older Claude grants applied only to dispatched tasks, never to chat.
      if (mode === undefined && tool === 'claude' && scope === 'conversation') return;
      return resolve(tool, mode);
    },
    setAll(mode) {
      if (!nativeModes.includes(mode)) throw new Error('请选择有效的工具授权方式。');
      // One durable write covers all projects and connections, including ones
      // created later. A failed write cannot leave a partial set of grants.
      store.write(sharedKey, mode);
      return read();
    },
  };
}

export function claudePermissionOptions(mode) {
  return { permissionMode: nativeCliPermissionMode(mode),
    ...(mode === 'full' && { allowDangerouslySkipPermissions: true }) };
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
