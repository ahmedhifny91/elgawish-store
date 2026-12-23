import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { Modal } from './Modal.jsx'
import { parseNum, num, money, roundPrice, dbError } from './utils'

// كمية الدفعة من كمية القطعة المحفوظة (يعرض 0.05 على شكل 1/20 كما أُدخلت)
function showQty(v, batch = 1) {
  const x = Number(v) * batch
  const n = Math.abs(x - Math.round(x * 1000) / 1000) < 0.000001 * batch ? Math.round(x * 1000) / 1000 : Number(x.toFixed(6))
  const d = Math.round(1 / n)
  return n < 1 && Math.abs(1 / d - n) < 0.000001 * batch && ![1, 2, 4, 5, 10].includes(d) ? `1/${d}` : String(n)
}

export default function Products({ can }) {
  const canEdit = can('materials.edit')
  const canCost = can('materials.cost')
  const [products, setProducts] = useState([])
  const [recipes, setRecipes] = useState([])
  const [materials, setMaterials] = useState([])
  const [costs, setCosts] = useState({})
  const [tools, setTools] = useState([])
  const [inkRates, setInkRates] = useState({}) // نوع الحبر ← تكلفة الاستخدام الواحد
  const [prodTools, setProdTools] = useState([])
  const [prodInks, setProdInks] = useState([])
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
      const [c, t, i, pt, pi] = await Promise.all([
        supabase.from('material_costs').select('material_id, avg_cost'),
        supabase.from('tools').select('id, name, category, per_use_cost, active').order('name'),
        supabase.from('inks').select('ink_type, per_order_cost').eq('active', true),
        supabase.from('product_tools').select('*'),
        supabase.from('product_inks').select('*'),
      ])
      const failed = [c, t, i, pt, pi].find(x => x.error)
      if (failed) setError(dbError(failed.error))
      setCosts(Object.fromEntries((c.data || []).map(x => [x.material_id, Number(x.avg_cost)])))
      setTools(t.data || []); setProdTools(pt.data || []); setProdInks(pi.data || [])
      const rates = {}
      ;(i.data || []).forEach(x => { rates[x.ink_type] = (rates[x.ink_type] || 0) + Number(x.per_order_cost) })
      setInkRates(rates)
    }
    setLoading(false)
  }, [canCost])
  useEffect(() => { load() }, [load])
  useLive(['products', 'product_materials', 'materials', 'material_costs', 'product_tools', 'product_inks', 'tools', 'inks'], load)

  const matById = useMemo(() => Object.fromEntries(materials.map(m => [m.id, m])), [materials])
  const toolById = useMemo(() => Object.fromEntries(tools.map(t => [t.id, t])), [tools])
  const recipeOf = id => recipes.filter(r => r.product_id === id)
  const materialCost = id => recipeOf(id).reduce((s, r) => s + Number(r.quantity) * (costs[r.material_id] || 0), 0)
  const toolsOf = id => prodTools.filter(r => r.product_id === id)
  const inksOf = id => prodInks.filter(r => r.product_id === id)
  const toolsCost = id => toolsOf(id).reduce((s, r) => s + Number(r.uses) * Number(toolById[r.tool_id]?.per_use_cost || 0), 0)
    + inksOf(id).reduce((s, r) => s + Number(r.uses) * (inkRates[r.ink_type] || 0), 0)
  // كام قطعة أقدر أعمل من المخزن الحالي
  const canMake = id => {
    const rs = recipeOf(id)
    if (!rs.length) return null
    return Math.floor(Math.min(...rs.map(r => Number(matById[r.material_id]?.quantity || 0) / Number(r.quantity))) + 0.001)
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
            const tc = toolsCost(p.id)
            const total = mc + tc + Number(p.extra_cost)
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
                    {tc > 0 && <div><span>الأدوات والأحبار</span><span>{money(tc)}</span></div>}
                    {Number(p.extra_cost) > 0 && <div><span>المصنعية ومبالغ أخرى</span><span>{money(p.extra_cost)}</span></div>}
                    <div className="bold"><span>التكلفة</span><span>{money(total)}</span></div>
                    <div className={profit >= 0 ? 'pos' : 'neg'}><span>الربح</span><span>{money(profit)} {total > 0 && `(${num(profit / total * 100, 0)}%)`}</span></div>
                  </div>
                )}
                <div className="muted small">
                  {recipeOf(p.id).length} خامة
                  {toolsOf(p.id).length + inksOf(p.id).length > 0 && ` · ${toolsOf(p.id).length + inksOf(p.id).length} أداة/حبر`}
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
        recipe={modal.product ? recipeOf(modal.product.id) : []} materials={materials} costs={costs} canCost={canCost}
        tools={tools} inkRates={inkRates} usedTools={modal.product ? toolsOf(modal.product.id) : []} usedInks={modal.product ? inksOf(modal.product.id) : []} onClose={close} />}
      {modal?.type === 'produce' && <Produce product={modal.product} recipe={recipeOf(modal.product.id)} matById={matById} onClose={close} />}
    </div>
  )
}

// قائمة اختيار بتصنيفات وبحث (للخامات وللأدوات)
function Picker({ items, used, onToggle, placeholder, empty }) {
  const [tab, setTab] = useState('')
  const [q, setQ] = useState('')
  const catOf = x => x.category || 'بدون تصنيف'
  const cats = [...new Set(items.map(catOf))].sort()
  const cur = cats.includes(tab) ? tab : (cats[0] || '')
  const shown = q.trim() ? items.filter(x => x.name.includes(q.trim())) : items.filter(x => catOf(x) === cur)
  return (
    <div className="picker">
      <input className="picker-search" value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} />
      {!q.trim() && (
        <div className="tabs">
          {cats.map(c => (
            <button type="button" key={c} className={'tab' + (c === cur ? ' on' : '')} onClick={() => setTab(c)}>
              {c} <span className="tab-count">{items.filter(x => catOf(x) === c).length}</span>
            </button>
          ))}
        </div>
      )}
      <div className="chips">
        {shown.length === 0 && <span className="muted small">{empty}</span>}
        {shown.map(x => (
          <button type="button" key={x.id} className={'chip' + (used.has(x.id) ? ' on' : '')} onClick={() => onToggle(x)}>
            {used.has(x.id) ? '✓ ' : '+ '}{x.name}
            <span className="chip-unit">{x.hint}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function ProductForm({ product, recipe, materials, costs, canCost, tools, inkRates, usedTools, usedInks, readOnly, onClose }) {
  const isNew = !product
  const [f, setF] = useState({
    name: product?.name || '', category: product?.category || '', description: product?.description || '',
    extra_cost: product?.extra_cost ?? '', margin_percent: product?.margin_percent ?? 30,
    sell_price: product?.sell_price ?? '', active: product?.active ?? true,
  })
  // الكميات في النموذج للدفعة كاملة، وتُحفظ للقطعة الواحدة
  const [batch, setBatch] = useState(String(Number(product?.batch_qty || 1)))
  const pieces = parseNum(batch) > 0 ? parseNum(batch) : 1
  const saved = Number(product?.batch_qty || 1)
  const [lines, setLines] = useState(recipe.map(r => ({ material_id: r.material_id, qty: showQty(r.quantity, saved) })))
  // الأدوات والأحبار في قائمة واحدة: المفتاح رقم الأداة أو "ink:النوع"
  const [toolLines, setToolLines] = useState([
    ...usedInks.map(r => ({ id: 'ink:' + r.ink_type, uses: showQty(r.uses, saved) })),
    ...usedTools.map(r => ({ id: r.tool_id, uses: showQty(r.uses, saved) })),
  ])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const matById = Object.fromEntries(materials.map(m => [m.id, m]))
  const used = new Set(lines.map(l => l.material_id))

  const mc = lines.reduce((s, l) => s + (parseNum(l.qty) || 0) * (costs[l.material_id] || 0), 0) / pieces
  const toolItems = [
    ...Object.entries(inkRates).filter(([type, rate]) => rate > 0 || toolLines.some(l => l.id === 'ink:' + type))
      .map(([type, rate]) => ({ id: 'ink:' + type, ink_type: type, name: `أحبار ${type}`, category: 'أحبار', cost: rate, active: true })),
    ...tools.map(t => ({ ...t, cost: Number(t.per_use_cost) })),
  ].map(t => ({ ...t, hint: money(t.cost) }))
  const toolById = Object.fromEntries(toolItems.map(t => [t.id, t]))
  const usedToolIds = new Set(toolLines.map(l => l.id))
  const toolLineCost = l => (parseNum(l.uses) || 0) * (toolById[l.id]?.cost || 0) / pieces
  const tc = toolLines.reduce((s, l) => s + toolLineCost(l), 0)
  const extra = parseNum(f.extra_cost) || 0
  const total = mc + tc + extra
  const suggested = roundPrice(total * (1 + (parseNum(f.margin_percent) || 0) / 100))
  const price = parseNum(f.sell_price) > 0 ? parseNum(f.sell_price) : suggested
  const profit = price - total
  const noPrice = canCost ? [
    ...lines.filter(l => !(costs[l.material_id] > 0)).map(l => matById[l.material_id]?.name),
    ...toolLines.filter(l => !(toolById[l.id]?.cost > 0)).map(l => toolById[l.id]?.name),
  ].filter(Boolean) : []

  const activeMaterials = materials.filter(m => m.active).map(m => ({ ...m, hint: m.unit }))
  function toggleMaterial(m) {
    if (used.has(m.id)) setLines(lines.filter(l => l.material_id !== m.id))
    else setLines([...lines, { material_id: m.id, qty: '' }])
  }
  function toggleTool(t) {
    if (usedToolIds.has(t.id)) setToolLines(toolLines.filter(l => l.id !== t.id))
    else setToolLines([...toolLines, { id: t.id, uses: '1' }])
  }

  async function save(e) {
    e.preventDefault(); setError('')
    if (!(parseNum(batch) > 0)) return setError('يرجى إدخال عدد القطع الناتجة من الدفعة')
    if (lines.some(l => !(parseNum(l.qty) > 0)) || toolLines.some(l => !(parseNum(l.uses) > 0))) return setError('يرجى إدخال كمية صحيحة لكل خامة وأداة')
    setBusy(true)
    const payload = {
      batch_qty: pieces, name: f.name.trim(), category: f.category.trim() || null, description: f.description.trim() || null,
      sell_price: parseNum(f.sell_price) > 0 ? parseNum(f.sell_price) : null, active: f.active,
      ...(canCost ? { extra_cost: parseNum(f.extra_cost) || 0, margin_percent: parseNum(f.margin_percent) || 0 } : {}),
    }
    let id = product?.id, err
    if (isNew) { const r = await supabase.from('products').insert(payload).select('id').single(); err = r.error; id = r.data?.id }
    else err = (await supabase.from('products').update(payload).eq('id', id)).error
    if (!err) err = (await supabase.from('product_materials').delete().eq('product_id', id)).error
    const rows = lines.filter(l => parseNum(l.qty) > 0).map(l => ({ product_id: id, material_id: l.material_id, quantity: parseNum(l.qty) / pieces }))
    if (!err && rows.length) err = (await supabase.from('product_materials').insert(rows)).error
    // من لا يرى التكلفة لا تظهر له الأدوات، فلا نغيّرها عند حفظه
    if (canCost) {
      const valid = toolLines.filter(l => parseNum(l.uses) > 0)
      const isInk = l => String(l.id).startsWith('ink:')
      const inkRows = valid.filter(isInk).map(l => ({ product_id: id, ink_type: l.id.slice(4), uses: parseNum(l.uses) / pieces }))
      const toolRows = valid.filter(l => !isInk(l)).map(l => ({ product_id: id, tool_id: l.id, uses: parseNum(l.uses) / pieces }))
      if (!err) err = (await supabase.from('product_tools').delete().eq('product_id', id)).error
      if (!err && toolRows.length) err = (await supabase.from('product_tools').insert(toolRows)).error
      if (!err) err = (await supabase.from('product_inks').delete().eq('product_id', id)).error
      if (!err && inkRows.length) err = (await supabase.from('product_inks').insert(inkRows)).error
    }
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

          <div className="sub-box" style={{ marginTop: 10 }}>
            <label>عدد القطع الناتجة من الكميات التالية *<input value={batch} onChange={e => setBatch(e.target.value)} inputMode="decimal" required /></label>
            <div className="muted small">مثال: إذا كانت الصبّة الواحدة تنتج ٦ شمعات فاكتب 6، ثم أدخل خامات الصبّة كاملة. يقسم النظام الخامات والأدوات على عدد القطع.</div>
          </div>
          <div className="bold" style={{ margin: '10px 0 6px' }}>🧵 الخامات {pieces === 1 ? 'الداخلة في القطعة الواحدة' : `المستخدمة لإنتاج ${num(pieces)} قطعة`}</div>
          {lines.length === 0 && <div className="muted small">لم تُضف خامات بعد. اختر من القائمة أدناه.</div>}
          {lines.length > 0 && !readOnly && <div className="muted small">يمكن إدخال الكمية ككسر: مثلاً ملصق من ورقة تحتوي على ١٥ ملصقاً = <b dir="ltr">1/15</b> ورقة.</div>}
          {lines.map(l => {
            const m = matById[l.material_id]
            const lineCost = (parseNum(l.qty) || 0) * (costs[l.material_id] || 0) / pieces
            return (
              <div key={l.material_id} className="recipe-line">
                <span className="grow">{m?.name}</span>
                <input value={l.qty} onChange={e => setLines(lines.map(x => x.material_id === l.material_id ? { ...x, qty: e.target.value } : x))}
                  placeholder="الكمية" className="qty" required title="يمكن إدخال كسر مثل 1/15" />
                <span className="unit-tag">{m?.unit}</span>
                {canCost && <span className="muted small line-cost">{costs[l.material_id] > 0 ? <>{money(lineCost)}{pieces !== 1 && ' للقطعة'}</> : <span className="neg">بلا سعر</span>}</span>}
                {!readOnly && <button type="button" className="icon-btn" onClick={() => setLines(lines.filter(x => x.material_id !== l.material_id))}>✕</button>}
              </div>
            )
          })}
          {!readOnly && <Picker items={activeMaterials} used={used} onToggle={toggleMaterial}
            placeholder="🔍 ابحث عن خامة أو ورق أو لون…" empty="لا توجد خامات هنا. أضفها أولاً من صفحة الخامات." />}

          {canCost && (
            <>
              <div className="bold" style={{ margin: '16px 0 6px' }}>🧰 الأدوات والأحبار {pieces === 1 ? 'المستخدمة في القطعة الواحدة' : `المستخدمة لإنتاج ${num(pieces)} قطعة`}</div>
              {toolLines.length === 0 && <div className="muted small">لم تُضف أدوات بعد. اختر من القائمة أدناه ليُضاف نصيب القطعة منها إلى التكلفة.</div>}
              {toolLines.length > 0 && !readOnly && <div className="muted small">الرقم هو عدد مرات استخدام الأداة {pieces === 1 ? 'للقطعة. إذا كانت المرة الواحدة تكفي أكثر من قطعة فاكتب عدد القطع في الخانة أعلاه' : `لإنتاج الـ ${num(pieces)} قطعة كلها`}.</div>}
              {toolLines.map(l => (
                <div key={l.id} className="recipe-line">
                  <span className="grow">{toolById[l.id]?.name || 'أداة'}</span>
                  <input value={l.uses} onChange={e => setToolLines(toolLines.map(x => x.id === l.id ? { ...x, uses: e.target.value } : x))}
                    className="qty" required title="عدد مرات الاستخدام، ويمكن إدخال كسر مثل 1/20" />
                  <span className="unit-tag">مرة</span>
                  <span className="muted small line-cost">{toolById[l.id]?.cost > 0 ? <>{money(toolLineCost(l))}{pieces !== 1 && ' للقطعة'}</> : <span className="neg">بلا سعر</span>}</span>
                  {!readOnly && <button type="button" className="icon-btn" onClick={() => setToolLines(toolLines.filter(x => x.id !== l.id))}>✕</button>}
                </div>
              ))}
              {!readOnly && <Picker items={toolItems.filter(t => t.active)} used={usedToolIds} onToggle={toggleTool}
                placeholder="🔍 ابحث عن أداة أو قالب أو حبر…" empty="لا توجد أدوات هنا. أضفها أولاً من صفحة الأدوات والمستهلكات." />}
            </>
          )}

          {canCost && (
            <div className="two even" style={{ marginTop: 10 }}>
              <label>مبالغ أخرى للقطعة: مصنعية، تغليف… (ج.م)<input value={f.extra_cost} onChange={set('extra_cost')} inputMode="decimal" placeholder="0" /></label>
              <label>هامش الربح %<input value={f.margin_percent} onChange={set('margin_percent')} inputMode="decimal" /></label>
            </div>
          )}

          {canCost && (
            <div className="calc-box">
              {noPrice.length > 0 && <div className="neg small"><span>⚠️ التكلفة ناقصة، لا يوجد سعر لـ: {noPrice.join('، ')}</span></div>}
              <div><span>تكلفة الخامات</span><b>{money(mc)}</b></div>
              <div><span>الأدوات والأحبار</span><b>{money(tc)}</b></div>
              {extra > 0 && <div><span>مبالغ أخرى</span><b>{money(extra)}</b></div>}
              <div><span>التكلفة الكاملة للقطعة</span><b>{money(total)}</b></div>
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
                  const need = Math.round(Number(r.quantity) * (n || 0) * 1000) / 1000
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
