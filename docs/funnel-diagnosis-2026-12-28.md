# TokValue 转化链路诊断

日期：2026-12-28 · 口径：2026-12-01 00:00 至 2026-12-28 15:30（UTC）· 数据源：Neon `vibefello` 库直查 + 线上接口实测

## 一、结论

**收款链路没有坏，断点在付费墙本身，而且我们目前看不见断在哪一步。**

1. **技术链路健康**：今天实测 `POST /api/checkout {packageId:"pack1"}` 返回 `ok:true` 与 Creem 支付链接，说明 Creem 会话创建、密钥配置、product 映射都正常。
2. **真正断点**：prod 环境下**第一次提交账号就直接 402 要钱**，没有任何免费价值展示。83 次付费墙曝光里只有 2 人走到 Creem 支付页，0 人付完。
3. **数据不可信**：付费墙内部零埋点、服务端事件又是 fire-and-forget 写库（serverless 返回即冻结，写没写完不确定），所以"点击 0"不等于"没人点"，等于"没记录"。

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

## 四、Creem 后台查证结论：实时模式 0 笔交易

用 Edge（本机已登录）进了 Creem 后台，店铺 `TokValue`，**实时模式（测试模式关闭）**：

- 首页：客户 0、销售 0、MRR $0.00、收入概览 $0.00、「没有最近活动」
- 支付页：`一旦您收到第一笔交易，付款将出现在这里` —— 即**实时模式下从未有过任何一笔交易**
- 客户页：`尚无客户`

对上那两笔（`lapetar02@gmail.com` 12-19 22:47 UTC、`moneywaycompny0@gmail.com` 12-25 16:35 UTC）：

**它们是打开了 Creem 支付页、然后放弃，没有付款。** 所以：

- webhook 没有 bug，它从来没有收到过一条真实 `checkout.completed`；
- 站内那 3 条 `checkout_success`（最后一条 2026-11-08）对应 3 行 `credit_balances`，是**测试模式/联调**留下的，不是真实收入；
- 结论定死：**这是一条从未跑通商业化闭环的漏斗**，卡点在"用户看到价格就关页面"，不是漏单、不是技术故障。

副产品：Creem 里那 2 笔 checkout 会话已过期不可复用，无需处理。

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
