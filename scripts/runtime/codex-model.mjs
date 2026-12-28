// The native Codex thread owns model selection and reasoning effort. Recording
// its receipt never needs another RPC and must not delay or override a turn.
export function codexSessionModel(session) {
  return {effectiveModel:typeof session?.model==='string'?session.model:undefined};
}
