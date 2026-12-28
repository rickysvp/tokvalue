import { NextRequest, NextResponse } from 'next/server'
import { fetchProfile } from '@/lib/tiktok'
import { fetchAndEncodeAvatar } from '@/lib/avatar'
import { scoreProfile } from '@/lib/scoring'
import { findEvaluation, findFreeEvaluation, findReusablePaidEvaluation, saveEvaluation, checkFreeRateLimit, hasOwnership, upsertOwnership, isEvaluationPaid } from '@/lib/db'
import { hydrateCommercial } from '@/lib/scoring/commercial'
import { generateTrendAnalysis, generateCommercializationAdvice, generateContentStrategy } from '@/lib/deepseek'
import { getBearerToken, verifySessionToken } from '@/lib/auth'
import { consumeCredit, refundCredit, consumeFreeAllowance, getBalance } from '@/lib/credits-server'
import { getServerDict } from '@/lib/i18n/server'
import { recordEventFromRequest, recordEvent, recordFreeEvaluate } from '@/lib/analytics'
import { getClientIp } from '@/lib/ip'
import { createOrGetReview, transitionReview, failReview, reconcileInFlight, type AccountReviewRow } from '@/lib/reviews'
import { recordUsageEvent } from '@/lib/usage-events'
import { isTerminalReview, type ReviewStatus } from '@/lib/review-state'
import { getFreshSnapshot, upsertSnapshot } from '@/lib/snapshots'
import { hasFreeGrant, consumeFreeGrant } from '@/lib/free-grants'
import { isFreeBudgetExceeded } from '@/lib/api-governance'
import { stripForTeaser } from '@/lib/teaser'
import { sendReviewCompletedEmail } from '@/lib/email'
import type { RawProfile } from '@/types'
import { ApiErrorResponse, Evaluation } from '@/types'

export const dynamic = 'force-dynamic'

// 免费 teaser 开关：默认开。设 FREE_TEASER=0 可一键回退到"先付费再看报告"的旧行为。
// 注意：这里必须是模块级常量——它同时被"无 token 分支"和"有 token 但 0 余额分支"读取。
const FREE_TEASER_ENABLED = process.env.FREE_TEASER !== '0'

const cachedReportResponse = (evaluation: Evaluation, reviewId?: string) => NextResponse.json(
  { ...hydrateCommercial(evaluation), cached: true, isFree: false, access_level: 'full', ...(reviewId ? { review_id: reviewId } : {}) },
  { headers: { 'Cache-Control': 'private, no-store' } },
)

/** Opening a purchased report is read-only: no credit, TikTok request, or new review. */
export async function GET(req: NextRequest) {
  const normalized = (req.nextUrl.searchParams.get('username') || '').trim().replace(/^@/, '').toLowerCase()
  if (!normalized) return NextResponse.json({ code: 'INVALID_USERNAME' }, { status: 400 })
  const token = getBearerToken(req)
  const session = token ? await verifySessionToken(token) : null
  if (!session) return NextResponse.json({ code: 'NEED_VERIFY' }, { status: 401 })
  try {
    if (!await hasOwnership(session.email, normalized, { paidOnly: true })) {
      return NextResponse.json({ code: 'NOT_FOUND' }, { status: 404 })
    }
    const cached = await findReusablePaidEvaluation(normalized)
    return cached ? cachedReportResponse(cached) : NextResponse.json({ code: 'NOT_FOUND' }, { status: 404 })
  } catch (err) {
    console.error('[evaluate] saved report lookup failed:', err)
    return NextResponse.json({ code: 'REPORT_STORE_UNAVAILABLE', error: 'Saved report is temporarily unavailable. Please try again.' }, { status: 503 })
  }
}

// 合并 utm 到事件 metadata（服务端归因）
function withUtm(meta: Record<string, unknown>, utm?: Record<string, unknown>): Record<string, unknown> {
  return utm && Object.keys(utm).length > 0 ? { ...meta, utm } : meta
}

function buildSnapshot(evaluation: Evaluation) {
  return {
    username: evaluation.username,
    nickname: evaluation.nickname,
    followerCount: evaluation.followerCount,
    videoCount: evaluation.videoCount,
    totalLikes: evaluation.totalLikes,
    engagementRate: evaluation.metrics.engagementRate,
    avgPlays: evaluation.metrics.avgPlays,
    playGrowth: evaluation.metrics.playGrowth,
    region: evaluation.region || 'US',
    categories: evaluation.accountProfile?.categories || ['泛娱乐'],
    tier: evaluation.tier,
    score: evaluation.score,
    videoDescriptions: evaluation.posts?.slice(0, 10).map((p) => p.desc || '').filter(Boolean) || [],
  }
}

/**
 * B5a Baseline（Spec §8）：保存前取被 UPSERT 覆盖的上一次评估。
 * 库中无该 username → 首评 baselineReview=true；有 → 附 previousReview 摘要（次评起显示 delta）。
 */
async function attachBaseline(evaluation: Evaluation, normalized: string) {
  const previous = await findEvaluation(normalized)
  if (previous) {
    // B7 埋点：次评检测（Spec §15 second_review_started；无 req 上下文用 recordEvent）
    recordEvent({ event_type: 'second_review_started', username: normalized }).catch(() => {})
    evaluation.previousReview = {
      // postgres timestamptz 读回是 Date 对象 → 统一 ISO 字符串
      computedAt: new Date(previous.computedAt).toISOString(),
      score: previous.score,
      tier: previous.tier,
      valueMid: previous.businessValue?.totalValue?.mid ?? 0,
    }
  } else {
    evaluation.baselineReview = true
  }
}

function isValidTrendAnalysis(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false
  const t = v as Record<string, unknown>
  return Array.isArray(t.trendingTopics) && Array.isArray(t.trendingSounds) && typeof t.summary === 'string'
}

function isValidCommercializationAdvice(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false
  const c = v as Record<string, unknown>
  return Array.isArray(c.directions) && typeof c.summary === 'string'
}

function isValidContentStrategy(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false
  const c = v as Record<string, unknown>
  return Array.isArray(c.pillars) && Array.isArray(c.recommendedHashtags)
}

async function enrichWithAI(evaluation: Evaluation, lang = 'en'): Promise<Evaluation> {
  const snapshot = buildSnapshot(evaluation)

  try {
    const [trendRes, commerceRes, strategyRes] = await Promise.allSettled([
      generateTrendAnalysis(snapshot, lang),
      generateCommercializationAdvice(snapshot, lang),
      generateContentStrategy(snapshot, lang),
    ])

    if (trendRes.status === 'fulfilled' && trendRes.value && isValidTrendAnalysis(trendRes.value)) {
      evaluation.trendAnalysis = trendRes.value
    }
    if (commerceRes.status === 'fulfilled' && commerceRes.value && isValidCommercializationAdvice(commerceRes.value)) {
      evaluation.commercializationAdvice = commerceRes.value
    }
    if (strategyRes.status === 'fulfilled' && strategyRes.value && isValidContentStrategy(strategyRes.value)) {
      evaluation.contentStrategy = strategyRes.value
    }
  } catch (err) {
    console.warn('[evaluate] AI enrichment failed:', err)
  }

  return evaluation
}

type ApiCode = ApiErrorResponse['code']

function errorResponse(code: ApiCode, message: string, httpStatus: number, detail?: string) {
  const body: ApiErrorResponse = { error: message, code }
  if (detail) body.detail = detail
  return NextResponse.json<ApiErrorResponse>(body, { status: httpStatus })
}

const CODE_TO_HTTP: Record<ApiCode, { status: number; message: string }> = {
  INVALID_USERNAME: { status: 400, message: getServerDict().api.evaluate.INVALID_USERNAME },
  USER_NOT_FOUND: { status: 404, message: getServerDict().api.evaluate.USER_NOT_FOUND },
  RATE_LIMIT: { status: 429, message: getServerDict().api.evaluate.RATE_LIMIT },
  MISSING_API_KEY: { status: 503, message: getServerDict().api.evaluate.MISSING_API_KEY },
  NETWORK_ERROR: { status: 502, message: getServerDict().api.evaluate.NETWORK_ERROR },
  API_ERROR: { status: 500, message: getServerDict().api.evaluate.API_ERROR },
  UNAUTHORIZED: { status: 401, message: getServerDict().api.evaluate.UNAUTHORIZED },
  CONSUME_ERROR: { status: 500, message: getServerDict().api.evaluate.CONSUME_ERROR },
  BALANCE_ERROR: { status: 500, message: getServerDict().api.evaluate.BALANCE_ERROR },
}

export async function POST(req: NextRequest) {
  let userEmail = ''
  let normalized = ''
  let isFreeMode = false
  // 免费额度扣减结果（用于埋点；null = 未经过额度扣减，如 dev 无 token）
  let freeAllowance: { used: number; limit: number } | null = null

  // ── B1 review 状态机上下文（唯一路径：幂等 + in-flight 锁 + usage_events 流水）──
  let reviewRow: AccountReviewRow | null = null
  let reviewQuotaReserved = false // credits 已预扣且未落定（用于 catch 精确返还）
  const advance = async (to: ReviewStatus) => {
    if (reviewRow) await transitionReview(reviewRow.id, to)
  }

  try {
    const body = await req.json().catch(() => ({}))
    const username = String(body.username || '').trim()
    // utm 归因：客户端从 sessionStorage 透传到 body（可选），服务端写入事件 metadata
    const utm = (body.utm && typeof body.utm === 'object') ? body.utm as Record<string, unknown> : undefined

    if (!username) {
      return errorResponse('INVALID_USERNAME', getServerDict().api.evaluate.INVALID_USERNAME, 400)
    }

    normalized = username.replace(/^@/, '').toLowerCase()
    const lang = 'en' // Fixed to English until multi-language dictionaries are ready

    // ── Mode detection: token present & valid → paid, no token → free ──
    const token = getBearerToken(req)
    let isPaidMode = false

    if (token) {
      const payload = await verifySessionToken(token)
      if (!payload) {
        // token 存在但无效（过期/伪造）→ 401，不再静默降级到免费模式
        //（静默降级等于给"无效 token"留了一条绕过邮箱验证的白嫖通道）
        return NextResponse.json(
          { error: 'Session expired. Please verify your email again.', code: 'NEED_VERIFY' },
          { status: 401 }
        )
      }
      userEmail = payload.email
      isPaidMode = true
      // 关键：邮箱验证通过只代表"有身份"，不代表"有钱"。
      // 0 余额的已验证用户若直接进付费分支，会撞上 NO_CREDITS 402，
      // 免费 teaser 就永远到不了用户眼前（验证成功后自动重评会立刻被 402 挡住）。
      // 所以在免费 teaser 开启时，先看余额：没有 credits 就走免费路径。
      if (FREE_TEASER_ENABLED) {
        const balance = await getBalance(userEmail).catch(() => null)
        const credits = balance ? Number(balance.credits || 0) : 0
        if (credits <= 0) isPaidMode = false
      }
    }

    // ═══════════════════════════════════════════
    // PAID MODE — shared 7-day report cache, per-user paid access
    // ═══════════════════════════════════════════
    if (isPaidMode) {
      const forceRefresh = body.force === true
      // Share the calculation, not entitlement. Existing owners pay nothing on revisit.
      const reusableReport = await findReusablePaidEvaluation(normalized)
      if (reusableReport && await hasOwnership(userEmail, normalized, { paidOnly: true })) {
          recordEventFromRequest(req, {
            event_type: 'evaluate_done',
            username: normalized,
            metadata: { score: reusableReport.score, tier: reusableReport.tier, cached: true },
          }).catch(err => console.warn('[evaluate] recordEvent(cached) failed:', err))
          return cachedReportResponse(reusableReport)
      }

      // ── B1: 幂等 + in-flight 锁（状态机唯一路径；非 postgres 返回 unavailable，
      // reviewRow 保持 null 自然降级为无状态，本地 file/memory 开发模式行为不变）──
      await reconcileInFlight(userEmail, normalized) // 先清理超时僵尸
      const idemKey = typeof body.idempotency_key === 'string' && body.idempotency_key
        ? body.idempotency_key.slice(0, 64)
        : crypto.randomUUID() // 客户端未传则本次请求内生成（无跨请求幂等，行为同旧版）
      const res = await createOrGetReview(userEmail, normalized, idemKey, 'credits')
      if (res.kind === 'conflict') {
        return NextResponse.json(
          { error: 'A review for this account is already in progress.', code: 'REVIEW_IN_FLIGHT', review_id: res.review.id },
          { status: 409 }
        )
      }
      if (res.kind === 'reused' && res.review.status === 'completed') {
        // 幂等重放：直接返回已完成的报告，不重复扣费
        const cached = await findEvaluation(normalized)
        if (cached) {
          return NextResponse.json({ ...hydrateCommercial(cached), cached: true, isFree: false, access_level: 'full', review_id: res.review.id })
        }
      }
      if (res.kind === 'created' || res.kind === 'reused') {
        reviewRow = res.review
        await recordUsageEvent({
          email: userEmail, username: normalized, reviewId: reviewRow.id,
          eventType: res.kind === 'created' ? 'review_started' : 'review_reused',
          purchaseType: 'credits', status: reviewRow.status,
        })
      }

      const consumeResult = await consumeCredit(userEmail, normalized)
      if (!consumeResult.ok) {
        if (consumeResult.reason !== 'NO_CREDITS' && consumeResult.reason !== 'NOT_FOUND') {
          // 非"无余额"类失败（DISABLED 等）仍直接报错返回
          return NextResponse.json(
            { error: getServerDict().api.errors.CONSUME_ERROR, code: consumeResult.reason || 'CONSUME_ERROR' },
            { status: 400 }
          )
        }
        // credits=0：免费试用已下线，直接要求付费（不再降级到免费 Teaser 路径）
        // 释放已创建的 credits review 行，避免 in-flight 锁残留
        if (reviewRow) {
          await failReview(reviewRow.id, 'no_credits')
          reviewRow = null
        }
        return NextResponse.json(
          { error: getServerDict().api.errors.NO_CREDITS, code: 'NO_CREDITS' },
          { status: 402 }
        )
      }

      if (isPaidMode) {
        if (reviewRow) {
          reviewRow = (await transitionReview(reviewRow.id, 'quota_reserved')) ?? reviewRow
          reviewQuotaReserved = true
          await recordUsageEvent({
            email: userEmail, username: normalized, reviewId: reviewRow.id,
            eventType: 'quota_reserved', purchaseType: 'credits', status: 'quota_reserved',
          })
          await advance('fetching_data')
        }

        // A different buyer unlocks the same 7-day report with one credit, without
        // contacting TikTok or regenerating the report. Keep the normal review ledger.
        if (reusableReport) {
          await advance('data_saved')
          await advance('analyzing')
          await advance('report_generating')
          await upsertOwnership(userEmail, normalized, { isFree: false })
          if (reviewRow) {
            reviewRow = (await transitionReview(reviewRow.id, 'completed')) ?? reviewRow
            reviewQuotaReserved = false
            await recordUsageEvent({
              email: userEmail, username: normalized, reviewId: reviewRow.id,
              eventType: 'quota_consumed', purchaseType: 'credits', status: 'completed',
            })
            await recordUsageEvent({
              email: userEmail, username: normalized, reviewId: reviewRow.id,
              eventType: 'review_completed', purchaseType: 'credits', status: 'completed',
              meta: { score: reusableReport.score, tier: reusableReport.tier, cached: true },
            })
          }
          recordEventFromRequest(req, {
            event_type: 'evaluate_done', username: normalized,
            metadata: { score: reusableReport.score, tier: reusableReport.tier, cached: true },
          }).catch(() => {})
          return cachedReportResponse(reusableReport, reviewRow?.id)
        }

        // ── B2: 24h 快照优先——命中跳过 RapidAPI（照常扣费）；force 刷新则跳过快照 ──
        let profile: RawProfile
        let dataRefreshedHoursAgo: number | undefined
        const snap = forceRefresh ? null : await getFreshSnapshot(normalized)
        if (snap) {
          profile = snap.profile
          dataRefreshedHoursAgo = Math.floor(snap.ageHours)
          // B7 埋点：付费 24h 快照命中（Spec §15 cache_hit）
          recordEventFromRequest(req, {
            event_type: 'cache_hit', username: normalized,
            metadata: { username: normalized, free: false },
          }).catch(() => {})
          await advance('data_saved')
        } else {
          profile = await fetchProfile(normalized, { reviewId: reviewRow?.id ?? undefined, purchaseType: 'credits' })
          await advance('data_saved')
          await upsertSnapshot(profile)
        }

        recordEventFromRequest(req, {
          event_type: 'evaluate_start',
          username: normalized,
          path: '/api/evaluate',
        }).catch(err => console.warn('[evaluate] recordEvent(start) failed:', err))

        let evaluation = scoreProfile(profile)
        await advance('analyzing')
        evaluation = await enrichWithAI(evaluation, lang)
        // 持久化头像：下载 TikTok CDN 图 → 转 base64 WebP（避免 24h 过期）
        evaluation.avatarData = (await fetchAndEncodeAvatar(evaluation.avatar)) ?? undefined
        await advance('report_generating')

        // ── B5a Baseline（Spec §8）：首评 / 次评对比摘要 ──
        await attachBaseline(evaluation, normalized)

        await saveEvaluation(evaluation, { evaluatedBy: userEmail, isFree: false })
        await upsertOwnership(userEmail, normalized, { isFree: false })

        // ── B7: Review 完成邮件（fire-and-forget，失败只 warn 绝不影响响应）──
        // 仅付费评估发送；24h 快照命中（数据未刷新的重复评估）不重复发送；
        // 30 天缓存命中 / 幂等重放路径在更早处 return，天然不会走到这里
        if (dataRefreshedHoursAgo === undefined) {
          sendReviewCompletedEmail(userEmail, normalized).catch(err =>
            console.warn('[evaluate] sendReviewCompletedEmail failed:', err instanceof Error ? err.message : String(err))
          )
        }

        if (reviewRow) {
          reviewRow = (await transitionReview(reviewRow.id, 'completed')) ?? reviewRow
          reviewQuotaReserved = false
          await recordUsageEvent({
            email: userEmail, username: normalized, reviewId: reviewRow.id,
            eventType: 'quota_consumed', purchaseType: 'credits', status: 'completed',
          })
          await recordUsageEvent({
            email: userEmail, username: normalized, reviewId: reviewRow.id,
            eventType: 'review_completed', purchaseType: 'credits', status: 'completed',
            meta: { score: evaluation.score, tier: evaluation.tier },
          })
        }

        recordEventFromRequest(req, {
          event_type: 'evaluate_done',
          username: normalized,
          metadata: { score: evaluation.score, tier: evaluation.tier, cached: false },
        }).catch(err => console.warn('[evaluate] recordEvent(done) failed:', err))

        return NextResponse.json({
          ...evaluation,
          isFree: false,
          access_level: 'full',
          ...(reviewRow ? { review_id: reviewRow.id } : {}),
          ...(dataRefreshedHoursAgo !== undefined ? { dataRefreshedHoursAgo } : {}),
        })
      }
    }

    // ═══════════════════════════════════════════
    // FREE MODE — new freemium flow
    // ═══════════════════════════════════════════
    isFreeMode = true
    // 本地开发保留无 token 免费通道（开发便利）
    const IS_DEV = process.env.NODE_ENV === 'development'

    // 免费通道开关：默认开启"先看免费 teaser 再付费"。设 FREE_TEASER=0 可一键回退到
    // 旧的"未登录直接付费墙"行为（不改代码，只改环境变量即可恢复原状）。
    if (!token && !IS_DEV) {
      if (FREE_TEASER_ENABLED) {
        // 价值先行：先验证邮箱拿免费 teaser（free_evaluations 每邮箱 1 次额度），
        // 拿到 readiness score + 建议报价区间后，再引导付费解锁完整报告。
        // 401 + NEED_VERIFY 会触发前端 VerifyEmailModal（mode='free'），验证后自动重评。
        return NextResponse.json(
          { error: 'Verify your email to see your free teaser. Your first full report is $3.99 one-time.', code: 'NEED_VERIFY' },
          { status: 401 }
        )
      }
      // 回退路径：未登录直接要求付费（前端弹付费墙，首单 $3.99）
      return NextResponse.json(
        { error: 'Your first full report is $3.99 one-time. Purchase to unlock the complete evaluation.', code: 'PAYMENT_REQUIRED' },
        { status: 402 }
      )
    }

    const clientIp = getClientIp(req)

    // Check free 24h cache (same username was evaluated recently for free)
    const freeCached = await findFreeEvaluation(normalized)
    if (freeCached) {
      recordEventFromRequest(req, {
        event_type: 'evaluate_done',
        username: normalized,
        metadata: { score: freeCached.score, tier: freeCached.tier, cached: true, free: true },
      }).catch(err => console.warn('[evaluate] recordEvent(free-cached) failed:', err))
      // 免费缓存命中同样只下发 Teaser 白名单字段（缓存中是全量数据，必须裁剪）
      return NextResponse.json({ ...stripForTeaser(hydrateCommercial(freeCached)), cached: true, ...(reviewRow ? { review_id: reviewRow.id } : {}) })
    }

    // IP-based daily rate limit
    const rateLimit = await checkFreeRateLimit(clientIp)
    if (!rateLimit.allowed) {
      recordEventFromRequest(req, {
        event_type: 'api_error',
        path: '/api/evaluate',
        username: normalized,
        metadata: { error_code: 'FREE_RATE_LIMIT', ip: clientIp },
      }).catch(() => {})
      return NextResponse.json(
        {
          error: 'Daily free evaluation limit reached. Upgrade to Premium for unlimited evaluations.',
          code: 'FREE_RATE_LIMIT',
          detail: `Remaining: ${rateLimit.remaining}. Resets in ${Math.ceil(rateLimit.resetMs / 3600000)}h.`,
        },
        { status: 429 }
      )
    }

    // ── B2: 免费预算闸——日/月 API 成本触达阈值 → 暂停免费生成（付费不受影响）──
    if (await isFreeBudgetExceeded()) {
      recordEventFromRequest(req, {
        event_type: 'api_error',
        path: '/api/evaluate',
        username: normalized,
        metadata: { error_code: 'FREE_BUDGET_PAUSED', ip: clientIp },
      }).catch(() => {})
      return NextResponse.json(
        { error: 'Free evaluations are temporarily paused due to high demand. Please try again later or upgrade to unlock yours now.', code: 'FREE_BUDGET_PAUSED' },
        { status: 503 }
      )
    }

    // ── B1: 免费路径幂等 + in-flight 锁（有 userEmail 时）。
    // 置于额度扣减之前：conflict 409 时不耗免费额度（幂等检查先于锁定额度）──
    if (userEmail) {
      await reconcileInFlight(userEmail, normalized)
      const idemKey = typeof body.idempotency_key === 'string' && body.idempotency_key
        ? body.idempotency_key.slice(0, 64)
        : crypto.randomUUID()
      const res = await createOrGetReview(userEmail, normalized, idemKey, 'free_trial')
      if (res.kind === 'conflict') {
        return NextResponse.json(
          { error: 'A review for this account is already in progress.', code: 'REVIEW_IN_FLIGHT', review_id: res.review.id },
          { status: 409 }
        )
      }
      if (res.kind === 'created' || res.kind === 'reused') {
        reviewRow = res.review
        await recordUsageEvent({
          email: userEmail, username: normalized, reviewId: reviewRow.id,
          eventType: res.kind === 'created' ? 'review_started' : 'review_reused',
          purchaseType: 'free_trial', status: reviewRow.status,
        })
      }
    }

    // ── B2 辅闸预检：该 username 已被免费生成过 → 直接拒（付费路径不受影响；
    // 本邮箱 24h 免费缓存命中已在更早处 return）──
    if (!IS_DEV || userEmail) {
      if (await hasFreeGrant(normalized)) {
        if (reviewRow && !isTerminalReview(reviewRow.status)) {
          await failReview(reviewRow.id, 'free_username_grant_used').catch(() => {})
          reviewRow = null
        }
        return NextResponse.json(
          { error: 'This account has already been analyzed with a free review. Upgrade to unlock a fresh one.', code: 'FREE_USERNAME_USED' },
          { status: 403 }
        )
      }
    }

    // 邮箱免费额度判定（IP 限流之后、fetchProfile 之前；24h 缓存命中已在更早处 return，不耗额度）
    // prod 下走到这里必有 userEmail（无 token 已被上方 NEED_VERIFY 挡掉，付费降级保留 userEmail）；
    // dev + 无 token 时跳过额度检查
    if (!IS_DEV) {
      const allowance = await consumeFreeAllowance(userEmail)
      if (!allowance.ok) {
        // B1 修复：额度耗尽时释放已创建的 review 行，避免 in-flight 锁残留
        if (reviewRow) {
          await failReview(reviewRow.id, 'free_allowance_exhausted')
          reviewRow = null
        }
        return NextResponse.json(
          {
            error: allowance.limit === 1
              ? 'You\'ve used your free evaluation. Upgrade to unlock the full report.'
              : `You've used all ${allowance.limit} free evaluations. Upgrade to unlock more.`,
            code: 'FREE_LIMIT_EXHAUSTED',
          },
          { status: 402 }
        )
      }
      freeAllowance = allowance
      // 记录免费评估事件（与 free_evaluations 表 1:1 对齐，作为用户级转化率分母 + 按天趋势）
      if (userEmail) {
        recordFreeEvaluate({ email: userEmail, username: normalized }).catch(err =>
          console.warn('[evaluate] recordFreeEvaluate failed:', err)
        )
      }
    }

    if (reviewRow) {
      // 免费额度已在上方 consumeFreeAllowance 原子扣减
      await advance('quota_reserved')
      await advance('fetching_data')
    }

    // ── B2: 快照优先——24h 内拉取过的账号直接复用，不调 RapidAPI、不耗辅闸 ──
    let profile: RawProfile | null = (await getFreshSnapshot(normalized))?.profile ?? null
    if (profile) {
      // B7 埋点：免费 24h 快照命中（Spec §15 cache_hit）
      recordEventFromRequest(req, {
        event_type: 'cache_hit', username: normalized,
        metadata: { username: normalized, free: true },
      }).catch(() => {})
    }
    if (!profile) {
      // ── B2 辅闸原子消耗：并发下仅一个请求拿到该 username 的免费名额 ──
      const grant = await consumeFreeGrant(normalized, userEmail || undefined)
      if (!grant.ok) {
        if (reviewRow) {
          await failReview(reviewRow.id, 'free_username_grant_used').catch(() => {})
          reviewRow = null
        }
        return NextResponse.json(
          { error: 'This account has already been analyzed with a free review. Upgrade to unlock a fresh one.', code: 'FREE_USERNAME_USED' },
          { status: 403 }
        )
      }
      profile = await fetchProfile(normalized, { reviewId: reviewRow?.id ?? undefined, purchaseType: 'free_trial' })
      await upsertSnapshot(profile)
    }
    await advance('data_saved')
    await advance('analyzing') // 免费路径 scoreProfile 即全部计算

    recordEventFromRequest(req, {
      event_type: 'evaluate_start',
      username: normalized,
      path: '/api/evaluate',
      metadata: withUtm({ free: true }, utm),
    }).catch(err => console.warn('[evaluate] recordEvent(free-start) failed:', err))

    const evaluation = scoreProfile(profile)
    // 持久化头像：下载 TikTok CDN 图 → 转 base64 WebP（避免 24h 过期）
    evaluation.avatarData = (await fetchAndEncodeAvatar(evaluation.avatar)) ?? undefined
    // ── B5a Baseline（Spec §8）：首评 / 次评对比摘要 ──
    await attachBaseline(evaluation, normalized)
    // Free mode：不跑 AI 富化（估值/评分/维度/风险/收入均为算法产出，不依赖 AI）。
    // AI 富化（trendAnalysis/commercializationAdvice/contentStrategy 的个性化深度分析）
    // 是付费解锁内容，由 upgrade 或付费 evaluate 路径补跑，避免免费评估白白烧 DeepSeek 钱。

    // 免费评估不得覆盖已付费的报告快照（付费报告含 AI 富化深度分析）
    const alreadyPaid = await isEvaluationPaid(normalized)
    if (!alreadyPaid) {
      await saveEvaluation(evaluation, { evaluatedBy: userEmail, isFree: true, ip: clientIp })
    }
    await upsertOwnership(userEmail, normalized, { isFree: true })

    if (reviewRow) {
      reviewRow = (await transitionReview(reviewRow.id, 'completed')) ?? reviewRow
      await recordUsageEvent({
        email: userEmail, username: normalized, reviewId: reviewRow.id,
        eventType: 'quota_consumed', purchaseType: 'free_trial', status: 'completed',
      })
    }

    recordEventFromRequest(req, {
      event_type: 'evaluate_done',
      username: normalized,
      metadata: withUtm({
        score: evaluation.score,
        tier: evaluation.tier,
        cached: false,
        free: true,
        // 免费额度使用进度（"used/limit"，如 "1/2"）；dev 无 token 跳过额度检查时无此字段
        freeUsed: freeAllowance ? `${freeAllowance.used}/${freeAllowance.limit}` : undefined,
      }, utm),
    }).catch(err => console.warn('[evaluate] recordEvent(free-done) failed:', err))

    console.log(`[evaluate] FREE | user=${normalized} | tier=${evaluation.tier} | score=${evaluation.score} | ip=${clientIp}`)

    // 免费模式只下发 Teaser 白名单字段（数据库已存全量，付费升级后可取回完整报告）
    return NextResponse.json({ ...stripForTeaser(evaluation), ...(reviewRow ? { review_id: reviewRow.id } : {}) })

  } catch (err) {
    // ── B1: 精确返还——只有「review 行存在且仍活跃」才 fail + refund，
    // 修复旧路径"consume 之前出错也返还"的多退边界 ──
    if (reviewRow && !isTerminalReview(reviewRow.status)) {
      try {
        const detail = err instanceof Error ? err.message : String(err)
        const failed = await failReview(reviewRow.id, detail)
        if (failed && failed.purchase_type === 'credits' && reviewQuotaReserved) {
          await refundCredit(failed.email)
          await recordUsageEvent({
            email: failed.email, username: failed.username, reviewId: failed.id,
            eventType: 'quota_released', purchaseType: failed.purchase_type,
            status: 'failed', meta: { reason: detail.slice(0, 200) },
          })
        }
      } catch (cleanupErr) {
        // 清理失败不吞原始错误（reconcile 惰性对账兜底释放）
        console.error('[evaluate] B1 fail/refund cleanup failed:', cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr))
      }
    }

    const code: ApiCode = (err && typeof err === 'object' && 'code' in err)
      ? (err as { code: ApiCode }).code
      : 'API_ERROR'
    const detail = err instanceof Error ? err.message : String(err)
    const mapping = CODE_TO_HTTP[code] || CODE_TO_HTTP.API_ERROR

    console.error(`[evaluate] ${code} | user=${normalized || 'N/A'} | ${detail}`)
    recordEventFromRequest(req, {
      event_type: 'api_error',
      path: '/api/evaluate',
      username: normalized || undefined,
      metadata: {
        error_code: code,
        error_message: detail.slice(0, 200),
        free: isFreeMode,
      },
    }).catch(err => console.warn('[evaluate] recordEvent(error) failed:', err))
    return errorResponse(code, mapping.message, mapping.status)
  }
}
