import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { money, num } from './utils'

const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString() }

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'صباح الخير' : 'مساء الخير'
}

export default function Dashboard({ me, can, go }) {
  const [d, setD] = useState(null)

  useEffect(() => {
    (async () => {
      const out = {}
      const jobs = []
      if (can('customers.view')) {
        jobs.push(supabase.from('customers').select('id', { count: 'exact', head: true }).then(r => { out.customers = r.count ?? 0 }))
        jobs.push(supabase.from('customers').select('id', { count: 'exact', head: true }).gte('created_at', monthStart()).then(r => { out.newCustomers = r.count ?? 0 }))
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
  }, [])

  const today = new Date().toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  if (!d) return <div className="spinner" />

  const mats = d.materials || []
  const low = mats.filter(m => Number(m.min_quantity) > 0 && Number(m.quantity) <= Number(m.min_quantity))
    .sort((a, b) => Number(a.quantity) / Number(a.min_quantity) - Number(b.quantity) / Number(b.min_quantity))
  const stockValue = mats.reduce((s, m) => s + Number(m.quantity) * (d.costs?.[m.id] || 0), 0)
  const thisMonth = new Date().toISOString().slice(0, 7)
  const monthPurchases = (d.invoices || []).filter(i => i.invoice_date?.slice(0, 7) === thisMonth)
  const monthPurchasesTotal = monthPurchases.reduce((s, i) => s + Number(i.total), 0)

  const tiles = [
    can('customers.view') && { icon: '👥', label: 'العملاء', value: num(d.customers, 0), sub: `+${num(d.newCustomers, 0)} الشهر ده`, to: 'customers' },
    can('orders.view') && { icon: '📦', label: 'الأوردرات', value: '—', sub: 'هتشتغل في الخطوة الجاية', to: null, soon: true },
    can('materials.view') && { icon: '🧵', label: 'الخامات', value: num(mats.length, 0), sub: low.length ? `⚠️ ${low.length} قربت تخلص` : '✓ المخزن تمام', warn: low.length > 0, to: 'materials' },
    can('materials.view') && { icon: '🏷️', label: 'المنتجات', value: num(d.products, 0), sub: 'منتج متسعّر', to: 'products' },
    can('materials.cost') && { icon: '💼', label: 'قيمة المخزن', value: money(stockValue), sub: 'بسعر التكلفة', to: 'materials' },
    can('materials.cost') && { icon: '🧾', label: 'مشتريات الشهر', value: money(monthPurchasesTotal), sub: `${monthPurchases.length} فاتورة`, to: 'purchases' },
  ].filter(Boolean)

  const actions = [
    can('customers.edit') && { label: '+ عميل جديد', to: 'customers' },
    can('materials.edit') && { label: '+ فاتورة مشتريات', to: 'purchases' },
    can('materials.edit') && { label: '+ خامة', to: 'materials' },
    can('materials.edit') && { label: '+ منتج', to: 'products' },
  ].filter(Boolean)

  return (
    <div className="dash">
      <div className="dash-hero">
        <div>
          <div className="dash-date">{today}</div>
          <h1>{greeting()} يا {me.full_name} 👋</h1>
          <div className="dash-sub">ده ملخص الجاويش النهارده</div>
        </div>
        {actions.length > 0 && (
          <div className="dash-actions">
            {actions.map(a => <button key={a.label} className="btn hero-btn" onClick={() => go(a.to)}>{a.label}</button>)}
          </div>
        )}
      </div>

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
            <div className="panel-head"><h3>⚠️ خامات محتاجة تتشري</h3><button className="link" onClick={() => go('materials')}>كل الخامات ←</button></div>
            {low.length === 0 ? <div className="panel-empty">✓ مفيش خامات ناقصة</div> : (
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
                        <div className="muted">الحد {num(m.min_quantity, 2)}</div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        {can('orders.view') && (
          <section className="card panel soon-panel">
            <div className="panel-head"><h3>📦 الأوردرات والإيرادات</h3></div>
            <div className="panel-empty">هنا هيظهر: أوردرات النهارده، العرابين المستحقة، الأوردرات الجاهزة للتسليم، وإيرادات الشهر. جاية في الخطوة ٣.</div>
          </section>
        )}
      </div>
    </div>
  )
}
