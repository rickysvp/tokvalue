-- 2026-12-28 三个把转化漏斗归零的 schema 问题（已在生产 Neon 执行，幂等可直接重放）
--
-- 1) 验证码发送 500：price 改到 $3.99 后，verification_codes.amount 仍是 integer，
--    INSERT 直接报 22P02 "invalid input syntax for type integer: 3.99"，
--    于是 /api/auth/send-code 恒 500 → 全站邮箱验证不可用 → free_evaluations 12 月 0 条。
ALTER TABLE verification_codes
  ALTER COLUMN amount TYPE numeric(12,2) USING amount::numeric(12,2);

-- 2) 头部账号必 500：evaluations 的计数列是 integer，超过 2,147,483,647 就溢出
--    （charlidamelio total_likes = 12,437,876,836 → 22003 out of range）。
--    这类账号恰是用户最常拿来自测的对象。
ALTER TABLE evaluations
  ALTER COLUMN follower_count  TYPE bigint USING follower_count::bigint,
  ALTER COLUMN following_count TYPE bigint USING following_count::bigint,
  ALTER COLUMN total_likes     TYPE bigint USING total_likes::bigint,
  ALTER COLUMN video_count     TYPE bigint USING video_count::bigint;

-- 3) 第三处不是 schema，而是路由：/api/evaluate 只要带 token 就进付费分支，
--    0 余额立刻 402 NO_CREDITS —— 邮箱验证通过后前端自动重评，teaser 永远到不了眼前。
--    已在 app/api/evaluate/route.ts 修成：FREE_TEASER 开启且余额 <= 0 时落到免费路径。
