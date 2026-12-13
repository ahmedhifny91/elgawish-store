import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { Modal } from './Modal.jsx'
import { parseNum, num, money, roundPrice, dbError } from './utils'

export default function Products({ can }) {
  const canEdit = can('materials.edit')
  const canCost = can('materials.cost')
  const [products, setProducts] = useState([])
  const [recipes, setRecipes] = useState([])
  const [materials, setMaterials] = useState([])
  const [costs, setCosts] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [modal, setModal] = useState(null)

  const load = useCallback(async () => {
    const [p, r, m] = await Promise.all([
      supabase.from('products').select('*').order('name'),
      supabase.from('product_materials').select('*'),
      supabase.from('materials').select('id, name, category, unit, quantity, purchase_unit, purchase_factor, active').order('name'),
    ])
    if (p.error) setError(dbError(p.error))
    setProducts(p.data || []); setRecipes(r.data || []); setMaterials(m.data || [])
    if (canCost) {
      const { data } = await supabase.from('material_costs').select('material_id, avg_cost')
      setCosts(Object.fromEntries((data || []).map(c => [c.material_id, Number(c.avg_cost)])))
    }
    setLoading(false)
  }, [canCost])
  useEffect(() => { load() }, [load])
  useLive(['products', 'product_materials', 'materials', 'material_costs'], load)

  const matById = useMemo(() => Object.fromEntries(materials.map(m => [m.id, m])), [materials])
  const recipeOf = id => recipes.filter(r => r.product_id === id)
  const materialCost = id => recipeOf(id).reduce((s, r) => s + Number(r.quantity) * (costs[r.material_id] || 0), 0)
  // كام قطعة أقدر أعمل من المخزن الحالي
  const canMake = id => {
    const rs = recipeOf(id)
    if (!rs.length) return null
    return Math.floor(Math.min(...rs.map(r => Number(matById[r.material_id]?.quantity || 0) / Number(r.quantity))))
  }

  const filtered = products.filter(p => p.active || modal === 'hidden')
    .filter(p => !q.trim() || p.name.includes(q.trim()) || (p.category || '').includes(q.trim()))
  const close = (reload = true) => { setModal(null); if (reload) load() }

  return (
    <div>
      <div className="page-head">
        <div><h1>المنتجات والتسعير</h1><div className="muted">مكوّنات كل منتج وتكلفته وسعر بيعه</div></div>
        {canEdit && <div className="actions"><button className="btn primary" onClick={() => setModal({ type: 'edit', product: null })}>+ منتج جديد</button></div>}
      </div>
      <input className="search" placeholder="ابحث باسم المنتج…" value={q} onChange={e => setQ(e.target.value)} />
      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}

      {loading ? <div className="spinner" /> : filtered.length === 0 ? (
        <div className="card empty"><div className="big-icon">🏷️</div>
          <p className="muted">{products.length ? 'لا توجد نتائج' : 'لا توجد منتجات بعد. أضف منتجاً وحدّد الخامات التي يستهلكها، وسيحسب النظام التكلفة وسعر البيع.'}</p></div>
      ) : (
        <div className="grid-cards">
          {filtered.map(p => {
            const mc = materialCost(p.id)
            const total = mc + Number(p.extra_cost)
            const suggested = roundPrice(total * (1 + Number(p.margin_percent) / 100))
            const price = p.sell_price != null ? Number(p.sell_price) : suggested
            const profit = price - total
            const make = canMake(p.id)
            return (
              <div key={p.id} className="card product">
                <div className="product-head">
                  <div className="bold">{p.name}</div>
                  {p.category && <span className="badge soft">{p.category}</span>}
                </div>
                <div className="price">{money(price)}</div>
                {canCost && (
                  <div className="small cost-lines">
                    <div><span>الخامات</span><span>{money(mc)}</span></div>
                    {Number(p.extra_cost) > 0 && <div><span>المصنعية والتغليف</span><span>{money(p.extra_cost)}</span></div>}
                    <div className="bold"><span>التكلفة</span><span>{money(total)}</span></div>
                    <div className={profit >= 0 ? 'pos' : 'neg'}><span>الربح</span><span>{money(profit)} {total > 0 && `(${num(profit / total * 100, 0)}%)`}</span></div>
                  </div>
                )}
                <div className="muted small">
                  {recipeOf(p.id).length} خامة
                  {make !== null && <> · <span className={make > 0 ? '' : 'warn-inline'}>المخزون يكفي لـ {make} قطعة</span></>}
                </div>
                <div className="row-actions">
                  {canEdit && <button className="btn ghost small" onClick={() => setModal({ type: 'produce', product: p })}>تصنيع</button>}
                  {canEdit && <button className="btn ghost small" onClick={() => setModal({ type: 'edit', product: p })}>تعديل</button>}
                  {!canEdit && <button className="btn ghost small" onClick={() => setModal({ type: 'edit', product: p, readOnly: true })}>التفاصيل</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {modal?.type === 'edit' && <ProductForm product={modal.product} readOnly={modal.readOnly}
        recipe={modal.product ? recipeOf(modal.product.id) : []} materials={materials} costs={costs} canCost={canCost} onClose={close} />}
      {modal?.type === 'produce' && <Produce product={modal.product} recipe={recipeOf(modal.product.id)} matById={matById} onClose={close} />}
    </div>
  )
}

function ProductForm({ product, recipe, materials, costs, canCost, readOnly, onClose }) {
  const isNew = !product
  const [f, setF] = useState({
    name: product?.name || '', category: product?.category || '', description: product?.description || '',
    extra_cost: product?.extra_cost ?? '', margin_percent: product?.margin_percent ?? 30,
    sell_price: product?.sell_price ?? '', active: product?.active ?? true,
  })
  const [lines, setLines] = useState(recipe.map(r => ({ material_id: r.material_id, qty: String(Number(r.quantity)) })))
  const [tab, setTab] = useState('')
  const [pickQ, setPickQ] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const matById = Object.fromEntries(materials.map(m => [m.id, m]))
  const used = new Set(lines.map(l => l.material_id))

  const mc = lines.reduce((s, l) => s + (parseNum(l.qty) || 0) * (costs[l.material_id] || 0), 0)
  const total = mc + (parseNum(f.extra_cost) || 0)
  const suggested = roundPrice(total * (1 + (parseNum(f.margin_percent) || 0) / 100))
  const price = parseNum(f.sell_price) > 0 ? parseNum(f.sell_price) : suggested
  const profit = price - total

  const active = materials.filter(m => m.active)
  const cats = [...new Set(active.map(m => m.category || 'بدون تصنيف'))].sort()
  const curTab = cats.includes(tab) ? tab : (cats[0] || '')
  const shown = pickQ.trim()
    ? active.filter(m => m.name.includes(pickQ.trim()))
    : active.filter(m => (m.category || 'بدون تصنيف') === curTab)
  function toggleMaterial(m) {
    if (used.has(m.id)) setLines(lines.filter(l => l.material_id !== m.id))
    else setLines([...lines, { material_id: m.id, qty: '' }])
  }

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    const payload = {
      name: f.name.trim(), category: f.category.trim() || null, description: f.description.trim() || null,
      sell_price: parseNum(f.sell_price) > 0 ? parseNum(f.sell_price) : null, active: f.active,
      ...(canCost ? { extra_cost: parseNum(f.extra_cost) || 0, margin_percent: parseNum(f.margin_percent) || 0 } : {}),
    }
    let id = product?.id, err
    if (isNew) { const r = await supabase.from('products').insert(payload).select('id').single(); err = r.error; id = r.data?.id }
    else err = (await supabase.from('products').update(payload).eq('id', id)).error
    if (!err) err = (await supabase.from('product_materials').delete().eq('product_id', id)).error
    const rows = lines.filter(l => parseNum(l.qty) > 0).map(l => ({ product_id: id, material_id: l.material_id, quantity: parseNum(l.qty) }))
    if (!err && rows.length) err = (await supabase.from('product_materials').insert(rows)).error
    setBusy(false)
    if (err) setError(dbError(err)); else onClose()
  }

  async function remove() {
    const { error } = await supabase.from('products').delete().eq('id', product.id)
    if (error) setError(dbError(error)); else onClose()
  }

  return (
    <Modal title={isNew ? 'منتج جديد' : product.name} onClose={() => onClose(false)} wide>
      <form className="form" onSubmit={save}>
        <fieldset disabled={readOnly} className="plain">
          <div className="two even">
            <label>اسم المنتج *<input value={f.name} onChange={set('name')} required autoFocus placeholder="مثال: شمعة برطمان ٢٠٠ جرام" /></label>
            <label>التصنيف<input value={f.category} onChange={set('category')} placeholder="شموع، هدايا، توزيعات…" /></label>
          </div>

          <div className="bold" style={{ margin: '10px 0 6px' }}>الخامات الداخلة في القطعة الواحدة</div>
          {lines.length === 0 && <div className="muted small">لم تُضف خامات بعد. اختر من القائمة أدناه.</div>}
          {lines.length > 0 && !readOnly && <div className="muted small">يمكن إدخال الكمية ككسر: مثلاً ملصق من ورقة تحتوي على ١٥ ملصقاً = <b dir="ltr">1/15</b> ورقة.</div>}
          {lines.map(l => {
            const m = matById[l.material_id]
            const lineCost = (parseNum(l.qty) || 0) * (costs[l.material_id] || 0)
            return (
              <div key={l.material_id} className="recipe-line">
                <span className="grow">{m?.name}</span>
                <input value={l.qty} onChange={e => setLines(lines.map(x => x.material_id === l.material_id ? { ...x, qty: e.target.value } : x))}
                  placeholder="الكمية" className="qty" required title="يمكن إدخال كسر مثل 1/15" />
                <span className="unit-tag">{m?.unit}</span>
                {canCost && <span className="muted small line-cost">{money(lineCost)}</span>}
                {!readOnly && <button type="button" className="icon-btn" onClick={() => setLines(lines.filter(x => x.material_id !== l.material_id))}>✕</button>}
              </div>
            )
          })}
          {!readOnly && (
            <div className="picker">
              <input className="picker-search" value={pickQ} onChange={e => setPickQ(e.target.value)} placeholder="🔍 ابحث عن خامة…" />
              {!pickQ.trim() && (
                <div className="tabs">
                  {cats.map(c => (
                    <button type="button" key={c} className={'tab' + (c === curTab ? ' on' : '')} onClick={() => setTab(c)}>
                      {c} <span className="tab-count">{active.filter(m => (m.category || 'بدون تصنيف') === c).length}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="chips">
                {shown.length === 0 && <span className="muted small">لا توجد خامات هنا. أضفها أولاً من صفحة الخامات.</span>}
                {shown.map(m => (
                  <button type="button" key={m.id} className={'chip' + (used.has(m.id) ? ' on' : '')} onClick={() => toggleMaterial(m)}>
                    {used.has(m.id) ? '✓ ' : '+ '}{m.name}
                    <span className="chip-unit">{m.unit}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {canCost && (
            <div className="two even" style={{ marginTop: 10 }}>
              <label>المصنعية / التغليف / تكاليف أخرى للقطعة (ج.م)<input value={f.extra_cost} onChange={set('extra_cost')} inputMode="decimal" placeholder="0" /></label>
              <label>هامش الربح %<input value={f.margin_percent} onChange={set('margin_percent')} inputMode="decimal" /></label>
            </div>
          )}

          {canCost && (
            <div className="calc-box">
              <div><span>تكلفة الخامات</span><b>{money(mc)}</b></div>
              <div><span>التكلفة الكلية</span><b>{money(total)}</b></div>
              <div><span>السعر المقترح (+{num(parseNum(f.margin_percent) || 0, 1)}%)</span><b>{money(suggested)}</b></div>
            </div>
          )}

          <div className="two even" style={{ marginTop: 10 }}>
            <label>سعر البيع (ج.م)
              <div className="inline">
                <input value={f.sell_price} onChange={set('sell_price')} inputMode="decimal" placeholder={canCost ? `المقترح ${num(suggested)}` : ''} />
                {canCost && !readOnly && <button type="button" className="btn ghost small" onClick={() => setF({ ...f, sell_price: String(suggested) })}>المقترح</button>}
              </div>
            </label>
            {canCost && <div className={'profit-box ' + (profit >= 0 ? 'pos' : 'neg')}>ربح القطعة: <b>{money(profit)}</b>{total > 0 && <> ({num(profit / total * 100, 0)}%)</>}</div>}
          </div>
          <label style={{ marginTop: 10 }}>الوصف<textarea rows="2" value={f.description} onChange={set('description')} /></label>
          {!isNew && <label className="check"><input type="checkbox" checked={!f.active} onChange={e => setF({ ...f, active: !e.target.checked })} /><span>إخفاء المنتج</span></label>}
        </fieldset>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>{readOnly ? 'إغلاق' : 'إلغاء'}</button>
          {!readOnly && <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>}
          {!isNew && !readOnly && <button type="button" className="btn ghost danger-text" onClick={remove} style={{ marginInlineEnd: 'auto' }}>حذف</button>}
        </div>
      </form>
    </Modal>
  )
}

function Produce({ product, recipe, matById, onClose }) {
  const [count, setCount] = useState('1')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const n = parseNum(count)

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.rpc('produce_product', { p_product: product.id, p_count: n, p_note: note || null })
    setBusy(false)
    if (error) setError(error.message); else onClose()
  }

  return (
    <Modal title={`تصنيع: ${product.name}`} onClose={() => onClose(false)}>
      <form className="form" onSubmit={save}>
        <label>عدد القطع<input value={count} onChange={e => setCount(e.target.value)} inputMode="decimal" required autoFocus /></label>
        {recipe.length === 0 ? <div className="warn">لم تُحدَّد خامات لهذا المنتج بعد.</div> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>الخامة</th><th>الكمية المطلوبة</th><th>المتاح</th></tr></thead>
              <tbody>
                {recipe.map(r => {
                  const m = matById[r.material_id]
                  const need = Number(r.quantity) * (n || 0)
                  return (
                    <tr key={r.material_id} className={need > Number(m?.quantity || 0) ? 'neg' : ''}>
                      <td>{m?.name}</td><td>{num(need, 3)} {m?.unit}</td><td>{num(m?.quantity, 3)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <label>ملاحظة<input value={note} onChange={e => setNote(e.target.value)} placeholder="مثال: طلب العميلة منى" /></label>
        {error && <div className="alert pre">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>إلغاء</button>
          <button className="btn primary" disabled={busy || !(n > 0) || !recipe.length}>{busy ? 'جارٍ الصرف…' : 'صرف الخامات'}</button>
        </div>
      </form>
    </Modal>
  )
}
