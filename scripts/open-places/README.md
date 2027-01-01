# 本机 OpenStreetMap MCP

本机服务给 QuanDeck 和兼容的 Agent 提供日本公开地点。无需云端账户或地图密钥。数据是离线快照，检索不会访问公共 Overpass、Nominatim 或下载照片。应用里的云库、Google 和浏览器查证是另外的链路，详见[旅行融合检索](../../docs/travel-search.md)。

## 实现和许可

- [cyanheads/openstreetmap-mcp-server](https://github.com/cyanheads/openstreetmap-mcp-server) 0.7.7 使用 Apache-2.0。这里通过 npm 锁定原包及 `@cyanheads/mcp-ts-core` 0.13.29，调用上游区域查询工具的参数验证、查询生成、请求、几何解析和标签规范化。`server.mjs` 适配 QuanDeck 的三个公开工具，未改 npm 包。升级时要复核上游模块路径和协议。
- [Geofabrik 日本区域提取](https://download.geofabrik.de/asia/japan.html) 来自 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，数据按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 使用。索引单独构建并保留归属、原对象地址、快照时间和输入摘要。分发数据库或基于它的派生数据库时需履行相应的署名和同许可共享义务。安装器不把数据库或 npm 依赖打进 QuanDeck 桌面安装包。
- 地点图片有独立出处和许可。`covers.json` 由原对象 URL 和原名共同绑定。带 `preview` 的条目还要有作者、原页、许可证和已核对文件的 SHA-256。其余只用已审核来源的外链。本次核对了 81 条地点与照片的对应关系。56 个地点可读取 55 份许可预览，其余 25 个仅有来源外链。没有匹配时保持缺图。严禁把 Google 商家照片或相邻地点的照片填到索引。

## 准备与构建

在仓库根目录操作。使用独立、可信的 Node 24 可执行文件和同版许可文件。安装器会复制当前 Node。本轮使用 macOS arm64、Node 24.24.0、Python 3.12。数据库的重建才需要 Python。请用一次性工作目录，勿把原始数据加入 Git。

```sh
WORK="$(mktemp -d)"
mkdir -p "$WORK/deps" "$WORK/osm"
cp scripts/open-places/package.json scripts/open-places/package-lock.json "$WORK/deps/"
npm ci --prefix "$WORK/deps" --ignore-scripts --no-audit --no-fund
python3.12 -m venv "$WORK/py"
"$WORK/py/bin/python" -m pip install osmium==4.4.0 shapely==2.2.0 numpy==2.6.0
```

从上述日本下载页选同一快照的 Chubu、Chugoku、Hokkaido、Kansai、Kanto、Kyushu、Shikoku 和 Tohoku。将验证过来源及校验摘要的八个 `.osm.pbf` 文件存到 `"$WORK/osm"`。请勿将不同日期或其他地区混入同一构建。可保留供应方文件名。构建过程读取具名的公共旅游节点、线、完整的多边形关系、行政区和所需的少量标签，排除限制访问的地点。索引第 4 版保留关系的原始编号与边界范围。闭合线只收录一次。未能组装或几何无效的关系不生成额外地点。分类和精确读取均用上游同一算法计算范围中心，入口需另行核实。旧版索引和服务保留在原版本目录，新服务须与新建索引一同安装。

```sh
"$WORK/py/bin/python" -B scripts/open-places/build-index.py "$WORK/places.sqlite" "$WORK"/osm/*.osm.pbf
```

按需生成已审核的许可预览。只在具备项目规定的隔离 Ego Lite 启动器、测试依赖和网络访问的 macOS 环境执行。使用新的空目录。原图改变、授权改变或未验证时不得更新摘要来跳过核对。

```sh
ego-browser skill
node scripts/open-places/previews.mjs "$WORK/previews"
```

## 安装与更新

`NODE24` 指向独立二进制，`NODE_LICENSE` 指向对应的 Node 许可文件。未准备预览时省略最后一个目录参数，仍然可以查询。安装器检查索引版本、SQLite 完整性、npm 锁及版本、可选图片和各文件摘要，验证新服务的握手与工具发现后才原子切换 `current`。

```sh
"$NODE24" scripts/open-places/install.mjs "$WORK/places.sqlite" "$WORK/deps" "$NODE_LICENSE" "$WORK/previews"
"$NODE24" scripts/open-places/verify.mjs
```

有效目录为 `~/.local/share/quandeck/open-places-v1/<revision>/`。`current` 是只含版本摘要的一行文本。`DATA.json` 保存来源、时间、摘要和数量。保留旧版本时，可在退出使用它的应用后将 `current` 原子切回已验证的旧摘要并复跑验证。要停用可先退出应用，再移走 `current`。启动新会话验证工具库状态。没有改动全局 MCP 设置，也没有常驻系统服务。

## 三个只读工具

| 名称 | 输入 | 语义 |
| --- | --- | --- |
| `search_open_places` | `area`、`topic`、`limit` 1–12、`offset` 0–52 | 指定日本市町村或都道府县。按分类轮流取样，每个底层标签至多取 64 项。排序依据是资料覆盖度 |
| `find_open_place` | `area`、`name`、`limit` 1–12 | 多语全名、别名和分店全称的规范化精确匹配。保留分店歧义 |
| `lookup_open_place` | `area`、`type` 为 `node`、`way` 或 `relation`、`id` 为正整数 | 地区、对象类型和编号三项共同核对 |

主题取自 `tools/list`。综合景点、美食、餐厅、夜生活、购物、娱乐、公园、景区、寺社、博物馆、园林、酒店旅馆、艺术、古迹、露营、自然、海滩、温泉和摄影各有独立条件。另提供酒吧、购物中心、礼品店、百货店、游乐园和咖啡店共六种更精确的分类。只查购物中心时不会返回礼品店，公园和园林也分开。通用旅馆主题不保证有温泉，自动检索不会用它代替温泉旅馆名录。

回包有 `credit`、`license`、`status`、`city`、`timestamp` 与 `items`。单项含源对象标识和 URL、经纬度、原始可用标签，可选已核对照片。`outside` 表示无对应行政区，`empty` 只代表本次无匹配。结果不能证明仍在营业、票价有效或可以预订。

`overpass.mjs` 的回环服务只接受本进程短期登记的区域查询。客户端仅用 stdio。每次启动均使用随机回环端口与临时路径。请求参数不接受任意 SQL、Overpass QL、文件路径或上游地址。SQLite 使用只读模式。停止会话后清理子进程。

## 验证

`verify.mjs` 会核对 MCP 握手、三个只读工具、两页不重叠、清水寺的中英文名称与编号、日本环球影城的多边形范围、已闭馆和限时开放结束的旧记录、同名多家分店、错误行政区、数据范围外城市与非法参数。测试使用日本全量索引，不发模型或云端请求。

需要在真实云库和已安装的本机服务之间联调时，显式允许匿名只读请求。测试只使用合成的京都问题和固定 Agent 指令，不触发计费、登录或投稿。

```sh
node scripts/open-places/acceptance.mjs --public-kyoto
```

界面验收另开本机前端开发服务，传入它实际监听的回环地址。使用项目隔离的 Ego Lite 启动器和测试数据。首页和「帮你记」分别验证完成前收藏、标签切换、重开、更多和原收藏保留。用例刻意拦截页面外部资源，照片解码与模型性能分开验收。

```sh
ego-browser skill
QUANDECK_UI_URL=http://127.0.0.1:5173 node scripts/open-places/acceptance.mjs --public-kyoto --ui
```

还可启用 `--photos`。该用例只允许预先审阅的外链和云库媒体路径。逐张滚入视口，检查解码、尺寸、可见性与署名。验证京都首批与更多、四类并查、京都和大阪的购物中心及咖啡馆、京都酒吧和礼品店、东京百货店、东京和大阪游乐园，以及明确禁止联网时的两页结果。公开记录、第三方链接或快照变化时应逐项复核。可用 `QUANDECK_UI_OUTPUT` 指向已创建的测试输出目录保存截图和逐卡记录，默认不保存。

卡片验收同时检查可操作时刻与图片状态。记录提交、首批、首张可收藏卡和最终完成时间。单独测量本机地图的冷启动握手和后续业务查询。区分公开云端、本机快照和合成回执。照片需要核对可见尺寸、解码、地点身份、图注、署名和许可。示意图、项目资料图和历史影像各自计数。只用本机时应核对列表、详情、重新打开与导出全过程没有对外发起配图请求。

另用「京都百货店」「大阪公园」「东京购物中心」「东京酒吧」逐一复查地图号码和出处。从搜索页收藏，再去想去核对，并断网重开。对照曾经休业的本馆与同名商店，检查提示、翻页与快照位置。新加的内置图片需和 `travel-guide-photos.json` 中的图注、出处、许可及修订号对应。

在「京都百货店」中检查仍营业的高岛屋京都店与已闭店的洛西店。旧版只存品牌名的卡片须核对原编号、位置和快照，保留个人笔记。用「大阪公园」核对大阪城公园本体与城内其他地点的配图区别，移动标记后重新检查。再用「东京餐厅」检查无地图坐标的名录分店和照片来源，导出逐一核对署名、许可、原页与图注。

更新本机预览后运行 `node scripts/build-atlas-subjects.mjs --check` 和 `pnpm release:check`，检查来源记录与图片文件摘要。使用相同隔离浏览器和测试数据运行 `tests/trip-tab-photos.browser.mjs`、`tests/trip-cover-boundaries.browser.mjs`，检查同名分店、旧笔记、键盘搜索、收藏重开和仅本机模式。不要把截图、测试目录或原始查询记录放入发布仓库。

```sh
QUANDECK_UI_URL=http://127.0.0.1:5173 node scripts/open-places/acceptance.mjs --public-kyoto --ui --photos
```

`node --test desktop/travel-fusion.test.mjs desktop/travel-mcp.test.mjs` 可独立验证宿主的指令、并发、合并、故障与配置边界。
