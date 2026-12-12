// Edge Function: إدارة المستخدمين (للأدمن بس)
// بتستخدم مفتاح service_role الموجود تلقائياً جوه Supabase، ومش بيوصل للمتصفح أبداً.
import { createClient } from 'npm:@supabase/supabase-js@2'

const LOGIN_DOMAIN = 'elgawish.app'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const url = Deno.env.get('SUPABASE_URL')!
  let serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  try { serviceKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || serviceKey } catch { /* legacy */ }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  // التأكد إن اللي بيطلب مسجل دخول وأدمن
  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '')
  const { data: who, error: whoErr } = await admin.auth.getUser(token)
  if (whoErr || !who.user) return json({ error: 'لازم تسجل دخول' }, 401)
  const { data: me } = await admin.from('profiles').select('role').eq('id', who.user.id).maybeSingle()
  if (me?.role !== 'admin') return json({ error: 'الصفحة دي للأدمن بس' }, 403)

  const body = await req.json().catch(() => ({}))
  const { action } = body

  try {
    if (action === 'list') {
      const { data, error } = await admin.auth.admin.listUsers({ perPage: 200 })
      if (error) throw error
      const { data: profiles } = await admin.from('profiles').select('id, full_name, role')
      const byId = new Map((profiles || []).map((p) => [p.id, p]))
      return json({
        users: data.users.map((u) => ({
          id: u.id,
          email: u.email,
          full_name: byId.get(u.id)?.full_name || '',
          role: byId.get(u.id)?.role || 'staff',
          banned: Boolean(u.banned_until && new Date(u.banned_until) > new Date()),
          last_sign_in_at: u.last_sign_in_at,
          created_at: u.created_at,
        })),
      })
    }

    if (action === 'create') {
      const username = String(body.username || '').trim().toLowerCase()
      const password = String(body.password || '')
      const full_name = String(body.full_name || '').trim() || username
      if (!username) return json({ error: 'اكتب اسم المستخدم' }, 400)
      if (password.length < 6) return json({ error: 'كلمة السر لازم ٦ حروف على الأقل' }, 400)
      const email = username.includes('@') ? username : `${username}@${LOGIN_DOMAIN}`
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { full_name },
      })
      if (error) {
        if (/already|registered|exists/i.test(error.message)) return json({ error: 'اسم المستخدم ده موجود قبل كده' }, 400)
        throw error
      }
      await admin.from('profiles').upsert({ id: data.user.id, full_name, role: body.role === 'admin' ? 'admin' : 'staff' })
      return json({ ok: true })
    }

    const id = String(body.id || '')
    if (!id) return json({ error: 'مستخدم غير معروف' }, 400)
    const isSelf = id === who.user.id

    if (action === 'set_password') {
      if (String(body.password || '').length < 6) return json({ error: 'كلمة السر لازم ٦ حروف على الأقل' }, 400)
      const { error } = await admin.auth.admin.updateUserById(id, { password: body.password })
      if (error) throw error
      return json({ ok: true })
    }

    if (action === 'update') {
      const patch: Record<string, string> = {}
      if (typeof body.full_name === 'string') patch.full_name = body.full_name.trim()
      if (body.role === 'admin' || body.role === 'staff') {
        if (isSelf && body.role !== 'admin') return json({ error: 'مينفعش تشيل صلاحية الأدمن من نفسك' }, 400)
        patch.role = body.role
      }
      const { error } = await admin.from('profiles').update(patch).eq('id', id)
      if (error) throw error
      return json({ ok: true })
    }

    if (action === 'set_banned') {
      if (isSelf) return json({ error: 'مينفعش توقف حسابك أنت' }, 400)
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: body.banned ? '876000h' : 'none' })
      if (error) throw error
      return json({ ok: true })
    }

    if (action === 'delete') {
      if (isSelf) return json({ error: 'مينفعش تحذف حسابك أنت' }, 400)
      const { error } = await admin.auth.admin.deleteUser(id)
      if (error) throw error
      return json({ ok: true })
    }

    return json({ error: 'طلب غير معروف' }, 400)
  } catch (e) {
    return json({ error: (e as Error).message }, 500)
  }
})
