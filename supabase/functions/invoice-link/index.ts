// Edge Function: يفتح فاتورة من لينك قصير (?c=CODE)
// بيرجّع لينك مؤقت (٥ دقايق) للملف الخاص، طالما اللينك القصير لسه صالح (٣٠ يوم)
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const code = new URL(req.url).searchParams.get('c') || ''
  if (!/^[A-Za-z0-9]{8,16}$/.test(code)) return json({ error: 'لينك غير صحيح' }, 400)

  let key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  try { key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || key } catch { /* legacy */ }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, key, { auth: { persistSession: false } })

  const { data: link } = await admin.from('invoice_links').select('path, expires_at, order_id').eq('code', code).maybeSingle()
  if (!link) return json({ error: 'الفاتورة دي مش موجودة' }, 404)
  if (new Date(link.expires_at) < new Date()) return json({ error: 'اللينك ده انتهت صلاحيته. اطلب من المحل يبعتلك الفاتورة تاني.' }, 410)

  const { data, error } = await admin.storage.from('invoices').createSignedUrl(link.path, 300)
  if (error) return json({ error: 'الفاتورة مش متاحة دلوقتي' }, 500)
  return json({ url: data.signedUrl, order_id: link.order_id })
})
