import { money, num } from './utils'

export const STATUSES = [
  { id: 'booked', label: 'قيد الحجز', icon: '📝' },
  { id: 'in_progress', label: 'قيد التنفيذ', icon: '🛠️' },
  { id: 'ready', label: 'جاهز للتسليم', icon: '✅' },
  { id: 'out_for_delivery', label: 'مع مندوب التوصيل', icon: '🛵' },
  { id: 'delivered', label: 'تم التسليم', icon: '🎉' },
  { id: 'cancelled', label: 'ملغى', icon: '✖' },
]
export const STATUS = Object.fromEntries(STATUSES.map(s => [s.id, s]))
export const FLOW = ['booked', 'in_progress', 'ready', 'out_for_delivery', 'delivered']

export const METHODS = ['نقداً', 'فودافون كاش', 'إنستاباي', 'تحويل بنكي']
export const PAY_KIND = { deposit: 'عربون', balance: 'سداد المتبقي', refund: 'استرجاع' }

export const remaining = o => Math.max(Number(o.total) - Number(o.paid), 0)

export function isOverdue(o) {
  if (!o.due_date || ['delivered', 'cancelled'].includes(o.status)) return false
  return o.due_date < new Date().toISOString().slice(0, 10)
}

export function shortDate(d) {
  if (!d) return ''
  return new Date(d + (d.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function whatsappInvoiceText(o, items, customer, settings) {
  const lines = [
    `أهلاً ${customer?.name || ''} 🤍`,
    `دي فاتورة أوردرك رقم #${o.id} من ${settings?.store_name || 'الجاويش'}`,
    '',
    ...items.map(i => `• ${i.description} × ${num(i.quantity)} = ${money(i.line_total)}`),
    '',
  ]
  if (Number(o.delivery_fee) > 0) lines.push(`التوصيل: ${money(o.delivery_fee)}`)
  if (Number(o.discount) > 0) lines.push(`الخصم: -${money(o.discount)}`)
  lines.push(`الإجمالي: ${money(o.total)}`)
  lines.push(`المدفوع: ${money(o.paid)}`)
  if (remaining(o) > 0) lines.push(`الباقي: ${money(remaining(o))}`)
  if (o.due_date) lines.push(`ميعاد التسليم: ${shortDate(o.due_date)}`)
  if (settings?.invoice_footer) lines.push('', settings.invoice_footer)
  return lines.join('\n')
}
