// Edge Function: إدارة المستخدمين والصلاحيات
// المالك عنده كل الصلاحيات. أي مستخدم عنده صلاحية users.manage يقدر يدير الموظفين، بس مايقدرش يلمس المالك
// ولا يدّي صلاحية هو نفسه معندوش.
import { createClient } from 'npm:@supabase/supabase-js@2'

const LOGIN_DOMAIN = 'elgawish.app'
const ALL_PERMS = [
  'customers.view', 'customers.edit', 'customers.delete', 'customers.export',
  'materials.view', 'materials.edit', 'materials.cost',
  'orders.view', 'orders.edit', 'orders.delete', 'payments.record', 'invoices.print',
  'accounts.view', 'expenses.edit',
  'users.manage',
]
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

  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '')
  const { data: who, error: whoErr } = await admin.auth.getUser(token)
  if (whoErr || !who.user) return json({ error: 'يجب تسجيل الدخول أولاً' }, 401)
  const { data: me } = await admin.from('profiles').select('is_owner, permissions').eq('id', who.user.id).maybeSingle()
  const iAmOwner = Boolean(me?.is_owner)
  const myPerms: string[] = iAmOwner ? ALL_PERMS : (me?.permissions || [])
  if (!myPerms.includes('users.manage')) return json({ error: 'هذه الصفحة متاحة للمالك أو لمن لديه صلاحية إدارة المستخدمين' }, 403)

  // صلاحيات مسموح أديها: المالك أي حاجة، غيره اللي عنده بس
  const cleanPerms = (list: unknown) =>
    [...new Set((Array.isArray(list) ? list : []).map(String))].filter((p) => ALL_PERMS.includes(p) && myPerms.includes(p))

  const body = await req.json().catch(() => ({}))
  const { action } = body

  try {
    if (action === 'list') {
      const { data, error } = await admin.auth.admin.listUsers({ perPage: 200 })
      if (error) throw error
      const { data: profiles } = await admin.from('profiles').select('id, full_name, job_title, permissions, is_owner')
      const byId = new Map((profiles || []).map((p) => [p.id, p]))
      return json({
        users: data.users.map((u) => {
          const p = byId.get(u.id)
          return {
            id: u.id,
            email: u.email,
            full_name: p?.full_name || '',
            job_title: p?.job_title || '',
            permissions: p?.is_owner ? ALL_PERMS : (p?.permissions || []),
            is_owner: Boolean(p?.is_owner),
            banned: Boolean(u.banned_until && new Date(u.banned_until) > new Date()),
            last_sign_in_at: u.last_sign_in_at,
            created_at: u.created_at,
          }
        }).sort((a, b) => Number(b.is_owner) - Number(a.is_owner) || a.created_at.localeCompare(b.created_at)),
      })
    }

    if (action === 'create') {
      const username = String(body.username || '').trim().toLowerCase()
      const password = String(body.password || '')
      const full_name = String(body.full_name || '').trim() || username
      if (!username) return json({ error: 'يرجى إدخال اسم المستخدم' }, 400)
      if (password.length < 6) return json({ error: 'يجب ألا تقل كلمة المرور عن ٦ أحرف' }, 400)
      const email = username.includes('@') ? username : `${username}@${LOGIN_DOMAIN}`
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { full_name },
      })
      if (error) {
        if (/already|registered|exists/i.test(error.message)) return json({ error: 'اسم المستخدم مسجّل مسبقاً' }, 400)
        throw error
      }
      const { error: pErr } = await admin.from('profiles').upsert({
        id: data.user.id, full_name,
        job_title: String(body.job_title || 'موظف').trim(),
        permissions: cleanPerms(body.permissions),
      })
      if (pErr) throw pErr
      return json({ ok: true })
    }

    const id = String(body.id || '')
    if (!id) return json({ error: 'مستخدم غير معروف' }, 400)
    const { data: target } = await admin.from('profiles').select('is_owner').eq('id', id).maybeSingle()
    const isSelf = id === who.user.id
    if (target?.is_owner && !iAmOwner) return json({ error: 'لا يمكن تعديل حساب المالك إلا بواسطته' }, 403)

    if (action === 'set_password') {
      if (String(body.password || '').length < 6) return json({ error: 'يجب ألا تقل كلمة المرور عن ٦ أحرف' }, 400)
      const { error } = await admin.auth.admin.updateUserById(id, { password: body.password })
      if (error) throw error
      return json({ ok: true })
    }

    if (action === 'update') {
      const patch: Record<string, unknown> = {}
      if (typeof body.full_name === 'string') patch.full_name = body.full_name.trim()
      if (typeof body.job_title === 'string' && !target?.is_owner) patch.job_title = body.job_title.trim()
      if (Array.isArray(body.permissions) && !target?.is_owner) {
        if (isSelf) return json({ error: 'لا يمكنك تعديل صلاحياتك بنفسك' }, 400)
        patch.permissions = cleanPerms(body.permissions)
      }
      const { error } = await admin.from('profiles').update(patch).eq('id', id)
      if (error) throw error
      return json({ ok: true })
    }

    if (action === 'set_banned' || action === 'delete') {
      if (isSelf) return json({ error: 'لا يمكن تنفيذ هذا الإجراء على حسابك' }, 400)
      if (target?.is_owner) return json({ error: 'لا يمكن إيقاف حساب المالك أو حذفه' }, 400)
      const { error } = action === 'delete'
        ? await admin.auth.admin.deleteUser(id)
        : await admin.auth.admin.updateUserById(id, { ban_duration: body.banned ? '876000h' : 'none' })
      if (error) throw error
      return json({ ok: true })
    }

    return json({ error: 'طلب غير معروف' }, 400)
  } catch (e) {
    return json({ error: (e as Error).message }, 500)
  }
})
