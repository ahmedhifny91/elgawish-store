import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { Modal } from './Modal.jsx'
import { parseNum, money, num, dbError } from './utils'
import { METHODS, PAY_KIND, shortDate } from './orderUtils'
import { orderCost } from './Orders.jsx'

export const EXPENSE_CATS = [
  { id: 'صيانة', icon: '🔧' },
  { id: 'إيجار', icon: '🏠' },
  { id: 'كهرباء ومياه وغاز', icon: '💡' },
  { id: 'إنترنت واتصالات', icon: '📶' },
  { id: 'توصيل ومواصلات', icon: '🛵' },
  { id: 'إعلانات وتسويق', icon: '📣' },
  { id: 'تغليف وحقائب', icon: '🎁' },
  { id: 'أدوات ومعدات', icon: '🧰' },
  { id: 'مرتبات وأجور', icon: '👷' },
  { id: 'أخرى', icon: '📌' },
]
const CAT_ICON = Object.fromEntries(EXPENSE_CATS.map(c => [c.id, c.icon]))
const PURCHASE_CAT = 'مشتريات خامات'

const iso = d => d.toISOString().slice(0, 10)
const ym = d => d.slice(0, 7)
const monthName = k => new Date(k + '-01T00:00:00').toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' })

function periodRange(p, custom) {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth()
  switch (p) {
    case 'month': return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))]
    case 'last': return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))]
    case '3m': return [iso(new Date(y, m - 2, 1)), iso(new Date(y, m + 1, 0))]
    case 'year': return [iso(new Date(y, 0, 1)), iso(new Date(y, 11, 31))]
    default: return [custom.from, custom.to]
  }
}
// التاريخ المحلي (مصر) من timestamp
const localDate = ts => new Date(ts).toLocaleDateString('en-CA')

export default function Accounts({ can }) {
  const canEdit = can('expenses.edit')
  const [period, setPeriod] = useState('month')
  const [custom, setCustom] = useState({ from: iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), to: iso(new Date()) })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [ledgerTab, setLedgerTab] = useState('all')
  const [editing, setEditing] = useState(null)
  const [from, to] = periodRange(period, custom)

  const load = useCallback(async (silent) => {
    if (silent !== true) setData(null)
    // نجيب من أول ٦ شهور فاتوا أو من أول الفترة (الأقدم) علشان التقرير الشهري
    const now = new Date()
    const sixAgo = iso(new Date(now.getFullYear(), now.getMonth() - 5, 1))
    const start = from < sixAgo ? from : sixAgo
    const endTs = new Date(to + 'T23:59:59').toISOString()
    const startTs = new Date(start + 'T00:00:00').toISOString()
    const [pay, inv, exp, ord] = await Promise.all([
      supabase.from('payments').select('id, order_id, kind, amount, method, paid_at').gte('paid_at', startTs).lte('paid_at', endTs),
      supabase.from('purchase_invoices').select('id, supplier, invoice_no, invoice_date, total').gte('invoice_date', start),
      supabase.from('expenses').select('*').gte('expense_date', start).order('expense_date', { ascending: false }),
      supabase.from('orders').select('id, customer_id, status, order_date, total, paid, delivery_fee, materials_used').neq('status', 'cancelled'),
    ])
    const err = pay.error || inv.error || exp.error || ord.error
    if (err) { setError(dbError(err)); setData({ payments: [], invoices: [], expenses: [], orders: [], costs: {}, customers: {} }); return }
    const custIds = [...new Set((ord.data || []).map(o => o.customer_id).filter(Boolean))]
    const [oc, cs] = await Promise.all([
      supabase.from('order_costs').select('*'),
      custIds.length ? supabase.from('customers').select('id, name').in('id', custIds) : { data: [] },
    ])
    setData({
      payments: pay.data || [], invoices: inv.data || [], expenses: exp.data || [], orders: ord.data || [],
      costs: Object.fromEntries((oc.data || []).map(c => [c.order_id, c])),
      customers: Object.fromEntries((cs.data || []).map(c => [c.id, c.name])),
    })
  }, [from, to])
  useEffect(() => { load() }, [load])
  useLive(['payments', 'purchase_invoices', 'expenses', 'orders', 'order_costs'], () => load(true))

  const calc = useMemo(() => {
    if (!data) return null
    const inRange = d => d >= from && d <= to
    const orderById = Object.fromEntries(data.orders.map(o => [o.id, o]))

    const ledger = [
      ...data.payments.map(p => ({
        key: 'p' + p.id, date: localDate(p.paid_at), sign: p.kind === 'refund' ? -1 : 1, amount: Number(p.amount),
        type: 'in', label: `${PAY_KIND[p.kind]} - طلب #${p.order_id}`, sub: [data.customers[orderById[p.order_id]?.customer_id], p.method].filter(Boolean).join(' · '),
        cat: p.kind === 'refund' ? 'استرجاع' : 'مبيعات',
      })),
      ...data.invoices.map(i => ({
        key: 'i' + i.id, date: i.invoice_date, sign: -1, amount: Number(i.total), type: 'out',
        label: `فاتورة مشتريات${i.supplier ? ' - ' + i.supplier : ''}`, sub: i.invoice_no ? `#${i.invoice_no}` : '', cat: PURCHASE_CAT,
      })),
      ...data.expenses.map(e => ({
        key: 'e' + e.id, date: e.expense_date, sign: -1, amount: Number(e.amount), type: 'out',
        label: `${CAT_ICON[e.category] || '📌'} ${e.category}`, sub: [e.note, e.method].filter(Boolean).join(' · '), cat: e.category, expense: e,
      })),
    ].sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key))

    const periodLedger = ledger.filter(l => inRange(l.date))
    const revenue = periodLedger.filter(l => l.type === 'in').reduce((s, l) => s + l.sign * l.amount, 0)
    const purchases = periodLedger.filter(l => l.cat === PURCHASE_CAT).reduce((s, l) => s + l.amount, 0)
    const other = periodLedger.filter(l => l.type === 'out' && l.cat !== PURCHASE_CAT).reduce((s, l) => s + l.amount, 0)
    const net = revenue - purchases - other

    const byCat = {}
    periodLedger.filter(l => l.type === 'out').forEach(l => { byCat[l.cat] = (byCat[l.cat] || 0) + l.amount })
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1])

    // ربح الأوردرات (حسب تاريخ الأوردر، للي خاماته اتصرفت)
    const periodOrders = data.orders.filter(o => inRange(o.order_date))
    const costed = periodOrders.filter(o => data.costs[o.id])
    const sales = costed.reduce((s, o) => s + Number(o.total) - Number(o.delivery_fee), 0)
    const ordersCost = costed.reduce((s, o) => s + orderCost(data.costs[o.id]), 0)
    const receivable = data.orders.reduce((s, o) => s + Math.max(Number(o.total) - Number(o.paid), 0), 0)

    // آخر ٦ شهور
    const months = []
    const now = new Date()
    for (let i = 5; i >= 0; i--) months.push(iso(new Date(now.getFullYear(), now.getMonth() - i, 1)).slice(0, 7))
    const monthly = months.map(k => {
      const ls = ledger.filter(l => ym(l.date) === k)
      const inn = ls.filter(l => l.type === 'in').reduce((s, l) => s + l.sign * l.amount, 0)
      const out = ls.filter(l => l.type === 'out').reduce((s, l) => s + l.amount, 0)
      return { k, inn, out, net: inn - out }
    })

    return { periodLedger, revenue, purchases, other, net, cats, sales, ordersCost, costedCount: costed.length, periodOrders: periodOrders.length, receivable, monthly }
  }, [data, from, to])

  function exportCsv() {
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = [['التاريخ', 'النوع', 'البيان', 'تفاصيل', 'التصنيف', 'وارد', 'صادر']]
    calc.periodLedger.forEach(l => rows.push([l.date, l.type === 'in' ? 'إيراد' : 'مصروف', l.label, l.sub, l.cat,
      l.type === 'in' && l.sign > 0 ? l.amount : '', l.type === 'out' || l.sign < 0 ? l.amount : '']))
    rows.push([], ['', '', 'الإيرادات', '', '', calc.revenue, ''], ['', '', 'المصروفات', '', '', '', calc.purchases + calc.other], ['', '', 'صافي الربح', '', '', calc.net, ''])
    const blob = new Blob(['﻿' + rows.map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `حسابات-الجاويش-${from}-${to}.csv`; a.click()
  }

  const maxMonth = calc ? Math.max(1, ...calc.monthly.map(m => Math.max(m.inn, m.out))) : 1
  const maxCat = calc?.cats[0]?.[1] || 1
  const shownLedger = calc ? calc.periodLedger.filter(l => ledgerTab === 'all' || l.type === ledgerTab) : []

  return (
    <div>
      <div className="page-head">
        <div><h1>الحسابات</h1><div className="muted">من {shortDate(from)} إلى {shortDate(to)}</div></div>
        <div className="actions">
          {calc && <button className="btn ghost" onClick={exportCsv}>تصدير Excel</button>}
          {canEdit && <button className="btn primary" onClick={() => setEditing('new')}>+ مصروف جديد</button>}
        </div>
      </div>

      <div className="filters">
        <div className="seg">
          {[['month', 'الشهر الحالي'], ['last', 'الشهر الماضي'], ['3m', 'آخر ٣ أشهر'], ['year', 'السنة الحالية'], ['custom', 'فترة مخصصة']].map(([k, l]) => (
            <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>
          ))}
        </div>
        {period === 'custom' && (
          <div className="inline">
            <input type="date" value={custom.from} onChange={e => setCustom({ ...custom, from: e.target.value })} />
            <input type="date" value={custom.to} onChange={e => setCustom({ ...custom, to: e.target.value })} />
          </div>
        )}
      </div>
      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}

      {!calc ? <div className="spinner" /> : (
        <div className="dash">
          <div className="kpis">
            <div className="kpi static"><div className="kpi-top"><span className="kpi-label">الإيرادات</span><span className="kpi-icon">💵</span></div>
              <div className="kpi-value">{money(calc.revenue)}</div><div className="kpi-sub">العربون والمبالغ المحصّلة</div></div>
            <div className="kpi static"><div className="kpi-top"><span className="kpi-label">المصروفات</span><span className="kpi-icon">🧾</span></div>
              <div className="kpi-value">{money(calc.purchases + calc.other)}</div><div className="kpi-sub">خامات {money(calc.purchases)} · أخرى {money(calc.other)}</div></div>
            <div className={'kpi static net ' + (calc.net >= 0 ? 'good' : 'bad')}><div className="kpi-top"><span className="kpi-label">صافي الربح</span><span className="kpi-icon">{calc.net >= 0 ? '📈' : '📉'}</span></div>
              <div className="kpi-value">{money(calc.net)}</div><div className="kpi-sub">{calc.net >= 0 ? '▲ ربح' : '▼ خسارة'} · الإيرادات − المصروفات</div></div>
            <div className="kpi static"><div className="kpi-top"><span className="kpi-label">مستحقات لدى العملاء</span><span className="kpi-icon">⏳</span></div>
              <div className="kpi-value">{money(calc.receivable)}</div><div className="kpi-sub">مبالغ متبقية على الطلبات لم تُحصَّل بعد</div></div>
          </div>

          <section className="card panel">
            <div className="panel-head"><h3>🏷️ ربحية الطلبات خلال الفترة</h3></div>
            {calc.costedCount === 0 ? <div className="panel-empty">لا توجد طلبات محسوبة التكلفة خلال هذه الفترة.</div> : (
              <div className="profit-strip">
                <div><span>مبيعات {calc.costedCount} طلب</span><b>{money(calc.sales)}</b></div>
                <div><span>تكلفة الخامات والمصنعية والأدوات</span><b>{money(calc.ordersCost)}</b></div>
                <div><span>ربح الطلبات</span><b className={calc.sales - calc.ordersCost >= 0 ? 'pos' : 'neg'}>{money(calc.sales - calc.ordersCost)}</b></div>
                <div><span>هامش الربح</span><b>{calc.sales > 0 ? num((calc.sales - calc.ordersCost) / calc.sales * 100, 0) + '%' : '—'}</b></div>
              </div>
            )}
            <div className="muted small">يمثّل هذا الربح التشغيلي (سعر البيع مطروحاً منه تكلفة الخامات والأدوات المستهلكة)، دون احتساب التوصيل والمصروفات الأخرى.</div>
          </section>

          <div className="dash-grid">
            <section className="card panel">
              <div className="panel-head"><h3>📅 آخر ٦ أشهر</h3></div>
              <div className="legend"><span><i className="sw in" />وارد</span><span><i className="sw out" />صادر</span></div>
              <div className="month-bars">
                {calc.monthly.map(m => (
                  <div key={m.k} className="mb-row" title={`${monthName(m.k)}: وارد ${money(m.inn)} · صادر ${money(m.out)} · صافي ${money(m.net)}`}>
                    <div className="mb-label">{new Date(m.k + '-01T00:00:00').toLocaleDateString('ar-EG', { month: 'short' })}</div>
                    <div className="mb-bars">
                      <div className="bar in" style={{ width: `${m.inn / maxMonth * 100}%` }} />
                      <div className="bar out" style={{ width: `${m.out / maxMonth * 100}%` }} />
                    </div>
                    <div className={'mb-net ' + (m.net >= 0 ? 'pos' : 'neg')}>{m.net >= 0 ? '▲' : '▼'} {money(Math.abs(m.net))}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="card panel">
              <div className="panel-head"><h3>🧾 المصروفات حسب البند</h3></div>
              {calc.cats.length === 0 ? <div className="panel-empty">لا توجد مصروفات خلال هذه الفترة</div> : (
                <div className="cat-bars">
                  {calc.cats.map(([c, v]) => (
                    <div key={c} className="cb-row">
                      <div className="cb-label">{c === PURCHASE_CAT ? '🧵' : CAT_ICON[c] || '📌'} {c}</div>
                      <div className="cb-track"><div className="cb-bar" style={{ width: `${v / maxCat * 100}%` }} /></div>
                      <div className="cb-val">{money(v)}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="card panel">
            <div className="panel-head">
              <h3>💰 الحركة النقدية</h3>
              <div className="seg">
                {[['all', 'الكل'], ['in', 'وارد'], ['out', 'صادر']].map(([k, l]) => <button key={k} className={ledgerTab === k ? 'on' : ''} onClick={() => setLedgerTab(k)}>{l}</button>)}
              </div>
            </div>
            {shownLedger.length === 0 ? <div className="panel-empty">لا توجد حركات خلال هذه الفترة</div> : (
              <ul className="panel-list">
                {shownLedger.map(l => (
                  <li key={l.key}>
                    <div className={'ledger-dot ' + (l.type === 'in' && l.sign > 0 ? 'in' : 'out')}>{l.type === 'in' && l.sign > 0 ? '↓' : '↑'}</div>
                    <div className="grow">
                      <div className="bold">{l.label}</div>
                      <div className="muted small">{shortDate(l.date)}{l.sub && ` · ${l.sub}`}</div>
                    </div>
                    <div className={'bold ' + (l.type === 'in' && l.sign > 0 ? 'pos' : 'neg')}>{l.type === 'in' && l.sign > 0 ? '+' : '−'}{money(l.amount)}</div>
                    {l.expense && canEdit && <button className="icon-btn sm" title="تعديل" onClick={() => setEditing(l.expense)}>✏️</button>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {editing && <ExpenseForm expense={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load() }} />}
    </div>
  )
}

function ExpenseForm({ expense, onClose, onDone }) {
  const isNew = !expense
  const [f, setF] = useState({
    category: expense?.category || 'صيانة', amount: expense ? String(Number(expense.amount)) : '',
    expense_date: expense?.expense_date || iso(new Date()), method: expense?.method || 'نقداً', note: expense?.note || '',
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const known = EXPENSE_CATS.some(c => c.id === f.category)
  const [customCat, setCustomCat] = useState(!isNew && !known)

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    const payload = { category: f.category.trim() || 'أخرى', amount: parseNum(f.amount), expense_date: f.expense_date, method: f.method, note: f.note.trim() || null }
    const { error } = isNew ? await supabase.from('expenses').insert(payload) : await supabase.from('expenses').update(payload).eq('id', expense.id)
    setBusy(false)
    if (error) setError(dbError(error)); else onDone()
  }
  async function remove() {
    const { error } = await supabase.from('expenses').delete().eq('id', expense.id)
    if (error) setError(dbError(error)); else onDone()
  }

  return (
    <Modal title={isNew ? 'مصروف جديد' : 'تعديل المصروف'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="field-label">بند المصروف</div>
        <div className="chips unit-chips">
          {EXPENSE_CATS.map(c => (
            <button type="button" key={c.id} className={'chip' + (!customCat && f.category === c.id ? ' on' : '')} onClick={() => { setCustomCat(false); setF({ ...f, category: c.id }) }}>{c.icon} {c.id}</button>
          ))}
          <button type="button" className={'chip' + (customCat ? ' on' : '')} onClick={() => { setCustomCat(true); setF({ ...f, category: '' }) }}>بند آخر…</button>
          {customCat && <input className="chip-input" value={f.category} onChange={e => setF({ ...f, category: e.target.value })} placeholder="أدخل البند" required autoFocus />}
        </div>
        <div className="three">
          <label>المبلغ *<input value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} inputMode="decimal" required autoFocus={!customCat} /></label>
          <label>التاريخ<input type="date" value={f.expense_date} onChange={e => setF({ ...f, expense_date: e.target.value })} required /></label>
          <label>طريقة الدفع<select value={f.method} onChange={e => setF({ ...f, method: e.target.value })}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
        </div>
        <label>التفاصيل<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="مثال: صيانة الماكينة، إعلان على فيسبوك…" /></label>
        <div className="muted small">لا تُسجَّل مشتريات الخامات هنا، إذ تُحتسب تلقائياً من فواتير المشتريات.</div>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy || !(parseNum(f.amount) > 0)}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
          {!isNew && <button type="button" className="btn ghost danger-text" onClick={remove} style={{ marginInlineEnd: 'auto' }}>حذف</button>}
        </div>
      </form>
    </Modal>
  )
}
