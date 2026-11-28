# 交接（2026-11-27）

Kitchen Studio：给哈萨克斯坦/中亚定制家具店用的设计 + 报价软件。底层是 Pascal Editor（MIT）的 fork。
产品说明看 `README-KITCHEN.md`，工程规矩看 `CLAUDE.md`，这里只写状态和坑。
**做交互或界面任务前先读 `COOHOM-STUDY.md` 的第 9、10 节**（Coohom 交互走查归纳出的原则，以及对照我们的差距和优先级；只学做法，不抄界面）。

## 现在的状态

### 推广前两天（2026-11-28，第四十轮：第 1 项 `42a3128`，第 2 项 `f937abe1`，第 3 项 `d8a0cfa1`，第 4 项 `8e34b30e`，第 5 项 `22801f00`）

用户 2026-11-30 开始一家一家联系门店。这一轮不加大功能，只把已有的走通、修断点，按四项顺序做、各自验证提交；做完后用户定了门店永久免费，加了第 5 项。

**第 1 项 落地页和申请试用**（详见 `README-KITCHEN.md`"落地页和申请试用"）：
- 开账号时没登录的人打开 `/` 由 `proxy.ts` 的 `showsLanding()` 内部转到 `app/welcome/page.tsx`（地址不变）；`/welcome`、`/api/trial` 对所有人开放（两种模式的放行表都加了）。
- 截图在 `apps/editor/public/landing/`（`proxy.ts` 的静态目录表加了 `landing`），由浏览器场景 `shots`（`e2e/run.mjs` 的 `MANUAL`，只在点名时跑）在样例项目里截，俄语界面，户型图是场景里用代码画的。
- 申请存在数据目录根下 `trial-requests.json`（`lib/trials.ts`，单元测试 `trials.test.ts`）；`POST /api/trial` 同源、4 KB 上限、每地址每小时 5 次（`allowTrialRequest`）、看不见的 `website` 字段挡机器人；
  管理员 `GET/POST /api/admin/trials`（`invite` 建店 + `createInvite` 出 `/join/` 链接，`relink`、`dismiss`、`restore`），界面 `components/kitchen/trials-admin.tsx`，WhatsApp 消息固定用俄语。
- `KS_WHATSAPP`（服务器环境变量）没配就不显示 WhatsApp 按钮。
- **修了一个会挡住推广的断点**：`/api/auth/join` 的限流键原来是固定的 `'join'`，等于全站每 15 分钟最多 8 次用邀请链接设密码（不管谁的链接、成没成功），任何人发 8 个垃圾请求就能让所有新门店进不来。改成按链接 + 按地址计。
  邀请页的"邮箱"标签改成"登录名"（按电话开的店登录名是电话数字）。
- 越权测试加了：未登录、店主、员工、施工队、供应商都读不到申请列表也开不了店；频率限制生效；跨站、超长、自带状态、电话太短都被拒；机器人字段不入库；同一条只能开一次店；用过的链接不能再生成；新店主看不到列表；同一链接反复试被限、别人的链接照常。
- 浏览器场景 `landing`（在开账号的第二个服务上，`scripts/e2e.sh` 现在同时起两个：原端口不开账号，端口 +1 开账号，管理员用 `scripts/accounts.ts admin` 的一次性链接设密码，帮手在 `e2e/lib.mjs` 的 `accounts`/`person`/`signIn`/`acceptInvite`）。
- 验证：`bash scripts/verify.sh` 通过（单元全过；越权 1567 项 0 失败；浏览器 21 个场景 278 项，新增 `landing`）。落地页在开账号的开发服务里手点过：表单提交、管理员开店出链接、375 宽无横向滚动。
- 没验证的：真手机和 Safari；WhatsApp 链接只核对了地址和文字，没真发过；分享图在 WhatsApp/Telegram 里的预览没看（要线上地址）；俄哈文案没请本地人看。

**第 2 项 三条线在浏览器里走通**（场景 `supplierLine`、`crewLine`、`designerLine`，都在开账号的那个服务上，每个人一个自己的浏览器窗口，界面中文、店名俄文）：
- 供应商：`/partners?kind=supplier` 申请 → 管理员在 `/admin` 通过（当场给登录名和密码）→ 供应商登录到 `/partner` → 加一块带照片的砖 → 管理员开的新门店店主登录，在"材料库"看到它 → 一键出方案、在"户型"页"供应商"里点它铺到地面 → 报价开"含装修施工"、生成采购单，砖单独一张单并自动归这家供应商 → 发出 →
  供应商工作台看到、确认 → 门店看到"供应商已确认"。
- 施工队：`/partners?kind=crew` 申请（勾工种）→ 通过 → 登录 → 填介绍保存 → 门店出方案链接 → 客户（手机视口）在方案页看到施工队和介绍、写留言和出价 → 施工队回复并还价 → 客户同意 → 客户打 5 分写评价 → 施工队看到谈定和评价 →
  点"图纸和工程量"看到工程量和 6 张施工图、下载 DXF，页面里没有任何金额 → 编造的议价单 id 打不开。
- 设计师：门店店主在"团队"加员工（当场给账号密码和一条 WhatsApp 消息，消息里有登录地址、登录名、密码；现有做法是账号加密码，不是一次性链接）→ 员工登录 → 一键出方案、生成客户链接 → 店主在"项目"里看到这个项目 →
  店主为它生成采购单 → 员工看到采购单但看不到金额、没有"生成""发出"按钮，接口里也拿不到金额 → 员工打不开价格、团队、管理员页。
- **修的断点**：
  1. 施工队谈定后看不到这单的任何图纸（议价单里只有客户链接的哈希，找不到是哪家店哪个项目）。现在客户第一次给施工队写信时，议价单记下"哪家店的哪个项目"（`Deal.job`，不记链接，不发给施工队和客户）；
     谈定后施工队工作台这一单出现"图纸和工程量"（`app/partner/job/[deal]/page.tsx` + `components/market/crew-job.tsx`），服务端用 `scene-store-server.ts` 新的 `sceneOperationsOfShop()` 读那家店的场景，只把场景和施工设置交给页面，
     工程量在浏览器里用样例单价算（只显示数量）。只有这一单的施工队、只有谈定后、门店没删项目没暂停才能看。
  2. 新门店还没在价格页填公司名时，供应商工作台上的采购单、客户方案页、施工队看到的店名都是软件名"厨房设计报价/Кухонная студия"，供应商分不清是谁下的单。`kitchen-store.ts` 的 `readPriceBook()` 和 `shopContact()` 现在在公司名为空时用开店时的门店名。
  3. 供应商工作台的采购单加了 `data-number`、确认按钮加了 `data-testid`（场景要用）。
- 越权测试补了：谈定前施工队打不开图纸页；谈定后能打开、里面没有门店进货价和毛利；工作台和客户页的数据里都没有 `job`；别的施工队、供应商 404；未登录跳登录、门店店主跳回首页。
- **只记录不做的缺口**（按影响排）：
  1. 供应商、施工队、门店之间没有任何通知：新采购单、客户来信、供应商确认都要对方自己打开页面才看到（客户方案页每分钟刷新一次）。推广时要提醒他们用 WhatsApp 互相说一声。
  2. 员工入职是"店主当场拿到账号密码再转发"，不是一次性链接；员工第一次登录后没有强制改密码。
  3. 施工队看到的是门店项目的当前设计，不是谈定时的快照；门店改了设计，施工队的图纸跟着变，没有提示。
  4. 采购单的供应商只能从已入驻的供应商里选；没入驻的供应商只能用链接 `/po/`（第三批已有）。
  5. 施工队在客户方案页上按入驻先后列出，没有按城市或工种筛选；同一城市以外的施工队也会显示。
  6. 平台不经手钱：施工队和客户谈定后怎么付款、出了纠纷怎么办，页面上没有说明。
- 验证：`bash scripts/verify.sh` 单元全过；越权 1584 项 0 失败；浏览器 24 个场景里 23 个过，`supplierLine` 一项是场景自己写错（材料库里供应商产品在第三个页签，场景没点），改了场景后对同一个包单独重跑通过（14 项）。
- 没验证的：真手机上施工队工作台和图纸页的排版；图纸页打印成 PDF 的分页；DXF 只核对了能下载，没用 AutoCAD 打开；客户和施工队的往来只在同一台机器上的两个窗口里走过，没有真实网络延迟。

**第 3 项 全屋漫游默认档位**：
- `lib/panorama.ts`：`TOUR_FEATURED`（6K·48 遍）、`TOUR_REST`（4K·24 遍）、`M1_SECONDS_PER_WORK`（用 6K·48 单间 2554 秒反推的每单位工作量秒数）、`panoramaSeconds()`；测试里核对 4 间默认整套按 M1 在 60–80 分钟、全 6K 是它两倍多。
- `render-dialog.tsx`：大小下拉多一个默认的"自动"（单张 6K·48；整套主打房间 6K·48、其余 4K·24，都不超过这个标签页显卡允许的最大档）；手动选 2K–8K 就是每间同一档 48 遍、主打房间下拉消失。
  开渲前按钮旁"预计：这一张约…，全屋漫游约…"（`data-testid=pano-estimate`，`data-one`/`data-tour` 是秒数）：没渲过时按 M1 估并注明，每渲完一张高清记下这台电脑的速度（`localStorage` 的 `ks-trace-speed`）以后按它估。
- 4K 用 24 遍而不是 48：4 间按 M1 推算约 1 小时 15 分钟（主打 43 分钟 + 3 × 约 10 分钟 + 4 个快速版约 2.6 分钟）；其余也用 48 遍要约 1 小时 40 分钟。24 遍的依据是上一轮的测量（6K 下对 64 遍 RMSE 4.45，48 遍 3.09）。
  要压到 1 小时整只能其余房间降到约 12 遍，或主打降到 36 遍，这两样都没做，留给用户定。
- **这一项的时间全是推算**：默认整套在真机上没有完整跑过一遍（要 1 小时以上、电脑不能睡）；`--slow` 的 `tour` 场景为了快用的是手选 2K。
- 验证：`bash scripts/verify.sh --slow` 通过（单元全过；越权 1584 项 0 失败；浏览器 26 个场景 351 项，`tour` 21 项含"默认是自动、主打 6K 其余 4K、开渲前显示约 1 小时 15 分钟并注明按 M1、手选一档后主打下拉消失、预计时间跟着变"）。对话框在开发服务里手点看过：选 8K 时显示"这一张约 1 小时 16 分钟，全屋约 5 小时 6 分钟"。

**第 4 项 俄语文案通读**（落地页、申请流程、三条线涉及的俄语；界面文案只改俄语列，协议和隐私说明里下面两条四种语言都改了）：
- 统一"门店"的叫法：俄语里同一个东西有的地方叫 «магазин»（账号、管理员、采购单、方案页、协议），有的叫 «салон»（入驻、落地页、施工队）。定成 «салон»（定制家具门店在当地的常用叫法，也和落地页一致），
  `messages.ts` 俄语列里所有 «магазин» 和 `legal-text.ts` 俄语版协议、隐私说明一并换掉（两个词都是阳性硬辅音结尾，各格词尾一样，所以按词根替换）。
- 统一"发给客户的东西"叫 «предложение»（产品其他地方一直这么叫：Коммерческое предложение、Предложения клиенту）：落地页原来写成 «проект для клиента»，改了 5 处。
- 管理员的试用申请：«открыть салон» 改 «создать салон»（和 «Салон «…» создан» 一致）；发给申请人的消息改成 «Для вашего салона открыт доступ…»（原来 «Для вас открыт салон» 读起来像开了一家实体店）；
  两条错误提示和已有的同类提示用同一句话（«Такой логин уже занят»、«Логин — это почта или…»）。入驻说明里供应商的产品是给 «салонам и дизайнерам» 看的。
- 用户协议「账号」一条（四种语言）改成「没有自助注册：在网站上申请试用、由管理员开通」；隐私说明（四种语言）补了一条：试用申请存了什么、为什么、谁能看到；日期改成 2026-11-28。«Спросите салон» 改 «Спросите в салоне»。
- 验证：`bash scripts/verify.sh` 通过（越权 1584 项 0 失败；浏览器 24 个场景 329 项）。之后用这个包重截了落地页的产品截图（采购单历史里的 «Магазин» 变成 «Салон»），单独一个提交。
- **这不替代本地人审校**：我能保证用词前后一致、没有明显语法错，但语气是否自然、哈萨克斯坦的店主是否这么说，要请当地人看。哈萨克语列这一轮没有通读。

**第 5 项 门店永久免费**（用户 2026-11-28 定：门店免费，收入以后来自板材和五金经销商）：
- 文案（四种语言）：落地页不再写试用期和天数，改成「门店和设计师免费使用：设计、报价、发方案给客户、生成采购单」（没写「永久」「所有功能」，给以后可能的付费增值项留余地）；「申请试用」改成「申请开通」（俄语 «Подключиться бесплатно»、«Заявка на подключение»），
  管理员页的列表叫「开通申请」。键名 `l_trialFree` → `l_free`、`l_ctaTrial` → `l_cta`；新增 `b_limit30`、`b_unlimit`。代码里的 `trials.ts`、`/api/trial` 等名字没改。
- `accounts.ts` 的 `createShop()` 默认不设 `trialEndsAt`（第 4 个参数给天数才设），所以管理员手建、从开通申请建、命令行建的新门店都不到期。到期机制保留：新增 `limitShop()`（给没有到期日的门店设 30 天）、`unlimitShop()`（取消到期），
  `/api/admin` 多 `limit`、`unlimit` 两个动作，管理员页按钮「设 30 天到期」「取消到期」，原来的「延期 30 天」不变。没有到期日的门店本来就不显示提示条（`trial-notice.tsx`），越权测试里核对了。
- **已有门店没有批量改**：2026-11-28 以前建的门店仍带着当时的到期日。要让某家店不到期，管理员在 `/admin` 门店列表里点那家店的「取消到期」。
- 协议 `/terms`（四种语言）改了两处：「账号」一节第一条（「申请试用」→「申请开通」）；原来的「试用」一节（新门店 30 天试用、到期只读、找管理员延期）整节换成「费用和使用期限」：门店和设计师免费使用设计、报价、发方案、采购单；管理员可以给某个账号设使用期限，到期后只读。
  隐私说明「试用申请」改「开通申请」，「管理员看得到试用期」改「使用期限（如有）」。**条款仍需当地律师看。**
- 测试：`accounts.test.ts` 改了新门店不到期、加了设和取消到期；越权测试改成「新门店没有到期日、没有提示」「只有管理员能设和取消」「设了以后只读、取消后恢复」「从开通申请建的店不到期」；浏览器场景 `landing` 查「免费、写明免费什么、页面上没有『пробн』『30 дней』『навсегда』、主按钮是 Подключиться бесплатно、新店主没有提示条」。
- 验证：`bash scripts/verify.sh` 通过（越权 1606 项 0 失败；浏览器 24 个场景 332 项）。

### 全景清晰度（2026-11-28，第三十九轮，`692811c`）

用户看了线上全屋漫游说"太糊了"。子代理核实三个原因并改（笔记 `pano-2026-11-27.md`，对比图和计时在 `/private/tmp/claude-501/…/scratchpad/pano/`，重启会清空）：
- **像素不够（主因）**：旧代码方图边长 = 全景宽 × 0.36 且最多 2048，4K 方图正中每度 10.8 像素，6K 被卡在 15.0（比 6K 全景本身的 17.1 还少）；查看器竖向 72° 时 2000×1125 窗口正中每度要 13.5、Retina 全屏要 21.6，所以 4K 被放大 1.25～2 倍。
  改后 `lib/panorama.ts` 的 `viewSide()` 让方图正中每度不低于全景（6K 方图 2336、8K 3120，去掉 2048 上限），默认 6K、主打房间 8K（每度约 23）。
- **采样少（次要）**：48 遍。依据：6K 下和 64 遍那张比的灰阶 RMSE，24 遍 4.45、36 遍 3.52、48 遍 3.09；48 对 64 已接近两次渲染本身的噪声底（36 对 48 是 3.17）；放大看 48 和 64 的木纹、柜门边线没区别。同尺寸下 24/36/48/64 遍各要 231/341/449/596 秒。
- **视角太广**：16:9 下竖向 72° = 横向 104.5°，边缘拉伸 2.67 倍。改成长边 90°（16:9 竖向 58.7°，手机竖屏仍 72°），缩放 30° 到长边 120°。
- 锐化：亮度 USM 半径 1 px、强度 1.0、阈值 2/255、夹在 3×3 邻域明暗之间。快速版 2K×4 遍；主打房间选项（默认柜子最多的房间）；进度和剩余时间；退档（WebGL 纹理/视口/画布探测、`deviceMemory`、渲染中内存不够降一档重来、画布丢了换新画布降一档接着算——6K 掉卡后用 4K 续上实际走通过一次）。
  顺带修了两处：OIDN 降噪以前每张方图新建一个 GPU 设备从不释放，现在整页一个；只在每遍末尾画画布会让 2048 以上的方图在几秒内把 Chrome 的 GPU 进程搞崩，现在每帧画（全景时只拷贝）。
- **时间（这台 M1 8 GB）**：单间 改前 4K·24 遍 493 秒 → 改后快速版 33 秒能看、6K·48 遍高清 2554 秒（约 43 分钟）；整套（欧式两居 4 间）改后 136 秒先能看快速漫游，
  高清主打 8K 客餐厨约 82 分钟、卧室 6K 约 41 分钟，玄关算到一半电脑睡了，整套推算约 3 小时 20 分钟（全 6K 约 2 小时 45 分钟）；改前整套两次都没跑完（锁屏不出帧、旧代码在第 3 间 GPU 进程重启），推算约 33 分钟。
  时间几乎全在光线追踪本身，每百万像素·遍的速度没变，变慢只因像素多了、遍数翻倍。**整套高清要几个小时、页面开着、电脑不睡，这个代价要用户判断**；可选办法：整套默认 4K、只主打房间高清，或降到 36 遍。
- 改的文件：`apps/editor/lib/panorama.ts`（+ test 5 项）、`components/kitchen/{path-trace.ts,denoise.ts,render-dialog.tsx,tour-viewer.tsx}`、`messages.ts`（`px_` 一块）、`e2e/scenarios.mjs`（`tour`）。
- 验证：`bash scripts/verify.sh --slow` 通过（越权 1482 项 0 失败，22 个场景 271 项，`still` 1、`tour` 16 项）。
- 没验证的：改后整套的完整时间（只量到 2 间多）；手机、Safari、小显存的卡，8K 只在这台 M1 上跑过；"浏览器拒绝再给 3D"的提示只写了代码没实测；
  `lib/gpu-watch.ts` 会把降噪用的 GPU 设备掉线也当成编辑器掉线而弹"重新加载"；漫游视频 `tour-video.ts` 的视角没跟着收窄。

### 第三批（2026-11-27，第三十八轮；中途停过一次，第二天接着做完）

- **第 0 件 `0e9c9bc`**：打包只打最新提交（临时副本里还原到 HEAD 再打包，`KS_BUILD_WORKTREE=1` 才带未提交改动，`verify.sh` 打开它），打包锁 `deploy/.build-lock`、新包在 `deploy/out.next` 整体换入。
- **A 线 材料采购单 `3955e7c`**（子代理做，笔记 `lineA3-2026-11-27.md`）：见 `README-KITCHEN.md`"材料采购单"。用户定的三个做法：删项目时已发出、已确认的单变"门店已取消"（供应商仍能只读打开），
  已到货的只脱钩，草稿一起删；开料费不进采购单；供应商页只显示单号，不显示项目名和客户。管理员按月按供应商汇总里"已取消"单独一列。
  越权测试第一次跑有 16 项不过，查下来都是检查写错（用了前面已被停用的员工、两家店碰巧用同一个项目 id、金额里的不换行空格），代码没错，没有放宽权限。
- **B 线 PDF/WEBP 户型图、物品收藏和最近使用 `8380a2b`**（笔记 `lineB3-2026-11-27.md`）：加了依赖 `pdfjs-dist` 6.5.438（固定版本，legacy 构建；连带的可选原生依赖 `@napi-rs/canvas` 只在 Node 下用，没有进部署包）。
  上游 `item-catalog.tsx`、`items-panel/index.tsx` 开了 `tileAccessory` 口子。修了一个真 bug：放置时跟着鼠标的预览节点被当成"放置过"。之前以为"WEBP 生成后存盘为空"，其实是场景等得不够久。
- **C 线 施工单价进 Excel、2D 贴墙 `385b328`**（笔记 `lineC3-2026-11-27.md`）：价格表 Excel 多 21 行 `works.<工种>`；2D 拖落地家具问 3D 同一个放置顾问（贴墙、距离、压墙、出房间、重叠、Alt 照放），
  上游 `floorplan-move.ts`、`editor/src/index.tsx`。
- **"浏览器场景打开首页超时"查清了**：不是任何代码改动，也不是 pdfjs-dist（之前这段写的怀疑是错的）。是当时 3002 那个 Next 16.4.6 开发服务进程的 Turbopack 内部状态坏了：
  每次热更新连上就下发 `restart`，页面无限整页重载。用最新提交和整个工作区各做了一份副本起开发服务对照，都不重载；重启那个服务、同一份缓存也好了。生产包没有热更新通道，不受影响。
  `e2e/lib.mjs` 现在看到开发服务发 `restart` 就直接报"开发服务发来 restart，先重启开发服务"，不再在首页干等超时。再遇到：重启开发服务；还不好就删 `apps/editor/.next/dev`。
- **验证**：`bash scripts/verify.sh` 通过：越权测试 1482 项 0 失败；浏览器 20 个场景 254 项（新增 `purchase` 28、`priceExcel` 9、`plans` 24，`furniture` 32 含 2D 9 项）。
- **没验证的**：只在这台 M1 的 Chrome 上；开账号时员工看到的采购一节、供应商工作台列表只有接口层面的检查；"WhatsApp 发给供应商"没点过；采购单归档文件没有大小上限；
  真实开发商的 PDF（扫描件、特殊编码、内嵌字体）没试过，场景里的 PDF 是代码画的；Excel 是脚本改的，没用真 Excel/WPS 打开改过；2D 分屏拖动没试；
  B 线见过两次偶发"生成墙后没有房间"（一次 WEBP、一次 PNG），根因没查到，整套验证里没出现；俄、哈文案没请本地人看。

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
  第十三轮（2026-11-26，照一位做装修的朋友试用后的意见改）：他说"只能实现基本功能"、要"墙面、吊顶、电路，能调出 CAD 给施工"、
  "变现必须能上传素材"、"720 渲染越高清越好"、在 i5-10400F + GTX 1050 Ti 上"好卡"。对应做了五件事：
  1. 卡顿：`packages/viewer/src/lib/device-tier.ts` 按显卡型号分档（1050 Ti 这类归 low，不再因为是独显就开全特效），
     `adaptive-resolution.tsx` 帧率不够时先降特效档再降分辨率。**没有在真的 1050 Ti / Windows 上测过。**
  2. 施工图：`packages/quote/src/site.ts` 的 `sitePlan()` 算房间净尺寸、吊顶完成面、筒灯网格、开关插座点位；
     `export.ts` 的 `siteDxf()` 导 CAD；图纸页多三张图（`components/kitchen/site-drawings.tsx`），设置存在 `ProjectOptions.site`。
     图纸页的 CSS 有 `vector-effect: non-scaling-stroke`，线宽是屏幕像素，`rect/polygon` 的填充要用 `style` 才盖得住。
  3. 内置墙地面：`supplier-surfaces.tsx` 的 `SurfacePicker` 分"地面 / 墙面 / 供应商 / 我的"，内置材质只用本机带的 CC0 那 36 种和纯色。
     地面材质存在房间（zone）的 `floor.finish` 上，不在楼板的 `slots` 里。
  4. 门店上传素材：`lib/shop-assets.ts`（门店数据目录 `kitchen/assets.json` + `kitchen/assets/`），接口 `/api/kitchen/assets`、
     `/file`、`/files/[name]`；前端 `components/market/own-assets.tsx`。形状和供应商产品一样（`CatalogProduct` 加 `own: true`），
     所以铺贴、摆放走的是同一套代码。`useSupplierCatalog` 现在把自家素材和供应商货架合在一起，`reloadCatalog()` 让各面板重新取。
  5. 720° 全景：`path-trace.ts` 的 `panorama()` 朝六个方向各渲一张 100° 的方图（每张走 OIDN 降噪），`joinViews()` 在 CPU 上拼成 2:1 全景，
     重叠处按离边缘的距离加权混合（直接用 `EquirectCamera` 渲一整张没法降噪，很花）。`pano-viewer.tsx` 是拖动查看器
     （球面贴图，球转 −90° 让图片正中在正前方）。宽高比 2:1 的图一律当全景，客户方案页自动换成查看器。
  第十四轮（2026-11-26，用户给了一个竞品全景链接当底线，并说"功能上碾压 Coohom，再结合 Snaptrude"）：
  1. 整套漫游：`render-dialog.tsx` 的 `traceTour()` 逐个房间 `studio.enter()` → `centre()` → `panorama()`，每张带 `?scene=`（房间名、位置、朝向）
     存到 `renders/<id>/<文件>.json`；冻结时写进方案的 `scenes`，房间和门的位置由 `packages/quote/src/tour.ts` 的 `tourPlan()` 放进 `proposal.plan`。
     `tour-viewer.tsx` 是查看器（门口标签由 `tourLinks()` 算，小地图、缩略图、全屏、陀螺仪），`pano-viewer.tsx` 只是它的单图包装。
     `tour.ts` 和 `work-keys.ts` 不能引 `drawings.ts`（会把 nodes/viewer 带进服务端路由，构建失败）。
     渲染器现在每个房间都有一盏顶灯（以前只有当前房间有，隔壁是黑的）。项目图片上限 8 → 16，方案图片序号放开到两位。
  2. 装修工程量：`packages/quote/src/works.ts` 的 `renovation(site, rates)`，`buildQuote` 在 `options.works.enabled` 时加一组 `works`
     （行的 key 是 `w_<工种>`，按填的单价卖、不加毛利）。单价在 `PriceBook.works`。房间地面取 `zone.floor.finish`，没有就取压着它的楼板的 `slots.surface`。
  3. BIM：报价栏的"导出 BIM（IFC）"直接调 `useEditor.getState().modelExport('ifc')`。
  第十五轮（2026-11-26，画质）：`path-trace.ts` 的灯光重做。白天：每扇窗内侧一块朝室内的面光源当天光（`LIGHTS.day.window`），
  一束平行光当太阳（方向由 `sunward()` 按当前房间最宽的窗定，穿过玻璃在地上落光斑）；晚上：当前房间按 1.5 m 间距一排排筒灯
  （`PhysicalSpotLight` + 看得见的发光小圆片），每个房间另有一块弱的顶面光补漫反射。没窗的房间白天也开灯（`INNER_ROOM`）。
  为此改了三处模型材质：不透明材质一律双面（导出的天花板是单面的，天光会从背面直接穿进屋）；`transmission` 的玻璃改成 8% 不透明的薄玻璃
  （原来整块玻璃挡住太阳的阴影光线）；跟踪器只在换了贴图对象时才重读天空，所以每次换光都新建一张天空贴图。
  方向光的方向是从 `matrixWorld` 读的，`run()` 里要先 `scene.updateMatrixWorld(true)`。
  材质（同一轮）：`path-trace.ts` 的 `finishOf(路径, 材质)` 只在渲染时给部件换质感，不改编辑器里的显示——地板和台面带一点反光、
  柜门抽面是缎面、亮色金属全金属、深色不锈钢保留一点本色（室内没什么亮东西可映，全金属会发黑）、镜子真能照、灯罩自发光。
  导出模型里不同部件常共用一个材质，所以按"原材质 + 类别"克隆。部件靠名字认：`slab/`、`cabinet-door-*`、`cabinet-drawer-front-*`、
  `cabinet-run-countertop`、家具材质名 `mirror`/`lamp`/`wood`。户型模板里沙发和床头的挂画不再挂到窗户上（`home.ts`）。
  软装（第十六轮）：`packages/quote/src/dress.ts` 的 `dress()` 在户型和向导厨房建好后自动摆小件——台面上水壶、砧板、果盆、水罐和小盆栽
  （整个厨房一套，沿台面散开），餐桌上花瓶和果盆、上方一盏吊灯，茶几、书桌、玄关凳、斗柜上各有摆件。用的全是已有的 77 个 CC0 模型
  （`cc0-items.json`），不占地面、不进报价；`buildKitchen(brief, assets?)` 多了可选的模型表，向导传的是 CC0 那份。
  第十七轮又补了：地上的绿植换成真实盆栽（`Furnisher.plant()`，没有模型时退回自己画的）、厨房门上方的挂钟（`clock()`）、
  床上方的吊灯、电视柜两端和浴室柜一端的摆件。CC0 库里的大件家具（沙发、桌椅）几乎全是复古款，和现代户型不搭，所以大件没有换。
  这些模型是量化压缩过的（坐标是整数加缩放），光线追踪器按原样读会把它们放错地方：`path-trace.ts` 加载后先把所有顶点属性写成浮点。
  门店自己上传的压缩 GLB 也靠这一步才能渲对。
  调画质用开发服务器最快：把仓库 `cp -Rc` 到临时目录，在那里 `bash start.sh dev`，改完 rsync 过去，一次出图约 75 秒，不用每次打包。
  第十九轮（2026-11-26，索引建好后的第一个功能，全程靠 `aoci.code.txt` 定位文件）：**铺的材料进报价，墙面逐面算。**
  `site.ts` 的 `SiteRoom.walls` 记下房间四面墙朝房间那一面的饰面（墙节点的 `slots.a` 在画线方向的左侧，`slots.b` 在右侧）；
  `works.ts` 的 `renovation()` 逐面墙判断贴砖还是刷漆（没选过的墙仍跟地面走，老项目数字不变），新增 `surfaceLines()`
  算带价格的铺贴材料；`buildQuote` 和 `tierQuotes` 多了最后一个参数 `surfaces`（`SurfacePrice[]`，类型在轻量的 `work-keys.ts`）。
  报价行多了 `name`（供应商产品没有价格表里的名字），行的 key 是 `surfaceFloor` / `surfaceWall`，放在"装修施工"组，按原价卖。
  应用侧：`lib/surface-prices.ts` 把目录变成价格表（编辑器里来自 `useSupplierCatalog`，打印页来自 `loadKitchenProject().surfaces`）；
  门店自己上传的铺贴素材以前价格恒为 0，现在表单有"每平米价格"。浏览器场景 `finishes` 加了"自己的砖铺上去 → 报价里多一行"。
  第二十轮（2026-11-26）：**预算模式。** `ProjectOptions.budget`（0 = 没说）；报价栏总价下面的 `budget-box.tsx` 实时显示超出或剩余，
  "按预算配材料"调 `packages/quote/src/budget.ts` 的 `fitBudget()`：报价对门板单价、台面单价是直线，三次试算求斜率，
  所有组合用斜率估，选中的再完整报一次价（显示的总价是真的）。测试里和"所有组合逐个全算"对过。台面太浅的不选。
  第二十一轮（2026-11-26，Coohom 缺口第一项）：**排砖图和算砖数。** `packages/quote/src/tiling.ts`：`layTiles()` 是纯几何
  （四种铺法、从墙角或中间起、矩形裁剪、同向边条两两合用一块砖），`floorTilings()` 找出要逐块排的房间（供应商或自有的砖按自己的尺寸，
  自带的砖按 `ProjectOptions.site.tile` 的尺寸）。图纸页多一张排砖图（`site-drawings.tsx` 的 `TilePlan` / `TileLegend`），
  `siteDxf(site, tilings)` 多 `TILE` 图层，`surfaceLines()` 对按块卖的地砖用排出来的块数 × 1.03。
  `isTileFinish` 搬到了轻量的 `work-keys.ts`（`price-book.ts` 现在引 `tiling.ts`，它只能引轻量文件和类型）。房间都按矩形处理。
  第二十二轮（2026-11-26，用户："你好像还没有实现全自动化设计"）：**任意户型一键自动设计。** `packages/quote/src/auto-design.ts`：
  `drawnRooms()` 从场景读房间（区域的外接矩形、墙厚算净空、门窗落在哪条边）并猜用途，`autoDesign()` 在场景副本上对空房间跑
  内置户型用的同一个 `Furnisher`（`home.ts` 新导出 `furnishRooms`，`Room` 可直接给净空矩形），结果是新图，原图不改。
  界面是"户型"页的 `auto-design.tsx`：读服务器上保存的场景 → 列房间可改用途 → POST 成新项目并打开。
  10 个内置户型去掉名字和家具后，7 个猜得和原设计一样，3 个把厨房放在另一间（也能住）。只认轴对齐的矩形房间。
  第二十三轮（2026-11-26）：**3D 里显示铺法。** `lib/tile-pattern.ts` 把一块砖的照片逐行错位画成一张可重复的图（工字铺 2 行、1/3 错缝 3 行，
  blob 地址，每张照片每种铺法只做一次），斜铺用材质的 `rotation = π/4`；`supplier-surfaces.tsx` 的 `SupplierSurfaces` 站在
  `LiveQuoteProvider` 里按 `options.site.tile.pattern` 注册材质，只给场景里铺着的和正要铺的砖做图。"户型"页有铺法下拉。
  **改了上游一处**：`packages/viewer/src/systems/geometry/geometry-system.tsx` 以前在材质库变化时不重建已画好的几何（只有墙和吊顶的渲染器订阅了），
  地面板读的是房间的饰面所以不会变；现在材质库版本一变就把所有几何节点重建。这个问题是看截图发现的，自动检查当时全过。
  第二十四轮（2026-11-26）：**导入 CAD 户型（DXF）。** `packages/quote/src/dxf-plan.ts` 的 `cadPlan(text)`：读 LINE / LWPOLYLINE / POLYLINE，
  按 `$INSUNITS` 或图的大小定单位；同方向、间距 5–60 cm 的两条线配成墙（近的先配，一段线只当一堵墙的面），同一条线上的墙段合并，
  之间的空当是门或窗（空当里或墙里有平行线的是窗）；墙端延伸到相交墙的中线，并在丁字相交处断开——否则编辑器找不出房间。
  输出和图片描墙同一种 `TracedWall`，`lib/plan-image.ts` 的 `planNodes()` 两边共用，`house-panel.tsx` 的 `raise()` 建墙。
  测试里把软件自己导出的施工 DXF 读回来，逐堵墙和原图对上。不读图块（INSERT）、斜墙、弧墙、DWG。
  第二十五轮（2026-11-26）：**漫游视频。** `lib/tour-video.ts`：`frameAt()` / `shotView()` 是可测的镜头脚本（每间 7 秒、交叠 0.9 秒、
  偏航从 −63° 扫到 +63°），`recordTour()` 用 three 把全景贴在球内渲到一张画布，再画到 2D 画布上加字幕，`captureStream` + `MediaRecorder`
  实时录成 MP4（不支持时 WebM）。入口在 `proposals.tsx`（存下的全景下面），只用带房间备注的图。没加依赖。
  浏览器场景 `film` 用画出来的假全景录一段并回放检查时长、分辨率和首尾画面；慢场景 `tour` 末尾用真实全景再录一次。
  第二十六轮（2026-11-26）：**导入其他软件的模型。** `lib/model-convert.ts`：`readModel(files, turns)` 用 three 自带的加载器
  （OBJ+MTL、FBX、Collada、3DS、STL、glTF，都是动态引入）读文件，贴图按文件名在一起选中的文件里找（`LoadingManager.setURLModifier`），
  去掉相机和灯，按 `unitScale()` 猜单位换算成米，中心落到原点、底面落到 0；`modelGlb(read, wanted)` 用 `GLTFExporter` 写成 GLB，
  可按填的三个尺寸各自拉伸。`own-assets.tsx` 的文件框改成多选，非 GLB 的模型走 `convert()`，表单里有预览图和"转 90°"。
  服务器没改，存的仍然只有 GLB。没加依赖。
  第二十七轮（2026-11-26，用户问"电路功能加了吗"——之前只有点位）：**电路回路和走线。** `packages/quote/src/wiring.ts` 的
  `wiringPlan(site)`：配电箱放在外墙上那扇门旁边；点位按用途分到八种回路（照明、插座、厨房、卫生间、电灶、烤箱、洗碗机、洗衣机），
  每种有断路器、线径、是否漏保和一路最多几个点；线长 = 从配电箱依次连到各点的横竖距离 + 从吊顶落到点位的高度，再乘 1.1。
  `WORK_KEYS` 多了 `cable15/25/6`、`breaker`、`rcd`、`panel`（价格表靠默认值兼容老数据），`renovation()` 把量填进去。
  图纸页多一张回路图（`site-drawings.tsx` 的 `WiringPlan` / `WiringLegend`），`siteDxf(site, tilings, wiring)` 多 `PANEL`、`WIRING` 图层。
  同名房间（两个"过道"）按名字查会取到第一个，只影响吊顶高度和是否湿区的判断。
  第二十八轮（2026-11-26）：**演示和整屋风格。** `e2e/demo.mjs` + `scripts/demo.sh`：浏览器把整条流程走一遍（导入 CAD → 自动设计 →
  报价、预算 → 图纸 → 效果图、漫游、视频 → 客户手机），前半段录屏，产出 `demo/out/index.html`（不进 Git）；脚本自己检查
  "每个房间都布置了"，不合格就停。**第一次跑 demo 就暴露了问题**：有丁字墙的户型，房间轮廓上有中间点，`auto-design.ts` 的矩形判断
  只认 4 个点，结果只布置了卫生间——现在按"所有点在外接矩形边上且面积相等"判断；编号式的房间名（"房间 3"）自动设计后改成用途名。
  `packages/quote/src/styles.ts`：四种整屋风格，`styleUpdates()` 给出对每个柜子和房间的修改（一个节点一条，合并 slots），
  `applyStyle()` 用在自动设计的结果上；界面是 `style-picker.tsx`。
  第二十九轮（2026-11-26，用户要"Snaptrude 那种自动化"，并说户型图开发商公开的很多、自己找）：**路线图和基线。**
  `ROADMAP.md` 是今后的顺序依据（六个阶段，每个有验收数字，唯一指标是"自动化率"）。基准集 48 套真实户型图来自 krisha.kz 的楼盘目录
  （页面里 `window.data.complex.layouts` 有居室数、面积、图片地址），`scripts/benchmark-fetch.py` 取图，`scripts/benchmark.sh` 跑分。
  **基线：端到端自动化率 2%**（读出墙 96%、房间数相符 13%、面积相符 2%、布置并报价 6%）。图片有版权，只在本机当测试输入，不进 Git、不对外。
  `room-finder.ts`：`findRooms()` 把墙栅格化后从外面灌水，灌不到的连通块就是房间；`planScene()` 从墙建出带房间的场景，
  所以"CAD → 房间 → 用途 → 自动设计 → 报价"现在不需要编辑器，也有了单元测试。
  第三十轮（2026-11-26）：**L 形房间、逐房间检验、新读法进应用。**
  `packages/quote/src/rectilinear.ts`：`unionOutline()`（几个矩形合起来的轮廓）、`largestInside()`（轮廓里最大的内接矩形）、
  `openStretches()`（矩形的哪段边不是墙而是通向房间其余部分）。`room-finder.ts` 的 `FoundRoom.parts` 是房间拆成的矩形，
  `planScene()` 给不规则房间描真实轮廓；`auto-design.ts` 在最大内接矩形里布置（不到房间四成就不布置），敞开的一侧当成宽门洞留通道，
  房间面积按整间算。松口径的自动化率 44% → 54%。
  **但叠图发现松口径虚高**（并成一间的几个房间也算通过），于是加了逐房间检验：`scripts/benchmark-text.swift` 用 macOS 自带的文字识别
  读图上的字，`scripts/benchmark-labels.py` 把"面积 + 旁边的房间名"整理成 `benchmark/labels.json`（进 Git，是事实数据；图片和原始识别结果不进）。
  结果：112 个房间里单独找到且尺寸对的 46%，用途也对的 29%，21 套里没有一套全对。**今后以这个口径为准**，下一步见 `ROADMAP.md`。
  `readPlan`（加了 `shade` 参数）和 `bridgeGaps` 接进了"照户型图画"：`lib/plan-image.ts` 的 `pictureWalls()`，对话框预览和生成用同一个函数；
  报价包多了 `./plan-read`、`./room-finder` 两个子路径；浏览器场景多一个 `picture`。
  第三十一轮（2026-11-26）：**用图上的字读图；修全景拖不动。**
  用户在线上（已是 `049602b`）发现"720° 全景"渲完拖不动：`TourViewer` 的内联样式写死了 `position: relative`，把渲染对话框传的
  `absolute inset-0` 类名盖掉，查看器高度成了 0，看到的是底下画布上最后一个方向的方图。`PanoViewer` 现在收 `style`，对话框用样式定位；
  慢场景 `tour` 开头加了单张全景的检查（铺满画面、拖动后画面变）。**教训：给 `TourViewer` / `PanoViewer` 定位只能用 `style`，类名不管用。**
  `packages/quote/src/plan-labels.ts`：`labelSeal()`（封缝加宽到名字都落进房间）、`labelScale()`（按印的面积校比例）、
  `labelPartitions()`（两个名字在一间就按面积补隔墙）、`labelUse()`（名字 → 用途）。只收标签，不管谁读的；基准里用 macOS 的文字识别。
  逐房间检验：只看线条 46% 找对 / 29% 布置对，带字 63% / 60%，整套全对 3 / 21。应用里还没接（要服务器上的视觉模型，等用户同意）。
  `readPlan` 里单根细线的两头截到所撞粗墙的中线。
  第三十二轮（2026-11-26）：**把读字接进应用**（用户选了"接，先估费用"）。
  服务端 `apps/editor/lib/plan-print-server.ts` + `/api/kitchen/plan-print`：用 Anthropic 的视觉模型（官方 SDK `@anthropic-ai/sdk`，结构化输出）
  读出每个房间的名字、种类、面积和标签位置。**没配 `ANTHROPIC_API_KEY` 就整个关闭**，应用照旧只按线条读。
  环境变量（写在服务器的 `/etc/kitchen.env`）：`ANTHROPIC_API_KEY`、`PLAN_READER_MODEL`（默认 `claude-opus-5-5`）、
  `PLAN_READER_EFFORT`（low / medium / high，默认 medium）、`PLAN_READER_DAILY`（每天最多读几张，默认 200，防止费用失控）。
  每次读完在服务日志里记一行 `[plan-print] 模型 in N out N`，真实费用按这个算。
  共用逻辑搬进 `plan-labels.ts`：`areaScale()`（没人量过的图按面积定比例）、`printedPlan()`（封缝、校比例、补墙一趟做完），基准和应用跑同一段。
  应用里：对话框一打开就送图去读；读到 ≥2 个室内房间就**不用再点两下标长度**，比例按印的面积算，补的墙画成虚线，房间名标在图上；
  自己标了长度就以自己标的为准。生成后房间直接叫"厨房""卧室"…，自动设计会按这个名字布置。
  **没验证的重点：这台机器上没有密钥，真实模型一次都没调过。** 提示词、返回的标签位置准不准、每张图实际多少钱，都还只是估算。
  测试里模型的回答是假的（单元测试起一个假的 API，浏览器场景 `print` 截住请求），验证的是"拿到标签之后"的整条链。
  免费方案实测过：Tesseract（rus+eng）在同样放大的图上只读回 126 条标注里的 63 条，可用户型 11 套（macOS 识别是 21 套），所以没用它。
  教训：被单元测试直接调用的服务端模块里不要写 `console.info`——和 `proxy.test.ts` 同一进程时 Next 的测试模块会让它抛错，日志放在路由里。
  第三十三轮（2026-11-27，第一次按 Ultracode 的"并行调查、串行动手"跑）：**拐角和 T 字口的门窗缺口补上。**
  三个子代理只读开发半 9 套没全对的户型的叠图，22 个没找对的印刷房间分成：外墙/门洞缺口围不拢 12、过道围不成 5、家具线和字被读成墙 3、其他 2、标注读错 0。
  `room-finder.ts` 的 `closeCorners(walls, most)`（`bridgeGaps` 末尾调用，所以应用的"照户型图画"、基准、`areaScale`、`printedPlan` 全都用上）：
  长 ≥ 1 m、厚 ≥ 0.1 m 的墙，自由端（0.1 m 内不碰别的墙）沿自己的线延长到 2.6 m 内第一面横着的墙（那面墙也要 ≥ 1 m 长）；
  没有就和旁边同方向、停在同一处（差 < 0.15 m）的平行墙自由端直接连上。补的一段整段是开口：≤ 1.05 m 是门，更宽是窗。
  **长度和厚度的门槛不能去掉**：第一版不设门槛时，"15,98"这类面积数字的笔画、家具线也被延长，1008497891 从 7 个房间掉到 3 个。
  带字读图逐房间"单独找到且尺寸对"：开发半 60% → 76%，验收半 65% → 74%，合计 63% → 75%；整套全对 3 → 4 / 21。
  代价（如实记在 `ROADMAP.md`）：松口径的"整套全自动"54% → 50%；只看线条的"已布置"验收半 35% → 32%；验收半有两套各少对一个房间，其中 761794813 原来整套全对。
  第二类（过道）试过 `labelSeal` 按"补完隔墙后独占一间且面积对"选封缝宽度、最宽 0.75 m：开发半没变，按规矩撤回。剩下的过道失败其实是尺寸线和床框被读成墙。
  `AGENTS.md` 加了"Kitchen Studio 的规矩"一节（在 AOCI 区块之前），子代理会自动读到。
  叠图脚本和逐房间诊断脚本（`rooms.py`）只放在会话临时目录，没进仓库（叠图是带版权图片的派生物）。
  第三十四轮（2026-11-27，交互走查，不加新功能）：五个子代理各扮第一次用的人走一条流程（共用一个包和服务），汇总排序后修了前 8 个，再分三组重走。
  步数（最短路径，改前 → 改后）：a 内置户型改柜子看报价 5 → 5；b 户型图到自动设计 13 → 12（开发商图 15 → 14）；c 放家具移动旋转撤销 13 → 13；
  d 换地面墙面和整屋风格 12 → 11；e 效果图、全景、发给客户 17 → 15。第一轮"摸索多走"的步数是 3 / 8 / 12 / 10 / 6，第二轮按已知的路走，没法直接比。
  1. **顶栏撤销、重做**（`editor-navbar.tsx` 的 `History`）：调上游导出的 `runUndo`/`runRedo`/`getHistoryCommandState`，没得撤时变灰并在悬停里说为什么
     （用 `aria-disabled` 不用 `disabled`，禁用的按钮不出提示）。刷子开着时按钮一下就撤（键盘第一下仍只收刷子，上游行为没改）。
     整屋风格撤销后不再亮着（`style-picker.tsx` 记下套用时的历史深度，退回到它之下就清掉）。报价里的选项（三档、折扣、施工开关）**不在撤销历史里**，提示里写明了。
  2. **窄窗口菜单**：上游 `packages/editor/src/components/ui/sidebar/tab-bar.tsx` 收起时仍竖排各入口图标（悬停出名字）。**改了上游**，原因：收起时只画一个展开按钮，宿主没有办法换掉这一栏。
  3. **显卡掉线要说**：`lib/gpu-watch.ts` 在 `client-bootstrap` 里包住 `GPUAdapter.prototype.requestDevice`，设备丢了（不是主动销毁的）就发 `ks-gpu-lost`；
     编辑器下方出提示和"重新加载"（`scene-loader.tsx` 的 `GpuLostNotice`）；渲染对话框听这个事件和自己画布的 `webglcontextlost`，标失败、不让存。没渲完的全景不能"保存全景图"。
  4. **价格不变时说为什么**：铺地面墙面面板在没开"含装修施工"时有一行黄字和"算进报价"；门板样式、拉手下面一行灰字（它们不计价）；物品库顶上一行灰字（家具摆件不计价，柜子计价）。
  5. **顶栏"效果图""发给客户"**：前者直接开渲染对话框；后者 `quote-panel.tsx` 的 `openQuoteAt('customer', ...)` 打开报价面板、展开"客户和订单"、滚到并聚焦发链接的按钮。
     那个按钮从"冻结报价并生成链接"改名"生成客户链接（价格会冻结）"，`e2e/scenarios.mjs` 和 `e2e/demo.mjs` 的选择器跟着改了。顶栏按钮窄屏只留图标，"发给客户"的字最后才藏。
  6. **户型面板按状态排**（`house-panel.tsx`）：空项目先显示"照着户型图画"；有墙没柜子没家具时"自动设计"排最前、标"下一步"、按钮叫"认出房间，开始自动设计"，面板滚回顶部。
     空项目不再显示自动设计（没东西可设计）。自动设计读过的房间列表在墙变了以后清掉（以前重新找墙后仍按旧墙生成，复走时发现的）。
  7. **重新找墙替换旧墙**：已有底图时重新生成，先删掉这一层的墙（房间由上游的结构内核跟着墙重算），和新墙同一步撤销；按钮写明"会替换现有的墙"。
  8. **截断和文案**：风格名两行、自动设计里的风格选择改三列；柜子浮窗的计数标签不截断；"复制"后显示"已复制"并在 2.5 秒后复原。
  浏览器场景多了四项检查：`style` 顶栏有撤销、用它退回上一个风格、退回后按钮不再亮，`kitchen` 点顶栏"发给客户"能看到发链接的按钮。
  走查截图、脚本和每条流程的问题清单只在会话临时目录（`walk/`、`rewalk/`），没进仓库；汇总表在会话笔记里。
  走查发现但没修的（按严重程度）：~~撤回到空户型时没存盘~~（第三十五轮已修）；家具没有"替换"入口、拖已选中的家具不能移动、放置判定绿色也能穿墙（都在上游）；
  三档、"用这个组合"、"算进报价"不进撤销历史；渲染没有剩余时间、渲完不提示"存到项目"、全景默认 4K；客户方案"撤回"和删图没有确认；房间名按建项目时的语言存；
  刷子开着时键盘 ⌘Z 第一下只收刷子；俄哈下"Show/Hide menu"、刷子提示卡、属性面板标题、墙体检查提示仍是英文（上游写死或上游文案表）；柜子浮窗隐藏滚动条；Esc 取消放置会关掉物品库；效果图对话框里按 Esc 连报价面板一起关；客户方案一排按钮窄时最后一个折行。
  没验证的：只在这台 M1 Mac 的 Chrome（Playwright）上看过；Safari、手机、真人试用都没做；编辑器 WebGPU 真掉线时的提示只读过代码，测试里只模拟了渲染对话框画布的 WebGL 掉线。
  第三十五轮（2026-11-27）：**撤回到空户型能存盘；户型图上的字改在浏览器里免费读。**
  1. 撤回到空户型（`16b6f65`）：拦住它的是上游 `packages/editor/src/hooks/use-auto-save.ts` 的防误删（节点从 4 个以上掉到 4 个以内就不存），用户自己撤销也被拦，
     画面空了、服务器上墙还在，刷新后墙回来。现在由撤销或重做得到的画面放行（变化发生在历史跳转里，或者还有可重做的步骤），没有历史的空图照样拦，页面关闭时那次保存同理。
     宿主只能整个关掉这个保护，所以改在上游；`check.sh` 多跑上游的这个测试文件，`picture` 场景多一项"撤回到空 → 刷新 → 仍然是空"。
  2. 读字：三个候选并行测（统一口径：参考 126 条里读回几条、48 套里几套读全、用它读的标注跑基准"单独找对"），
     a. PaddleOCR PP-OCRv5 移动版（检测 + 西里尔文识别，官方 ONNX）118 / 126、24 套、79%，过关；
     b. Tesseract.js 调优：子代理因用量上限中途停掉，没有结果（上个会话的底数 63 / 126、11 套）；
     c. 只读面积不读名字（拿答案去掉用途来量）：单独找对 78%，但已布置 46%（用途要靠名字）。
     接入：`apps/editor/lib/plan-ocr.ts`（检测 + 识别 + 补小数点 + 把长得像的拉丁字母改成西里尔字母，不碰页面，基准脚本跑的是同一份代码），
     模型和 onnxruntime-web 1.31.1 的 WASM 放在 `apps/editor/public/ocr/`（27 MB，来源、许可、SHA256 在那里的 README.md），对话框第一次读时才加载，单线程（页面没有跨源隔离）。
     名字和面积的配对从 Python 搬成 `packages/quote/src/print-words.ts` 的 `printWords()`，`scripts/benchmark-labels.ts` 用它生成 `labels.json`（逐字节和原来相同：
     JS 的对象会把像数字的键按数字排序、`4.0` 会写成 `4`、`Math.round(x*1e4)` 有误差、恰好一半时 Python 取偶数，这几处都照 Python 处理了）。
     `plan-image.ts` 的 `planPrint()` 先在浏览器里读，读到的室内房间不足两个、并且服务器配了密钥才用付费模型。读不出字时对话框说明（`h_printNone`）。
     `scripts/benchmark.ts` 加了 `BENCH_LABELS_IN`（指定输入标注，答案仍是 `labels.json`；读到不足两间的户型按只看线条算），`benchmark.sh` 加了 `BENCH_OCR=1`（用应用的读字代码先读一遍）。
     接入后（`BENCH_OCR=1`）：参考读回 119 / 126，25 套读全，单独找对 79%（开发半 78%，验收半 79%），已布置 74%，整套全对 4 / 21；这台 M1 上脚本里单线程每张约 2.7 s。
     浏览器场景新增 `ocr`：画布画两间房并写上"Кухня 11,9""Спальня 11,8"，不截请求，不标长度就生成带名字的房间，并且图没有发到服务器。
     **坑**：onnxruntime 把转换模型里没用的权重以警告打到控制台（`console.error`），浏览器场景会当成页面报错，所以 `ort.env.logLevel = 'error'`、`logSeverityLevel: 3`；
     `proxy.ts` 的排除列表要和 `public/` 的目录一致（单元测试会查），新加的 `ocr` 已加进去。部署包 66.9 MB → 85.1 MB（压缩前 55.4 MB 的静态文件压到 16.6 MB）。
  没验证的：只在这台 M1 的 Chrome 上跑过；慢电脑、Safari、手机上的耗时和内存没测；第一次打开要下 28 MB，慢网速下要等多久没测；参考标注是 macOS 读的，没人逐条核过；不认中文印的户型图。
  第三十六轮（2026-11-27，"学 Coohom 的简单化操作逻辑，2020 Design 的业务模式"第一批）：**家具的放置、选中、替换做顺手；第一次用的人一次点击看到带价方案。**
  1. **拖已选中的家具**：原因是上游 `packages/editor/src/lib/direct-manipulation.ts` 的 `shouldStartDirectMoveDrag` 只让声明了 `directDrag` 的种类（柜子）不按修饰键直接拖，
     家具按下去被框选接管。加了 `dragWhenSelected`（3D 的 `selection-manager.tsx`、2D 的 `floorplan-registry-layer.tsx` 对 `item` 传 true）：唯一选中的那件按住就拖。
     简洁模式下家具也进了 `STAYS_PUT`（第二次单击不再"拿起"跟着鼠标走）。
  2. **贴墙、距离、穿墙、原因**：上游放置判定的障碍里根本没有墙（`spatial-grid-manager.ts` 只看声明了"落地碰撞"的节点）。没改 core，
     而是给上游放置协调器（`use-placement-coordinator.tsx`）开了一个"放置顾问"口子（`lib/floor-placement-advisor.ts`）：每次移动问宿主要不要平移（贴墙）、
     有没有额外的不能放的理由（压墙）、并把判定结果报给宿主。规则在我们这边：`packages/quote/src/wall-gaps.ts`（四面到墙的距离、150 mm 内吸附、
     矩形对墙体四边形的分离轴判定，贴面内缩 3 mm 不算压墙），`apps/editor/components/kitchen/placement-guide.tsx` 画距离线和数字、红色一句话原因。
     只管落地家具在三维里的放置和移动；挂墙、吊顶、放在台面上的不管；2D 平面图里拖动没有这些；弧墙不参与。
  3. **选中工具栏**：上游浮动菜单开了 `lib/selection-toolbar.ts` 口子，宿主对 `item` 换成自己的一条（`item-toolbar.tsx`）：替换（Q）、复制一件、转 90°、删除，悬停出名字和按键。
  4. **替换**（`item-replace.tsx`）：左边"物品"页换成同类候选（同类规则 `packages/quote/src/item-kinds.ts`：按 id 和四语名字的关键词定细类，挂法也要相同），原件第一并标"原来的"；
     换资产时中心和朝向不变，背面贴墙的那件按新旧深度差平移保持贴墙；清掉旧模型的 `slots`。几次替换合成一个撤销步（第二次起把新加的历史条目去掉，
     栈顶留着会话开始前的快照）；"换回原来的"在栈顶是我们那步时直接撤销，否则作为新的一步换回。
  5. **首次使用**：首页一个主按钮"一键出一套带报价的方案"（`start-gallery.tsx` 直接 `quickHome()` 建欧式两居并打开，不弹表单）+ 三张按要做的事命名的卡
     （设计一套厨房 / 照着户型图画：建空项目带 `?panel=house` 打开 / 选一套现成户型：展开收起的全部起点）。空白项目改成一间 4 × 5 m 的房间（`blankRoom()`，去掉了客厅自带的柜子）。
     顶栏总价旁"样例价格"（`book.isSample`；店主点开 `/prices` 新标签页，员工只有说明）。加载画面 `editor-loading.tsx` 讲三步，加载完之前柜子页不再闪"还没有柜子"。
  量的数（浏览器脚本实走，开发服务、全新数据目录）：从打开首页到看见带价方案，改前最短 2 次点击（点户型卡、创建）、弹窗里 9 个问题（都有默认值）、约 2 秒；
  改后 1 次点击、0 个问题、约 2 秒。改前加载时只有一个三竖条小动画，总价旁没有任何"示例价格"字样。
  测试：单元 `wall-gaps.test.ts`（13 项）、`item-kinds.test.ts`（6 项，读两份真实目录）、上游 `direct-manipulation.test.ts` 加一项；
  浏览器场景新增 `furniture`（21 项：首屏一个主动作和不超过三张卡、点击次数和提问数、加载三步、样例价格、工具栏、拖得动、拖动出距离、贴墙、压墙说原因、
  Esc 复原、只列同类、替换位置朝向不变、换家具总价不变、一次撤销回原件、换回原来的、转 90°、空白项目是一间房），`kitchen` 场景的"改柜子总价跟着变"改成比较前后数字。
  首页结构变了：`e2e/lib.mjs` 加 `allStarts`（展开收起的起点）、`newDrawing`（照着户型图画的空项目）、`housePanel`（户型页没开才点，新版侧栏再点当前页签会收起）；
  `cad`、`picture`、`print`、`ocr` 和 `demo.mjs` 改用"照着户型图画"建空项目（空白项目现在有墙，导入 CAD、描墙会叠在上面）。
  走查时看到但没改的：自动布置把沙发摆在窗下暖气片和窗帘前、平面上压着它们，所以把沙发拖回原处会判"重叠"（`home.ts` 的问题）；向上拖时光标越过墙体，
  家具会一步跳到楼外的地面上并判为可放（上游把楼外地面也当可放位置）；开发模式下 `cad` 场景报一条 React 开发版才有的警告
  "Attempted to synchronously unmount a root while React was already rendering"（在自动设计跳到新项目时；去掉这轮在编辑器页加的四样都还在，没在改动前的代码上复现确认；生产包不打这条）。
  没验证的：只在这台 M1 Mac 的 Chrome（Playwright）上跑过；真人没试过；俄、哈、英界面只看了文案没截图核对排版；手机和窄屏上工具栏、首页卡片没看。
  第三十七轮（2026-11-27，第二批：看得见的水电、收费前必须有的、第一批留下的两个问题）：三条线，B 线由一个子代理在同一工作区里做，A、C 由本会话做。
  **A 线 水电**（用户原话"为什么我还是没有看见布线功能"）：
  1. 编辑器左边多一个"水电"页签（简洁和专业模式都有）：打开就在三维（`viewerSceneSlot`）和平面图（`floorplanSceneSlot`）里画插座、开关、灯、配电箱、水点、立管、
     按回路上色的电线和冷热排三种管（`components/kitchen/mep-layers.tsx`），页签里是回路表、水路表、水电合计和"走线是示意，实际走线由电工和水工确定"（`mep.tsx`）。
  2. 点位、配电箱、立管在两个视图里都能拖；选种类后点一下平面或地面加点；点选后删；"恢复自动布置"。改动只记差异，放在第一个楼层节点的
     `metadata.ksMep`（`packages/quote/src/site.ts` 的 `MepEdits`/`mepEdits()`，单位米），所以随设计保存、进撤销历史（每次松手一步）、图纸和报价读的是同一份。
     自动点位有稳定编号（`ElectricPoint.key`、`SiteRoom.lightKeys`、`WaterPoint.key`），设计变了没动过的点照样跟着走；`SitePlan.panelAt` 让 `wiringPlan` 用店里放的配电箱位置。
  3. 水路：`sitePlan` 同时产出 `water`（水槽、洗手台、洗碗机按柜子模块认，洗衣机、马桶、浴缸、淋浴按 `itemKind`，供应商产品也认）和默认立管；
     `packages/quote/src/plumbing.ts` 的 `plumbingPlan()` 每种管每个房间一段，从立管出发；`works.ts` 多出冷水管、热水管、排水管、给水点、排水点五个工种（`work-keys.ts`、`price-book.ts` 样例单价，老数据缺字段按默认补）。
     图纸页在电路回路图后面加"水路图"（`site-drawings.tsx` 的 `PlumbingPlan`/`PlumbingLegend`，颜色在新的 `mep-colours.ts`）。水路不进 DXF。
  4. **顺带修了一个已有缺陷**：顶栏实时报价只在柜子、房间变了才重算，开了"含装修施工"后挪墙、挪洗衣机、改点位都不会重算施工价。
     `apps/editor/lib/quote-nodes.ts` 的 `quoteReads(nodes, works)`：楼层节点总是读（手改的水电在它上面），开了施工时墙、门、窗、吊顶、楼板、家具也读；`use-settled-nodes.ts`、`live-quote.tsx` 跟着传。
  **C 线**：
  1. `home.ts` 的 `windows()`：窗前已经站着家具或柜子（`room.free` 判）就不放暖气片；`windows()` 挪到每种房间的家具全部摆完之后（客厅、客餐厨在 `run()` 里调）。
     内置户型里暖气片从 37 个变成 9 个、和别的家具的平面重叠从 57 处变成 0；窗帘照旧 37 条。试过"沙发优先靠没窗的墙"，一个暖气片都没多保住、却改了布局，撤回了。
     窗帘软、贴墙挂：上游放置顾问多一个 `allow`，我们放过和窗帘的冲突（按目录编号认，老项目也适用）。
  2. 拖到楼外：`wall-gaps.ts` 的 `outsideRooms()`（中心和内缩 2 cm 的四角都要在某个房间多边形里、不在洞里；层里没有房间时不判），
     `placement-guide.tsx` 的 `levelRooms()`，原因"放到房间外面了，挪回房间里"（`pg_outside`）。
  **B 线**（详细交接在会话笔记 `lineB-2026-11-27.md`）：出错上报（`/api/diag/error`，`lib/diagnostics.ts` 清洗和存储，`diag-client.ts`、根布局 `error-reports.tsx`）、
  步骤计数（`/api/diag/step` 加三个服务端路由里计数）、客户页手机适配和 `phone` 场景、试用到期只读（`Shop.trialEndsAt`，`proxy.ts` 拦写请求、`trial-notice.tsx`、管理员延期）、
  反馈（`feedback-button.tsx`、`/api/diag/feedback`）、`/terms` 和 `/privacy`（`lib/legal-text.ts`、`legal-page.tsx`）。`scripts/accounts-e2e.ts` 补了出错、计数、反馈、管理员页、试用到期的越权检查。
  我在 B 线不归它的两个文件里各加了一处：`house-panel.tsx` 导入 CAD 后 `reportStep('plan')`；`scene-loader.tsx` 自动保存回 `trial_ended` 时显示 `b_trialSaveBlocked`。
  测试：单元 `plumbing.test.ts`（7 项：水点、立管、三种管从立管出发、只在施工开着时计价、手改的移动删除新增、配电箱立管位置、改了总价变）、
  `wall-gaps.test.ts` 加 `outsideRooms` 3 项、`quote-nodes.test.ts` 加 2 项、`diagnostics.test.ts`、`accounts.test.ts`、`proxy.test.ts`（B 线）。
  浏览器场景：新增 `mep`（12 项）、`phone`（25 项，B 线）；`furniture` 加两项（沙发在布置的原处能放回去、拖出楼外被拒并说原因），并改成每次拖动前按沙发当前位置重新算屏幕坐标；
  `drawings` 页数 10 → 11（水路图）；`works` 多查"冷水管""排水点"。
  没验证的：只在这台 M1 Mac 的 Chrome 上跑；账号模式下的试用提示条和"只读"小标没在浏览器里看过（只有越权测试走了接口）；手机只用 Chrome 的手机模拟，没上真机和 Safari；
  俄、哈两种语言的文案和协议没请本地人和律师看；水电的三维拖动在分屏和楼层很多时没试；开发模式下见过一次"水电"页签的水合不一致（热更新时），整页重载后没再出现。
- **线上**：2026-11-26 用户已自己部署，`/api/health` 报的是 `049602b-202611260751`（用 curl 核对过）。之后的提交还没上线。
  网址 https://kitchen.3-65-33-24.sslip.io ，AWS 法兰克福 t3.micro。更新：用户自己运行 `bash deploy/push.sh`。

## AOCI-CODE（2026-11-26 用户要求必须用）

- 是什么：github.com/aoci-spec/aoci-code，给 AI 编程助手建"每个文件一行"的代码索引的本地工具（Go 写的 CLI + MCP 服务）。
  许可是 FSL-1.1-MIT（源码可见，两年后转 MIT），不是严格意义的开源。装的是预发布版 v0.2.0-rc4，只核对了 SHA256，没验签名。
- 装在哪：`.tools/aoci/aoci`（`.tools/` 已加进 `.gitignore`）。`aoci init --locale zh-CN --agent claude` 写了 `AGENTS.md` 末尾的 aoci 区块
  （`CLAUDE.md` 是它的软链接，所以对每个会话都生效）、`.mcp.json`（本机路径，不进 Git）、`aoci.txt` / `aoci.meta.txt` / `aoci.code.txt`、`.aoci/`。
- **现状：索引已建好并对齐**（2026-11-26）。`aoci status` → 313 条、治理已对齐；`aoci check`、`aoci verify` 都通过。
  `aoci.code.txt` 约 99 KB（三万多 token），根概览（项目是什么 + 全局约束）写在 `aoci.txt` 开头。
- **范围是我们自己的代码，不是整个仓库。** 用户两次选过"整个仓库"（3580 个文件、约 73 轮、读 81 万行、索引 45 万 token），
  条目为 0 时用户说"先把索引建好"，我就先建了自己的部分：`apps/editor`（不含 `public/`）、`packages/quote`、`deploy`、`e2e`、
  `gpu-server`、`scripts`、根目录文件。上游的 `packages/{core,editor,viewer,nodes,mcp,cli,…}`、`wiki`、`skills`、`docs` 等
  用 26 条 `upstream-<目录>` 排除规则挡在外面（`.aoci/config.json`）。要把某个上游包加回来：删掉对应规则，
  `aoci scope activate`，再按下面的流程补条目。预算仍是 46 万 / 50 万 / 56 万。
- **改了代码就要补索引**（`AGENTS.md` 的 aoci 区块对每个会话都有这条要求）。写条目只能走 MCP 工具：
  `aoci_maintain`（给出缺失或过期的文件和 `code_plan.batch_id`）→ 每个文件写一行 → `aoci_update_entry` 整批提交，直到 `remaining` 为 0。
  在本目录新开的会话会从 `.mcp.json` 直接拿到这些工具；没加载到的会话用 `node scripts/aoci-call.mjs <工具> [参数.json] [输出.json]`。
- 测试文件（`*.test.ts`）不写条目，只作"旁证"：改了或新增了测试，`aoci_maintain` 会停在 `review_observed_evidence`，
  读过这些测试后运行 `.tools/aoci/aoci scope acknowledge --reviewed-by <谁> --json` 才算对齐。
  `.aoci/config.json`、`.aoci/baseline.json`、`aoci.txt`、`aoci.code.txt` 要和代码一起提交。
- 条目格式踩过的上限：A 最多 6 项；R 只能是 `code:<路径>`，总长 ≤360 字符，重要度 1–4 的 ≤150 字节；F ≤160 字符；
  S 只写"读代码推不出、写错会出事"的事实，否则 `S:-`；字段里不能有 `|`；E 规模字母必须等于工具给的 `expected_e`。
- 用法：`.tools/aoci/aoci --repo . status`、`check`、`verify`、`doctor`。
- **读整个索引（`aoci_overview`）用不了 `aoci-call.mjs`**（2026-11-27 实测）：它每次新起一个 aoci 进程，而分块读取的游标存在进程内存里，
  第 2 块就报 `overview_session_unavailable_restart_required`。没加载到 MCP 工具的会话要读全量，得让一个 `aoci mcp` 进程常驻、每块一次调用
  （那次是在会话临时目录写了个几十行的本机 HTTP 转发）。写条目（maintain / update_entry）是单次调用，不受影响。
  那次实读：353 条、约 4.5 万 token、4 块，Challenge 10/10；上游包不在索引里，所以对"改上游编辑器"的任务帮不上忙。

## 对标清单（用户 2026-11-26："Coohom 有的功能我必须都有"，并且要在此基础上超过 Snaptrude；2026-11-27："把 coohom 的功能全部实现到这个系统里"）

Coohom 的完整对标表和补齐计划在 `COOHOM-PARITY.md`（2026-11-27 起取代这里原来的表）：每补一项在那里改状态、写提交号。

Snaptrude 那一侧（设计时数据是活的）：实时报价 ✅、三档对比 ✅、装修工程量随户型变 ✅、预算模式 ✅（第二十轮）、
房间与饰面明细表 ❌（数据已有：`works.ts` 的 `roomSurfaces`）、同一项目多个方案并排比 ❌。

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

- 第十三轮：1050 Ti 的卡顿修复只有单元测试，要等朋友在他的 Windows 电脑上重测。施工图的点位规则（高度、数量、灯距）是按常见做法写的，
  没请电工看；DXF 只检查了文件结构，没在 AutoCAD 里打开过。全景只在这台 M1 上跑过 2K；4K、6K 和 4 GB 显存的卡都没测。
  上传的 GLB 如果用了 Draco/KTX2 压缩，浏览器里量不出尺寸，要手填。铺上去的材质面积和价钱还不进报价。

- 第十四轮：漫游只在这台 M1 的 Chrome 上实测过 2K；陀螺仪、iPhone Safari 全屏没有真机测。画质离专业渲染（V-Ray 那种）还有明显差距：
  模型和材质少、灯光只是每间一盏面光源。装修单价是示例数字；墙面不看每面墙实际刷了什么，只按"地面是不是瓷砖"分刷漆和贴砖。
  IFC 导出只确认了按钮能调到 Pascal 的导出，没在 Revit 里打开过。

- 服务器上的 Caddy 静态规则（第一次部署时会自检，失败会回滚）。
- Safari、真实手机（AR、WhatsApp、点柜子）、真实户型图（只用自己画的图试过）。
- 真实价格、真实厨房对数；价格表还是示例数字。
- 俄语和哈萨克语没请本地人看，合同没请律师看。
- `deploy/backup-download.sh` 只用模拟服务器测过。

## 我们改过的上游文件和原因（同步上游时先看这里）

能在 `apps/editor`、`packages/quote` 做的不动上游；必须动的尽量开一个"口子"让宿主接，规则写在我们这边。完整清单随时可以这样列：
`git diff --stat $(git merge-base HEAD origin/main) HEAD -- packages/core packages/editor packages/viewer packages/nodes packages/mcp packages/cli`（2026-11-27 是 86 个文件，加上本轮）。

| 文件（`packages/…`） | 改了什么 | 为什么 | 轮次 |
|---|---|---|---|
| `editor/src/lib/direct-manipulation.ts` | `shouldStartDirectMoveDrag` 加 `dragWhenSelected` | 唯一选中的家具按住就拖；原来只有声明 `directDrag` 的柜子能 | 36 |
| `editor/src/components/editor/selection-manager.tsx` | 3D 按下时对 `item` 传 `dragWhenSelected`；`STAYS_PUT` 加 `item` | 同上；简洁模式第二次单击不再"拿起"家具。`STAYS_PUT` 和 `isHiddenFromPaint` 是更早几轮加的（简洁模式点选、刷子穿过剖开的墙） | 36（及更早） |
| `editor/src/components/editor-2d/renderers/floorplan-registry-layer.tsx` | 2D 按下时对 `item` 传 `dragWhenSelected` | 2D 和 3D 一致 | 36 |
| `editor/src/lib/floor-placement-advisor.ts`（新） | 放置顾问的注册口子；37 轮加 `allow`（哪些冲突可以放过） | 宿主给落地家具加贴墙、压墙和楼外判定及原因、距离；窗帘软、贴墙挂，沙发站在它前面不算重叠；上游判定里没有墙也没有"房间外" | 36、37 |
| `editor/src/components/tools/item/use-placement-coordinator.tsx` | 约 50 行：包一层 `canPlaceOnFloor`（顾问可以加一条不能放的理由，也可以放过它认为无所谓的冲突）、移动时加贴墙平移、每次判定报给顾问、卸载时清掉 | 接上面的口子；没设顾问时行为不变 | 36、37 |
| `editor/src/lib/selection-toolbar.ts`（新） | 选中浮动菜单的宿主替换口子 | 家具的替换、复制、转 90°、删除工具栏在宿主里做，文案走我们的四语 | 36 |
| `editor/src/components/editor/floating-action-menu.tsx` | 有宿主工具栏时用它代替内置的一排 | 同上；更早一轮改过简洁模式下关快捷按钮 | 36（及更早） |
| `editor/src/index.tsx` | 导出上面两个口子 | 宿主要用 | 36（及更早） |
| `nodes/src/item/floorplan-move.ts` | 约 +35/−5：2D 拖落地家具时问放置顾问（贴墙、压墙、出房间、重叠并说原因，每次报判定）；新测试 `floorplan-move-advisor.test.ts` | 2D 和 3D 的摆放规则一致；没设顾问时行为不变 | 38 |
| `editor/src/index.tsx` | 再导出 `getFloorPlacementAdvisor` | nodes 包里的 2D 拖动要拿到宿主的顾问 | 38 |
| `editor/src/components/ui/item-catalog/item-catalog.tsx`、`ui/sidebar/panels/items-panel/index.tsx` | +12/−1、+7：可选参数 `tileAccessory` | 宿主在物品格子角上放收藏星标 | 38 |
| `editor/src/hooks/use-auto-save.ts` | 撤销或重做得到的空图放行 | 撤回到空户型时原来不存盘，刷新后墙又回来 | 35 |
| `editor/src/components/ui/sidebar/tab-bar.tsx` | 收起时仍竖排各入口图标 | 窄窗口找不到"户型"等入口，宿主换不掉这一栏 | 34 |
| `editor/src/components/ui/item-catalog/*`（`catalog-items.tsx`、`ks-items.json`、`cc0-items.json`） | 换成我们自己的家具目录（35 件自制 + 77 件 CC0），带俄哈中名称 | 上游目录从它自己的云存储加载、没有署名 | 早期 |
| `editor/src/store/use-simple-mode.ts`、`ui/panels/*`、`ui/action-menu/*` 等 | 简洁模式（只留柜子、物品、户型、报价） | 门店的人不需要全套建筑工具 | 早期 |
| `nodes/src/cabinet/*`（`cabinet-edit.ts`、`geometry/*`、`panel.tsx`、`run-ops.ts` 等） | 柜子编辑（宽高深、类型、分格、到顶、推拉门、配件）和几何 | 定制柜是核心业务，计价按屏幕上的板算 | 早期 |
| `viewer/src/lib/device-tier.ts`、`components/viewer/adaptive-resolution.tsx`、`frame-limiter.tsx` | 按显卡分档，帧率不够先降特效再降分辨率 | 1050 Ti 这类卡很卡 | 13 |
| `viewer/src/systems/wall/*` | 剖切墙的缓存和材质 | 简洁模式默认剖开近处的墙 | 早期 |
| `core/src/cc0-materials.ts`、`material-library.ts`、`schema/nodes/cabinet.ts` | 我们的 CC0 材质和柜子字段 | 饰面、铺贴、柜子参数 | 早期 |

## 已知的坑

- 命令前先 `export PATH="$PWD/.tools/node_modules/.bin:$PATH"`，git 提交钩子也靠它。
- 改 `packages/{core,viewer,nodes}` 后要在各自目录 `bun run build`；`editor`、`quote` 直接用源码。
- 路径有中文会让一些工具和测试假失败。所以检查、打包、回归都在 `/tmp` 的副本里跑：`bash scripts/check.sh` 必须全绿，没有"已知会失败"的项了
  （以前记的类型 2 处、`apps/editor` 2 项、viewer 1 项，都是路径造成的，在副本里全过）。
- 改账号、存储、接口后必须跑 `bun scripts/accounts-e2e.ts <解包后的运行目录> <node>`，2026-11-26 第十四轮后 1056 项全过（含门店素材、全景备注、16 张图的检查）。
- zod 4 里 `.default()` 的字段再 `.partial()` 会带回默认值，曾经清空收款记录。
- Next 构建不检查类型，类型由 `scripts/check.sh` 查（它先跑 `next typegen`，所以 `PageProps` 不再报错）。
- WebGPU 截图要用有界面的 Chrome（Playwright + CDP），无头模式是黑的。
- 量帧率前先看电量：这台 Mac 电量低时连首页也只有 30 帧，量不出真实帧率。
  浏览器被限到 30 帧时，`adaptive-resolution.tsx` 降两档不见快就恢复清晰度，不再一路降到 0.75。
- 界面回归在仓库的 `e2e/` 里，`bash scripts/e2e.sh` 跑（测的是 `deploy/out` 的包，不是工作目录）。发布前一条命令：`bash scripts/verify.sh`。
  `deploy/build.sh` 失败时会先删掉旧包；每个包有名字（`deploy/out/BUILD`，运行时在 `/api/health` 的 `build`）。
- `packages/viewer` 的 `live-walkthrough-controller.test.tsx` 有 1 项失败，和我们的改动无关（没查原因）。
- 预览浏览器读不了 ~/Desktop：先 `cp -Rc` 到临时目录再跑。临时目录重启会清空。

## 用户的规矩

- 全程简体中文。界面要简单；做完自己实测，如实说没验证的。
- 部署和 SSH 用户自己来，只给命令；不扫描 ~/.ssh；不碰 Elastic IP 63.189.254.68（另一个项目）。
- 不索要、不记录、不输入用户的密码；不复用别的项目的密钥。
- 不抄 Coohom 的界面、代码、模型、品牌。目前只是测试，别唠叨安全和费用。

## 等用户给的

真实价格表（价格页 Excel）、一套做完的厨房的实际用量和成交价（对数页）、Safari 和手机各点一遍、服务器固定 IP。
Anthropic 的 API 密钥（用户自己在 console 建，自己写进服务器 `/etc/kitchen.env` 的 `ANTHROPIC_API_KEY`，我不经手）；配好后拿几张真图试读，把日志里的 token 数和读得准不准告诉我。
