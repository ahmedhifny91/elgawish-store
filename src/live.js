// التحديث اللحظي: أي تعديل من أي مستخدم يظهر عند الباقيين على طول (Supabase Realtime)
import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

export const LIVE_TABLES = [
  'customers', 'materials', 'material_costs', 'stock_movements', 'purchase_invoices', 'purchase_costs',
  'products', 'product_materials', 'product_tools', 'product_inks', 'orders', 'order_items', 'payments', 'order_costs',
  'expenses', 'tools', 'order_tools', 'inks', 'ink_movements', 'order_inks', 'store_settings', 'activity_log',
]
const fire = t => window.dispatchEvent(new CustomEvent('db-change', { detail: t }))
let channel = null

export function startLive() {
  if (channel) return
  channel = supabase.channel('db-live')
  LIVE_TABLES.forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => fire(table)))
  channel.subscribe()
  document.addEventListener('visibilitychange', onVisible)
}
export function stopLive() {
  if (channel) { supabase.removeChannel(channel); channel = null }
  document.removeEventListener('visibilitychange', onVisible)
}
// لما الشاشة ترجع (بعد ما الموبايل كان مقفول) نحدّث كل حاجة علشان لو فاتنا تحديث
function onVisible() { if (document.visibilityState === 'visible') LIVE_TABLES.forEach(fire) }

export function useLive(tables, cb) {
  const ref = useRef(cb)
  ref.current = cb
  const key = tables.join(',')
  useEffect(() => {
    let t
    const list = key.split(',')
    const h = e => { if (list.includes(e.detail)) { clearTimeout(t); t = setTimeout(() => ref.current(), 400) } }
    window.addEventListener('db-change', h)
    return () => { window.removeEventListener('db-change', h); clearTimeout(t) }
  }, [key])
}
