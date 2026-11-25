# 交接（2026-11-25）

Kitchen Studio：给哈萨克斯坦/中亚定制家具店用的设计 + 报价软件。底层是 Pascal Editor（MIT）的 fork。
产品说明看 `README-KITCHEN.md`，工程规矩看 `CLAUDE.md`，这里只写状态和坑。

## 现在的状态

- 代码：分支 `kitchen-studio`，工作区干净。`origin` 是别人的公开仓库，**绝不 push**，只本地提交。
- 已做完：橱柜/衣柜/全屋设计、实时报价、冻结方案和客户在线确认、图纸、AR、效果图（选角度、白天夜晚）、多店账号、
  简洁编辑器、户型图自动找墙、合同、收款、客户动态、Excel 价格、对数页、备份下载脚本。
  第七轮：顶栏常驻总价和涨跌（`quote-chip.tsx`，价格统一由 `live-quote.tsx` 算一次）、报价栏分三段。
  第八轮（实用性第一批）：自动排柜用标准宽度 300/400/450/500/600/800，靠墙留 50–100 mm 封板（`layout.ts` 的 `fillRow`）；
  户型换成哈萨克斯坦的 7 个新房 + 3 个老房（`home-plans.ts`，面积按套内算）；厨房向导右侧实时预览和预估总价；
  一个设计三档报价（`tiers.ts`，从价格表里取最便宜、中间、最贵），报价单可带三档对比。
  第九轮：按房间选门板和台面（`ProjectOptions.rooms`，按房间区域的 id 存；报价行多了 `id` 和 `rooms`）、
  斗柜和电视柜顶板改按柜体板算、客户方案页带三档、一字形灶台不贴墙。
  第十一轮（另外两个大功能的第一版）：施工队和建材供应商入驻。`lib/market.ts` 是数据层（申请、审核、议价单、评分、产品、文件），
  账号用 `Shop.kind`（`crew`/`supplier`）区分，`proxy.ts` 把他们限制在 `/partner` 和 `/api/market/me`。界面在 `components/market/`。
  第十二轮：供应商的铺贴产品能铺到地面和墙面。`components/market/supplier-surfaces.tsx` 把产品注册成材质库条目
  （`registerLibraryMaterials`，id 是 `market-<产品 id>`，每米重复数 = 1000/尺寸），简洁模式"户型"页有选择入口，用的是 Pascal 自带的涂刷模式。
  简洁模式下刷子穿过被剖开的墙（`isHiddenFromPaint`，改了 `packages/editor` 的 `selection-manager.tsx`）。
  第十轮：厨房向导能表达真实房间：窗在哪面墙（`windowWall`，在主墙时给位置和宽度）、门在对面或左墙（`doorWall`）、
  主墙左端留空（`mainStart`）。`layout.ts` 的 `mainUnits` 负责让高柜和灶台避开窗，`bareUnderWindow` 去掉窗前的吊柜。
- **线上还是旧版**（2026-11-25 用 curl 核对过：静态文件和最新包不同，也没有 brotli）。
  网址 https://kitchen.3-65-33-24.sslip.io ，AWS 法兰克福 t3.micro。更新：用户自己运行 `bash deploy/push.sh`。

## 方向（用户 2026-11-25 定的）

1. **现在只做一件事：实际操作上的实用性**，要比 Coohom 更好用（不抄它）。标准是销售当着客户的面，不用培训就能从量尺做到报价、合同。
2. 以后慢慢加：装修队入驻，客户设计完在站上选施工队、评分、议价。
3. 以后慢慢加：建材供应商入驻，自己上传产品图，AI 做成三维模型。

2、3 在实用性站稳前不动工；现在做决定时别把路堵死（角色不止管理员/店主/员工，素材目录以后要能由外人添加）。
用户平时用 Safari（M1 Air 8 GB），量性能要在 Safari 里量。

## 没验证的

- 户型尺寸是按市场平均面积和规范自己画的（阿斯塔纳新房均值 39/59/85 ㎡，全国存量 35/47/67 ㎡；
  厨房 ≥9 ㎡、三居起 ≥12 ㎡且卫浴分离），不是照某个开发商的图纸，房间比例没请当地人看过。
- 标准柜宽和 50–100 mm 封板是按中亚常见做法定的，没和真实的店核对。
- 施工队/供应商：照片转三维的 AI 路径（`gpu-server` 的 `/to-3d`）没有真跑过，没有显卡；只测了"贴照片的盒子"。
  铺贴类产品能铺到地面墙面看效果，但面积和价钱还不进报价。没有支付、担保和纠纷处理。

- 服务器上的 Caddy 静态规则（第一次部署时会自检，失败会回滚）。
- Safari、真实手机（AR、WhatsApp、点柜子）、真实户型图（只用自己画的图试过）。
- 真实价格、真实厨房对数；价格表还是示例数字。
- 俄语和哈萨克语没请本地人看，合同没请律师看。
- `deploy/backup-download.sh` 只用模拟服务器测过。

## 已知的坑

- 命令前先 `export PATH="$PWD/.tools/node_modules/.bin:$PATH"`，git 提交钩子也靠它。
- 改 `packages/{core,viewer,nodes}` 后要在各自目录 `bun run build`；`editor`、`quote` 直接用源码。
- 路径有中文：`packages/core` 5 项、`apps/editor` 2 项测试会失败，其他必须全过。
- 改账号、存储、接口后必须跑 `bun scripts/accounts-e2e.ts <解包后的运行目录> <node>`，上次 964 项全过（其中 206 项是施工队和供应商的越权检查）。
- zod 4 里 `.default()` 的字段再 `.partial()` 会带回默认值，曾经清空收款记录。
- Next 构建不检查类型，`apps/editor` 要自己跑 `bunx tsc --noEmit`（`PageProps` 两条报错是正常的）。
- WebGPU 截图要用有界面的 Chrome（Playwright + CDP），无头模式是黑的。
- 量帧率前先看电量：这台 Mac 电量低时连首页也只有 30 帧，量不出真实帧率。
  浏览器被限到 30 帧时，`adaptive-resolution.tsx` 降两档不见快就恢复清晰度，不再一路降到 0.75。
- 走查脚本在临时目录里，重启会丢：用 Playwright 开有界面的 Chrome，从首页点到带三档的报价单，共 9 次点击、5 个输入框。
- `packages/viewer` 的 `live-walkthrough-controller.test.tsx` 有 1 项失败，和我们的改动无关（没查原因）。
- 预览浏览器读不了 ~/Desktop：先 `cp -Rc` 到临时目录再跑。临时目录重启会清空。

## 用户的规矩

- 全程简体中文。界面要简单；做完自己实测，如实说没验证的。
- 部署和 SSH 用户自己来，只给命令；不扫描 ~/.ssh；不碰 Elastic IP 63.189.254.68（另一个项目）。
- 不索要、不记录、不输入用户的密码；不复用别的项目的密钥。
- 不抄 Coohom 的界面、代码、模型、品牌。目前只是测试，别唠叨安全和费用。

## 等用户给的

真实价格表（价格页 Excel）、一套做完的厨房的实际用量和成交价（对数页）、Safari 和手机各点一遍、服务器固定 IP。
