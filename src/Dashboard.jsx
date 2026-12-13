import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { pushState, enablePush } from './push'
import { money, num } from './utils'
import { STATUS, remaining, isOverdue, shortDate } from './orderUtils'

const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString() }

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'صباح الخير' : 'مساء الخير'
}

export default function Dashboard({ me, can, go }) {
  const [d, setD] = useState(null)
  const [tick, setTick] = useState(0)
  useLive(['customers', 'orders', 'payments', 'expenses', 'purchase_invoices', 'materials', 'material_costs', 'products'], () => setTick(t => t + 1))

  useEffect(() => {
    (async () => {
      const out = {}
      const jobs = []
      if (can('customers.view')) {
        jobs.push(supabase.from('customers').select('id', { count: 'exact', head: true }).then(r => { out.customers = r.count ?? 0 }))
        jobs.push(supabase.from('customers').select('id', { count: 'exact', head: true }).gte('created_at', monthStart()).then(r => { out.newCustomers = r.count ?? 0 }))
      }
      if (can('orders.view')) {
        jobs.push(supabase.from('orders').select('id, customer_id, status, due_date, total, paid, delivery_method')
          .not('status', 'in', '(delivered,cancelled)').order('due_date', { ascending: true, nullsFirst: false }).then(async r => {
            out.orders = r.data || []
            const ids = [...new Set(out.orders.map(o => o.customer_id).filter(Boolean))]
            if (ids.length) {
              const { data } = await supabase.from('customers').select('id, name').in('id', ids)
              out.custNames = Object.fromEntries((data || []).map(c => [c.id, c.name]))
            }
          }))
        jobs.push(supabase.from('orders').select('id', { count: 'exact', head: true }).gte('order_date', monthStart().slice(0, 10)).neq('status', 'cancelled').then(r => { out.monthOrders = r.count ?? 0 }))
        jobs.push(supabase.from('payments').select('amount, kind').gte('paid_at', monthStart()).then(r => {
          out.monthIn = (r.data || []).reduce((s, p) => s + (p.kind === 'refund' ? -1 : 1) * Number(p.amount), 0)
        }))
      }
      if (can('accounts.view')) {
        const ms = monthStart().slice(0, 10)
        jobs.push(supabase.from('expenses').select('amount').gte('expense_date', ms).then(r => { out.monthExpenses = (r.data || []).reduce((s, e) => s + Number(e.amount), 0) }))
        jobs.push(supabase.from('purchase_invoices').select('total').gte('invoice_date', ms).then(r => { out.monthPurch = (r.data || []).reduce((s, e) => s + Number(e.total), 0) }))
      }
      if (can('materials.view')) {
        jobs.push(supabase.from('materials').select('id, name, unit, quantity, min_quantity, category').eq('active', true).then(r => { out.materials = r.data || [] }))
        jobs.push(supabase.from('products').select('id', { count: 'exact', head: true }).eq('active', true).then(r => { out.products = r.count ?? 0 }))
      }
      if (can('materials.cost')) {
        jobs.push(supabase.from('material_costs').select('material_id, avg_cost').then(r => { out.costs = Object.fromEntries((r.data || []).map(c => [c.material_id, Number(c.avg_cost)])) }))
        jobs.push(supabase.from('purchase_invoices').select('id, supplier, invoice_no, invoice_date, total').order('invoice_date', { ascending: false }).order('id', { ascending: false }).limit(50)
          .then(r => { out.invoices = r.data || [] }))
      }
      await Promise.all(jobs)
      setD(out)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]) // eslint-disable-line react-hooks/exhaustive-deps

  const today = new Date().toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  if (!d) return <div className="spinner" />

  const mats = d.materials || []
  const low = mats.filter(m => Number(m.min_quantity) > 0 && Number(m.quantity) <= Number(m.min_quantity))
    .sort((a, b) => Number(a.quantity) / Number(a.min_quantity) - Number(b.quantity) / Number(b.min_quantity))
  const stockValue = mats.reduce((s, m) => s + Number(m.quantity) * (d.costs?.[m.id] || 0), 0)
  const thisMonth = new Date().toISOString().slice(0, 7)
  const monthPurchases = (d.invoices || []).filter(i => i.invoice_date?.slice(0, 7) === thisMonth)
  const monthPurchasesTotal = monthPurchases.reduce((s, i) => s + Number(i.total), 0)

  const orders = d.orders || []
  const overdue = orders.filter(isOverdue)
  const toCollect = orders.reduce((s, o) => s + remaining(o), 0)
  const todayStr = new Date().toISOString().slice(0, 10)
  const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)
  const followUp = orders.filter(o => isOverdue(o) || o.status === 'ready' || (o.due_date && o.due_date <= soon))

  const tiles = [
    can('customers.view') && { icon: '👥', label: 'العملاء', value: num(d.customers, 0), sub: `+${num(d.newCustomers, 0)} هذا الشهر`, to: 'customers' },
    can('orders.view') && { icon: '📦', label: 'طلبات جارية', value: num(orders.length, 0), sub: overdue.length ? `⏰ ${overdue.length} متأخر` : `${num(d.monthOrders, 0)} طلب هذا الشهر`, warn: overdue.length > 0, to: 'orders' },
    can('orders.view') && { icon: '💵', label: 'مستحقات التحصيل', value: money(toCollect), sub: 'المتبقي على الطلبات', to: 'orders' },
    can('accounts.view') && { icon: '📈', label: 'تحصيلات الشهر', value: money(d.monthIn || 0), sub: 'العربون وسداد المتبقي', to: 'accounts' },
    can('accounts.view') && (() => { const net = (d.monthIn || 0) - (d.monthPurch || 0) - (d.monthExpenses || 0)
      return { icon: net >= 0 ? '💰' : '📉', label: 'صافي ربح الشهر', value: money(net), sub: net >= 0 ? '▲ الإيرادات − المصروفات' : '▼ المصروفات تتجاوز الإيرادات', warn: net < 0, to: 'accounts' } })(),
    can('materials.view') && { icon: '🧵', label: 'الخامات', value: num(mats.length, 0), sub: low.length ? `⚠️ ${low.length} على وشك النفاد` : '✓ المخزون كافٍ', warn: low.length > 0, to: 'materials' },
    can('materials.view') && { icon: '🏷️', label: 'المنتجات', value: num(d.products, 0), sub: 'منتج مسعّر', to: 'products' },
    can('materials.cost') && { icon: '💼', label: 'قيمة المخزون', value: money(stockValue), sub: 'بسعر التكلفة', to: 'materials' },
    can('materials.cost') && { icon: '🧾', label: 'مشتريات الشهر', value: money(monthPurchasesTotal), sub: `${monthPurchases.length} فاتورة`, to: 'purchases' },
  ].filter(Boolean)

  const actions = [
    can('orders.edit') && { label: '+ طلب جديد', to: 'new-order' },
    can('customers.edit') && { label: '+ عميل جديد', to: 'customers' },
    can('materials.edit') && { label: '+ فاتورة مشتريات', to: 'purchases' },
    can('materials.edit') && { label: '+ خامة جديدة', to: 'materials' },
    can('materials.edit') && { label: '+ منتج جديد', to: 'products' },
  ].filter(Boolean)

  return (
    <div className="dash">
      <div className="dash-hero">
        <div>
          <div className="dash-date">{today}</div>
          <h1>{greeting()}، {me.full_name} 👋</h1>
          <div className="dash-sub">ملخص أداء الجاويش اليوم</div>
        </div>
        {actions.length > 0 && (
          <div className="dash-actions">
            {actions.map(a => <button key={a.label} className="btn hero-btn" onClick={() => go(a.to)}>{a.label}</button>)}
          </div>
        )}
      </div>

      <PushBanner />

      <div className="kpis">
        {tiles.map(t => (
          <button key={t.label} className={'kpi' + (t.soon ? ' soon-tile' : '')} onClick={() => t.to && go(t.to)} disabled={!t.to}>
            <div className="kpi-top"><span className="kpi-label">{t.label}</span><span className="kpi-icon">{t.icon}</span></div>
            <div className="kpi-value">{t.value}</div>
            <div className={'kpi-sub' + (t.warn ? ' warn-inline' : '')}>{t.sub}</div>
          </button>
        ))}
      </div>

      <div className="dash-grid">
        {can('materials.view') && (
          <section className="card panel">
            <div className="panel-head"><h3>⚠️ خامات تحتاج إلى إعادة شراء</h3><button className="link" onClick={() => go('materials')}>جميع الخامات ←</button></div>
            {low.length === 0 ? <div className="panel-empty">✓ لا توجد خامات ناقصة</div> : (
              <ul className="panel-list">
                {low.slice(0, 6).map(m => {
                  const pct = Math.max(0, Math.min(100, Number(m.quantity) / Number(m.min_quantity) * 100))
                  return (
                    <li key={m.id}>
                      <div className="grow">
                        <div className="bold">{m.name}</div>
                        <div className="meter"><span style={{ width: `${pct}%` }} /></div>
                      </div>
                      <div className="small left">
                        <b>{num(m.quantity, 2)}</b> {m.unit}
                        <div className="muted">الحد الأدنى {num(m.min_quantity, 2)}</div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        {can('orders.view') && (
          <section className="card panel">
            <div className="panel-head"><h3>📦 طلبات تحتاج إلى متابعة</h3><button className="link" onClick={() => go('orders')}>جميع الطلبات ←</button></div>
            {followUp.length === 0 ? <div className="panel-empty">✓ لا توجد طلبات متأخرة أو قريبة الموعد</div> : (
              <ul className="panel-list">
                {followUp.slice(0, 7).map(o => (
                  <li key={o.id}>
                    <span className="order-no sm">#{o.id}</span>
                    <div className="grow">
                      <div className="bold">{d.custNames?.[o.customer_id] || 'بدون عميل'}</div>
                      <div className="small">
                        <span className={'status s-' + o.status} style={{ marginInlineStart: 0 }}>{STATUS[o.status].icon} {STATUS[o.status].label}</span>
                        {o.due_date && <span className={isOverdue(o) ? 'neg bold' : 'muted'}> {isOverdue(o) ? '⏰ متأخر' : o.due_date === todayStr ? '📅 اليوم' : '📅 ' + shortDate(o.due_date)}</span>}
                      </div>
                    </div>
                    {remaining(o) > 0 && <div className="small warn-inline">متبقٍ {money(remaining(o))}</div>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

function PushBanner() {
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { pushState().then(setState) }, [])
  if (!state || state === 'on' || state === 'unsupported' || sessionStorage.getItem('elg_push_hide')) return null
  async function on() {
    setBusy(true); setMsg('')
    try { await enablePush(); setState('on') }
    catch { setMsg('لم يتم التفعيل. تأكد من السماح بالإشعارات لهذا التطبيق من إعدادات الجهاز.') }
    setBusy(false)
  }
  return (
    <div className="push-banner">
      <span className="push-ic">🔔</span>
      <div className="grow">
        <div className="bold">تفعيل الإشعارات على هذا الجهاز</div>
        <div className="muted small">
          {state === 'needs-install' ? 'على الآيفون: ثبّت التطبيق أولاً من زر المشاركة ← "إضافة إلى الشاشة الرئيسية"، ثم افتحه من الأيقونة وفعّل الإشعارات.'
            : state === 'denied' ? 'الإشعارات محظورة لهذا الموقع. يمكنك السماح بها من إعدادات المتصفح أو التطبيق.'
            : 'تنبيهات فورية بالطلبات الجديدة وتغيير حالاتها والمنتجات والدفعات، وتذكير يومي بمواعيد التسليم.'}
        </div>
        {msg && <div className="small neg">{msg}</div>}
      </div>
      {state === 'off' && <button className="btn primary small" disabled={busy} onClick={on}>{busy ? 'جارٍ…' : 'تفعيل'}</button>}
      <button className="icon-btn sm" title="إخفاء" onClick={() => { sessionStorage.setItem('elg_push_hide', '1'); setState('on') }}>✕</button>
    </div>
  )
}
