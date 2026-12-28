// Trip.com publishes a Streamable HTTP service for general MCP clients.
// The ChatGPT connector is a separate, authenticated integration. Never copy
// its credentials or try to access its private endpoint from QuanDeck.
export const tripMcpUrl='https://ext-agent-api.trip.com/mcp';
export const tripOnlyGuide='用户限定只用 Trip.com 官方 MCP。不得调用浏览器或其他来源。工具未接入、暂停或无匹配时如实说明，不生成航班或报价。';

// The shared remote catalogue passes these instructions to the selected
// Agent. Only that Agent configures or contacts the provider.
export function tripSetup(install,provider) {
  const command = provider==='codex' ? 'codex mcp add trip --url ' :
    provider==='claude' ? 'claude mcp add --transport http --scope user trip ' : '';
  return [
    '复用已连接的 Trip.com 官方插件，或指向 '+tripMcpUrl+' 的官方 Streamable HTTP 服务，无需密钥。仅有同名工具不算。',
    install && '仅在缺失时用原生 MCP 功能添加，名称 trip。'+(command?'对应命令为 '+command+tripMcpUrl+'。':'')+'如有同名不同来源的配置，请停止并交给用户处理。',
    '核对 search_hotels 和 search_flights 的参数定义。仅有航班查询时只报告机票能力。仅发现酒店不能报告机票可用。',
    '不安装软件，不配置第三方代理，不查票、不下单。不读取私人资料，不改动项目或其他 Agent。服务暂停时不重装或重试。'
  ].filter(Boolean).join('\n');
}

// A missing local registration is different from an unavailable service,
// no inventory for a flight, an auth error, or a tool owned by another MCP.
export function missingTripMcp(line) {
  if (/停[用服]|暂停|维护|暂不可|暂时不可|未开放|未提供|未暴露|未列出|无结果|无航班|超时|网络|权限|授权|登录|unauthori[sz]ed|unavailable|suspended|timeout|network|disabled|not enabled|[?？]/iu.test(line)) return false;
  if (/\b(?:no|unknown|no such)\s+mcp server(?: named)?\s+['"\x60]?trip(?![\w.-])/iu.test(line))return true;
  const name = String.raw`(?:trip(?:\.com)?[ _-]*(?:的\s*)?mcp(?:[ _-]*server)?|mcp[ _-]*(?:server[ _-]*)?trip(?:\.com)?)`;
  const gap = String.raw`[\s:'"“”‘’「」\x60*：-]*`;
  const subject = '(?<![\\w.-])'+name+'(?![\\w-])';
  return new RegExp('(?:没有(?:安装|配置|接入|连接)?|找不到|未安装|未配置|缺少(?:工具)?|未接入|missing|no such)'+gap+subject+
    '|'+subject+gap+'(?:(?:尚|还)?(?:未安装|未配置|未接入|没有配置|没有安装|不存在|未找到)|(?:is )?(?:not (?:installed|configured|found|registered)|missing)\\b)','iu').test(line);
}

export function tripServicePaused(text) {
  return /(?:^|[\n。；])[^。；\n?？]{0,24}\btrip(?:\.com)?[ _-]*mcp(?:[ _-]*server)?(?:\s*的?\s*(?:服务|工具|航班查询|search_flights))?\s*(?:已?暂停|暂时?不可用|暂?未开放|未列出|(?:is )?(?:suspended|temporarily unavailable))/iu.test(text) &&
    !/如果|假如|示例|\bif\b|[?？]/iu.test(text);
}

const connector = 'app_69c4d4163c8c819183a9bdcf6d2ac262';
// Only an unambiguous configuration or catalogue miss can fall back.
// A refusal, login prompt or source-specific request must stay with the Agent.
export function mayUseFlightBrowser(reply) {
  return !/授权|权限|拒绝|登录|不(?:要|用|允许)|禁止|denied|declined|permission|login|sign in|https?:\/\/|如果|示例|\bif\b/iu.test(reply)
    && (tripServicePaused(reply)||missingTripMcp(reply));
}

export function hasTripFlights(server) {
  if (!server || server.toolsError || (server.runtimeStatus && server.runtimeStatus!=='connected')) return false;
  const tools=Object.values(server.tools||{});
  if (server.httpOrigin===new URL(tripMcpUrl).origin || server.httpOrigin==='https://fly.trip.com') {
    return tools.some(tool=>tool?.name==='search_flights');
  }
  return server.name==='codex_apps' && tools.some(tool=>tool?.name===connector+'__search_flights' ||
    tool?.name==='search_flights' && tool?._meta?.['openai/connectorId']===connector);
}
