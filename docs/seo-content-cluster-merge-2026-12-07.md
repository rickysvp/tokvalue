# 免费/估值主题文章簇合并方案 — 2026-12-07

> 范围：GSC「已抓取 - 尚未编入索引」高危区中，意图互相撞题的 5 篇文章。
> 本文只给判定与执行方案，**尚未删改任何文章**；确认方案后再动代码。

## 1. 五篇现状盘点

| # | slug | 标题 | 词数 | 发布 | 意图定位 | 入站内链 |
|---|------|------|------|------|----------|----------|
| 1 | `how-much-is-tiktok-account-worth-calculator` | TikTok Account Value Calculator: What Determines Your Account's Worth in 2026 | 1492 | 08-04 | **方法论支柱**：账号价值 5 大组件、主词 `account value calculator` | 2 篇指向 |
| 2 | `how-to-value-tiktok-account-free-2026` | How to Value Your TikTok Account for Free (2026 Guide) | 1098 | 08-16 | **DIY 长尾**：免费估值方法（手动公式 / Social Blade / 通用计算器 / TokValue） | 0（孤岛） |
| 3 | `free-tiktok-account-value-calculator-2026` | Free TikTok Account Value Calculators in 2026: The Honest Comparison | 1122 | 08-04 | **工具横评**：市面免费计算器对比 | 3 篇指向 |
| 4 | `is-tokvalue-free-2026` | Is TokValue Free? A Complete Guide to Free vs Paid TikTok Account Valuation | 851 | 08-04 | **品牌定价说明**：免费/付费档位、定价 | 2 篇指向 |
| 5 | `free-tiktok-account-valuation-vs-paid` | Free TikTok Account Valuation vs Paid: What's the Difference? | 874 | 08-16 | **免费 vs 付费对比**：档位差异、何时升级 | 0（孤岛） |

## 2. 重叠判定

- **#4 与 #5 高度同题**：两篇都讲「免费档包含什么 / 付费档解锁什么 / 何时升级」，段落结构几乎一一对应，属于典型自我竞争（canonical 都自指，Google 只能二选一放索引，另一篇落入「已抓取未索引」）。
- **#3 与竞品对比簇重叠**：站内已有 `social-blade-vs-hypeauditor-vs-tokvalue`、`exolyt-vs-tokvalue-2026`、`pentos-vs-tokvalue-2026`、`hyplyt-vs-tokvalue-2026`、`hypeauditor-review-tiktok-2026`、`best-tiktok-analytics-tools-2026`，#3 的「市面免费计算器横评」与这一簇撞题。
- **#2 与 #3 部分重叠**：都评价「通用免费计算器靠不靠谱」，但 #2 偏操作方法（DIY 流程），#3 偏工具对比，可差异化保留。
- **#1 独立**：方法论主词支柱，不与其余四篇撞题。

## 3. 推荐映射（保守档，低风险，建议采用）

| 动作 | slug | 去向 | 理由 |
|------|------|------|------|
| **保留为支柱** | #1 `how-much-is-tiktok-account-worth-calculator` | 原地保留 | 主词方法论页，权重最高，继续承接 `tiktok account value calculator` |
| **保留为长尾** | #2 `how-to-value-tiktok-account-free-2026` | 原地保留 | DIY 免费估值方法，独立操作型意图 |
| **保留为品牌页** | #4 `is-tokvalue-free-2026` | 原地保留，吸收 #5 | 承接品牌词 `is tokvalue free` 与免费/付费意图 |
| **合并 → 301** | #5 `free-tiktok-account-valuation-vs-paid` | 301 → #4 | 同题孤岛页；独有内容迁入 #4 后下线 |
| **合并 → 301（默认）** | #3 `free-tiktok-account-value-calculator-2026` | 301 → #2 | 与竞品对比簇、#2 双重重叠；测试结论并入 #2 |

### #3 的备选（取决于 GSC 数据）

先在 GSC「效果」报告按 URL 过滤 #3，看过去 3 个月是否有展示/点击：
- **无曝光、无点击**：按上表 301 到 #2。
- **已有排名或点击**：保留 #3，与竞品对比簇互相加内链，不 301。

## 4. 内容迁移清单

### 4.1 #5 → #4 必须迁入的独有内容

#5 有三块 #4 没有的实用内容，合并前先迁到 #4，避免下线后丢失：

1. **功能对比矩阵**（Free vs Paid 全功能表）：
   | Feature | Free | Paid |
   |---|---|---|
   | Overall assessment & tier | ✅ | ✅ |
   | Dollar value range | ✅ | ✅ |
   | Risk scan | ✅ | ✅ |
   | 12-month revenue forecast | — | ✅ |
   | Brand matching | — | ✅ |
   | Growth plan | — | ✅ |
   | Full dollar breakdown | — | ✅ |
   | Shareable PDF/PNG | — | ✅ |
2. **升级场景表**：好奇数字 / 准备品牌报价 / 卖号 / 多账号管理 / 新手 <10K，分别 Free 够用还是 Paid 合适。
3. **付费回本测算**：单笔报告成本 vs micro-creator 单条品牌报价（$50–$500/post）的对比逻辑。

### 4.2 定价必须校正（#4、#5 正文均过时）

正文现写的是 `Single $9 / 6-pack $29 / 30-pack $99`，**现行定价**（与首页 dict 一致）：

| 套餐 | 现行价格 |
|------|----------|
| First Report（首报） | **$3.99** 一次性 |
| Growth（6 份） | **$9.99** |
| Studio（30 份） | **$29.99** |

合并后的 #4 价格表、回本测算表、FAQ 里的价格一律按此口径改写；正文不要出现 $9 / $29 / $99。

### 4.3 #3 → #2 迁入内容（若按默认 301）

- #3「What Most Free Calculators Get Wrong」一节的结论，并入 #2「Method 3: Generic Free Calculators (Use With Caution)」。
- #3「The Tools We Tested」的工具名单与短评，并入 #2 对应段落或链接到竞品对比簇。

## 5. 内链改向清单

合并下线后，正文里指向被并篇的链接要改指向保留篇：

| 被链向（将 301） | 来源 | 改指向 |
|------------------|------|--------|
| #3 `free-tiktok-account-value-calculator-2026` | `posts-phase2-batch7.ts` 自链；`posts-phase2-batch8.ts` 两处 | #2 `how-to-value-tiktok-account-free-2026` |
| #4 `is-tokvalue-free-2026` | `posts-phase2-batch7.ts`、`posts-phase2-batch8.ts` | 保留指向 #4（#4 不下线，无需改） |
| #5 `free-tiktok-account-valuation-vs-paid` | 无入站内链 | 无需改 |

> 注：#5 无任何内链指向，是孤岛页，301 不影响站内权重传递。

## 6. 执行步骤（确认方案后按序操作）

1. **过渡 canonical（可选，1 周观察期）**：先给被并篇加 `canonical` 指向保留篇，让 Google 提前识别合并意图，不急着删 URL。
2. **内容迁移**：按第 4 节把独有内容并入保留篇，校正定价。
3. **下线被并篇数据**：从对应 `posts-phase2-*.ts` 移除被并篇的 post 对象；sitemap 由 `getAllPosts()` 自动收敛，无需手改。
4. **加 301 重定向**：在 `next.config.mjs` 的 `redirects()` 为被并篇 slug 加永久重定向到保留篇（参照本次已加的旧 slug 重定向写法）。
5. **内链改向**：按第 5 节改正文链接。
6. **验证**：`npx tsc --noEmit` + `npm run build`；线上抽查被并篇返回 301、保留篇 200；GSC 重新提交保留篇索引。
7. **观察**：2–4 周后在 GSC 确认被并篇不再出现在「已抓取未索引」，保留篇收录状态转好。

## 7. 决策与执行（2026-12-29 已执行）

- [x] **#5 合并 → #4**：已执行。三段独有内容（功能矩阵 / 升级场景表 / 付费回本测算）迁入 `is-tokvalue-free-2026`，并新增 TOC 三项 + 一条 FAQ（"Can I sell my TikTok account based on a free valuation?"）；`free-tiktok-account-valuation-vs-paid` 的 post 对象已从 `posts-phase2-batch8.ts` 移除，`next.config.mjs` 加 308/301 永久重定向到 `is-tokvalue-free-2026`。回本测算里的旧数字 `$3.30 – $4.83` 已按现行定价改为 `~$1.67 (Growth) / ~$1.00 (Studio)`。
- [x] **#3 保留**：不 301。判据为站内埋点（`analytics_events.path`，2026-08 至 12）：`free-tiktok-account-value-calculator-2026` 24 次访问，高于默认目标 `how-to-value-tiktok-account-free-2026` 仅 8 次；把它并进一个更没人读的页面会白白丢掉工具横评的独立意图。GSC 后台 unavailable 时以站内数据作代理判据。
- [x] **定价口径复核**：$3.99 / $9.99 / $29.99 为当前实收价格（`lib/credits.ts` 与 Creem 产品 `prod_fKM7f1SpAYpG24kGrGagY` $3.99 / `prod_6pWUzlON7Uv5ixMx2W0GZu` $9.99 一致），合并文案按此口径写。

线上验证（https://tokvalue.com）：旧 slug 308 → `/blog/is-tokvalue-free-2026`；合并页三段新内容渲染正常；sitemap 已无旧 slug；`#3` 仍 200。

## 8. 后续（未执行）

- `#4` 与 `#5` 合并后，若 GSC 里 `free-tiktok-account-valuation-vs-paid` 仍长期以 301 形态被抓取，可在 GSC 用「地址更改」工具确认收敛。
- `#3` 保留的前提是它持续收到站内/自然流量；若 2 个月后仍零曝光，再评估 301 到 #2 或把内容并入竞品对比簇。
