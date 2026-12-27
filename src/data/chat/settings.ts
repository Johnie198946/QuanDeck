import {settingLabels,settingsSections,type Configuration,type Proposal,type SettingsSection,type Setting,type SettingValue,type ChatReply} from './catalog';

export type SettingsView={
  values:Configuration;
  agents:{id:string;name:string}[];
  details:Partial<Record<SettingsSection,string>>;
  warnings:string[];
};
export const noChange=/(?:不要|不必|不用|先不|暂不|别|不需要|能否介绍|举例|假设|假如|如果|如何|怎么|为什么|只(?:想|需要)?(?:看看|看|查询|列出|了解)|是否|有没有|了吗[？?]?$)/u;
const rules:[SettingsSection,RegExp][]=[
  ['toolkit',/工具库|缺少工具时提醒|(?:安装|测试)(?:一下)?\s*(?:ego[- ]?lite|ego-browser|ffmpeg|pandoc|ripgrep|jq)\b/iu],
  ['profile',/个人资料|头像|昵称|显示名|用户名|我的名字|我的名称|叫我|减弱动态|减少动效|动态效果|紧凑布局|紧凑模式|减少动画|减弱动画|日志(?:详细|级别|详略|密度)|工作台名|(?:设置|修改|改为|切换|调成).{0,4}日志/iu],
  ['notifications',/桌面(?:提醒|通知)|通知设置|提醒设置|回复或授权|回复提醒|授权提醒|异常提醒|执行异常|异常与切换|久未更新|超时提醒|通知开关|(?:全部|所有)(?:的)?(?:桌面|消息)?(?:通知|提醒)(?:都|全部)?(?:关闭|关掉|打开|开启|禁用|启用)|(?:打开|关闭|开启|关掉|启用|禁用|设置|查看)(?:所有|全部|消息)?(?:提醒|通知)[。！?？]?$|免打扰/u],
  ['maps',/地图服务|地图密钥|地图设置|路线插画|图片服务密钥|图片\s*api|自动加载(?:地点|地图)|maps? (?:demo|api|key)|(?:谷歌|google)\s*地图(?:配置|密钥|服务|设置|授权)|(?:配置|设置|启用|关闭|连接|清除|更换|打开|授权).{0,5}(?:地图|插画)/iu],
  ['library',/知识库|obsidian|markdown\s*(?:库|文件夹)|自动保存.{0,10}(?:成果|回复)|(?:开启|启用|关闭|禁用|关掉|配置)自动保存[。！？?]?$|刷新索引/iu],
  ['data',/数据管理|备份|恢复工作区|还原工作区|还原数据|(?:导出|下载)(?:我的|所有|全部|本地)?(?:项目|数据|工作区|全部|个人|笔记|文档|json)|清理.{0,8}(?:缓存|安装包|数据)|历史设置|回收站|已删除项目|已归档项目|存储占用|磁盘空间|内存占用|彻底删除项目|数据清理/iu],
  ['permissions',/工具授权|授权方式|工具权限|待授权|待审批|人工逐次|完全放开|(?:管理|修改|检查|设置|查看|打开|调整|允许|关闭|启用|开启).{0,10}(?:权限|审批|授权(?!提醒)|端外摘录|辅助功能)|(?:Agent|Codex|Claude|DSH).{0,6}(?:授权|审批|权限)/iu],
  ['agents',/(?:默认|首选)(?:的)?\s*(?:agent|助手|模型|智能体)|(?:agent|智能体|助手|模型).{0,5}(?:管理|设置|配置|连接|列表)|(?:添加|更换|管理|连接|配置|设置|测试|接入|切换|查看|移除|删除).{0,8}(?:agent|助手|模型|智能体|codex|claude|antigravity|workbuddy|deepseek|dsh)|任务浏览器|浏览器设置|ego[\s-]*lite|测试连接/iu],
];
export function settingsFor(text:string,section?:SettingsSection):SettingsSection[]{
  // Only the instruction can address a setting. A quoted title or the sample
  // text being edited can contain the exact same verbs and setting names.
  text=text.replace(/[「《“"][^」》”"\n]+[」》”"]/gu,' ').trim();
  if(/^(?:请|请你|帮我|给我|麻烦|再|先|继续|把|将)*(?:翻译|润色|改写|校对|总结|概括|排版|写一|设计|研究|对比|讲解|分析|调整这|更正|举例|如何实现|帮我实现)/u.test(text)
    ||/(?:组件|文案|原文|选段|这句话|这个词|段落|这段|代码|示例|演示稿|原型图|截图|图标|宣传图|需求文档|设计稿|样例|插图|配色|字号|排版|实现方案|测试用例|文档里的)/u.test(text))return [];
  if(/(?:搜|找|查找|检索|结合|参考|摘录).{0,12}(?:obsidian|知识库)|(?:obsidian|知识库).{0,8}(?:搜索|检索|关于|笔记里|查找|搜|找找|查一下)/iu.test(text))return [];
  if(/^(?:请|帮我|麻烦|请你|我想|替我|给我|我要)*(?:全局搜索|搜索|检索|查找|搜一下|帮你找|新建|创建|记下|写一篇|记一下|新增|提醒我)/u.test(text))return [];
  const found=rules.filter(([,re])=>re.test(text)).map(([s])=>s);
  if(found.length)return found;
  if(/^(?:打开|查看|修改|管理|有哪些|我的|当前|所有|全部|工作台|个人|帮我|看看|请|一下|QuanDeck|\s)*(?:我的)?(?:设置|配置)(?:项|情况|有哪些|怎么样|中心|页面|[？?。！\s])*$/iu.test(text))
    return settingsSections.map(s=>s.id);
  if(section&&/^(?:(?:关掉|打开|启用|关闭|开启|看看|当前|帮我配置|管理)(?:它|这个|这里|这一项|该项)?|这里|都有哪些|这个|有哪些)[？?。！]?$/.test(text))return [section];
  return [];
}
const toggleRules:Partial<Record<Setting,RegExp>>={
  alertImportant:/需要回复或授权|回复或授权|回复提醒|授权提醒/,
  alertExceptions:/执行异常|异常与切换|异常提醒/,
  alertStalled:/久未更新|超时提醒/,
  notifications:/桌面提醒|桌面通知|(?:全部|所有)的?(?:消息)?(?:通知|提醒)|^.{0,7}(?:提醒|通知)[。！]?$/,
  reduceMotion:/减弱动态|减少动效|减少动画|减弱动画/,
  compact:/紧凑布局|紧凑模式/,automatic:/自动保存/,
};
export function displaySetting(key:Setting,value:SettingValue,view?:SettingsView){
  if(typeof value==='boolean')return value?'开启':'关闭';
  if(key==='defaultAgent')return view?.agents.find(a=>a.id===value)?.name||(!value?'未指定':view?'已移除的 Agent':value);
  if(key==='browser')return value==='auto'?'自动选择':'ego-lite';
  if(key==='logDensity')return ({brief:'简略',standard:'标准',detailed:'详细'} as Record<string,string>)[value]||value;
  return value;
}
const getChange=(s:string)=>/关闭|关掉|禁用|取消|不要再|停止|停用|设为关/.test(s)?false:/打开|启用|开启|打开|开通|恢复|设为开/.test(s)?true:undefined;
export function proposals(text:string,view:SettingsView){
  const pending=new Map<Setting,Proposal>();
  if(noChange.test(text)||/[?？]$/.test(text))return [];
  function set(key:Setting,after:SettingValue){
    const before=view.values[key];
    if(before===undefined)return;
    if(before===after){pending.delete(key);return}
    pending.set(key,{key,before,after,previous:displaySetting(key,before,view),display:displaySetting(key,after,view)});
  }
  for(const clause of text.split(/[，,。;；\n]|(?:同时|顺便|并且|然后|(?:并|和|再|及)(?=把|将|关|开|启|改|设))/u)){
    const name=clause.match(/(?:(?:显示名(?:称)?|昵称|工作台名称|用户名|我的名字|我的名称)(?:\s*(?:请|帮我)?(?:更改|修改|设置|改|换|设)?(?:为|成|叫|是|[：:=]))|(?:以后)?叫我)\s*[「“"]?([^」”"]{1,40})[」”"]?$/u);
    if(name?.[1].trim())set('name',name[1].trim());
    const toggled=/打开.{0,18}(?:设置|管理|页面|面板|选项)[。！\s]*$/.test(clause)?undefined:getChange(clause);
    if(toggled!==undefined){
      const matching=(Object.entries(toggleRules) as [Setting,RegExp][]).filter(([,r])=>r.test(clause));
      for(const [key] of matching){
        if(key==='notifications'&&matching.length>1&&!/桌面提醒|桌面通知/.test(clause))continue;
        set(key,toggled);
      }
    }
    if(/免打扰/.test(clause)&&toggled!==undefined)set('notifications',!toggled);
    if(/(?:浏览器|codex)/iu.test(clause)&&/改|设|用|切换|换成|选择/.test(clause)){
      if(/ego[\s-]*lite/i.test(clause))set('browser','ego-lite');
      else if(/自动/.test(clause))set('browser','auto');
    }
    if(/日志/.test(clause)&&/改|设|切换/.test(clause)){
      const mode=/详细/.test(clause.replace('详细程度',''))?'detailed':/简略|简洁/.test(clause)?'brief':/标准/.test(clause)?'standard':undefined;
      if(mode)set('logDensity',mode);
    }
    if(/默认|首选/.test(clause)&&/改|设|切换|使用|换成/.test(clause)){
      const agents=view.agents.filter(a=>[a.id,a.name].some(label=>label&&clause.toLowerCase().includes(label.toLowerCase())));
      if(agents.length===1)set('defaultAgent',agents[0].id);
    }
  }
  return [...pending.values()];
}
export function settingsReply(text:string,sections:SettingsSection[],view:SettingsView):ChatReply{
  const changes=proposals(text,view);
  const lines=sections.map(section=>view.details[section]).filter(Boolean);
  if(changes.some(c=>c.key.startsWith('alert')&&c.after)&&!view.values.notifications&&!changes.some(c=>c.key==='notifications'))
    lines.push('桌面提醒已关闭。开启桌面提醒后，分类提醒才会生效。');
  if(sections.includes('maps'))lines.push('请在地图服务的密码框里填写密钥。');
  if(changes.length)lines.push('请核对修改内容，确认后才会保存。');
  return {answer:lines.join('\n\n')||'请选择要调整的设置。',changes,warnings:view.warnings,calls:sections.map(tool=>({tool})),citations:[],total:0};
}
export const describeChange=(p:Proposal,view?:SettingsView)=>settingLabels[p.key]+'　'+(p.previous||displaySetting(p.key,p.before,view))+' → '+(p.display||displaySetting(p.key,p.after,view));
