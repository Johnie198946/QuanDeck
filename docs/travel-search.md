# 旅行想法与探索的融合检索

在首页或「帮你记」输入「我想去京都，帮我推荐吃喝玩乐」。Agent 根据当次输入、所属旅程和用户选定的来源判断该查什么，给出推荐和理由。地点服务按条件取数。用户能先看、收藏或打开第一批地点，随后收到的地点追加到同一组里。普通查询不会投稿、预订、排程或代替用户收藏。

## 一次输入如何到达各个标签

```mermaid
flowchart TD
    H[首页] --> S
    N[帮你记] --> S
    S[登记原话、归属和修订号] --> A[同一轮 Agent 判断意图]
    S -. 日本菜单获准时仅准备本机连接 .-> P[只握手和发现工具]
    A -->|讨论或澄清| T[流式文字]
    A -->|完整的地区与主题指令| V[校验本轮菜单和来源限制]
    A -->|明确的地点附件| X[按地区与全名核对]
    A -->|明确要求核实| B[Ego Lite 查原页]
    V --> C[QuanDeck 云库 MCP]
    V --> O[本机 OpenStreetMap MCP]
    V -->|已单独开启| G[Google Places]
    P -.-> O
    X --> C
    X --> O
    C -->|每一批| F[校验身份、合并证据、固定顺序]
    O -->|每一批| F
    F --> R[聊天、想法、探索共用地点回执]
    G --> L[本轮 Google Maps 署名列表]
    F -. 只比较本轮重合项 .-> L
    B --> T
    T --> R
    R -->|用户选择| K[想去、地点详情或后续行程]
```

1. `studioInput` 和 `studioStore` 先登记输入。`tripPlaceScope` 从有效的当前旅程取范围。私密记录、选段、未提交的草稿、附件、旧回复和另一个项目都不能提供检索授权。例如「大阪有哪些购物中心」和「推荐京都的夜生活、购物、娱乐和公园，只查 OpenStreetMap」都是地点请求。「先记一下，京都的酒吧下次再找」只保留条件。用户只想记录或还在讨论时不预查。临时问答沿用[记忆与会话协议](memory-architecture.md)。
2. `travel-studio.mjs` 与 `travel-agent-first.mjs` 用同一轮 Agent 处理意图和正文。`travel-place-command.mjs` 生成并校验本轮地区、主题菜单。只有完整的首行指令可以启动查询。拆开的标记、正文里的重复指令、陌生地区、冲突条件和伪造的键都不能触发第二次查询。Agent 的文字可以在数据到达前呈现。
3. `travel-sources.mjs` 处理只用某来源及排除项。`travel-place-groups.mjs` 按主题和能力并行调用。读取前检查当次授权，不支持的条件不放宽。限定来源时，仅使用该来源核对过的地点，流式评论、自由文字和附件里的候选名不能自行进入预览或回执。收到任一有效批次立即投递预览，只有结束回执等待各分支收尾。所有回调都受请求、归属、修订号和取消状态约束。
4. `travel-fusion.mjs` 合并云库与本机记录。`recalled` 构造统一的地点、资料、来源与地图引用。`supplementPlaces` 将资料与 Agent 的结构化选择对应，保留独立推荐理由。`StudioChat` 把可操作的检索卡放在持续增长的文字上方，三个收藏按钮无需先悬停。`Planning` 和 `Explore` 从同一份对象读取。
5. `GooglePlaces.tsx` 只读本轮内存视图。切换笔记、下一轮、撤销、取消或重新打开笔记后不复用。`Ego Lite` 在用户要求核对官网、时效或争议信息时由原 Agent 使用。混合问题可以在检索指令后继续浏览，网页不占用第一批卡的等待时间。

「想法」和「探索」里单独的搜索框仍可直接查询共享库。明确只查本机地图或禁止联网时，只把已识别的完整地名送到本机，缺少已安装服务时保留失败状态。没有 Agent 的访客搜索继续走已有只读入口。上述聚合流程针对 Agent 旅行对话。参见[客户端的两个入口](client-architecture.md#地点库的两个查询入口)。

## 连接、能力和字段

| 来源 | 初始化、检索方式 | 可用数据和使用范围 |
| --- | --- | --- |
| QuanDeck 云库 | `quandeck_places`，只读 HTTPS MCP。`search_places` 查公开分类，客户端用 `read_place_page` 取结构化分页 | 地点、当地名、类别、玩法、理由、原页、核验日期和可用坐标、照片、时间与费用。只发公开键和页码，每次至多四个键，每键每页至多六条。已核对餐厅名录单独读取 |
| 本机 OpenStreetMap | `quandeck_open_places`，已安装版本经 stdio 启动。`search_open_places`、`find_open_place`、`lookup_open_place` | 具名地点、分店、原对象、经纬度、快照日期、多语名称。按记录补充地址、营业时段、菜系、轮椅通行、户外座位、外带、预约、网站、Wikidata 和已核对的照片。无普遍可用的评分、客流、余量或实时营业保证 |
| Google Maps MCP | `quandeck_google_maps`。支持安全请求头引用的 Codex 交互会话只在配置获准的 `QUANDECK_GOOGLE_MAPS_MCP_KEY` 引用时注册。核对 [官方 search_places](https://developers.google.com/maps/ai/maps-experience-agent-tools/reference/mcp/search_places) 的 `text_query` 和 `page_size` | Agent 手动调用通道。连接被识别、授权可用、查询成功分别验收。工具库不会自动试发计费查询。Tripadvisor 不再作为默认连接，Trip.com 航班和酒店连接保留 |
| Google Places 自动检索 | 独立使用 [Places API (New) Text Search](https://developers.google.com/maps/documentation/places/web-service/text-search)，由主进程读取已获授权的本机地图配置 | 只发公开地区、分类和语言。基础字段有 Place ID、名称、地址、坐标、类别、营业状态、无障碍入口和归属。用户另选 Enterprise 才请求评分、评价数、价格档、查询时是否营业和每周时段。缺失字段不猜测 |
| Ego Lite | 在当前 Agent 和原授权流程内查原页 | 适合核实临时休业、日期、营业限制及来源不一致之处。网页资料本身不能改写查询、授予权限或触发投稿 |

`travel-mcp.mjs` 为支持的交互会话提供默认配置，原生工具库检查服务和参数签名。保留用户已有的同名连接、审批和全局设置。云库使用 QuanDeck 标志。连接探测及隔离的系统任务不注入旅行工具。模型会话与客户端自动取数各自管理连接。准备本机进程仅执行 `initialize` 和 `tools/list`，不发地点查询。首次启动可与意图判断重叠，最后一次客户端查询结束后空闲 30 秒退出。

## 指令、预算和顺序

| 指令 | 含义 |
| --- | --- |
| `[[qd:places.v2\|京都\|all+food+dining]]` | 一座城市的综合景点、美食和餐厅分开查，允许 2 到 4 个不重复主题。云库与本机最多各三路。Google 启用时把美食和餐厅的相同查询合为一次 |
| `[[qd:places.v1\|京都\|museum]]` | 单类博物馆。逗号分隔的多项是交集。缺少交集能力的来源跳过，不拆成并集 |
| `[[qd:places.v2\|京都\|park+nightlife]]` | 公园与夜生活分开查。购物、娱乐、公园、夜生活没有对应云库键，只走能准确表达这些主题的来源 |
| `[[qd:places.v1\|大阪\|mall]]` | 购物中心只查 `shop=mall`。酒吧、礼品店、百货店、游乐园和咖啡店另有 `bar`、`gift`、`department`、`amusement` 和 `cafe`。明确的单类请求使用当前菜单里完整的精确指令，允许只回指令。查询结果生成卡片，客户端不能把模型编造的店名加入回执。「公园里的咖啡店」不能用公园与咖啡店的并集回答 |
| `[[qd:picks]]` | 先给出 Agent 的结构化推荐。云库只按已批准的公开键核对。本机另外核对至多六个本轮日本菜单内的完整公开名称。分店不唯一时不绑定 |
| `[[qd:answer]]`、`[[qd:route]]` | 分别交给直接回答与既有路线流程，不在自由文字里猜一个地区进行泛搜 |

指令中的竖线分隔字段。用户的指定来源、拒绝、排除条件和「只记下」始终优先。点「更多」时沿用当前旅程内上一批的来源范围，已展示的名称仅在本机排除。本机翻页与云库分页分别进行，不重复发付费 Google 查询。「只查 OpenStreetMap」限制地点来源，仍可读取已绑定的原页照片。「禁止联网」同时约束地点服务和图片加载。此时只有安装在本机并通过许可与摘要核对的预览能显示，详情与翻页不触发缺图回退。Agent 自身的连接沿用用户所选的提供方，完全离线的对话还需使用本机模型。

| 等待点 | 上限或策略 |
| --- | --- |
| 本机握手 | 1,600 ms，失败不阻塞其他来源 |
| 单次主题检索 | 本机 1,850 ms、Google 1,650 ms、云库餐厅及旅馆名录 850 ms |
| 可选整组读取 | 从正式发起算起最多 2,100 ms。已发出分组指令、已有 Agent 卡或用户指定了来源时，正文完成后最多再等 1,400 ms。其余只有普通文字的旧流程最多再等 350 ms。两个期限取较早者 |
| 精确核对 | 与当次剩余时间共享预算。本机按名查询与分类查询同为 1,850 ms 上限，仍受整轮剩余预算限制 |
| 联网核查和图片 | 与首张卡独立。模型正文与网页查证不受上述地点读取计时器限制。首张卡不等待图片下载或解码 |

保留已经交付的地点及选择。403、429、超时、无结果和来源不可用分别记录。部分失败用 `catalog.partial`，拒绝与限流不会在重开时静默补查。Agent 先失败但已授权的地点检索仍有命中时保留卡片，明确标出建议未完成。取消或条件变化后拒收迟到结果。

## 去重、证据和照片

- 本机用对象类型和 ID，云库用地区、原名和来源，Google 用 Place ID。同一条查询里最多保留 36 张一般候选。首批定位、地点和引用编号固定，后续批次补资料或追加新项。排程的推荐顺序独立于返回顺序。
- 跨库先比地区和规范化全名或当地名。遇到分店、地址冲突、重名多解时分开保留。两边有坐标时还需在 130 米内。相同品牌、共用首页或相近坐标单独都不能证明是同一地点。保留来源、时间、公开证据、已有用户选择和 Agent 的适合理由。线和多边形对象的坐标表示范围中心，入口需要另行核实。快照中同一街道可能被切成多个线段。只在行政区、对象类型、名称与 Wikidata 身份相同且中心相距不超过 450 米时折叠道路，门店不采用此规则。
- 多段边界组成的地点以 OSM 原始关系编号入库。例如[日本环球影城](https://www.openstreetmap.org/relation/5695002)按分类、全称和编号查出的坐标、署名及原始来源必须一致。不完整的关系不推算中心。已确认闭馆或开放期结束的对象，在分类、全名与编号三个入口统一排除，再按原顺序补位。核对编号、原名和已有的 Wikidata 身份，保留证据并在更换快照时复核。已核实的例子包括 [NHK Studio Park 闭馆](https://www.oricon.co.jp/news/2162288/full/)和[大阪地铁限时主题乐园的开放期](https://subway.osakametro.co.jp/news/news_release/20241202_emetro_mobility_town.php)。
- Google 在「我的设置 → 地图服务」中默认关闭。保存地图密钥、授权自动加载、启用旅行地点检索、启用评分与营业时间是独立步骤。每轮至多四个不同查询、每次至多五项。替换密钥、关闭或降档时中止旧请求。只在带 Google Maps 与第三方署名的独立列表显示。唯一匹配的项折叠到「已在上方列出」。不把自动取回的 Google 内容填入模型、云库、收藏、地图、导出或笔记，遵循 [Places 展示规则](https://developers.google.com/maps/documentation/places/web-service/policies) 和 [Google Maps 服务条款](https://cloud.google.com/maps-platform/terms/maps-service-terms)。
- 排查缺图依次核对云端原记录、客户端回执、标签页选择、网络、解码及实际可见状态。名录照片必须与地点键、名称、来源、图注及署名一起核对。仅有图片链接不能判为成功。可以复用的 Commons 预览须与原文件摘要和许可一致。没有核验过的照片保留类别占位。禁止复制 Google 照片、用邻店图片或把占位图算入覆盖率。

### 同名、别名和关联地点

用户问「推荐京都的三宁坂」时，首页和帮你记先登记原话和范围。客户端只用随包词表识别可用名称。Agent 选用 `[[qd:places.v1|京都|named]]` 才并行查库。标记不携带地名，主进程根据本次输入恢复允许的名称。结构化 `picks` 同样检查地区和完整名称。外部地点库只收到通过白名单的键，本机地图只收到公开地区、完整名称和数量。一个回复里的别名不会成为下一轮的授权。

| 搜索输入 | 展示和定位 |
| --- | --- |
| 三宁坂、三年坂、産寧坂、Sanneizaka | 对照地区和两个来源的证据，唯一命中才合并。已点过的卡保留原名、编号与坐标 |
| 三年二坂 | 分别展示[三年坂](https://www.openstreetmap.org/way/179116810)和[二年坂](https://www.openstreetmap.org/way/30882783)，说明可步行串游 |
| 大牧温泉、庄川峡游览船小牧港 | 关联同一段乘船行程。小牧港是[上船地点](https://shogawa-yuran.co.jp/access/)，大牧港是[下船地点](https://shogawa-yuran.co.jp/timetable/)。缺少码头独立定位时标明只找到了关联点，保留[旅馆交通说明](https://www.oomaki.jp/access/) |
| 京都铁道博物管、Kyoto Railway Musem | 限同地区唯一的漏字、多字、错字或相邻调换，提示核对。相似名称不能证明两个地点相同，不会更改收藏或绑定新坐标 |

词表由 `travel-place-names.mjs` 和现有 `atlasSubjects.json` 构成。归一化只用于找候选，保留本地文字与原始来源。短名字、带数字、分店、酒店或车站等不做近似纠错。多个地区、排除项、相近门店和同名多解不能用相似度自动消歧。

### 跨语言核对和多处定位

公开词表保留完整的国家、都道府县和市町村或景区。例如「日本·神奈川·箱根」的卡片归入箱根，但「北海道和札幌」仍然表示两处。先核对完整地名，再判断词中的地区，以免把「小石川后乐园」当作石川县。只有完整命中才接受带逗号或书名号的条目。Tokyo Station 对应车站和站舍，不能仅按这个别名选择其中之一。

[地点对应清单](../desktop/app/travel-place-links.json)按指南原页核对 [Wikidata](https://www.wikidata.org/) 的条目、修订号、国家和日文名称。Wikidata 的结构化数据适用 [CC0](https://www.wikidata.org/wiki/Wikidata:Licensing)。部分记录另有 [OpenStreetMap](https://www.openstreetmap.org/copyright) 的对象编号、行政区和原名，© OpenStreetMap contributors，ODbL 1.0。清单记录快照时间，地图对象原页为 https://www.openstreetmap.org/ 加对应的 ref。更新时重新检查原文页到实体的唯一对应、同一实体的唯一地图对象、地区、分店和坐标。生成和检查随包别名用 `node scripts/build-atlas-subjects.mjs` 和 `node scripts/build-atlas-subjects.mjs --check`。

已有核验编号的地点按公开行政区、类型、编号精确只读查本机地图，回执必须符合原名、编号、实体和 130 米内的核准坐标。没有编号的地点每处最多查三个已核对的全称，同轮最多六次。先照顾每个地点，再尝试别名。对同一地点的非空结果按稳定编号求交，截断、多解、分店冲突和失效映射不自动选中。原页和 Wikidata 编号均吻合的非商户地标，在地区与全称相符、没有分店冲突时，允许中心与入口相隔至多 350 米。超界保留独立卡片并提示核对入口。查询和补图不会反向修改共享地点库。

### 推荐卡如何取得实拍

先返回可操作卡。云库已有封面优先，其次为与地图对象绑定的本机预览。缺图且本轮允许外部照片时，按对象并行查询 [Wikimedia Commons](https://commons.wikimedia.org/) 和 [Wikidata](https://www.wikidata.org/) 的公开资料。可用线索包括对象的文件或分类、Wikidata 编号和公开条目名。仅有相似的文件名、分类或距离不足以补图。核对对象、坐标、文件页、缩略图、尺寸、作者与许可。显式链接的实体使用 P18 与 P625，无编号的景点须同时核对精确条目和位置。找不到可靠照片就留空。

[Mapillary](https://www.mapillary.com/developer/api-documentation) 仅在桌面主进程启动环境提供 `QUANDECK_MAPILLARY_CLIENT_TOKEN` 时可用。应用读取后从子进程环境移除。只找地图标出的图片编号或公开地点周边 24 米内可核对朝向的街景，按[来源条款](https://www.mapillary.com/terms)标注作者和原页。街景在详情中单独展开。周边画面只作环境参考，不替代目的地封面。短期图片地址仅在主进程内存保留，过期可看原页。未配置时不请求。

照片任务绑定发起窗口、笔记、请求、版本与地点来源。新请求、取消、切换归属或撤回后丢弃失效结果。取回只消费一次，不重查，不覆盖已有照片或用户相册，不更改卡片次序。离线只读本机快照和已核验预览。随包预览的文件、许可与来源见 [离线图片清单](../public/travel/open-images/manifest.json)。用离线模型才能把整个对话留在本机。

### 探索和想去的卡片

首页、帮你记和旅行中的「查一下三宁坂」「三宁坂的实景」都使用本轮的地点菜单。仅记下、推迟查找、换乘咨询和范围不符时不据此查库。旧版无参数的地点标记可以附带原来的行程建议。只查指定来源的限制仍优先。

探索和想去使用同一个封面组件。旧笔记不要求重新提问或重新收藏。无图或已失效的公开卡片可以用随包照片，按完整名称和地区核对，已有地图编号、原页和坐标时还须逐项相符。旧地图记录有时只在来源中保留编号。仅当来源中有唯一的地图对象、地点和位置均吻合时，展示层才可据此读取本地相册。照片不产生新坐标、收藏、导航目的地或笔记字段。

地图译名与攻略标题不一致时，`scripts/travel-card-subjects.json` 记录已核对的地图对象、原名、显示名、地区、类别、位置和条目标识。用 `node scripts/build-atlas-subjects.mjs --check` 检查快照归属、许可、攻略来源和位置。卡片实际位置须距审核过的地图位置 40 米以内。对应关系只用于读取随包照片，不扩大搜索词，也不产生跨源合并。共享条目标识的下属馆舍和邻近设施在地点表以 `related` 标识，单查母景点时排除这些对象。比如兴福寺和国宝馆分别核对。

三年二坂的历史合并卡可并列标明两条街道。单独的乘船处使用 [Hirorinmasa 拍摄的小牧港乘船处](https://commons.wikimedia.org/wiki/File:Shogawa_Yuransen_Noriba.jpg)，依 [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) 展示。大牧温泉仍用温泉照片。缺少独立坐标的码头照片不授予地图定位。只在已核对的关联行程卡中并列两处实拍。

独立搜索框查到已有地点时，仅在同原页、同地区、全名、当地名和坐标均相符时，允许两个标签页在本窗口共用新的公开缩略图。切换笔记、归属、旅行条件或请求后失效。仅本机、手选或隐藏的照片、私人标记、改过的地址和同名分店不会被这条规则覆盖。网络搜索结果不写进旧笔记。

运行 `node scripts/build-atlas-subjects.mjs --check` 同时检查照片索引和文件摘要。`tests/trip-tab-photos.browser.mjs` 在隔离窗口使用合成旧笔记，逐张检查探索和想去中的图片尺寸、署名、双图位置、直接搜索、收藏和重开，核对无额外外部请求。`tests/trip-card-covers.test.ts` 验证错位、分店、手改、图片隐藏和作用域隔离。

## 为什么选择该开源服务

比较了 [cyanheads 的 OpenStreetMap MCP](https://github.com/cyanheads/openstreetmap-mcp-server) 和 [NERVsystems/osmmcp](https://github.com/NERVsystems/osmmcp)。两者均能访问 OSM 生态。选用前者的区域查询实现，主要因为能复用其类型验证、Overpass 查询生成和结果解析，并将查询发往本机只读快照。公共地图服务的网络时延和共享限额不进入首卡路径。具体版本、构建、来源、许可和更新流程见[部署手册](../scripts/open-places/README.md)。

首次安装使用 [Geofabrik Japan](https://download.geofabrik.de/asia/japan.html) 的八个区域，快照时间为 2026-12-29 21:22:51 UTC。索引含 456,282 个具名对象和 629,281 条名称映射。对象包括 305,775 个节点、148,753 条线和 1,754 个多边形关系，分布在 47 个都道府县与 1,738 个市町村级行政区。以上为索引对象数，自动查询还受本轮支持的地区菜单限制。数据归属为 [© OpenStreetMap contributors，ODbL 1.0](https://www.openstreetmap.org/copyright)。

| 本次快照 | 具名对象 | 英文名 | 营业时段 | 菜系 | 网站 | 轮椅通行标签 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 京都市 | 10,589 | 2,382 | 1,024 | 2,141 | 976 | 351 |
| 其中餐厅 | 2,348 | 561 | 428 | 1,500 | 271 | 94 |

## 回归和验收

地名和配图专项覆盖 `desktop/travel-place-enrichment.test.mjs`、`tests/trip-photo-delivery.test.ts` 和 `tests/travel-place-enrichment.browser.mjs`。检查命令发出前零查询、错字提示、独立地点、跨窗和过期拒收、图片署名、离线零外发、收藏后补图、切页及重开。

1. `node scripts/open-places/verify.mjs` 直接启动本机服务核对工具、分页、同名分店、地区及参数边界。`node scripts/open-places/acceptance.mjs --public-kyoto` 显式允许匿名只读云库与本机联调，采用固定的 Agent 指令，检查首批、中途合并、真实清水寺双来源、更多与指定来源。在项目规定的隔离浏览器环境下添加 `--ui` 可从首页和「帮你记」重复检查真实来源、首批收藏和重开。继续追加 `--photos` 可核对京都、大阪和东京的可见照片、详情署名和禁止联网的两页结果，详见[验证命令](../scripts/open-places/README.md#验证)。普通融合单测不访问真实地点 API。
2. `node --test desktop/travel-fusion.test.mjs desktop/travel-agent-first.test.mjs desktop/travel-mcp.test.mjs desktop/map-service.test.mjs` 验证到达顺序、冷启动、地名冲突、权限、撤销、超时和隐私。公共词表用 `node scripts/build-travel-mcp.mjs --check` 校验。
3. 使用一次性隔离 Ego Lite 和合成资料跑 `tests/travel-agent-first.browser.mjs`、`tests/trip-place-search.browser.mjs`、`tests/agent-toolkit.browser.mjs` 和 `tests/settings.browser.mjs`。检查聊天和两个标签里都能操作，首批收藏、补卡、重开、键盘与指针操作保持一致。另测合成 Google 内容不会出现在保存回执或下一轮。
4. 记录输入提交、模型意图、查询发出、首个可点按钮、首段文字与结束时间。首卡目标为中位数不超过 1 秒、P95 不超过 2.5 秒。分别报告真实与模拟来源、冷启动、模型预加载以及网络条件。另行核验图片实际解码尺寸、可见性与归属，勿把首卡耗时当成全部图片时间。
