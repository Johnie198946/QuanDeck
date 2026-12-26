import { diagnoseConnection } from './connectionDiagnostics';
import type { ConnectionInput, ConnectionTest, ConnectionProbe, DshModelInspection, ConnectionHealth, FallbackPolicy, ManagedConnection, GatewaySettings, InteractionRequest, InteractionResult, SourceOpenRequest, SourceOpenResult, ToolDetection, ToolId } from "./contracts";
import { desktopHost, type RuntimeRunView } from "./desktop";
export type { SourceReference } from "./contracts";

const KEY = "quandeck.gateway.session.v1";
const DEFAULT: GatewaySettings = { baseUrl: "http://127.0.0.1:4175", token: "" };
const CONNECTIONS_KEY = "quandeck.gateway.connections.v1";
// Pairing credentials and cached probe receipts stay in this page's memory only.
let active: GatewaySettings = DEFAULT;
let volatileConnections: ConnectionTest[] = [];
try { sessionStorage.removeItem(KEY); sessionStorage.removeItem(CONNECTIONS_KEY); } catch { /* No storage in this host. */ }
let observedSession = false;
function cacheConnections(connections: ConnectionTest[]) {
  volatileConnections = connections;
  // A non-secret sentinel lets "clear session" invalidate the in-memory receipts.
  try { sessionStorage.setItem(CONNECTIONS_KEY, "active"); observedSession = true; }
  catch { observedSession = false; }
}
export function getTestedConnections(): ConnectionTest[] {
  try {
    if (observedSession && sessionStorage.getItem(CONNECTIONS_KEY) !== "active") {
      volatileConnections = [];
      observedSession = false;
    }
  } catch { /* A storage quota error must not roll back a durable connection. */ }
  return volatileConnections.slice();
}
export function saveTestedConnection(connection: ConnectionTest) {
  const previous = getTestedConnections();
  const priorProbe = connection.connectionId && previous.find(entry => entry.connectionId === connection.connectionId)?.modelProbe;
  if (priorProbe && !connection.modelProbe) connection = { ...connection, modelProbe: priorProbe };
  cacheConnections([...previous.filter((c) => c.connectionId !== connection.connectionId && (c.agentId || connection.agentId ? c.agentId !== connection.agentId || c.projectPath !== connection.projectPath : c.tool !== connection.tool || c.projectPath !== connection.projectPath)), connection]);
  window.dispatchEvent(new CustomEvent("quandeck:gateway-tested", { detail: connection }));
  return connection;
}
export function requireModelReply(receipt: ConnectionTest, probe: ConnectionProbe) {
  if (receipt.tool !== 'dsh') receipt.modelProbe = probe;
  if (probe.status === 'connected') return;
  if ((receipt.tool === 'workbuddy' || receipt.tool === 'antigravity') && receipt.connectionId && diagnoseConnection('reply', probe.message, receipt.tool).code === 'SIGN_IN') {
    saveTestedConnection({ ...receipt, status: 'needs_login', login: 'signed_out', capabilities: { ...receipt.capabilities, dispatch: false } });
  }
  throw new Error(probe.message);
}
export function removeTestedConnection(tool: ToolId, projectPath: string, connectionId?: string) {
  cacheConnections(getTestedConnections().filter((entry) => connectionId ? entry.connectionId !== connectionId : entry.tool !== tool || entry.projectPath !== projectPath));
  window.dispatchEvent(new Event("quandeck:gateway-tested"));
}
export function getGatewaySettings(): GatewaySettings {
  return { ...active };
}
export function validateGatewayUrl(value: string) {
  const u = new URL(value);
  if (u.username || u.password || u.search || u.hash || u.pathname !== "/") throw new Error("连接地址只填写服务地址与端口");
  if (!(u.protocol === "https:" || (u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)))) throw new Error("本机使用 HTTP；远程服务需要 HTTPS");
  return u.origin;
}
export function saveGatewaySettings(settings: GatewaySettings) {
  const value = settings.native ? { native:true, baseUrl:'', token:'' } :
    { baseUrl: validateGatewayUrl(settings.baseUrl), token: settings.token.trim() };
  if (active.baseUrl !== value.baseUrl || active.token !== value.token) volatileConnections = [];
  active = value;
  window.dispatchEvent(new Event("quandeck:gateway-settings"));
}
/** The provider is injectable for hosts with their own authenticated business backend. */
export function createGateway(getSettings = getGatewaySettings, fetcher: typeof fetch = (input, init) => fetch(input, init)) {
  async function request<T>(path: string, body?: unknown, timeoutMs = 20000): Promise<T> {
    const settings = getSettings();
    if (settings.native) {
      const host = desktopHost();
      if (!host?.agentGateway) throw Error('请重新打开桌面应用');
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([host.agentGateway(path, body) as Promise<T>,
          new Promise<never>((_, reject) => {timer = setTimeout(() => reject(Error('连接超时，请重试')), timeoutMs);})]);
      } finally { clearTimeout(timer); }
    }
    if (!settings.token) throw new Error("请先在连接 Agent 中填写本地连接服务的配对码");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetcher(`${validateGatewayUrl(settings.baseUrl)}${path}`, {
        method: body === undefined ? "GET" : "POST", signal: controller.signal, redirect:"error", credentials:"omit", cache:"no-store",
        headers: { Authorization: `Bearer ${settings.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || (response.status === 401 ? "连接凭证已失效，请重新连接" : response.status >= 500 ? "连接服务暂时没有响应，请稍后再试" : "这次操作未能完成，请检查连接设置"));
      return json as T;
    } catch (error) {
      if (error instanceof TypeError) throw new Error("无法连接本地服务，请确认已启动连接服务和地址正确");
      if (error instanceof Error && error.name === "AbortError") throw new Error("连接超时，请重试");
      throw error;
    } finally { clearTimeout(timeout); }
  }
  return {
    detectTools: () => request<{ tools: ToolDetection[] }>("/v1/tools"),
    openDiscussion: (input: { connectionId: string; prompt?: string }) => request<{ status: "opened" | "unavailable"; message: string; needsPaste?: boolean }>("/v1/discussions/open", input),
    testConnection: (input: ConnectionInput) => request<ConnectionTest>("/v1/connections/test", input, input.tool === "codex" ? 45000 : 20000),
    checkHealth: (connectionId: string) => request<ConnectionHealth>("/v1/connections/health", { connectionId }),
    listConnections: () => request<{ connections: ManagedConnection[] }>("/v1/connections"),
    saveFallbackPolicy: (connectionId: string, policy: FallbackPolicy) => request<FallbackPolicy>("/v1/connections/policy", { connectionId, ...policy }),
    listRuntimeRuns: () => request<{ runs: RuntimeRunView[] }>("/v1/runtime/runs"),
    inspectDshModels: (input: ConnectionInput) => request<DshModelInspection>("/v1/connections/dsh-models", input),
    probeConnection: (input: { connectionId: string; tool: ToolId; requestId: string }) => request<ConnectionProbe>("/v1/connections/probe", input, input.tool === "codex" ? 135000 : 75000),
    async openSource(input: SourceOpenRequest): Promise<SourceOpenResult> {
      if (input.mode === "sample") return { status: "unavailable", message: "这是示例会话。连接真实项目后，可在这里打开对应 Agent 会话。" };
      if (!input.connectionId || !input.tool) return { status: "unavailable", message: "源端尚未同步连接标识，无法准确打开这次会话" };
      return request<SourceOpenResult>("/v1/source/open", input);
    },
    /** Reserved for a backend that owns the live request. This UI replies in the source tool. */
    respond: (input: InteractionRequest) => request<InteractionResult>("/v1/interactions/respond", input),
  };
}
export const gateway = createGateway();
