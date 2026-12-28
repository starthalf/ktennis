// 알림(notifications) 한 건이 생기면 그 사람의 모든 기기로 웹 푸시를 보낸다.
// Supabase 대시보드 → Database → Webhooks 에서 notifications INSERT 에 연결합니다 (README 참고).
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY')!
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY')!
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com'
const WEBHOOK_SECRET = Deno.env.get('PUSH_WEBHOOK_SECRET')

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE)
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })

interface Noti { id: number; user_id: string; kind: string; title: string; body: string | null; url: string | null }

Deno.serve(async req => {
  if (WEBHOOK_SECRET && req.headers.get('x-webhook-secret') !== WEBHOOK_SECRET) {
    return new Response('forbidden', { status: 403 })
  }
  let n: Noti | undefined
  try {
    const payload = await req.json()
    n = payload.record ?? payload          // DB 웹훅은 { type, table, record } 형태
  } catch {
    return new Response('bad json', { status: 400 })
  }
  if (!n?.user_id) return new Response('no record', { status: 400 })

  const { data: subs, error } = await db.from('push_subscriptions').select('*').eq('user_id', n.user_id)
  if (error) return new Response(error.message, { status: 500 })

  const message = JSON.stringify({ title: n.title, body: n.body ?? '', url: n.url ?? '/', tag: n.kind === 'call' ? 'call' : undefined })
  // 코트 호출은 급하니까 높은 우선순위, 짧은 유효시간
  const options = n.kind === 'call' ? { TTL: 600, urgency: 'high' as const } : { TTL: 60 * 60 * 24 }
  let sent = 0, removed = 0
  await Promise.all((subs ?? []).map(async s => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, message, options)
      sent++
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) {   // 앱 삭제·권한 해제된 기기는 정리
        await db.from('push_subscriptions').delete().eq('id', s.id)
        removed++
      } else {
        console.error('push failed', code, (e as Error).message)
      }
    }
  }))
  return new Response(JSON.stringify({ sent, removed }), { headers: { 'content-type': 'application/json' } })
})
