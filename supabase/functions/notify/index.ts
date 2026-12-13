// Edge Function: إرسال إشعارات Web Push. بتتنادى من قاعدة البيانات بس (pg_net) ومعاها مفتاح سري.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const ALL = '*'

Deno.serve(async (req) => {
  const url = Deno.env.get('SUPABASE_URL')!
  let serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  try { serviceKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || serviceKey } catch { /* legacy */ }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  const { data: cfg, error: cErr } = await admin.rpc('push_config')
  if (cErr || !cfg?.secret) return new Response('config', { status: 500 })
  if (req.headers.get('x-notify-secret') !== cfg.secret) return new Response('forbidden', { status: 403 })

  const { title, body, perm, url: link, tag, exclude } = await req.json().catch(() => ({}))
  if (!title) return new Response('bad request', { status: 400 })

  // المالك والمدير بيوصلهم كل الإشعارات حتى لو هم اللي سجّلوا العملية، والباقي حسب صلاحياته
  const { data: profiles } = await admin.from('profiles').select('id, is_owner, job_title, permissions')
  const ids = (profiles || [])
    .filter((p) => p.is_owner || (p.job_title || '').trim() === 'مدير' ||
      (p.id !== exclude && (perm === ALL || (p.permissions || []).includes(perm))))
    .map((p) => p.id)
  if (!ids.length) return Response.json({ sent: 0 })

  const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').in('user_id', ids)
  webpush.setVapidDetails('mailto:notifications@elgawish.app', cfg.public, cfg.private)
  const payload = JSON.stringify({ title, body: body || '', url: link || './', tag: tag || undefined })

  let sent = 0
  await Promise.all((subs || []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 })
      sent++
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id)
    }
  }))
  return Response.json({ sent })
})
