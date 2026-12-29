import { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { EvaluatePage } from '@/components/EvaluatePage'

/**
 * 这些不是真用户名，而是被外链/拼错/占位文案带过来的通用词。
 * 之前它们会被 [username] 动态路由当成账号直接自动评估（例如 /evaluate/tiktok
 * 会评估 TikTok 官方号），访客看到的是别人的估值。统一导回入口页。
 */
const RESERVED_SLUGS = new Set([
  'tiktok',
  'tiktok.com',
  'tiktokcom',
  'www',
  'user',
  'username',
  'handle',
  'account',
  'your_tiktok_handle',
  'evaluate',
  'null',
  'undefined',
])

function normalize(raw: string): string {
  return decodeURIComponent(raw).trim().replace(/^@/, '').toLowerCase()
}

interface Props {
  params: Promise<{ username: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const raw = await params
  const username = decodeURIComponent(raw.username).replace(/^@/, '')
  return {
    title: `@${username} TikTok Account Valuation`,
    description: `See the valuation, income estimate, and growth analysis for @${username} on TikTok. Powered by TokValue.`,
    alternates: {
      canonical: `https://tokvalue.com/evaluate/@${username}`,
    },
    robots: {
      index: false,
      follow: true,
    },
  }
}

export default async function EvaluateUserPage({ params }: Props) {
  const raw = await params
  const username = decodeURIComponent(raw.username).replace(/^@/, '')
  if (RESERVED_SLUGS.has(normalize(raw.username))) {
    redirect('/evaluate')
  }
  return <EvaluatePage username={username} />
}
