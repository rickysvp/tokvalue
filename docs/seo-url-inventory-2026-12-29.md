# URL 清单与「已抓取未索引」判定 — 2026-12-29

> 起因：GSC「网页未编入索引的原因」里有一类 93 个页面长期挂着。没有 GSC API 凭据，本清单用**站点自身可枚举的 URL 面 + 站内埋点流量**做判定，给出可执行的收敛动作。
> 结论先说：那 93 个基本就是 **97 个「单文章 tag 页」**，它们是 SEO 老模板批量生成的薄页面（110 个 tag / 28 篇文章），Google 抓了但不会收。

## 1. 站点实际 URL 面（可被爬取的）

| 桶 | URL 形态 | 数量 | 是否进 sitemap | robots | 说明 |
|---|---|---|---|---|---|
| 静态页 | `/`、`/blog`、`/about`、`/contact`、`/privacy`、`/terms` | 6 | ✅ | 可索引 | 正常 |
| 文章页 | `/blog/<slug>` | 28 | ✅ | 可索引 | 主力内容 |
| 分类页 | `/blog/category/<slug>` | 5 | ✅ | 可索引 | 有独立意图 |
| 作者页 | `/authors/<slug>` | 4 | ✅（priority 0.2） | 可索引 | 薄但量小 |
| 多文章 tag 页 | `/blog/tag/<tag>`（被 ≥2 篇引用） | 14 | ✅ | 可索引 | 有交叉导航价值 |
| **单文章 tag 页** | `/blog/tag/<tag>`（只被 1 篇引用） | **97** | ❌ | `noindex, follow` | **疑似 93 的来源** |
| 已删除旧文章 | 4 条（`/blog/tokvalue-vs-social-blade` 等） | 4 | ❌ | 301 | `next.config` + 页面 redirect 双保险 |
| 转化页 | `/evaluate`、`/evaluate/<handle>` | 动态 | ❌ | noindex | 不进索引是对的 |
| 应用页 | `/dashboard/*`、`/login` | 动态 | ❌ | noindex | 无 SEO 价值 |

总计 sitemap 实际 59 条（线上实测）；可爬但不该收录的薄面 = 97 个 tag 页。

## 2. 流量证据（`analytics_events.path`，2026-08 → 12）

| 桶 | 访问量 | 去 bot 后 | 判断 |
|---|---|---|---|
| 文章页 | 3048 | 2916 | 真实主力 |
| tag 页（全部） | 974 | 852 | 值可疑 |
| 分类页 | 82 | 72 | 小但真实 |
| 作者页 | 61 | 56 | 小但真实 |

tag 页那 852 次「非 bot」经不起推敲：UA 分布是 216 条 macOS Chrome + 148 条 Win Chrome + 122 条 **Nexus 5X（Googlebot 的伪装串）** + 大量 `iPhone OS 11_0/12_2/14_4/15_0` 与 `Chrome/99` 这类过时/伪造串，且访问量呈 2/6/10/12 的批量节奏 —— 是爬虫与伪装 UA 的抓取，不是读者。**97 个薄 tag 页没有独立读者价值。**

## 3. 本轮已执行

- **断掉薄 tag 的爬取入口**：`app/blog/[slug]/page.tsx` 里 tag 云改为只渲染「被 ≥2 篇文章引用」的 tag（`getTagsByMinPosts(2)` 过滤）。可爬 tag 入口从 110 收敛到 14，97 个薄页面不再被任何站内链接指向。
- 薄 tag 页本身保留（`noindex, follow`、不进 sitemap），不再新造 URL，也不必造 404；Google 会随抓取配额回收逐步把它们从索引里清掉。

## 4. 后续建议（未执行，按性价比排序）

1. **tag 词表收敛**：110 个 tag 里 97 个只挂 1 篇，本质是「关键词堆」。建议按主题合并到 20–25 个（如 `TikTok account value` / `TikTok account worth` / `free TikTok valuation` 归一），让每个 tag 至少挂 2 篇。需要同时在 `next.config` 给旧 tag slug 加 301，避免 404。
2. **作者页降权**：4 个作者页 priority 已是最低 0.2，可接受；若之后作者数增加再考虑 `noindex`。
3. **GSC 侧动作**：本轮改完后，在 GSC 用「网址检查」抽 2–3 个薄 tag 页观察；2–4 周后「已抓取未索引」应从 93 明显下降。sitemap 无需重提交（内容未变，改的是链接面）。
4. **收款/转化面**：SEO 收敛只影响自然流量上限，当前真正的瓶颈仍是转化（12 月漏斗 0 付款），不要把精力全压在索引数上。

## 5. 复核方式

```bash
# 可爬 tag 入口是否只剩多文章 tag
curl -s https://tokvalue.com/blog/is-tokvalue-free-2026 | grep -o 'href="/blog/tag/[a-z0-9-]*"' | sort -u | wc -l   # 期望 ≈5（该文命中的多文章 tag 数）
# 薄 tag 页仍在、但 noindex
curl -s https://tokvalue.com/blog/tag/fameswap | grep -o 'noindex' | head -1
# sitemap 条数
curl -s https://tokvalue.com/sitemap.xml | grep -c '<url>'
```
