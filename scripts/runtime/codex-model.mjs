import { classifyIncident } from './health.mjs';

const timedOut = failure => /timed?\s*out|timeout|超时|ETIMEDOUT/i.test(failure?.message || '');

export function optionalCodexMetadata(failure) {
  // Older app-servers may lack discovery. A timed-out modern server has not
  // confirmed a default; silently inheriting its global model can dispatch elsewhere.
  if (timedOut(failure) || classifyIncident(failure).code === 'login') throw failure;
  return null;
}

// Read-only discovery on the exact client that will own the turn. Share one
// retry and a single deadline across configuration, account and catalog pages.
// Thread creation, resumption and prompt delivery are deliberately outside it.
export async function codexTaskModel(rpc, cwd, explicit) {
  const deadline = Date.now() + 25000;
  let retried = false;
  const read = async (method, params, timeout) => {
    const limit = method === 'account/read' ? 12000 : timeout;
    const expired = () => new Error('Agent 连接准备超时（' + method + '）');
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw expired();
      try {
        const result = await rpc.call(method, params, Math.min(limit, remaining));
        if (method === 'account/read' && !result?.account && result?.requiresOpenaiAuth)
          throw new Error('请先在 Codex 中登录');
        return result;
      } catch (failure) {
        if (!timedOut(failure) || classifyIncident(failure).code === 'login') throw failure;
        if (retried || rpc.closed || deadline - Date.now() < 2000) throw expired();
        retried = true;
      }
    }
  };
  const effective = await read('config/read', {includeLayers:false, cwd}, 5000).catch(optionalCodexMetadata);
  const config = effective?.config;
  const catalogEntry = await codexCatalogEntry({call:read}, config, explicit);
  return {config, model:catalogEntry?.model ?? explicit, catalogEntry};
}

export function confirmCodexModel(requested, received) {
  if (requested && typeof received === 'string' && received !== requested)
    throw Object.assign(new Error(`Codex 返回的模型「${received}」与请求的「${requested}」不一致，尚未发送内容。`), {code:'MODEL_MISMATCH', incident:'model'});
}
// Ask the same app-server that will own the turn. Its account catalog can differ
// from the desktop app or the user's global config. Never edit the CLI config.
export async function codexAccountModel(rpc, config, explicit, knownAccount) {
  const entry = await codexCatalogEntry(rpc, config, explicit, knownAccount);
  return entry?.model ?? explicit;
}
// Keep capabilities with the selected model. Never infer support from a
// different catalog entry or repeat discovery on the path to turn/start.
async function codexCatalogEntry(rpc, config, explicit, knownAccount) {
  if (!config || config.model_provider && config.model_provider !== 'openai' ||
      config.openai_base_url || process.env.OPENAI_BASE_URL || config.model_providers?.openai ||
      config.chatgpt_base_url && config.chatgpt_base_url.replace(/\/$/, '') !== 'https://chatgpt.com/backend-api') return;
  const account = knownAccount ?? await rpc.call('account/read', {refreshToken:false}, 7000).catch(optionalCodexMetadata);
  if (!['chatgpt','chatgptAuthTokens'].includes(account?.account?.type)) return;
  const requested = explicit || config.model;
  const seen = new Set();
  let cursor, defaultEntry;
  do {
    const page = await rpc.call('model/list', {limit:100, includeHidden:true, ...(cursor && {cursor})}, 7000).catch(optionalCodexMetadata);
    if (!Array.isArray(page?.data) || !page.data.length) return;
    for (const entry of page.data) {
      if (!entry || typeof entry.model !== 'string' || !entry.model) continue;
      if (requested && requested === entry.model) return entry;
      if (entry.isDefault) defaultEntry = entry;
    }
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) return;
    seen.add(cursor);
  } while (cursor);
  const defaultModel = defaultEntry?.model;
  if (explicit) throw Object.assign(new Error(`当前 Codex 账户的模型清单中没有「${explicit}」，该模型不可用。请在 Agent 连接中选择可用模型${defaultModel ? '，例如「'+defaultModel+'」' : ''}。`), {code:'MODEL_NOT_IN_CATALOG', incident:'model'});
  return defaultEntry;
}
