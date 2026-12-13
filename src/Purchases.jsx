import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { Modal } from './Modal.jsx'
import { PurchaseInputs, UnitFields, computePurchase, packLabel } from './Materials.jsx'
import { parseNum, money, num, formatDate, dbError } from './utils'

const emptyLine = () => ({
  key: Math.random().toString(36).slice(2),
  name: '', material: null,
  newItem: { unit: 'قطعة', has_pack: false, purchase_unit: '', purchase_factor: '', category: '' },
  v: { qty: '', mode: 'pack', price: '', priceMode: 'total' },
})

export default function Purchases({ can }) {
  const canEdit = can('materials.edit')
  const canCost = can('materials.cost')
  const [invoices, setInvoices] = useState([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [viewing, setViewing] = useState(null)

  const load = useCallback(async () => {
    if (canCost) {
      const { data } = await supabase.from('purchase_invoices').select('*').order('invoice_date', { ascending: false }).order('id', { ascending: false }).limit(200)
      setInvoices(data || [])
    }
    setLoading(false)
  }, [canCost])
  useEffect(() => { load() }, [load])
  useLive(['purchase_invoices'], load)

  const monthTotal = invoices
    .filter(i => i.invoice_date?.slice(0, 7) === new Date().toISOString().slice(0, 7))
    .reduce((s, i) => s + Number(i.total), 0)

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>فواتير المشتريات</h1>
          {canCost && <div className="muted">مشتريات هذا الشهر: {money(monthTotal)}</div>}
        </div>
        {canEdit && <div className="actions"><button className="btn primary" onClick={() => setCreating(true)}>+ فاتورة مشتريات</button></div>}
      </div>

      {!canCost ? (
        <div className="card empty"><div className="big-icon">🧾</div><p className="muted">يمكنك تسجيل فواتير جديدة، لكن ليست لديك صلاحية عرض الأسعار والفواتير السابقة.</p></div>
      ) : loading ? <div className="spinner" /> : invoices.length === 0 ? (
        <div className="card empty"><div className="big-icon">🧾</div><p className="muted">لا توجد فواتير مشتريات بعد. عند شراء خامات سجّلها هنا لتُضاف إلى المخزون مباشرة.</p></div>
      ) : (
        <div className="list">
          {invoices.map(i => (
            <button key={i.id} className="card row clickable" onClick={() => setViewing(i)}>
              <div className="avatar">🧾</div>
              <div className="grow">
                <div className="bold">{i.supplier || 'بدون مورد'} {i.invoice_no && <span className="muted small">· فاتورة {i.invoice_no}</span>}</div>
                <div className="muted small">{formatDate(i.invoice_date)}{i.note && <> · {i.note}</>}</div>
              </div>
              <div className="bold">{money(i.total)}</div>
            </button>
          ))}
        </div>
      )}

      {creating && <InvoiceForm onClose={() => setCreating(false)} onDone={() => { setCreating(false); load() }} />}
      {viewing && <InvoiceView invoice={viewing} onClose={() => setViewing(null)} />}
    </div>
  )
}

function InvoiceForm({ onClose, onDone }) {
  const [materials, setMaterials] = useState([])
  const [head, setHead] = useState({ supplier: '', invoice_no: '', date: new Date().toISOString().slice(0, 10), note: '' })
  const [lines, setLines] = useState([emptyLine()])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.from('materials').select('*').eq('active', true).order('name').then(({ data }) => setMaterials(data || []))
  }, [])
  const byName = useMemo(() => new Map(materials.map(m => [m.name.trim().toLowerCase(), m])), [materials])
  const suppliers = useMemo(() => [...new Set(materials.map(m => m.supplier).filter(Boolean))], [materials])

  const update = (key, patch) => setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l))
  const setName = (key, name) => update(key, { name, material: byName.get(name.trim().toLowerCase()) || null })

  const lineMaterial = l => l.material || {
    unit: l.newItem.unit || 'قطعة',
    purchase_unit: l.newItem.has_pack ? l.newItem.purchase_unit : null,
    purchase_factor: l.newItem.has_pack && parseNum(l.newItem.purchase_factor) > 0 ? parseNum(l.newItem.purchase_factor) : null,
  }
  const calc = lines.map(l => ({ l, c: computePurchase(lineMaterial(l), l.v) }))
  const filled = calc.filter(({ l }) => l.name.trim())
  const grand = filled.reduce((s, { c }) => s + (isNaN(c.total) ? 0 : c.total), 0)
  const valid = filled.length > 0 && filled.every(({ c }) => c.baseQty > 0 && !isNaN(c.total))

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    const payload = filled.map(({ l, c }) => l.material
      ? { material_id: l.material.id, qty: c.baseQty, line_total: c.total }
      : {
          new_name: l.name.trim(), new_unit: l.newItem.unit, new_category: l.newItem.category,
          new_purchase_unit: l.newItem.has_pack ? l.newItem.purchase_unit : null,
          new_purchase_factor: l.newItem.has_pack ? parseNum(l.newItem.purchase_factor) : null,
          qty: c.baseQty, line_total: c.total,
        })
    const { error } = await supabase.rpc('record_purchase_invoice', {
      p_supplier: head.supplier, p_invoice_no: head.invoice_no, p_date: head.date, p_note: head.note, p_lines: payload,
    })
    setBusy(false)
    if (error) setError(dbError(error)); else onDone()
  }

  return (
    <Modal title="فاتورة مشتريات جديدة" onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="three">
          <label>المورد
            <input value={head.supplier} onChange={e => setHead({ ...head, supplier: e.target.value })} list="suppliers" autoFocus />
            <datalist id="suppliers">{suppliers.map(s => <option key={s} value={s} />)}</datalist>
          </label>
          <label>رقم الفاتورة<input value={head.invoice_no} onChange={e => setHead({ ...head, invoice_no: e.target.value })} /></label>
          <label>التاريخ<input type="date" value={head.date} onChange={e => setHead({ ...head, date: e.target.value })} /></label>
        </div>

        <datalist id="all-materials">{materials.map(m => <option key={m.id} value={m.name} />)}</datalist>
        {calc.map(({ l }, idx) => {
          const m = lineMaterial(l)
          const isNew = l.name.trim() && !l.material
          return (
            <div key={l.key} className="line-box">
              <div className="line-head">
                <span className="line-no">{idx + 1}</span>
                <input className="grow" value={l.name} onChange={e => setName(l.key, e.target.value)} list="all-materials"
                  placeholder="اختر خامة محفوظة أو أدخل اسم صنف جديد" />
                {lines.length > 1 && <button type="button" className="icon-btn" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}>✕</button>}
              </div>
              {l.material && packLabel(l.material) && <div className="muted small">{packLabel(l.material)}</div>}
              {isNew && (
                <>
                  <div className="new-tag">✨ صنف جديد، سيُضاف إلى الخامات</div>
                  <UnitFields f={l.newItem} setF={ni => update(l.key, { newItem: ni })} />
                </>
              )}
              {l.name.trim() && <PurchaseInputs material={m} v={l.v} setV={v => update(l.key, { v })} />}
            </div>
          )
        })}
        <button type="button" className="btn ghost" onClick={() => setLines(ls => [...ls, emptyLine()])}>+ صنف آخر</button>

        <label>ملاحظات<input value={head.note} onChange={e => setHead({ ...head, note: e.target.value })} /></label>
        <div className="total-bar">إجمالي الفاتورة: <b>{money(grand)}</b> · {filled.length} صنف</div>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy || !valid}>{busy ? 'جارٍ الحفظ…' : 'حفظ الفاتورة'}</button>
        </div>
      </form>
    </Modal>
  )
}

function InvoiceView({ invoice, onClose }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    (async () => {
      const { data: pc } = await supabase.from('purchase_costs').select('movement_id, unit_cost, total_cost').eq('invoice_id', invoice.id)
      const ids = (pc || []).map(p => p.movement_id)
      const { data: mv } = ids.length ? await supabase.from('stock_movements').select('id, quantity, material_id').in('id', ids) : { data: [] }
      const mids = [...new Set((mv || []).map(m => m.material_id))]
      const { data: mats } = mids.length ? await supabase.from('materials').select('id, name, unit').in('id', mids) : { data: [] }
      const matById = Object.fromEntries((mats || []).map(m => [m.id, m]))
      const mvById = Object.fromEntries((mv || []).map(m => [m.id, m]))
      setRows((pc || []).map(p => ({ ...p, qty: mvById[p.movement_id]?.quantity, mat: matById[mvById[p.movement_id]?.material_id] })))
    })()
  }, [invoice.id])

  return (
    <Modal title={`فاتورة ${invoice.supplier || ''} ${invoice.invoice_no ? '#' + invoice.invoice_no : ''}`} onClose={onClose} wide>
      <div className="muted small">{formatDate(invoice.invoice_date)}{invoice.note && <> · {invoice.note}</>}</div>
      {!rows ? <div className="spinner" /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>الصنف</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.movement_id}>
                  <td>{r.mat?.name}</td>
                  <td>{num(r.qty, 3)} {r.mat?.unit}</td>
                  <td>{money(r.unit_cost)}</td>
                  <td className="bold">{money(r.total_cost)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan="3" className="bold">الإجمالي</td><td className="bold">{money(invoice.total)}</td></tr></tfoot>
          </table>
        </div>
      )}
    </Modal>
  )
}
