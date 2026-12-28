'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Loader2 } from 'lucide-react'
import { trackEvent } from '@/lib/track-client'

/**
 * 文章内嵌评估入口（信息型流量 → 产品流量的最短路径）。
 * 用户在读文章的地方直接输 handle，回车/点按钮就跳到 /evaluate/<handle>。
 * 该路由挂载时会自动开始评估（见 EvaluatePage 的 auto-evaluate），
 * 所以这里只需要做一次规范化与跳转，不再重复校验 handle 是否存在。
 */
export function InlineEvaluator() {
  const router = useRouter()
  const [handle, setHandle] = useState('')
  const [pending, setPending] = useState(false)

  const submit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault()
      // 容错：用户常把 tiktok.com/@xxx 或 @xxx 整段贴进来
      const clean = handle
        .trim()
        .replace(/^https?:\/\/(www\.)?tiktok\.com\//i, '')
        .replace(/^@/, '')
        .replace(/\/.*$/, '')
        .replace(/\s+/g, '')
      if (!clean) return
      setPending(true)
      trackEvent('blog_inline_submit', { handle: clean })
      router.push(`/evaluate/${encodeURIComponent(clean)}`)
    },
    [handle, router]
  )

  return (
    <div className="mt-12 rounded-2xl border border-[#FF0050]/30 bg-gradient-to-b from-[#FF0050]/[0.08] via-[#12080d] to-[#0E0E14] p-8">
      <div className="text-center">
        <h3 className="text-xl font-bold text-white">What is your account actually worth?</h3>
        <p className="mt-2 text-sm text-neutral-400">
          Enter your handle — you get the score, the value range, and your biggest rate blocker free, in about 30 seconds.
        </p>
      </div>

      <form onSubmit={submit} className="mx-auto mt-6 flex max-w-lg items-center gap-2">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-neutral-500">@</span>
          <input
            value={handle}
            onChange={e => setHandle(e.target.value)}
            placeholder="your_tiktok_handle"
            aria-label="TikTok username"
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-full border border-neutral-700 bg-[#0A0A0F] py-3 pl-9 pr-4 text-sm text-white placeholder:text-neutral-600 outline-none transition focus:border-[#00F2EA]"
          />
        </div>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#00F2EA] px-6 py-3 text-sm font-semibold text-black transition hover:bg-[#00D4CE] disabled:opacity-60"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          {pending ? 'Opening…' : 'Value my account'}
        </button>
      </form>

      <p className="mt-3 text-center text-xs text-neutral-500">
        No signup to start. Free evaluation per email · Full report $3.99 one-time.
      </p>
    </div>
  )
}
