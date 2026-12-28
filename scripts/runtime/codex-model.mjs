import { setTimeout as delay } from 'node:timers/promises';
import { classifyIncident } from './health.mjs';

const validId = value => typeof value === 'string' && /^[a-zA-Z0-9._:/-]{1,120}$/.test(value);
const stock = config => config && typeof config === 'object' && !Array.isArray(config) && !config.profile && (!config.model_provider || config.model_provider === 'openai') &&
  !config.openai_base_url && !config.model_providers?.openai && (!config.chatgpt_base_url ||
    typeof config.chatgpt_base_url === 'string' && config.chatgpt_base_url.replace(/\/$/, '') === 'https://chatgpt.com/backend-api');

function blocked(code, reason, incident = 'connection_timeout') {
  return Object.assign(Error(reason + '本次内容尚未发送，原文已保留。'), {
    code, incident, incidentCode: incident, codexPreflight: true,
  });
}
const uncertain = phase => phase === 'model/list'
  ? blocked('CODEX_CATALOG_UNVERIFIED', '暂时无法核对 Codex 模型列表，请稍后重试。')
  : blocked('CODEX_ACCOUNT_UNVERIFIED', '暂时无法核验 Codex 账户和模型设置，请稍后重试。');

// A hidden match or alias is sufficient to retain the native selection. Only a
// complete catalog with one visible default can authorize a replacement.
async function catalog(read, model) {
  const seen = new Set(), defaults = [];
  let cursor;
  do {
    const page = await read('model/list', {limit:100, includeHidden:true, ...(cursor && {cursor})}, 5000);
    if (!Array.isArray(page?.data) || !page.data.length) return;
    for (const entry of page.data) {
      if (!validId(entry?.model)) return;
      if (entry.model === model || entry.id === model) return { match:entry };
      if (entry.isDefault === true) defaults.push(entry);
    }
    cursor = page.nextCursor;
    if (cursor != null && (typeof cursor !== 'string' || !cursor || seen.has(cursor))) return;
    if (cursor) seen.add(cursor);
  } while (cursor);
  return { replacement: defaults.length === 1 && !defaults[0].hidden ? defaults[0] : undefined };
}

function incompatible(entry, effort) {
  const levels = entry?.supportedReasoningEfforts;
  return !!effort && Array.isArray(levels) && levels.length > 0 &&
    levels.every(level => validId(level?.reasoningEffort)) && !levels.some(level => level.reasoningEffort === effort);
}

export async function codexSessionModel(rpc, cwd, session, knownConfig) {
  const { model, reasoningEffort } = session;
  const native = {effectiveModel: typeof model === 'string' ? model : undefined};
  if (session.modelProvider !== 'openai' || !validId(model) || process.env.OPENAI_BASE_URL ||
      (knownConfig && !stock(knownConfig))) return native;

  // Budget a second metadata pass. Never retry turn/start or authorize an
  // account change based on a prior process, saved preference or stale list.
  const deadline = Date.now() + 12000;
  let passDeadline = deadline - 4250;
  let phase, previousDefault, lastFailure;
  const read = (method, params, limit) => {
    phase = method;
    const remaining = passDeadline - Date.now();
    if (rpc.closed || remaining <= 0) throw uncertain(phase);
    return rpc.call(method, params, Math.min(remaining, limit));
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) {
      if (rpc.closed || deadline - Date.now() <= 750) break;
      await delay(750);
      passDeadline = deadline;
    }
    try {
      let list, catalogTimeout, firstPageTimeout;
      try {
        list = await catalog((method, params, limit) => {
          firstPageTimeout = !params.cursor;
          return read(method, params, limit);
        }, model);
      }
      catch (failure) {
        // A legacy server without model/list has no evidence of absence.
        if (!attempt && failure.rpcCode === -32601) return native;
        if (failure.codexPreflight || classifyIncident(failure).code === 'login') throw failure;
        catalogTimeout = /超时|timed? ?out|ETIMEDOUT/i.test(failure.message);
      }
      if (!attempt) previousDefault = list?.replacement?.model;
      if (list?.match && !incompatible(list.match, reasoningEffort)) return native;

      const config = attempt === 0 && knownConfig ? knownConfig
        : (await read('config/read', {includeLayers:false,cwd}, 2500))?.config;
      if (!config || typeof config !== 'object' || Array.isArray(config)) throw uncertain('config/read');
      if (!stock(config)) return native;
      const identity = await read('account/read', {refreshToken:false}, 4000);
      const type = identity?.account?.type;
      if (!type) {
        if (identity?.requiresOpenaiAuth) throw blocked('CODEX_LOGIN_REQUIRED','请先在 Codex 中登录。','login');
        throw uncertain('account/read');
      }
      if (!['chatgpt','chatgptAuthTokens'].includes(type)) return native;
      // A first-page timeout says nothing about the model already selected
      // by this thread. Keep Codex in control, without overriding model or
      // effort. Never discard a partial list or a failed prior verification.
      if (!attempt && catalogTimeout && firstPageTimeout && !rpc.closed) return native;
      if (!list && catalogTimeout) throw blocked('CODEX_CATALOG_UNVERIFIED', '读取 Codex 模型列表超时，请检查所选程序及网络连接。');
      if (!list) throw uncertain('model/list');
      if (list.match) throw blocked('CODEX_EFFORT_UNSUPPORTED', '当前 Codex 连接的模型不支持所选推理强度，请检查程序版本和推理设置。','model');
      const entry = list.replacement;
      if (!entry || (previousDefault && previousDefault !== entry.model)) {
        throw blocked('CODEX_MODEL_UNAVAILABLE', '当前 Codex 连接缺少所选模型，无法确认唯一的默认模型。请重新测试连接。','model');
      }
      const effort = reasoningEffort ?? config.model_reasoning_effort;
      const selected = {configuredModel:model,effectiveModel:entry.model,modelSource:'codex-account-default'};
      if (incompatible(entry, effort)) {
        if (!validId(entry.defaultReasoningEffort) || incompatible(entry, entry.defaultReasoningEffort))
          throw blocked('CODEX_EFFORT_UNSUPPORTED','Codex 默认模型不支持当前推理强度，且未提供可用的默认强度。请重新测试连接。','model');
        selected.fallbackEffort = entry.defaultReasoningEffort;
      }
      return selected;
    } catch (failure) {
      if (failure.codexPreflight && !['CODEX_CATALOG_UNVERIFIED','CODEX_ACCOUNT_UNVERIFIED'].includes(failure.code)) throw failure;
      if (classifyIncident(failure).code === 'login') throw blocked('CODEX_LOGIN_REQUIRED','Codex 拒绝了账户验证，请检查登录状态。','login');
      lastFailure = failure.codexPreflight ? failure : uncertain(phase);
    }
  }
  throw lastFailure ?? uncertain(phase);
}

export function codexTurnOptions(selection) {
  if (selection?.modelSource !== 'codex-account-default') return {};
  return {model:selection.effectiveModel, ...(selection.fallbackEffort && {effort:selection.fallbackEffort})};
}

export function accountDefaultNotice(model, notify, effort, original) {
  const message = (original ? '当前程序的模型列表中没有 ' + original : '当前型号不可用') + '，已使用 Codex 账户默认模型 ' + model + (effort ? '，推理强度采用该模型默认值 ' + effort : '');
  if (notify) void Promise.resolve().then(() => notify(message)).catch(() => {});
  return message;
}
