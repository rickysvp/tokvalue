import type { MetadataRoute } from 'next'
import { getAllPosts, getAllAuthors, getTagsByMinPosts, getAllCategories, categoryToSlug } from '@/lib/blog'

const BASE = 'https://tokvalue.com'

/** 取一组文章里最新的修改时间（updatedAt 优先，回退 publishedAt） */
function latestDate(posts: Array<{ publishedAt: string; updatedAt?: string }>): string {
  if (posts.length === 0) return '2026-08-03'
  return posts
    .map(p => p.updatedAt || p.publishedAt)
    .sort()
    .reverse()[0]
}

export default function sitemap(): MetadataRoute.Sitemap {
  const allPosts = getAllPosts()
  const newest = latestDate(allPosts)

  // 静态页面
  const staticPages: MetadataRoute.Sitemap = [
    { url: BASE, lastModified: newest, changeFrequency: 'daily', priority: 1 },
    { url: `${BASE}/blog`, lastModified: newest, changeFrequency: 'daily', priority: 0.9 },
    { url: `${BASE}/about`, lastModified: '2026-08-04', changeFrequency: 'monthly', priority: 0.6 },
    { url: `${BASE}/contact`, lastModified: '2026-08-04', changeFrequency: 'monthly', priority: 0.6 },
    { url: `${BASE}/privacy`, lastModified: '2026-08-03', changeFrequency: 'yearly', priority: 0.2 },
    { url: `${BASE}/terms`, lastModified: '2026-08-03', changeFrequency: 'yearly', priority: 0.2 },
  ]

  // 博客文章（真实更新时间，新增文章自动带上）
  const blogPages: MetadataRoute.Sitemap = allPosts.map((post) => ({
    url: `${BASE}/blog/${post.slug}`,
    lastModified: post.updatedAt || post.publishedAt,
    changeFrequency: 'monthly',
    priority: 0.8,
  }))

  // 作者页：lastModified 取该作者最新文章
  const authorPages: MetadataRoute.Sitemap = getAllAuthors().map((a) => {
    const posts = allPosts.filter(p => p.author === a.slug)
    return {
      url: `${BASE}/authors/${a.slug}`,
      lastModified: latestDate(posts),
      changeFrequency: 'monthly',
      priority: 0.2,
    }
  })

  // 分类页：lastModified 取该分类最新文章
  const categoryPages: MetadataRoute.Sitemap = getAllCategories().map((category) => {
    const posts = allPosts.filter(p => p.category === category)
    return {
      url: `${BASE}/blog/category/${categoryToSlug(category)}`,
      lastModified: latestDate(posts),
      changeFrequency: 'weekly',
      priority: 0.7,
    }
  })

  // 标签页：只收录被 ≥2 篇文章引用的 tag（单文章 tag 页是薄内容，不进 sitemap）
  const tagPages: MetadataRoute.Sitemap = getTagsByMinPosts(2).map((tag) => {
    const posts = allPosts.filter(p => p.tags.some(t => t.toLowerCase() === tag.toLowerCase()))
    return {
      url: `${BASE}/blog/tag/${tag.toLowerCase().replace(/ /g, '-')}`,
      lastModified: latestDate(posts),
      changeFrequency: 'weekly',
      priority: 0.4,
    }
  })

  return [...staticPages, ...blogPages, ...authorPages, ...categoryPages, ...tagPages]
}
