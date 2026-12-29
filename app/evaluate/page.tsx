import { Metadata } from 'next'
import { InlineEvaluator } from '@/components/blog/InlineEvaluator'

export const metadata: Metadata = {
  title: 'Evaluate Your TikTok Account — Free Score & Value Range | TokValue',
  description:
    'Enter your TikTok handle to get a free score, a business value range, and your biggest rate blocker. Full report $3.99 one-time.',
  alternates: {
    canonical: 'https://tokvalue.com/evaluate',
  },
}

export default function EvaluateEntryPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-24">
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#00F2EA]">TikTok account valuation</p>
        <h1 className="mt-4 text-3xl font-bold text-white sm:text-4xl">Evaluate your TikTok account</h1>
        <p className="mx-auto mt-4 max-w-xl text-sm text-neutral-400">
          Paste your handle and we pull your real stats — followers, engagement, rate readiness — then show what a brand
          deal on that account is actually worth.
        </p>
      </div>
      <InlineEvaluator />
    </main>
  )
}
