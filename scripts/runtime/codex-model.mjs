import {setTimeout as delay} from 'node:timers/promises';

// Open sessions without a model or effort override. The only exception is a
// native ChatGPT model missing from Codex's complete (including hidden) list.
// Only Codex may designate its replacement. Never retry a submitted prompt.
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9._:/-]{1,120}$/.test(value);
const stock = config => config && typeof config === 'object' && !Array.isArray(config) && !config.profile && (!config.model_provider || config.model_provider === 'openai') &&
  !config.openai_base_url && !config.model_providers?.openai && (!config.chatgpt_base_url ||
    typeof config.chatgpt_base_url === 'string' && config.chatgpt_base_url.replace(/\/$/, '') === 'https://chatgpt.com/backend-api');

// Return a candidate only after seeing every page. Never infer a choice from
// rank, the set of visible cards, or the name saved on a previous connection.
async function missingModelDefault(read, model) {
  const seen = new Set();
  let cursor, accountDefault;
  do {
    const page = await read('model/list', {limit:100, includeHidden:true, ...(cursor && {cursor})}, 5000);
    if (!Array.isArray(page?.data) || !page.data.length) return;
    for (const entry of page.data) {
      if (!validId(entry?.model) || entry.model === model || entry.id === model) return;
      if (entry.isDefault === true) {
        if (accountDefault || entry.hidden === true) return;
        accountDefault = entry.model;
      }
    }
    cursor = page.nextCursor;
    if (cursor != null && (typeof cursor !== 'string' || !cursor || seen.has(cursor))) return;
    if (cursor) seen.add(cursor);
  } while (cursor);
  return accountDefault;
}

export async function codexSessionModel(rpc, cwd, session, knownConfig) {
  const model = session.model;
  const native = {effectiveModel: typeof model === 'string' ? model : undefined};
  if (session.modelProvider !== 'openai' || !validId(model) || process.env.OPENAI_BASE_URL ||
      (knownConfig && !stock(knownConfig))) return native;
  // One shared deadline, including a cold login read. No model request or
  // credential refresh is ever made by this discovery step.
  const deadline = Date.now() + 8000;
  const read = (method, params, limit) => {
    const remaining = deadline - Date.now();
    if (rpc.closed || remaining <= 0) throw Error('Codex metadata unavailable');
    return rpc.call(method, params, Math.min(remaining, limit));
  };
  try {
    const accountDefault = await missingModelDefault(read, model);
    if (!accountDefault) return native;
    // A cold App Server can return no account while initializing. Recheck
    // once on this exact client. No identity is shared between sessions.
    let serverRejected = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) {
        // Let a cold account service recover. Never delay an ordinary first read.
        if (rpc.closed || deadline - Date.now() <= 750) return native;
        await delay(750);
      }
      const config = attempt === 0 && knownConfig ? knownConfig
        : (await read('config/read',{includeLayers:false,cwd},3000))?.config;
      if (!stock(config)) return native;
      let identity;
      try { identity = await read('account/read',{refreshToken:false},8000); }
      catch (failure) {
        // Protocol mismatches (including older clients without account/read),
        // timeouts and incomplete metadata do not establish unavailability.
        const code = failure?.rpcCode;
        const rejected = failure?.sourceRejected === true &&
          (code === -32603 || (code >= -32099 && code <= -32000));
        if (attempt && serverRejected && rejected && await missingModelDefault(read, model) === accountDefault) {
          throw Object.assign(Error('Codex 暂时无法核验账户，无法确认可用的默认模型。本次请求尚未发送，请稍后重试。'),
            {code:'CODEX_ACCOUNT_UNVERIFIED'});
        }
        serverRejected = rejected;
        continue;
      }
      const type = identity?.account?.type;
      if (!type) continue;
      if (!['chatgpt','chatgptAuthTokens'].includes(type)) return native;
      // The signed-in account may have changed during startup.
      if (attempt && await missingModelDefault(read, model) !== accountDefault) return native;
      return {effectiveModel:accountDefault, modelSource:'codex-account-default'};
    }
  } catch (failure) {
    if (failure?.code === 'CODEX_ACCOUNT_UNVERIFIED') throw failure;
    // An unavailable catalog isn't evidence that a model is unavailable.
  }
  return native;
}

export function accountDefaultNotice(model, notify) {
  const message = '当前型号不可用，已使用 Codex 账户默认模型 ' + model;
  // A closed renderer must never turn an accepted source turn into a failed admission.
  if (notify) void Promise.resolve().then(() => notify(message)).catch(() => {});
  return message;
}
