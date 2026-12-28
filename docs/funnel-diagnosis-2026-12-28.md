# TokValue 转化链路诊断

日期：2026-12-28 · 口径：2026-12-01 00:00 至 2026-12-28 15:30（UTC）· 数据源：Neon `vibefello` 库直查 + 线上接口实测

## 一、结论

**收款链路没有坏，断点在付费墙本身，而且我们目前看不见断在哪一步。**

1. **技术链路健康**：今天实测 `POST /api/checkout {packageId:"pack1"}` 返回 `ok:true` 与 Creem 支付链接，说明 Creem 会话创建、密钥配置、product 映射都正常。
2. **真正断点**：prod 环境下**第一次提交账号就直接 402 要钱**，没有任何免费价值展示。12 月 83 次付费墙曝光里只有 2 人走到 Creem 支付页，**12 月 0 人付完**。
3. **数据不可信**：付费墙内部零埋点、服务端事件又是 fire-and-forget 写库（serverless 返回即冻结，写没写完不确定），所以"点击 0"不等于"没人点"，等于"没记录"。
4. **历史不是零成交**（已按 Creem 后台更正，详见第四节）：2026-09-24、10-22、11-08 有 3 笔真实付款（两位外部买家，合计 $12.77），最晚一笔停在 11-08，之后近 7 周断流。

## 二、12 月漏斗真实数字

| 阶段 | 数量 | 占上一级 | 依据 |
|---|---|---|---|
| 独立 session | 970（约 35/天） | — | analytics_events session 去重；page_view 2314 因双发，真实浏览约 1150 |
| 提交账号 | 95 | 9.8% of session | `tiktok_username_submitted` |
| 看到付费墙 | 83 | 87% of 提交 | `paywall_viewed`（另有同源 `paywall_view` 83） |
| 完成邮箱验证 | **0** | 0% | `verification_codes` 全库仅 1 条，停在 2026-11-30 |
| 实际执行免费评估 | **0** | — | `free_evaluations` 12 月 `updated_at` 命中 0 条（全库 41 条都是历史） |
| 创建 Creem 支付会话 | **2** | 2.4% of 付费墙 | `pending_purchases`：`lapetar02@gmail.com`（12-19 22:47 UTC）、`moneywaycompny0@gmail.com`（12-25 16:35 UTC） |
| 支付成功 | **0** | 0% | `checkout_success` 最后一条停在 2026-11-08；`credit_balances` 全库仅 3 行 |

对照：11 月同样口径有 3 次 `checkout_success`（对应 3 行余额），说明"付款→发额度"这条路历史上是通的。

## 三、证据链

1. **硬 402**：`app/api/evaluate/route.ts:391-397`，`!token && !IS_DEV` 直接返回 402 与文案 `Your first full report is $3.99 one-time. Purchase to unlock the complete evaluation.`
2. **前端立即弹墙**：`components/EvaluatePage.tsx:339-344`，402 → `setNeedPurchase(true)` + `setShowPaidWallModal(true)`，用户从"想看估值"瞬间切到"要付 3.99 美元"。
3. **付费墙内零埋点**：`components/PaidWall.tsx` 全文没有任何 `trackEvent`。选包、输邮箱、`/api/credits/lookup`、`/api/checkout`、跳转 Creem、关闭弹窗——6 个关键动作 0 个事件。`upgrade_click` 只在已登录用户点 Unlock 时才发（`EvaluatePage.tsx:398`），未登录的付费墙路径永远不记。
4. **服务端事件在丢**：`lib/analytics.ts:293-307` 的 `recordEventFromRequest` 被调用方一律 `.catch()` 后立刻 `return NextResponse.json(...)`（如 `app/api/checkout/route.ts:145-155`）。Vercel 函数返回后执行环境被冻结，写库常常跑不完。硬证据：`pending_purchases` 有 7 条会话记录，而 `checkout_start` 事件全历史只有 1 条（2026-05-25）——**至少 6 次 checkout 创建没留下事件**。同理 `checkout_success` 只有 3 条、webhook 路径也是 fire-and-forget，真实付款是否丢事件无法排除。
5. **承诺与兑现不一致**（这是 81 人关掉弹窗的最可能原因）：
   - SEO description：`Free TikTok account value calculator that estimates … a niche-based valuation in seconds.`（`lib/i18n/dictionaries/en.ts:9`）
   - 字典里还躺着 `freePlan: { name:'Free', desc:'Instant commercial snapshot …', cta:'Try Free' }`（第 174 行），但**全站没有任何组件渲染它**——是死文案
   - "每邮箱 2 次免费评估"只出现在 `freeVerifySubtitle`（第 429 行），而那个弹窗只在 401（会话过期）时才弹
   - 结论：用户从 Google 看到"免费计算器"，落地后第一次提交就被要 $3.99
6. **流量意图错配**：12 月 page_view 里 `/blog` 占 37.4%、首页 27.1%、`/marketplace` 11.1%。blog 是信息型意图（"TikTok 值多少钱"这类查询），95 次提交里相当一部分来自这类低购买意图流量。

## 四、Creem 后台查证结论：有 3 笔真实收款，最后付款在 2026-11-08

> 本节曾一度写成"实时模式 0 笔交易、站内 3 条 `checkout_success` 是测试模式留下的"。该判断**错误**，已按下列后台实证更正。

用 Edge（本机已登录）进了 Creem 后台，店铺 `TokValue`、**实时模式**。首页与支付页默认的日期过滤是「过去 30 天」，所以一开始看到的全是「客户 0 / 销售 0 / 收入 $0.00 / 一旦您收到第一笔交易…」。把支付页日期过滤改成**自定义范围 2026-09-01 → 2026-12-28** 后，实时模式下一共 4 条记录：

| 日期 | 客户 | 产品 | 状态 | 方式 | 已缴税款 | 金额 |
| --- | --- | --- | --- | --- | --- | --- |
| 24 Sep 2026 | Dami O `d_olaleye@icloud.com` | 1 Evaluation 一次性付款 | 已支付 | Card ···· 1007 | $0.80 | $4.79 |
| 22 Oct 2026 | Junyi Li `joeyleesh82@gmail.com` | 1 Evaluation 一次性付款 | 已支付 | Alipay | $0.00 | $3.99 |
| 08 Nov 2026 | Junyi Li `joeyleesh82@gmail.com` | 1 Evaluation 一次性付款 | 已支付 | Alipay | $0.00 | $3.99 |
| 09 Nov 2026 | John lloyd Mojica `johnlloydmojica306@gmail.com` | 1 Evaluation 一次性付款 | 已拒绝 | — | $0.00 | $0.00 |

对应站内证据：前 3 笔与 `analytics_events`（`event_type='checkout_success'`）和 `credit_balances` 里的 3 条记录逐笔对齐，`checkoutId` 分别为 `ch_4At7H9uRraM4sg7lnJXYEm`、`ch_411GxP7ohsdMjbWyEcfhIL`、`ch_ng4UDZeZAgpg1N5Nycdbt`；11-09 那笔「已拒绝」未进入库内成功记录，与「只有 3 条成功」一致。**webhook 与入账逻辑正确**。

补充验证：`test-api.creem.io` 用本地测试密钥查得到 `rickysvp@gmail.com` 的 `cust_1C3nX8GXsfbhyeiC9qVUhy`（`mode: test`，metadata `amount 99 / credits 30 / pack30`，2026-08-02 创建）——即 8 月自购的 $99 pack30 属测试模式；而两个外部买家在测试环境查无客户（404），说明这 3 笔只存在于实时环境。

对 12 月那 2 笔会话（`lapetar02@gmail.com` 12-19 22:47 UTC、`moneywaycompny0@gmail.com` 12-25 16:35 UTC）：**打开了 Creem 支付页后放弃，没有付款**，与 11-09 那次「已拒绝」是同类行为。所以更正后的结论是：

- 商业化闭环**曾经跑通过**（9–11 月两笔外部买家共 $12.77），但最后一次成功付款是 **2026-11-08**，此后近 7 周断流；
- 断流原因与第五节一致：交付价值前先要钱（402 硬墙）、付费墙内零埋点、SEO 承诺「免费」与实际不符——而不是 webhook 漏单或支付技术故障；
- 之前把「首页 0 交易」当成全时段结论，是被默认 30 天过滤误导，后台查询必须先把日期范围拉开。

### 12 月那 2 次放弃，卡在哪一步（已核清）

- Creem 分析页（默认近 30 天）显示 **已放弃的购物车 = 2、已恢复 = 0**，与库内两条 `pending_purchases` 一一对应：`lapetar02@gmail.com`（12-19 22:47 UTC，`ch_hqQ8AhAabTG2S7ghySUiO`）、`moneywaycompny0@gmail.com`（12-25 16:35 UTC，`ch_58ZIyuwOu35GrJ9fggqXLq`），都是 `pack1` $3.99。
- 在实时模式支付页按两个邮箱搜索：均「未找到付款」；客户页共 4 条记录，也不含这两个邮箱。也就是说**没有生成 customer、没有 payment 记录、更没有「已拒绝」**——对照 11-09 那笔「已拒绝」，说明一旦真的发起过支付并且失败，Creem 会留痕。所以这不是支付方式不可用，也不是风控拒付，是**停在 Creem 结账表单上没提交**。
- 生产密钥确为实时密钥：用测试密钥在 `test-api.creem.io` 查 4 个 checkout id（2 笔 12 月放弃 + 10-22 / 11-08 已支付），全部「Checkout not found」，即这些会话只存在于实时环境；测试环境里除了 8 月那笔 $99（customer `mode: test`）没有别的成功单。
- 结账页本身没坏：今天用 `POST /api/checkout` 新建了一个实时会话（`qa-checkout-probe@tokvalue.com`，`ch_4ODOI3r80zUNGD4Miy7eSv`）在 Edge 里打开，页面正常渲染「1 Evaluation / $3.99 / 由 TokValue 提供」、邮箱已预填、默认国家 Vietnam、有「继续付款」。
- 归纳：$3.99 的转化要用户在第三方页再填一遍全名/账单地址/选支付方式，这是明确摩擦点；对从 Google 进来的信息型流量，走到这一步的本来就只有 2/83。
- 可选动作（**未执行，等你点头**）：Creem 分析页提示「Only checkouts for products with Abandoned Cart Recovery enabled」，并提供 `/dashboard/products?enableRecoveryAll=1` 入口。给 `1 Evaluation` 开启放弃购物车召回后，Creem 会自动给放弃用户发召回邮件——这会真的向外部用户发信，所以没擅自开。

副产品：12 月那 2 笔会话在 Creem 侧已标为 abandoned、不可复用，无需处理；验证结账页时新建的探针会话已从 `pending_purchases` 删除（表内行数回到 7）。

## 五、动手顺序

### P0 可观测性（已完成，见第六节）

- 把关键路径的 `recordEventFromRequest(...).catch(...)` 改成 `await`（`app/api/checkout/route.ts`、`app/api/stripe/webhook/route.ts`、`app/api/evaluate/route.ts`）。这条不修，后面所有漏斗数字都是残缺的。
- `PaidWall.tsx` 补 5 个事件，全部带 `step`：`pkg_select` / `email_submit` / `lookup_returning` / `checkout_created` / `checkout_redirect`，加一个 `paywall_dismiss`（记录在第几步关的）。
- 收益：下周就能回答"83 个人里 80 个死在哪一步"，而不是靠猜。

### P1 产品决策（A 已执行，B 的部分仍未做）

- **A. 恢复免费 teaser（已执行，见第六节）**：`free_evaluations` 表和历史逻辑都还在（41 条历史数据），原先被 prod 的 402 短路。现在放开"每邮箱 1 次免费"，先给 readiness score + suggested rate range（`commercialSnapshot` 现成），再收 $3.99 解锁完整报告。
  理由：83 次付费墙曝光 = 83 个高意图用户，0 人看到任何价值；陌生品牌首访就要钱，$3.99 也不便宜。
- **B. 文案一致性（未做，需你定口径）**：字典里 `freePlan`（"Try Free"）没有组件渲染，属于死文案；`freeVerifySubtitle` 写"2 free evaluations"但代码额度是 1。要么补上免费卡入口并把额度调到 2，要么把文案统一成"1 次免费"。
- 付费墙首屏缺锚点：$3.99 / $9.99 / $29.99 三档并列时，没有"单份 $3.99、一次买断"的对比说明。

### P2 流量结构

- blog 文章 CTA 从"评估我的账号"改成"看一份免费样本报告"（字典里已有 `demoLink`），把信息型流量先降到低门槛动作，再谈付费。
- 与已交付的《同质文章簇合并方案》叠起来：那 5 篇同质文章在互相抢排名，也在互相稀释 CTA。

## 五之二、2026-12-28 晚补：三个把漏斗彻底归零的硬阻断（已修并线上验证）

上一轮只修了「no token → 402 硬墙」，端到端自测时又挖出三个真·阻断，全部当天修完：

| # | 症状 | 根因 | 修法 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `POST /api/auth/send-code` 恒 500 `SEND_FAILED` | `verification_codes.amount` 是 `integer`，价格改 $3.99 后 INSERT 报 `22P02 invalid input syntax for type integer: 3.99` | `ALTER COLUMN amount TYPE numeric(12,2)` | 本地 `next dev` 复现同一条 22P02；改后本地与线上都返回 `delivered:true` |
| 2 | 头部账号评估必 500 | `evaluations.total_likes` 等四个计数列是 `integer`，`charlidamelio` 的 `total_likes = 12,437,876,836` 溢出 `22003 out of range` | 四个计数列改 `bigint` | `analytics_events` 里那条 `api_error` 记着原始报错 `value "12437876836" is out of range for type integer` |
| 3 | 邮箱验证通过后立刻撞 402 `NO_CREDITS`，teaser 永远看不到 | `/api/evaluate` 只要带 token 就进付费分支，0 余额即 402；前端验证成功后自动重评，正好被这道门挡住 | token 合法但余额 <= 0 且 `FREE_TEASER` 开启时，落到免费路径 | 修复前 `verify 200 → evaluate 402`；修复后 `verify 200 → evaluate 200 access_level=teaser` |

端到端验证（`charlidamelio`，修复后实测响应）：`access_level=teaser`、`isFree=true`、`score=70 / tier B`、`totalLikes=12437876836`（bigint 生效）、`businessValue.totalValue $1,465,985–$1,983,391`、`readinessBand=Strong Value`、`dataConfidence=high`、1 条 `primaryRateBlocker`、`growthTaskPreview` 有值、Top3 视频 3 条；`dimensions / summary / verdict / advice` 全部为 null（锁定字段没有泄露）。

可重放的 SQL 见 `docs/sql/2026-12-28-funnel-blockers.sql`；代码改动见本节末尾提交记录。

## 六、已落地的改动（2026-12-28，提交 052c283，已部署上线）

按"先恢复价值、再谈收钱"的思路，当天直接上线了以下 7 处改动，全部可回退：

| 改动 | 文件 | 行为变化 | 回退方式 |
|---|---|---|---|
| 未登录不再硬付费墙 | `app/api/evaluate/route.ts` | 未带 token → 401 `NEED_VERIFY`，走"验证邮箱 → 拿免费 teaser（每邮箱 1 次）→ 再引导付费解锁" | 设 `FREE_TEASER=0` 恢复旧的 402 硬墙 |
| 埋点分级落库 | `app/api/track/route.ts` | 默认只落漏斗事件（提交、付费墙、选包、结账、解锁等约 20 种）；`page_view`/`search` 继续丢弃，不唤醒 Neon | 设 `ANALYTICS_TO_DB=1` 恢复全量 |
| 服务端事件改 await | `api/checkout`、`api/stripe/webhook` | `checkout_start`/`checkout_success` 写完再返回响应，不再被 Vercel 冻结截断 | 无需回退（修复类） |
| 付费墙分步埋点 | `components/PaidWall.tsx`、`PaidWallModal.tsx` | 新增 `pkg_select`/`email_submit`/`lookup_returning`/`checkout_created`/`checkout_redirect`/`paywall_dismiss` | 无需回退（只加埋点） |

线上验证（全部实测通过）：

- `POST /api/evaluate {"username":"tiktok"}` 无 token → `401 {"code":"NEED_VERIFY","error":"Verify your email to see your free teaser…"}`
- `POST /api/track {"event_type":"page_view"}` → `{"ok":true,"skipped":true}`（不落库）
- `POST /api/track {"event_type":"paywall_viewed"}` → `{"ok":true}`，且 20 分钟内 `analytics_events` 确实出现该事件（边写边查，确认落库生效）
- `/`、`/evaluate/tiktok`、`/blog`、`/api/stats` 全部 200
- `npx tsc --noEmit` 通过、`npm run build` exit 0

**未做、留给你决策的一件事**：免费额度目前是 `FREE_ALLOWANCE_LIMIT = 1`（每邮箱 1 次免费 teaser），而字典里 `freeVerifySubtitle` 写的是"2 free evaluations"。要不要把额度改成 2 或把文案改成 1？这属于定价口径，我只做了代码层面的对齐检查，没动数值。

## 七、本次诊断留下的东西

- 脚本：`tmp/diag-business.cjs`（业务表增量）、`tmp/diag-orders.cjs`（pending/余额）、`tmp/diag-events.cjs`（事件类型分布）、`tmp/diag-creem.cjs`、`tmp/diag-creem-tx.cjs`（Creem API 探测，因只有测试密钥失效）
- 副作用清理：为验证支付链路创建过 1 条测试会话 `qa-diag-20261228@example.com`，已从 `pending_purchases` 删除；Creem 侧留下 1 个未支付会话，不影响账务
- 提醒：每查一次库都会唤醒 Neon compute，脚本已尽量合并成单次往返，后续复跑请保持同一原则

---

## 七、2026-12-29 追加落地（"3 个都做"）

| # | 改动 | 状态 | 验证 |
|---|------|------|------|
| 1 | 定价卡主推切到 Growth（6 份 $9.99 / $1.67 每份，Best Value），First Report 保留 Intro Price 徽章 | 已上线（`0829dd5`） | 无头 Chrome 渲染首页：仅 1 张卡带 `lg:scale-[1.06]` 放大高亮，内容为 Growth / $9.99 / 6 evaluations / $1.67 per evaluation / Save 58% |
| 2 | 文章页底部静态 CTA 换成内嵌 handle 评估框（`components/blog/InlineEvaluator.tsx`），读文章即可直接输入 handle，回车跳到 `/evaluate/<handle>` 自动开始评估 | 已上线（`0829dd5`） | `https://tokvalue.com/blog/is-tokvalue-free-2026` HTML 内含 "What is your account actually worth?" / `your_tiktok_handle` / "Value my account"；埋点 `blog_inline_submit` |
| 3 | Creem 后台为全部产品开启购物车放弃召回 | 已开启 | 后台 toast「已在所有产品上启用了购物车放弃恢复」；产品详情页 pack1（`prod_fKM7f1SpAYpG24kGrGagY`）与 pack6（`prod_6pWUzlON7Uv5ixMx2W0GZu`）均显示「恢复邮件已开启」 |

注意：Creem 对每笔被召回并成功付款的订单收取 **5% 费用**（开启弹窗原文："A 5% fee applies to each recovered payment"）。12 月那 2 个放弃（`lapetar02@gmail.com`、`moneywaycompny0@gmail.com`）是否会收到补发召回邮件，取决于 Creem 的召回触发窗口，未验证。
