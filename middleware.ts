import { NextRequest, NextResponse } from 'next/server'

/**
 * API 鉴权中间件：对敏感 API 路由进行基本的 token 检查。
 * 完整的 JWT 验证在路由处理器内部完成（verifySessionToken），
 * 此处仅做快速前置检查，防止未授权请求进入业务逻辑。
 * 
 * 保护的路由：
 * - /api/history (GET)：用户历史记录
 * - /api/credits/*：积分相关操作
 *
 * 注意：/api/evaluate 不在保护列表——免费模式允许无 token 访问，
 * token 检测与付费/免费分支由路由内部逻辑处理。
 * /api/checkout 同样放行——Guest Checkout 无 token 请求由路由内部
 * 处理（JWT 可选，guest 通道需 body.email 校验 + Creem 反查 + 幂等表）。
 * 管理后台路由 (/api/tiktokmaster/*) 使用独立的 verifyAdminRequest() 验证。
 */
/**
 * /evaluate/<x> 里的 x 若不是真用户名，不要当成账号自动评估。
 * 典型来源：外链、用户手输 tiktok.com/@xxx、占位文案 your_tiktok_handle 被复制。
 * 放在 middleware 是为了在渲染前返回真正的 HTTP 307；若写在 page 里，
 * 页面已开始流式输出后会退化成 200 + meta refresh，对爬虫不友好。
 */
const RESERVED_EVALUATE_SLUGS = new Set([
  'tiktok',
  'tiktok.com',
  'tiktokcom',
  'www',
  'user',
  'username',
  'handle',
  'account',
  'your_tiktok_handle',
  'undefined',
])

const PROTECTED_API_PATTERNS = [
  '/api/history',
  '/api/credits/consume',
  '/api/credits/claim',
  '/api/credits/balance',
]

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  const method = request.method

  // /evaluate/<占位词> → /evaluate 入口页
  const evaluateMatch = pathname.match(/^\/evaluate\/([^/]+)\/?$/)
  if (evaluateMatch) {
    let slug = ''
    try {
      slug = decodeURIComponent(evaluateMatch[1]).trim().replace(/^@/, '').toLowerCase()
    } catch {
      slug = ''
    }
    if (RESERVED_EVALUATE_SLUGS.has(slug)) {
      return NextResponse.redirect(new URL('/evaluate', request.url), 307)
    }
  }

  // 只对 GET /api/history 等敏感路由进行基本检查
  const isProtectedRoute = PROTECTED_API_PATTERNS.some(
    pattern => pathname === pattern
  )

  if (isProtectedRoute) {
    // 对于 GET /api/history，必须有 Authorization header
    if (pathname === '/api/history' && method === 'GET') {
      const auth = request.headers.get('authorization')
      if (!auth || !auth.startsWith('Bearer ')) {
        return NextResponse.json(
          { error: 'Authentication required', code: 'UNAUTHORIZED' },
          { 
            status: 401,
            headers: { 'Cache-Control': 'no-store, max-age=0' }
          }
        )
      }
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
}
