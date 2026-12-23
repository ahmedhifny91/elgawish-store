import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { Modal } from './Modal.jsx'
import Invoice from './Invoice.jsx'
import { localDate, parseNum, num, money, normalizePhone, dbError } from './utils'
import { STATUSES, STATUS, FLOW, METHODS, PAY_KIND, remaining, isOverdue, shortDate } from './orderUtils'

const todayStr = () => new Date().toLocaleDateString('en-CA')

const TABS = [
  { id: 'active', label: 'الجارية' },
  ...STATUSES.map(s => ({ id: s.id, label: `${s.icon} ${s.label}` })),
  { id: 'all', label: 'الكل' },
]

export default function Orders({ can, openNew = false }) {
  const [orders, setOrders] = useState([])
  const [customers, setCustomers] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('active')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(openNew ? 'new' : null)
  const [viewing, setViewing] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('orders').select('*').order('id', { ascending: false }).limit(500)
    if (error) setError(dbError(error))
    setOrders(data || [])
    const ids = [...new Set((data || []).map(o => o.customer_id).filter(Boolean))]
    if (ids.length) {
      const { data: cs } = await supabase.from('customers').select('id, name, phone, address, city').in('id', ids)
      setCustomers(Object.fromEntries((cs || []).map(c => [c.id, c])))
    }
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])
  useLive(['orders', 'customers', 'payments', 'order_items'], load)

  const counts = useMemo(() => {
    const c = { all: orders.length, active: 0 }
    orders.forEach(o => { c[o.status] = (c[o.status] || 0) + 1; if (!['delivered', 'cancelled'].includes(o.status)) c.active++ })
    return c
  }, [orders])

  const filtered = orders.filter(o => {
    if (tab === 'active' && ['delivered', 'cancelled'].includes(o.status)) return false
    if (!['active', 'all'].includes(tab) && o.status !== tab) return false
    const t = q.trim()
    if (!t) return true
    const c = customers[o.customer_id]
    return String(o.id).includes(t) || c?.name?.includes(t) || c?.phone?.includes(normalizePhone(t) || t)
  }).sort((a, b) => tab === 'active'
    ? (a.due_date || '9999').localeCompare(b.due_date || '9999') || a.id - b.id
    : b.id - a.id)

  const openOrder = viewing ? orders.find(o => o.id === viewing) : null

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>الطلبات</h1>
          <div className="muted">{counts.active} طلب جارٍ · مستحقات التحصيل {money(orders.filter(o => o.status !== 'cancelled').reduce((s, o) => s + remaining(o), 0))}</div>
        </div>
        {can('orders.edit') && <div className="actions"><button className="btn primary" onClick={() => setEditing('new')}>+ طلب جديد</button></div>}
      </div>

      <div className="tabs" style={{ marginBottom: 10 }}>
        {TABS.map(t => (
          <button key={t.id} className={'tab' + (tab === t.id ? ' on' : '')} onClick={() => setTab(t.id)}>
            {t.label} <span className="tab-count">{counts[t.id] || 0}</span>
          </button>
        ))}
      </div>
      <input className="search" placeholder="ابحث برقم الطلب أو اسم العميل أو رقم الهاتف…" value={q} onChange={e => setQ(e.target.value)} />
      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}

      {loading ? <div className="spinner" /> : filtered.length === 0 ? (
        <div className="card empty"><div className="big-icon">📦</div><p className="muted">{orders.length ? 'لا توجد طلبات هنا' : 'لا توجد طلبات بعد. ابدأ بإضافة أول طلب.'}</p></div>
      ) : (
        <div className="list">
          {filtered.map(o => {
            const c = customers[o.customer_id]
            const rem = remaining(o)
            return (
              <button key={o.id} className="card row clickable order-row" onClick={() => setViewing(o.id)}>
                <div className="order-no">#{o.id}</div>
                <div className="grow">
                  <div className="bold">{c?.name || 'بدون عميل'} <span className={'status s-' + o.status}>{STATUS[o.status].icon} {STATUS[o.status].label}</span></div>
                  <div className="muted small">
                    📥 {shortDate(o.order_date)} · {o.due_date ? <span className={isOverdue(o) ? 'neg bold' : ''}>{isOverdue(o) ? '⏰ متأخر · ' : '📅 '}التسليم {shortDate(o.due_date)}</span> : 'بدون موعد تسليم'}
                    {o.delivery_method === 'pickup' ? ' · استلام من المتجر' : ' · توصيل'}
                  </div>
                </div>
                <div className="left">
                  <div className="bold">{money(o.total)}</div>
                  {o.status !== 'cancelled' && (rem > 0
                    ? <div className="small warn-inline">متبقٍ {money(rem)}</div>
                    : <div className="small pos">✓ مسدَّد</div>)}
                </div>
              </button>
            )
          })}
        </div>
      )}

      {editing && <OrderForm order={editing === 'new' ? null : editing} can={can}
        onClose={() => setEditing(null)}
        onSaved={id => { setEditing(null); load(); setViewing(id) }} />}
      {openOrder && !editing && <OrderView order={openOrder} customer={customers[openOrder.customer_id]} can={can}
        onClose={() => setViewing(null)} onChanged={load}
        onEdit={() => setEditing(openOrder)} />}
    </div>
  )
}

// بصمة الأصناف والكميات لمعرفة هل تغيّرت
const itemsKey = its => its.map(i => `${i.product_id}:${parseNum(i.quantity)}`).sort().join('|')

/* ============================== أوردر جديد / تعديل ============================== */

function OrderForm({ order, can, onClose, onSaved }) {
  const isNew = !order
  const itemsLocked = order?.materials_used
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [prices, setPrices] = useState({})
  const [unitCosts, setUnitCosts] = useState({}) // تكلفة القطعة الكاملة (لمن يملك صلاحية التكلفة)
  const [origItems, setOrigItems] = useState('')
  const [custQ, setCustQ] = useState('')
  const [customerId, setCustomerId] = useState(order?.customer_id || null)
  const [newCust, setNewCust] = useState(null) // {name, phone}
  const [items, setItems] = useState([])
  const [prodTab, setProdTab] = useState('')
  const [f, setF] = useState({
    order_date: order?.order_date || todayStr(), due_date: order?.due_date || '', delivery_method: order?.delivery_method || 'delivery',
    delivery_address: order?.delivery_address || '', delivery_fee: order?.delivery_fee ?? '',
    discount: order?.discount ?? '', notes: order?.notes || '',
  })
  const [dep, setDep] = useState({ amount: '', method: 'نقداً' })
  const [old, setOld] = useState({ status: 'delivered', deduct: false })
  const isOld = isNew && f.order_date && f.order_date < todayStr()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    (async () => {
      const [c, p, pr] = await Promise.all([
        supabase.from('customers').select('id, name, phone, address, city').order('name'),
        supabase.from('products').select('id, name, category, active').eq('active', true).order('name'),
        supabase.rpc('product_prices'),
      ])
      setCustomers(c.data || []); setProducts(p.data || [])
      setPrices(Object.fromEntries((pr.data || []).map(x => [x.product_id, Number(x.price)])))
      if (can('materials.cost')) {
        const { data } = await supabase.rpc('product_costs')
        setUnitCosts(Object.fromEntries((data || []).map(x => [x.product_id, Number(x.total_cost)])))
      }
      if (order) {
        const { data } = await supabase.from('order_items').select('*').eq('order_id', order.id).order('id')
        setOrigItems(itemsKey(data || []))
        setItems((data || []).map(i => ({ key: i.id, product_id: i.product_id, description: i.description, quantity: String(Number(i.quantity)), unit_price: String(Number(i.unit_price)), notes: i.notes || '' })))
      }
    })()
  }, [order]) // eslint-disable-line react-hooks/exhaustive-deps

  const customer = customers.find(c => c.id === customerId)
  const custMatches = custQ.trim()
    ? customers.filter(c => c.name.includes(custQ.trim()) || c.phone.includes(normalizePhone(custQ) || custQ.trim())).slice(0, 6)
    : []

  const cats = [...new Set(products.map(p => p.category || 'بدون تصنيف'))].sort()
  const curTab = cats.includes(prodTab) ? prodTab : cats[0]
  const addProduct = p => setItems(its => {
    const ex = its.find(i => i.product_id === p.id)
    if (ex) return its.map(i => i === ex ? { ...i, quantity: String((parseNum(i.quantity) || 0) + 1) } : i)
    return [...its, { key: Math.random(), product_id: p.id, description: p.name, quantity: '1', unit_price: String(prices[p.id] ?? ''), notes: '' }]
  })
  const addCustom = () => setItems(its => [...its, { key: Math.random(), product_id: null, description: '', quantity: '1', unit_price: '', notes: '' }])
  const upd = (key, patch) => setItems(its => its.map(i => i.key === key ? { ...i, ...patch } : i))

  const subtotal = items.reduce((s, i) => s + (parseNum(i.quantity) || 0) * (parseNum(i.unit_price) || 0), 0)
  const fee = f.delivery_method === 'delivery' ? (parseNum(f.delivery_fee) || 0) : 0
  const total = Math.max(subtotal + fee - (parseNum(f.discount) || 0), 0)
  const itemsCost = items.reduce((s, i) => s + (parseNum(i.quantity) || 0) * (unitCosts[i.product_id] || 0), 0)
  const hasCustom = items.some(i => !i.product_id)
  const depAmount = parseNum(dep.amount) || 0

  async function save(e) {
    e.preventDefault(); setError('')
    if (!customerId && !newCust?.name?.trim()) return setError('يرجى اختيار العميل أو إضافة عميل جديد')
    if (!items.length) return setError('يرجى إضافة صنف واحد على الأقل')
    if (items.some(i => !i.description.trim() || !(parseNum(i.quantity) > 0) || isNaN(parseNum(i.unit_price)))) return setError('يرجى استكمال بيانات جميع الأصناف (الاسم والكمية والسعر)')
    setBusy(true)
    try {
      let cid = customerId
      if (!cid) {
        const { data, error } = await supabase.from('customers').insert({ name: newCust.name.trim(), phone: normalizePhone(newCust.phone), address: f.delivery_address || null }).select('id').single()
        if (error) throw error
        cid = data.id
      }
      const payload = {
        customer_id: cid, order_date: f.order_date || todayStr(), due_date: f.due_date || null, delivery_method: f.delivery_method,
        delivery_address: f.delivery_method === 'delivery' ? (f.delivery_address.trim() || null) : null,
        delivery_fee: fee, discount: parseNum(f.discount) || 0, notes: f.notes.trim() || null,
      }
      let id = order?.id
      if (isNew) {
        const { data, error } = await supabase.from('orders').insert(isOld ? { ...payload, status: old.status } : payload).select('id').single()
        if (error) throw error
        id = data.id
      } else {
        const { error } = await supabase.from('orders').update(payload).eq('id', id)
        if (error) throw error
      }
      if (!itemsLocked) {
        if (!isNew) { const { error } = await supabase.from('order_items').delete().eq('order_id', id); if (error) throw error }
        const { error } = await supabase.from('order_items').insert(items.map(i => ({
          order_id: id, product_id: i.product_id, description: i.description.trim(),
          quantity: parseNum(i.quantity), unit_price: parseNum(i.unit_price), notes: i.notes.trim() || null,
        })))
        if (error) throw error
      }
      // أدوات وأحبار المنتجات بكمياتها (وتُعاد عند تغيير الأصناف)
      if (isNew || (!itemsLocked && itemsKey(items) !== origItems)) {
        const { error } = await supabase.rpc('apply_auto_tools', { p_order: id })
        if (error) throw error
      }
      if (isNew) {
        // أوردر قديم اتشغل خلاص: نحسب تكلفة خاماته، ونخصمها من المخزن بس لو اخترت كده
        if (isOld && old.status !== 'booked' && items.some(i => i.product_id)) {
          const r = await supabase.rpc('consume_order_materials', { p_order: id, p_deduct: old.deduct })
          if (r.error && old.deduct) await supabase.rpc('consume_order_materials', { p_order: id, p_deduct: false })
        }
      }
      if (isNew && depAmount > 0 && can('payments.record')) {
        const { error } = await supabase.from('payments').insert({
          order_id: id, kind: isOld && depAmount >= total ? 'balance' : 'deposit', amount: depAmount, method: dep.method,
          ...(isOld ? { paid_at: new Date(f.order_date + 'T12:00:00').toISOString() } : {}),
        })
        if (error) throw error
      }
      onSaved(id)
    } catch (err) { setError(dbError(err)) }
    setBusy(false)
  }

  return (
    <Modal title={isNew ? 'طلب جديد' : `تعديل الطلب #${order.id}`} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        {/* العميل */}
        <section className="form-section">
          <div className="section-title">👤 العميل</div>
          {customer ? (
            <div className="picked">
              <div className="grow"><b>{customer.name}</b> <span className="muted" dir="ltr">{customer.phone}</span></div>
              <button type="button" className="btn ghost small" onClick={() => { setCustomerId(null); setCustQ('') }}>تغيير</button>
            </div>
          ) : newCust ? (
            <div className="two even">
              <label>اسم العميل *<input value={newCust.name} onChange={e => setNewCust({ ...newCust, name: e.target.value })} required autoFocus /></label>
              <label>رقم الهاتف *<input value={newCust.phone} onChange={e => setNewCust({ ...newCust, phone: e.target.value })} inputMode="tel" dir="ltr" required /></label>
              <button type="button" className="link" onClick={() => setNewCust(null)}>← اختيار عميل مسجّل</button>
            </div>
          ) : (
            <>
              <input value={custQ} onChange={e => setCustQ(e.target.value)} placeholder="🔍 ابحث باسم العميل أو رقم هاتفه…" autoFocus />
              {custMatches.length > 0 && (
                <div className="suggest">
                  {custMatches.map(c => (
                    <button type="button" key={c.id} onClick={() => { setCustomerId(c.id); setF(ff => ({ ...ff, delivery_address: ff.delivery_address || [c.city, c.address].filter(Boolean).join(' - ') })) }}>
                      <b>{c.name}</b> <span className="muted" dir="ltr">{c.phone}</span>
                    </button>
                  ))}
                </div>
              )}
              {can('customers.edit') && (
                <button type="button" className="btn ghost small" style={{ alignSelf: 'flex-start' }}
                  onClick={() => setNewCust({ name: /\d/.test(custQ) ? '' : custQ, phone: /\d/.test(custQ) ? custQ : '' })}>+ عميل جديد</button>
              )}
            </>
          )}
        </section>

        {/* الأصناف */}
        <section className="form-section">
          <div className="section-title">🛍️ الأصناف</div>
          {itemsLocked && <div className="muted small">تم صرف خامات هذا الطلب، لذا لا يمكن تعديل الأصناف. يمكنك تعديل التوصيل والخصم والموعد.</div>}
          {items.map(i => (
            <div key={i.key} className="item-line">
              <input className="grow" value={i.description} onChange={e => upd(i.key, { description: e.target.value })} placeholder="اسم الصنف / وصف الطلب" disabled={itemsLocked} required />
              <input className="qty" value={i.quantity} onChange={e => upd(i.key, { quantity: e.target.value })} inputMode="decimal" title="الكمية" disabled={itemsLocked} />
              <span className="muted">×</span>
              <input className="price-in" value={i.unit_price} onChange={e => upd(i.key, { unit_price: e.target.value })} inputMode="decimal" placeholder="السعر" disabled={itemsLocked} />
              <span className="line-sum">{money((parseNum(i.quantity) || 0) * (parseNum(i.unit_price) || 0))}</span>
              {!itemsLocked && <button type="button" className="icon-btn" onClick={() => setItems(its => its.filter(x => x.key !== i.key))}>✕</button>}
              {!i.product_id && <span className="badge soft">طلب خاص</span>}
            </div>
          ))}
          {!itemsLocked && (
            <div className="picker">
              {products.length > 0 && <>
                <div className="tabs">
                  {cats.map(c => <button type="button" key={c} className={'tab' + (c === curTab ? ' on' : '')} onClick={() => setProdTab(c)}>{c}</button>)}
                </div>
                <div className="chips">
                  {products.filter(p => (p.category || 'بدون تصنيف') === curTab).map(p => (
                    <button type="button" key={p.id} className="chip" onClick={() => addProduct(p)}>
                      + {p.name} <span className="chip-unit">{prices[p.id] != null ? money(prices[p.id]) : ''}</span>
                    </button>
                  ))}
                </div>
              </>}
              <button type="button" className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={addCustom}>+ طلب خاص (حسب مواصفات العميل)</button>
            </div>
          )}
        </section>

        {/* التوصيل والميعاد */}
        <section className="form-section">
          <div className="section-title">🛵 التسليم</div>
          <div className="seg">
            <button type="button" className={f.delivery_method === 'delivery' ? 'on' : ''} onClick={() => setF({ ...f, delivery_method: 'delivery' })}>توصيل</button>
            <button type="button" className={f.delivery_method === 'pickup' ? 'on' : ''} onClick={() => setF({ ...f, delivery_method: 'pickup' })}>استلام من المتجر</button>
          </div>
          <div className="two even">
            <label>تاريخ استلام الطلب<input type="date" value={f.order_date} max={todayStr()} onChange={e => setF({ ...f, order_date: e.target.value })} /></label>
            <label>موعد التسليم<input type="date" value={f.due_date} onChange={e => setF({ ...f, due_date: e.target.value })} /></label>
          </div>
          {isOld && (
            <div className="old-box">
              <div className="bold">📜 طلب سابق (بتاريخ قديم)</div>
              <label>الحالة الحالية
                <select value={old.status} onChange={e => setOld({ ...old, status: e.target.value })}>
                  {STATUSES.filter(s => s.id !== 'cancelled').map(s => <option key={s.id} value={s.id}>{s.icon} {s.label}</option>)}
                </select>
              </label>
              {old.status !== 'booked' && (
                <label className="check">
                  <input type="checkbox" checked={old.deduct} onChange={e => setOld({ ...old, deduct: e.target.checked })} />
                  خصم الخامات من المخزون الحالي
                </label>
              )}
              <div className="muted small">{old.status === 'booked' ? 'ستُخصم الخامات عند بدء التنفيذ.' : old.deduct ? 'ستُخصم الخامات من المخزون الحالي.' : 'ستُحتسب تكلفة الخامات في الربح دون خصمها من المخزون (لأنها صُرفت سابقاً).'} وستُسجَّل الدفعة بتاريخ الطلب.</div>
            </div>
          )}
          <div className="three">
            {f.delivery_method === 'delivery' && <label>مصاريف التوصيل<input value={f.delivery_fee} onChange={e => setF({ ...f, delivery_fee: e.target.value })} inputMode="decimal" placeholder="0" /></label>}
            <label>الخصم<input value={f.discount} onChange={e => setF({ ...f, discount: e.target.value })} inputMode="decimal" placeholder="0" /></label>
          </div>
          {f.delivery_method === 'delivery' && <label>عنوان التوصيل<input value={f.delivery_address} onChange={e => setF({ ...f, delivery_address: e.target.value })} placeholder="أسوان - …" /></label>}
          <label>ملاحظات الطلب<textarea rows="2" value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} placeholder="ألوان، أسماء على الهدايا، تفاصيل التغليف…" /></label>
        </section>

        {/* العربون */}
        {isNew && can('payments.record') && (
          <section className="form-section">
            <div className="section-title">💵 {isOld ? 'المبلغ المدفوع' : 'العربون'}</div>
            <div className="two even">
              <label>المبلغ<input value={dep.amount} onChange={e => setDep({ ...dep, amount: e.target.value })} inputMode="decimal" placeholder="0" /></label>
              <label>طريقة الدفع
                <select value={dep.method} onChange={e => setDep({ ...dep, method: e.target.value })}>{METHODS.map(m => <option key={m}>{m}</option>)}</select>
              </label>
            </div>
            {total > 0 && <div className="chips">{[0.3, 0.5, 1].map(r => <button type="button" key={r} className="chip" onClick={() => setDep({ ...dep, amount: String(Math.round(total * r)) })}>{r === 1 ? 'كامل المبلغ' : `${r * 100}%`} ({money(Math.round(total * r))})</button>)}</div>}
          </section>
        )}

        <div className="totals">
          <div><span>الأصناف</span><span>{money(subtotal)}</span></div>
          {fee > 0 && <div><span>التوصيل</span><span>{money(fee)}</span></div>}
          {parseNum(f.discount) > 0 && <div><span>الخصم</span><span>-{money(parseNum(f.discount))}</span></div>}
          <div className="grand"><span>الإجمالي</span><span>{money(total)}</span></div>
          {isNew && depAmount > 0 && <div><span>المتبقي بعد العربون</span><span>{money(Math.max(total - depAmount, 0))}</span></div>}
          {itemsCost > 0 && (
            <div className="muted small profit-line">
              <span>التكلفة الكاملة {money(itemsCost)}{hasCustom && ' (دون الطلب الخاص)'} · الربح المتوقع</span>
              <span>{money(total - fee - itemsCost)}</span>
            </div>
          )}
        </div>

        {error && <div className="alert pre">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : isNew ? 'حفظ الطلب' : 'حفظ التعديلات'}</button>
        </div>
      </form>
    </Modal>
  )
}

/* ============================== تفاصيل الأوردر ============================== */

function OrderView({ order: o, customer, can, onClose, onChanged, onEdit }) {
  const [items, setItems] = useState([])
  const [payments, setPayments] = useState([])
  const [cost, setCost] = useState(null)
  const [settings, setSettings] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [paying, setPaying] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [confirm, setConfirm] = useState(null)

  const load = useCallback(async () => {
    const [i, p, s] = await Promise.all([
      supabase.from('order_items').select('*').eq('order_id', o.id).order('id'),
      supabase.from('payments').select('*').eq('order_id', o.id).order('paid_at'),
      supabase.from('store_settings').select('*').maybeSingle(),
    ])
    setItems(i.data || []); setPayments(p.data || []); setSettings(s.data)
    if (can('materials.cost')) {
      const { data } = await supabase.from('order_costs').select('*').eq('order_id', o.id).maybeSingle()
      // قبل صرف الخامات: نقدّر تكلفة الخامات والمصنعية من بيانات المنتجات
      if (!o.materials_used && (i.data || []).some(x => x.product_id)) {
        const { data: pc } = await supabase.rpc('product_costs')
        const by = Object.fromEntries((pc || []).map(x => [x.product_id, x]))
        const est = k => (i.data || []).reduce((s, x) => s + Number(x.quantity) * Number(by[x.product_id]?.[k] || 0), 0)
        setCost({ materials_cost: est('material_cost'), extra_cost: est('extra_cost'), tools_cost: data?.tools_cost || 0, estimated: true })
      } else setCost(data)
    }
  }, [o.id, o.paid, o.materials_used]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load])
  useLive(['order_items', 'payments', 'order_costs', 'store_settings'], load)

  const rem = remaining(o)
  const hasProducts = items.some(i => i.product_id)
  const idx = FLOW.indexOf(o.status)
  const next = idx >= 0 && idx < FLOW.length - 1 ? FLOW[idx + 1] : null
  const nextLabel = { in_progress: '🛠️ بدء التنفيذ', ready: '✅ الطلب جاهز', out_for_delivery: o.delivery_method === 'pickup' ? '🎉 تم التسليم' : '🛵 تسليم لمندوب التوصيل', delivered: '🎉 تم التسليم للعميل' }

  async function setStatus(status, { skipMaterials = false } = {}) {
    setBusy(true); setError('')
    try {
      if (status === 'in_progress' && hasProducts && !o.materials_used && !skipMaterials) {
        const { error } = await supabase.rpc('consume_order_materials', { p_order: o.id })
        if (error) { setConfirm({ type: 'short', message: error.message }); setBusy(false); return }
      }
      if (status === 'cancelled' && o.materials_used) {
        const { error } = await supabase.rpc('return_order_materials', { p_order: o.id })
        if (error) throw error
      }
      // الاستلام من المحل بيقفز على "مع الدليفري"
      const target = status === 'out_for_delivery' && o.delivery_method === 'pickup' ? 'delivered' : status
      const { error } = await supabase.from('orders').update({ status: target }).eq('id', o.id)
      if (error) throw error
      onChanged()
    } catch (err) { setError(dbError(err)) }
    setBusy(false)
  }

  async function removeOrder() {
    setBusy(true)
    if (o.materials_used) await supabase.rpc('return_order_materials', { p_order: o.id })
    const { error } = await supabase.from('orders').delete().eq('id', o.id)
    setBusy(false)
    if (error) setError(dbError(error)); else { onChanged(); onClose() }
  }

  async function removePayment(id) {
    const { error } = await supabase.from('payments').delete().eq('id', id)
    if (error) setError(dbError(error)); else onChanged()
  }


  if (printing) return <Invoice order={o} items={items} payments={payments} customer={customer} settings={settings} canEditSettings={can('users.manage')} onClose={() => setPrinting(false)} onSettings={s => setSettings(s)} />

  return (
    <Modal title={`طلب #${o.id}`} onClose={onClose} wide>
      <div className="order-view">
        <div className="ov-head">
          <div className="grow">
            <div className="bold big-name">{customer?.name || 'بدون عميل'}</div>
            {customer && <div className="muted small"><a href={`tel:${customer.phone}`} dir="ltr">{customer.phone}</a></div>}
            <div className="small muted">📥 تاريخ الطلب {shortDate(o.order_date)}</div>
            <div className="small">
              {o.delivery_method === 'pickup' ? '🏠 استلام من المتجر' : `🛵 توصيل${o.delivery_address ? ': ' + o.delivery_address : ''}`}
              {o.due_date && <span className={isOverdue(o) ? 'neg bold' : ''}> · 📅 {shortDate(o.due_date)}{isOverdue(o) && ' (متأخر)'}</span>}
            </div>
          </div>
          <span className={'status big s-' + o.status}>{STATUS[o.status].icon} {STATUS[o.status].label}</span>
        </div>

        {/* خط سير الأوردر */}
        {o.status !== 'cancelled' && (
          <div className="stepper">
            {FLOW.filter(s => o.delivery_method === 'delivery' || s !== 'out_for_delivery').map(s => {
              const i = FLOW.indexOf(s)
              return <div key={s} className={'step' + (i <= idx ? ' done' : '') + (s === o.status ? ' cur' : '')}><span>{STATUS[s].icon}</span>{STATUS[s].label}</div>
            })}
          </div>
        )}

        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
            <tbody>
              {items.map(i => (
                <tr key={i.id}><td>{i.description}{!i.product_id && <span className="badge soft">طلب خاص</span>}</td><td>{num(i.quantity)}</td><td>{money(i.unit_price)}</td><td className="bold">{money(i.line_total)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="ov-grid">
          <div className="totals">
            <div><span>الأصناف</span><span>{money(o.subtotal)}</span></div>
            {Number(o.delivery_fee) > 0 && <div><span>التوصيل</span><span>{money(o.delivery_fee)}</span></div>}
            {Number(o.discount) > 0 && <div><span>الخصم</span><span>-{money(o.discount)}</span></div>}
            <div className="grand"><span>الإجمالي</span><span>{money(o.total)}</span></div>
            <div className="pos"><span>المدفوع</span><span>{money(o.paid)}</span></div>
            <div className={rem > 0 ? 'neg bold' : 'pos bold'}><span>المتبقي</span><span>{rem > 0 ? money(rem) : '✓ مسدَّد بالكامل'}</span></div>
            {cost && (
              <div className="muted small profit-line">
                <span>{cost.estimated ? 'التكلفة المتوقعة' : 'التكلفة'} {money(orderCost(cost))} · الربح</span>
                <span>{money(Number(o.total) - Number(o.delivery_fee) - orderCost(cost))}</span>
              </div>
            )}
          </div>
          <div className="payments">
            <div className="section-title">💵 الدفعات</div>
            {payments.length === 0 && <div className="muted small">لا توجد دفعات بعد</div>}
            {payments.map(p => (
              <div key={p.id} className="pay-line">
                <div className="grow"><b>{PAY_KIND[p.kind]}</b> <span className="muted small">· {p.method} · {shortDate(localDate(p.paid_at))}</span></div>
                <b className={p.kind === 'refund' ? 'neg' : ''}>{p.kind === 'refund' ? '-' : ''}{money(p.amount)}</b>
                {can('payments.record') && <button className="icon-btn sm" title="حذف" onClick={() => setConfirm({ type: 'payment', id: p.id })}>✕</button>}
              </div>
            ))}
            {can('payments.record') && o.status !== 'cancelled' && (
              <button className="btn ghost small" onClick={() => setPaying(true)}>{rem > 0 ? `+ تحصيل (${money(rem)})` : '+ دفعة'}</button>
            )}
          </div>
        </div>

        {can('materials.cost') && <OrderTools orderId={o.id} onChanged={load} />}

        {o.notes && <div className="note-box">📝 {o.notes}</div>}
        {o.materials_used && <div className="muted small">✓ تم صرف خامات هذا الطلب من المخزون</div>}
        {error && <div className="alert pre">{error}</div>}

        <div className="ov-actions">
          {can('orders.edit') && next && o.status !== 'cancelled' && (
            <button className="btn primary" disabled={busy} onClick={() => setStatus(next)}>{nextLabel[next]}</button>
          )}
          <button className="btn ghost" onClick={() => setPrinting(true)}>🧾 الفاتورة</button>
          {can('orders.edit') && o.status !== 'cancelled' && <button className="btn ghost" onClick={onEdit}>✏️ تعديل</button>}
          {can('orders.edit') && (
            <select className="status-select" value={o.status} disabled={busy} onChange={e => e.target.value === 'cancelled' ? setConfirm({ type: 'cancel' }) : setStatus(e.target.value)}>
              {STATUSES.map(s => <option key={s.id} value={s.id}>{s.icon} {s.label}</option>)}
            </select>
          )}
          {can('orders.delete') && <button className="btn ghost danger-text" onClick={() => setConfirm({ type: 'delete' })}>حذف</button>}
        </div>
      </div>

      {paying && <PaymentForm order={o} onClose={() => setPaying(false)} onDone={() => { setPaying(false); onChanged() }} />}
      {confirm?.type === 'short' && (
        <Modal title="الخامات غير كافية" onClose={() => setConfirm(null)}>
          <div className="pre">{confirm.message}</div>
          <p className="muted small">يمكنك شراء الكميات الناقصة أولاً، أو بدء التنفيذ دون خصم تلقائي للخامات وصرفها يدوياً لاحقاً.</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setConfirm(null)}>رجوع</button>
            <button className="btn primary" onClick={() => { setConfirm(null); setStatus('in_progress', { skipMaterials: true }) }}>البدء دون خصم</button>
          </div>
        </Modal>
      )}
      {confirm?.type === 'cancel' && (
        <Modal title={`إلغاء الطلب #${o.id}`} onClose={() => setConfirm(null)}>
          <p>هل أنت متأكد من إلغاء الطلب؟{o.materials_used && ' ستُعاد الخامات المصروفة إلى المخزون.'}</p>
          {Number(o.paid) > 0 && <p className="warn">دفع العميل {money(o.paid)}. في حال رد أي مبلغ، يرجى تسجيله كـ"استرجاع" من قسم الدفعات.</p>}
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setConfirm(null)}>رجوع</button>
            <button className="btn danger" onClick={() => { setConfirm(null); setStatus('cancelled') }}>إلغاء الطلب</button>
          </div>
        </Modal>
      )}
      {confirm?.type === 'delete' && (
        <Modal title={`حذف الطلب #${o.id}`} onClose={() => setConfirm(null)}>
          <p>يؤدي الحذف إلى إزالة الطلب ودفعاته نهائياً. إذا كان الطلب قد أُلغي فقط، فيُفضَّل تغيير حالته إلى "ملغى" للاحتفاظ به في السجل.</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setConfirm(null)}>رجوع</button>
            <button className="btn danger" onClick={() => { setConfirm(null); removeOrder() }}>حذف نهائي</button>
          </div>
        </Modal>
      )}
      {confirm?.type === 'payment' && (
        <Modal title="حذف دفعة" onClose={() => setConfirm(null)}>
          <p>هل أنت متأكد من حذف هذه الدفعة؟</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setConfirm(null)}>رجوع</button>
            <button className="btn danger" onClick={() => { removePayment(confirm.id); setConfirm(null) }}>حذف</button>
          </div>
        </Modal>
      )}
    </Modal>
  )
}

function PaymentForm({ order, onClose, onDone }) {
  const rem = remaining(order)
  const [f, setF] = useState({ kind: Number(order.paid) > 0 ? 'balance' : 'deposit', amount: rem > 0 ? String(rem) : '', method: 'نقداً', note: '', date: todayStr() })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.from('payments').insert({
      order_id: order.id, kind: f.kind, amount: parseNum(f.amount), method: f.method, note: f.note || null,
      ...(f.date && f.date !== todayStr() ? { paid_at: new Date(f.date + 'T12:00:00').toISOString() } : {}),
    })
    setBusy(false)
    if (error) setError(dbError(error)); else onDone()
  }
  return (
    <Modal title={`دفعة على الطلب #${order.id}`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="seg">
          {Object.entries(PAY_KIND).map(([k, l]) => <button type="button" key={k} className={f.kind === k ? 'on' : ''} onClick={() => setF({ ...f, kind: k })}>{l}</button>)}
        </div>
        <div className="two even">
          <label>المبلغ *<input value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} inputMode="decimal" required autoFocus /></label>
          <label>طريقة الدفع<select value={f.method} onChange={e => setF({ ...f, method: e.target.value })}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
        </div>
        <div className="two even">
          <label>التاريخ<input type="date" value={f.date} max={todayStr()} onChange={e => setF({ ...f, date: e.target.value })} /></label>
          <label>ملاحظة<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
        </div>
        <div className="muted small">المتبقي على الطلب: {money(rem)}</div>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy || !(parseNum(f.amount) > 0)}>{busy ? 'جارٍ الحفظ…' : 'تسجيل'}</button>
        </div>
      </form>
    </Modal>
  )
}

export const orderCost = c => c ? Number(c.materials_cost) + Number(c.extra_cost) + Number(c.tools_cost || 0) : 0

/* ============================== الأدوات المستهلكة في الأوردر ============================== */

function OrderTools({ orderId, onChanged }) {
  const [rows, setRows] = useState([])
  const [tools, setTools] = useState([])
  const [ink, setInk] = useState(null)
  const [inkRate, setInkRate] = useState(0)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [r, t, oi, ik] = await Promise.all([
      supabase.from('order_tools').select('tool_id, uses, cost').eq('order_id', orderId),
      supabase.from('tools').select('id, name, category, per_use_cost, active').order('name'),
      supabase.from('order_inks').select('cost').eq('order_id', orderId).maybeSingle(),
      supabase.from('inks').select('per_order_cost').eq('active', true),
    ])
    setRows(r.data || []); setTools(t.data || []); setInk(oi.data || null)
    setInkRate((ik.data || []).reduce((s, x) => s + Number(x.per_order_cost), 0))
  }, [orderId])
  useEffect(() => { load() }, [load])
  useLive(['order_tools', 'tools', 'order_inks', 'inks'], load)

  const byId = Object.fromEntries(tools.map(t => [t.id, t]))
  const used = new Set(rows.map(r => r.tool_id))
  const total = rows.reduce((s, r) => s + Number(r.cost), 0) + Number(ink?.cost || 0)

  async function run(q) {
    setError('')
    const { error } = await q
    if (error) setError(dbError(error))
    await load(); onChanged()
  }
  const add = id => run(supabase.from('order_tools').insert({ order_id: orderId, tool_id: id, uses: 1 }))
  const setUses = (id, v) => { const n = parseNum(v); if (n > 0) run(supabase.from('order_tools').update({ uses: n }).eq('order_id', orderId).eq('tool_id', id)) }
  const remove = id => run(supabase.from('order_tools').delete().eq('order_id', orderId).eq('tool_id', id))

  const addInk = () => run(supabase.from('order_inks').insert({ order_id: orderId }))
  const removeInk = () => run(supabase.from('order_inks').delete().eq('order_id', orderId))

  if (!tools.length && !rows.length && !ink && !(inkRate > 0)) return null
  return (
    <div className="tools-box">
      <div className="tools-head">
        <div className="section-title">🧰 أدوات ومستهلكات <span className="muted small">({money(total)})</span></div>
        <button className="btn ghost small" onClick={() => setOpen(!open)}>{open ? 'تم' : '✏️ تعديل'}</button>
      </div>
      {rows.length === 0 && !ink && <div className="muted small">لا توجد أدوات محتسبة على هذا الطلب.</div>}
      {ink && (
        <div className="pay-line">
          <div className="grow">🖨️ أحبار الطابعة</div>
          <b>{money(ink.cost)}</b>
          {open && <button className="icon-btn sm" title="إزالة" onClick={removeInk}>✕</button>}
        </div>
      )}
      {rows.map(r => (
        <div key={r.tool_id} className="pay-line">
          <div className="grow">{byId[r.tool_id]?.name || 'أداة'}</div>
          {open
            ? <input className="qty" defaultValue={num(r.uses, 4)} inputMode="decimal" title="عدد مرات الاستخدام" onBlur={e => e.target.value !== num(r.uses, 4) && setUses(r.tool_id, e.target.value)} />
            : Number(r.uses) !== 1 && <span className="muted small">× {num(r.uses, 4)}</span>}
          <b>{money(r.cost)}</b>
          {open && <button className="icon-btn sm" title="إزالة" onClick={() => remove(r.tool_id)}>✕</button>}
        </div>
      ))}
      {open && (
        <div className="chips">
          {!ink && inkRate > 0 && <button className="chip" onClick={addInk}>+ أحبار الطابعة <span className="chip-unit">{money(inkRate)}</span></button>}
          {tools.filter(t => t.active && !used.has(t.id)).map(t => (
            <button key={t.id} className="chip" onClick={() => add(t.id)}>+ {t.name} <span className="chip-unit">{money(t.per_use_cost)}</span></button>
          ))}
        </div>
      )}
      {open && <div className="muted small">الرقم بجانب الأداة يمثّل عدد مرات الاستخدام في هذا الطلب (مثلاً ٣ إذا كان الطلب كبيراً واستهلك ما يعادل ثلاثة طلبات).</div>}
      {error && <div className="alert">{error}</div>}
    </div>
  )
}
