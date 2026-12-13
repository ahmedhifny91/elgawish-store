import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { Modal } from './Modal.jsx'
import { parseNum, num, money, formatDate, dbError } from './utils'

export const UNITS = ['قطعة', 'جرام', 'كيلو', 'متر', 'سم', 'لتر', 'مل', 'علبة', 'لفة', 'باكو', 'دستة', 'كرتونة']
const KIND = { purchase: 'شراء', use: 'صرف', adjust: 'جرد', return: 'مرتجع' }

export default function Materials({ can }) {
  const canEdit = can('materials.edit')
  const canCost = can('materials.cost')
  const [rows, setRows] = useState([])
  const [costs, setCosts] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [onlyLow, setOnlyLow] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [modal, setModal] = useState(null) // {type, material}

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('materials').select('*').order('name')
    if (error) setError(dbError(error)); else setRows(data)
    if (canCost) {
      const { data: c } = await supabase.from('material_costs').select('*')
      setCosts(Object.fromEntries((c || []).map(x => [x.material_id, x])))
    }
    setLoading(false)
  }, [canCost])
  useEffect(() => { load() }, [load])
  useLive(['materials', 'material_costs', 'stock_movements'], load)

  const isLow = m => Number(m.quantity) <= Number(m.min_quantity) && Number(m.min_quantity) > 0
  const lowCount = rows.filter(m => m.active && isLow(m)).length
  const stockValue = rows.reduce((s, m) => s + Number(m.quantity) * Number(costs[m.id]?.avg_cost || 0), 0)
  const categories = useMemo(() => [...new Set(rows.map(r => r.category).filter(Boolean))], [rows])

  const filtered = rows.filter(m =>
    (showHidden || m.active) &&
    (!onlyLow || isLow(m)) &&
    (!q.trim() || m.name.includes(q.trim()) || (m.category || '').includes(q.trim())))

  const close = (reload = true) => { setModal(null); if (reload) load() }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>الخامات والمخزون</h1>
          <div className="muted">
            {rows.filter(r => r.active).length} خامة
            {lowCount > 0 && <span className="warn-inline"> · ⚠️ {lowCount} على وشك النفاد</span>}
            {canCost && <> · قيمة المخزون {money(stockValue)}</>}
          </div>
        </div>
        {canEdit && <div className="actions"><button className="btn primary" onClick={() => setModal({ type: 'edit', material: null })}>+ خامة جديدة</button></div>}
      </div>

      <div className="filters">
        <input className="search" placeholder="ابحث باسم الخامة أو النوع…" value={q} onChange={e => setQ(e.target.value)} />
        <label className="check"><input type="checkbox" checked={onlyLow} onChange={e => setOnlyLow(e.target.checked)} /><span>الناقص فقط</span></label>
        <label className="check"><input type="checkbox" checked={showHidden} onChange={e => setShowHidden(e.target.checked)} /><span>عرض المخفي</span></label>
      </div>

      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}

      {loading ? <div className="spinner" /> : filtered.length === 0 ? (
        <div className="card empty">
          <div className="big-icon">🧵</div>
          <p className="muted">{rows.length ? 'لا توجد خامات مطابقة' : 'لا توجد خامات بعد. ابدأ بإضافة أول خامة مع الكمية وسعر الشراء.'}</p>
        </div>
      ) : (
        <div className="list">
          {filtered.map(m => {
            const c = costs[m.id]
            return (
              <div key={m.id} className={'card row' + (m.active ? '' : ' dimmed')}>
                <div className={'stock-pill' + (isLow(m) ? ' low' : '')}>
                  <div className="bold">{num(m.quantity, 3)}</div>
                  <div className="small">{m.unit}</div>
                  {m.purchase_factor && <div className="tiny">≈ {num(m.quantity / m.purchase_factor, 2)} {m.purchase_unit}</div>}
                </div>
                <div className="grow">
                  <div className="bold">{m.name} {m.category && <span className="badge soft">{m.category}</span>} {!m.active && <span className="badge gray">مخفية</span>}</div>
                  <div className="muted small">
                    {isLow(m) ? <span className="warn-inline">⚠️ على وشك النفاد · </span> : null}
                    {packLabel(m) && <>{packLabel(m)} · </>}حد التنبيه: {num(m.min_quantity, 3)} {m.unit}
                    {m.supplier && <> · المورد: {m.supplier}</>}
                  </div>
                  {canCost && c && (
                    <div className="small">
                      متوسط التكلفة: <b>{money(c.avg_cost)}</b> / {m.unit}
                      {Number(c.last_cost) !== Number(c.avg_cost) && <span className="muted"> · آخر سعر شراء {money(c.last_cost)}</span>}
                      <span className="muted"> · القيمة {money(Number(m.quantity) * Number(c.avg_cost))}</span>
                    </div>
                  )}
                </div>
                <div className="row-actions">
                  {canEdit && <>
                    <button className="btn ghost small" onClick={() => setModal({ type: 'purchase', material: m })}>+ شراء</button>
                    <button className="btn ghost small" onClick={() => setModal({ type: 'use', material: m })}>− صرف</button>
                    <button className="btn ghost small" onClick={() => setModal({ type: 'adjust', material: m })}>جرد</button>
                  </>}
                  <button className="icon-btn" title="سجل الحركات" onClick={() => setModal({ type: 'history', material: m })}>📋</button>
                  {canEdit && <button className="icon-btn" title="تعديل" onClick={() => setModal({ type: 'edit', material: m })}>✏️</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {modal?.type === 'edit' && <MaterialForm material={modal.material} cost={modal.material ? costs[modal.material.id] : null} canCost={canCost} categories={categories} onClose={close} />}
      {modal?.type === 'purchase' && <PurchaseForm material={modal.material} onClose={close} />}
      {modal?.type === 'use' && <UseForm material={modal.material} onClose={close} />}
      {modal?.type === 'adjust' && <AdjustForm material={modal.material} onClose={close} />}
      {modal?.type === 'history' && <History material={modal.material} canCost={canCost} onClose={() => close(false)} />}
    </div>
  )
}

export function packLabel(m) {
  return m.purchase_unit && m.purchase_factor ? `${m.purchase_unit} = ${num(m.purchase_factor, 3)} ${m.unit}` : ''
}

export const USE_UNITS = ['قطعة', 'جرام', 'سم', 'مل', 'ورقة', 'متر', 'كيلو', 'لتر']
export const PACK_UNITS = ['كيس', 'علبة', 'لفة', 'باكو', 'كيلو', 'لتر', 'متر', 'دستة', 'كرتونة', 'ورقة']
// كام وحدة استخدام في العبوة (لما يكون معروف)
const KNOWN_FACTOR = { 'جرام|كيلو': 1000, 'مل|لتر': 1000, 'سم|متر': 100, 'قطعة|دستة': 12 }

function UnitPicker({ options, value, onChange }) {
  const custom = value && !options.includes(value)
  const [typing, setTyping] = useState(custom)
  return (
    <div className="chips unit-chips">
      {options.map(u => (
        <button type="button" key={u} className={'chip' + (!typing && value === u ? ' on' : '')} onClick={() => { setTyping(false); onChange(u) }}>{u}</button>
      ))}
      <button type="button" className={'chip' + (typing ? ' on' : '')} onClick={() => { setTyping(true); onChange('') }}>أخرى…</button>
      {typing && <input className="chip-input" value={value} onChange={e => onChange(e.target.value)} placeholder="أدخل الوحدة" autoFocus required />}
    </div>
  )
}

export function UnitFields({ f, setF }) {
  const setPack = pu => setF({ ...f, purchase_unit: pu, purchase_factor: KNOWN_FACTOR[`${f.unit}|${pu}`] ?? f.purchase_factor })
  return (
    <div className="sub-box">
      <div className="field-label">وحدة الاستخدام *</div>
      <UnitPicker options={USE_UNITS} value={f.unit} onChange={u => setF({ ...f, unit: u,
        purchase_factor: KNOWN_FACTOR[`${u}|${f.purchase_unit}`] ?? f.purchase_factor })} />
      <label className="check">
        <input type="checkbox" checked={f.has_pack} onChange={e => setF({ ...f, has_pack: e.target.checked })} />
        <span>تُشترى بعبوة مختلفة (كيس، لفة، كيلو، باكو…)</span>
      </label>
      {f.has_pack && (
        <>
          <div className="field-label">وحدة الشراء (العبوة)</div>
          <UnitPicker options={PACK_UNITS.filter(u => u !== f.unit)} value={f.purchase_unit} onChange={setPack} />
          <label>عدد {f.unit || 'الوحدات'} في {f.purchase_unit || 'العبوة'}
            <input value={f.purchase_factor} onChange={e => setF({ ...f, purchase_factor: e.target.value })} inputMode="decimal" placeholder="100" required />
          </label>
        </>
      )}
      {f.has_pack && parseNum(f.purchase_factor) > 0 && f.purchase_unit && (
        <div className="muted small">أي أن {f.purchase_unit} الواحد = {num(parseNum(f.purchase_factor), 3)} {f.unit}. يتم الشراء بـ{f.purchase_unit} والصرف بـ{f.unit}.</div>
      )}
    </div>
  )
}

function MaterialForm({ material, cost, canCost, categories, onClose }) {
  const isNew = !material
  const [f, setF] = useState({
    name: material?.name || '', category: material?.category || '', unit: material?.unit || 'قطعة',
    has_pack: Boolean(material?.purchase_unit), purchase_unit: material?.purchase_unit || '', purchase_factor: material?.purchase_factor ?? '',
    min_quantity: material?.min_quantity ?? '', supplier: material?.supplier || '', notes: material?.notes || '',
    active: material?.active ?? true,
  })
  const [opening, setOpening] = useState(isNew
    ? { qty: '', price: '', mode: 'pack', priceMode: 'total' }
    : { qty: String(Number(material.quantity)), mode: 'unit', price: cost ? String(Number(cost.avg_cost)) : '', priceMode: 'each' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const factor = f.has_pack ? parseNum(f.purchase_factor) : NaN
  const tmp = { unit: f.unit, purchase_unit: f.has_pack ? f.purchase_unit : null, purchase_factor: factor > 0 ? factor : null }
  const open = computePurchase(tmp, opening)
  // في التعديل: الكمية ممكن تبقى صفر
  const editQty = parseNum(opening.qty) * (tmp.purchase_unit && tmp.purchase_factor && opening.mode === 'pack' ? tmp.purchase_factor : 1)
  const editUnitCost = open.unitCost

  async function save(e) {
    e.preventDefault(); setError('')
    if (!f.unit.trim()) return setError('يرجى اختيار وحدة الاستخدام')
    if (f.has_pack && (!f.purchase_unit.trim() || !(factor > 0))) return setError('يرجى اختيار العبوة وإدخال عدد ' + f.unit + ' فيها')
    setBusy(true)
    const payload = {
      name: f.name.trim(), category: f.category.trim() || null, unit: f.unit.trim() || 'قطعة',
      purchase_unit: f.has_pack ? f.purchase_unit.trim() || null : null,
      purchase_factor: f.has_pack && factor > 0 ? factor : null,
      min_quantity: parseNum(f.min_quantity) || 0, supplier: f.supplier.trim() || null, notes: f.notes.trim() || null, active: f.active,
    }
    let id = material?.id, err
    if (isNew) {
      const r = await supabase.from('materials').insert(payload).select('id').single()
      err = r.error; id = r.data?.id
    } else {
      err = (await supabase.from('materials').update(payload).eq('id', id)).error
      if (!err && !isNaN(editQty) && editQty !== Number(material.quantity)) {
        err = (await supabase.rpc('record_adjust', { p_material: id, p_new_qty: editQty, p_note: 'تعديل الكمية' })).error
      }
      if (!err && canCost && !isNaN(editUnitCost) && editUnitCost !== Number(cost?.avg_cost ?? -1)) {
        err = (await supabase.rpc('set_material_cost', { p_material: id, p_unit_cost: editUnitCost })).error
      }
    }
    if (!err && isNew && open.baseQty > 0) {
      err = (await supabase.rpc('record_purchase', {
        p_material: id, p_qty: open.baseQty, p_unit_cost: open.unitCost || 0, p_supplier: payload.supplier, p_note: 'رصيد أول المدة',
      })).error
    }
    setBusy(false)
    if (err) setError(dbError(err)); else onClose()
  }

  async function remove() {
    const { error } = await supabase.from('materials').delete().eq('id', material.id)
    if (error) setError(dbError(error)); else onClose()
  }

  return (
    <Modal title={isNew ? 'خامة جديدة' : `تعديل: ${material.name}`} onClose={() => onClose(false)}>
      <form className="form" onSubmit={save}>
        <div className="two even">
          <label>اسم الخامة *<input value={f.name} onChange={set('name')} required autoFocus placeholder="مثال: شمع صويا" /></label>
          <label>النوع / التصنيف
            <input value={f.category} onChange={set('category')} list="mat-cats" placeholder="شمع، خشب، ورد، تغليف…" />
            <datalist id="mat-cats">{categories.map(c => <option key={c} value={c} />)}</datalist>
          </label>
        </div>
        <UnitFields f={f} setF={setF} />
        <div className="two even">
          <label>التنبيه عند وصول الكمية إلى ({f.unit})<input value={f.min_quantity} onChange={set('min_quantity')} inputMode="decimal" placeholder="0" /></label>
          <label>المورد<input value={f.supplier} onChange={set('supplier')} /></label>
        </div>
        <div className="sub-box">
          <div className="bold small">الكمية المتوفرة حالياً{canCost ? ' وسعرها' : ''}{isNew ? ' (اختياري)' : ''}</div>
          <PurchaseInputs material={tmp} v={opening} setV={setOpening} noPrice={!canCost} />
          {!isNew && !isNaN(editQty) && editQty !== Number(material.quantity) && (
            <div className="muted small">فرق الكمية ({editQty > Number(material.quantity) ? '+' : ''}{num(editQty - Number(material.quantity), 3)} {f.unit}) سيُسجَّل في سجل الحركات كتعديل.</div>
          )}
        </div>
        <label>ملاحظات<textarea rows="2" value={f.notes} onChange={set('notes')} /></label>
        {!isNew && <label className="check"><input type="checkbox" checked={!f.active} onChange={e => setF({ ...f, active: !e.target.checked })} /><span>إخفاء الخامة (لم تعد مستخدمة)</span></label>}
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
          {!isNew && <button type="button" className="btn ghost danger-text" onClick={remove} style={{ marginInlineEnd: 'auto' }}>حذف</button>}
        </div>
      </form>
    </Modal>
  )
}

// v = { qty, mode: 'pack'|'unit', price, priceMode: 'total'|'each' }
export function computePurchase(m, v) {
  const hasPack = Boolean(m.purchase_unit && m.purchase_factor)
  const mode = hasPack ? v.mode : 'unit'
  const q = parseNum(v.qty), p = parseNum(v.price)
  const factor = mode === 'pack' ? Number(m.purchase_factor) : 1
  const baseQty = q > 0 ? q * factor : NaN
  const total = isNaN(p) ? NaN : v.priceMode === 'total' ? p : p * q
  const unitCost = baseQty > 0 && !isNaN(total) ? total / baseQty : NaN
  return { hasPack, mode, baseQty, total, unitCost }
}

export function PurchaseInputs({ material: m, v, setV, compact = false, noPrice = false }) {
  const c = computePurchase(m, v)
  const buyUnit = c.mode === 'pack' ? m.purchase_unit : m.unit
  return (
    <>
      <div className={compact ? 'three' : 'two even'}>
        <label>الكمية
          <div className="inline">
            <input value={v.qty} onChange={e => setV({ ...v, qty: e.target.value })} inputMode="decimal" placeholder="0" />
            {c.hasPack ? (
              <select value={v.mode} onChange={e => setV({ ...v, mode: e.target.value })}>
                <option value="pack">{m.purchase_unit}</option>
                <option value="unit">{m.unit}</option>
              </select>
            ) : <span className="unit-tag">{m.unit}</span>}
          </div>
        </label>
        {!noPrice && <label>السعر (ج.م)
          <div className="inline">
            <input value={v.price} onChange={e => setV({ ...v, price: e.target.value })} inputMode="decimal" placeholder="0" />
            <select value={v.priceMode} onChange={e => setV({ ...v, priceMode: e.target.value })}>
              <option value="total">إجمالي</option>
              <option value="each">لل{buyUnit}</option>
            </select>
          </div>
        </label>}
      </div>
      {!noPrice && c.baseQty > 0 && !isNaN(c.total) && (
        <div className="calc">
          سيُضاف إلى المخزون <b>{num(c.baseQty, 3)} {m.unit}</b> · الإجمالي <b>{money(c.total)}</b> · تكلفة {m.unit} <b>{money(c.unitCost)}</b>
        </div>
      )}
    </>
  )
}

function PurchaseForm({ material, onClose }) {
  const [v, setV] = useState({ qty: '', mode: 'pack', price: '', priceMode: 'total' })
  const [supplier, setSupplier] = useState(material.supplier || '')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const c = computePurchase(material, v)

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.rpc('record_purchase', {
      p_material: material.id, p_qty: c.baseQty, p_unit_cost: c.unitCost, p_supplier: supplier || null, p_note: note || null,
    })
    setBusy(false)
    if (error) setError(dbError(error)); else onClose()
  }

  return (
    <Modal title={`شراء: ${material.name}`} onClose={() => onClose(false)}>
      <form className="form" onSubmit={save}>
        {packLabel(material) && <div className="muted small">{packLabel(material)}</div>}
        <PurchaseInputs material={material} v={v} setV={setV} />
        <div className="two even">
          <label>المورد<input value={supplier} onChange={e => setSupplier(e.target.value)} /></label>
          <label>ملاحظة<input value={note} onChange={e => setNote(e.target.value)} /></label>
        </div>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>إلغاء</button>
          <button className="btn primary" disabled={busy || !(c.baseQty > 0) || isNaN(c.unitCost)}>{busy ? 'جارٍ الحفظ…' : 'تسجيل الشراء'}</button>
        </div>
      </form>
    </Modal>
  )
}

function UseForm({ material, onClose }) {
  const [qty, setQty] = useState('')
  const [mode, setMode] = useState('unit')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const hasPack = Boolean(material.purchase_unit && material.purchase_factor)
  const q = parseNum(qty) * (mode === 'pack' ? Number(material.purchase_factor) : 1)

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.rpc('record_use', { p_material: material.id, p_qty: q, p_note: note || null })
    setBusy(false)
    if (error) setError(dbError(error)); else onClose()
  }

  return (
    <Modal title={`صرف من المخزون: ${material.name}`} onClose={() => onClose(false)}>
      <form className="form" onSubmit={save}>
        <div className="muted small">المتاح: {num(material.quantity, 3)} {material.unit}</div>
        <label>الكمية المصروفة *
          <div className="inline">
            <input value={qty} onChange={e => setQty(e.target.value)} inputMode="decimal" required autoFocus />
            {hasPack ? (
              <select value={mode} onChange={e => setMode(e.target.value)}>
                <option value="unit">{material.unit}</option>
                <option value="pack">{material.purchase_unit}</option>
              </select>
            ) : <span className="unit-tag">{material.unit}</span>}
          </div>
        </label>
        {mode === 'pack' && q > 0 && <div className="muted small">= {num(q, 3)} {material.unit}</div>}
        {q > Number(material.quantity) && <div className="warn small">الكمية تتجاوز المتاح في المخزون</div>}
        <label>سبب الصرف<input value={note} onChange={e => setNote(e.target.value)} placeholder="مثال: طلب العميلة منى، تالف…" /></label>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>إلغاء</button>
          <button className="btn primary" disabled={busy || !(q > 0)}>{busy ? 'جارٍ الحفظ…' : 'صرف'}</button>
        </div>
      </form>
    </Modal>
  )
}

function AdjustForm({ material, onClose }) {
  const [qty, setQty] = useState(String(Number(material.quantity)))
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const q = parseNum(qty)
  const diff = q - Number(material.quantity)

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.rpc('record_adjust', { p_material: material.id, p_new_qty: q, p_note: note || null })
    setBusy(false)
    if (error) setError(dbError(error)); else onClose()
  }

  return (
    <Modal title={`جرد: ${material.name}`} onClose={() => onClose(false)}>
      <form className="form" onSubmit={save}>
        <div className="muted small">الكمية المسجّلة في النظام: {num(material.quantity, 3)} {material.unit}. أدخل الكمية الفعلية بعد العد.</div>
        <label>الكمية الفعلية ({material.unit})<input value={qty} onChange={e => setQty(e.target.value)} inputMode="decimal" required autoFocus /></label>
        {!isNaN(q) && diff !== 0 && <div className="calc">الفرق: <b>{diff > 0 ? '+' : ''}{num(diff, 3)} {material.unit}</b></div>}
        <label>السبب<input value={note} onChange={e => setNote(e.target.value)} placeholder="جرد، تالف، هالك…" /></label>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>إلغاء</button>
          <button className="btn primary" disabled={busy || isNaN(q) || diff === 0}>{busy ? 'جارٍ الحفظ…' : 'حفظ الجرد'}</button>
        </div>
      </form>
    </Modal>
  )
}

function History({ material, canCost, onClose }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('stock_movements')
        .select('id, kind, quantity, balance, note, created_at, created_by').eq('material_id', material.id)
        .order('created_at', { ascending: false }).limit(200)
      let costs = {}
      if (canCost && data?.length) {
        const { data: pc } = await supabase.from('purchase_costs').select('*').in('movement_id', data.map(d => d.id))
        costs = Object.fromEntries((pc || []).map(c => [c.movement_id, c]))
      }
      const { data: profs } = await supabase.from('profiles').select('id, full_name')
      const names = Object.fromEntries((profs || []).map(p => [p.id, p.full_name]))
      setRows((data || []).map(d => ({ ...d, cost: costs[d.id], by: names[d.created_by] })))
    })()
  }, [material.id, canCost])

  return (
    <Modal title={`حركات: ${material.name}`} onClose={onClose} wide>
      {!rows ? <div className="spinner" /> : rows.length === 0 ? <p className="muted">لا توجد حركات بعد.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>التاريخ</th><th>النوع</th><th>الكمية</th><th>الرصيد</th>{canCost && <th>السعر</th>}<th>ملاحظة</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="small">{formatDate(r.created_at)}{r.by && <div className="muted">{r.by}</div>}</td>
                  <td><span className={'kind ' + r.kind}>{KIND[r.kind]}</span></td>
                  <td dir="ltr" className={Number(r.quantity) > 0 ? 'pos' : 'neg'}>{Number(r.quantity) > 0 ? '+' : ''}{num(r.quantity, 3)}</td>
                  <td>{num(r.balance, 3)}</td>
                  {canCost && <td className="small">{r.cost ? <>{money(r.cost.unit_cost)}<div className="muted">إجمالي {money(r.cost.total_cost)}</div></> : '—'}</td>}
                  <td className="small">{r.note || ''}{r.cost?.supplier && <div className="muted">{r.cost.supplier}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
