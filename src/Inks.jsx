// أحبار الطابعة: رصيد بالعبوات لكل لون، شراء مجموعة أو لون منفرد، وزر "نفدت عبوة"
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { Modal } from './Modal.jsx'
import { parseNum, money, num, dbError } from './utils'
import { shortDate } from './orderUtils'
import { ExpenseFields } from './Tools.jsx'

const todayStr = () => new Date().toLocaleDateString('en-CA')
export const INK_TYPES = ['فوتو', 'سبلميشن']
const SWATCHES = ['#1f1f1f', '#00a3e0', '#d6246e', '#f2c500', '#7fd3f7', '#f49ac1', '#9e9e9e', '#ffffff']

export default function Inks({ onCost, onEdit }) {
  const [inks, setInks] = useState([])
  const [last, setLast] = useState({})
  const [error, setError] = useState('')
  const [finishing, setFinishing] = useState(null)

  const load = useCallback(async () => {
    const [i, m] = await Promise.all([
      supabase.from('inks').select('*').order('sort').order('id'),
      supabase.from('ink_movements').select('ink_id, created_at').eq('kind', 'finish').order('created_at', { ascending: false }).limit(200),
    ])
    if (i.error) return setError(dbError(i.error))
    const l = {}
    ;(m.data || []).forEach(r => { if (!l[r.ink_id]) l[r.ink_id] = r.created_at })
    setInks(i.data || []); setLast(l)
    onCost?.((i.data || []).filter(x => x.active).reduce((s, x) => s + Number(x.per_order_cost), 0))
  }, [onCost])
  useEffect(() => { load() }, [load])
  useLive(['inks', 'ink_movements'], load)

  const active = inks.filter(x => x.active)
  const perOrder = active.reduce((s, x) => s + Number(x.per_order_cost), 0)

  return (
    <div className="ink-section">
      <div className="tools-head" style={{ marginBottom: 8 }}>
        <div>
          <div className="section-title">🖨️ أحبار الطابعة</div>
          <div className="muted small">تكلفة استخدام كل الأحبار مرة واحدة: <b>{money(perOrder)}</b> · لتسجيل شراء أحبار: «+ أداة جديدة» ثم اختر «أحبار»</div>
        </div>
        <div className="actions">
          <button className="btn ghost small" onClick={() => onEdit({ ink: null })}>+ لون</button>
        </div>
      </div>
      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}

      {[...INK_TYPES, ...new Set(inks.map(x => x.ink_type).filter(t => !INK_TYPES.includes(t)))].map(type => (
        <div key={type} className="ink-type">
          <div className="bold small" style={{ margin: '8px 0 6px' }}>حبر {type}</div>
          <div className="ink-grid">
        {inks.filter(x => x.ink_type === type).map(x => {
          const q = Number(x.quantity)
          return (
            <div key={x.id} className={'card ink-card' + (x.active ? '' : ' off')}>
              <div className="ink-top">
                <span className="ink-dot" style={{ background: x.color }} />
                <b className="grow">{x.name}</b>
                <button className="icon-btn sm" title="تعديل" onClick={() => onEdit({ ink: x })}>✏️</button>
              </div>
              <div className={'ink-qty' + (q <= 0 ? ' neg' : q <= 1 ? ' low' : '')}>{num(q, 0)} <span className="small">عبوة</span></div>
              <div className="muted small">
                {Number(x.avg_cost) > 0 ? <>متوسط سعر العبوة {money(x.avg_cost)}</> : <span className="neg">لم يُحدَّد سعر العبوة (اضغط ✏️)</span>}
                <br />تكفي العبوة {num(x.orders_per_bottle, 0)} مرة طباعة · {money(x.per_order_cost)} للمرة
                {last[x.id] && <><br />آخر نفاد: {shortDate(last[x.id])}</>}
                {!x.active && <><br />موقوف</>}
              </div>
              <button className="btn ghost small" disabled={q < 1} onClick={() => setFinishing(x)}>نفدت عبوة</button>
            </div>
          )
        })}
      </div>
        </div>
      ))}

      {finishing && <FinishConfirm ink={finishing} onClose={() => setFinishing(null)} onSaved={() => { setFinishing(null); load() }} />}
    </div>
  )
}

// لوحة الأحبار داخل نموذج «أداة جديدة»: تسجيل شراء أو تعديل لون (نفس الشاشة)
export function InkPanel({ canExpense, initial, onClose, onSaved }) {
  const [mode, setMode] = useState(initial ? 'edit' : 'buy')
  const [inks, setInks] = useState([])
  const [type, setType] = useState(initial?.ink?.ink_type || INK_TYPES[0])
  const [sel, setSel] = useState(initial ? (initial.ink ? initial.ink.id : 'new') : null)
  const [error, setError] = useState('')
  useEffect(() => {
    supabase.from('inks').select('*').order('sort').order('id')
      .then(({ data, error }) => error ? setError(dbError(error)) : setInks(data || []))
  }, [])
  const types = [...new Set([...INK_TYPES, ...inks.map(x => x.ink_type)])]
  const ofType = inks.filter(x => x.ink_type === type)
  const cur = sel && sel !== 'new' ? inks.find(x => x.id === sel) : null
  const pickType = x => { setType(x); if (mode === 'edit') setSel(null) }

  return (
    <div className="form">
      <div className="chips">
        <button type="button" className={'chip' + (mode === 'buy' ? ' on' : '')} onClick={() => setMode('buy')}>🛒 تسجيل شراء</button>
        <button type="button" className={'chip' + (mode === 'edit' ? ' on' : '')} onClick={() => setMode('edit')}>✏️ تعديل الرصيد أو السعر</button>
      </div>
      <div className="muted small">نوع الحبر</div>
      <div className="chips">
        {types.map(x => <button type="button" key={x} className={'chip' + (type === x ? ' on' : '')} onClick={() => pickType(x)}>حبر {x}</button>)}
      </div>
      {error && <div className="alert">{error}</div>}
      {mode === 'buy'
        ? <InkPurchase key={type} inks={inks.filter(x => x.active)} type={type} canExpense={canExpense} onClose={onClose} onSaved={onSaved} />
        : <>
          <div className="muted small">اختر اللون</div>
          <div className="chips">
            {ofType.map(x => (
              <button type="button" key={x.id} className={'chip' + (sel === x.id ? ' on' : '')} onClick={() => setSel(x.id)}>
                <span className="ink-dot sm" style={{ background: x.color }} /> {x.name} <span className="chip-unit">{num(x.quantity, 0)}</span>
              </button>
            ))}
            <button type="button" className={'chip' + (sel === 'new' ? ' on' : '')} onClick={() => setSel('new')}>+ لون جديد</button>
          </div>
          {sel && (sel === 'new' || cur) && <InkEditor key={String(sel) + type} ink={cur} type={type} next={inks.length + 1} onClose={onClose} onSaved={onSaved} />}
        </>}
    </div>
  )
}

function InkPurchase({ inks, type, canExpense, onClose, onSaved }) {
  const [target, setTarget] = useState('set')
  const [count, setCount] = useState('1')
  const [total, setTotal] = useState('')
  const [exp, setExp] = useState({ on: canExpense, date: todayStr(), method: 'نقداً' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ofType = inks.filter(x => x.ink_type === type)
  const setColors = ofType.filter(x => x.in_set)
  const n = parseNum(count), t = parseNum(total)
  const bottles = target === 'set' ? n * setColors.length : n
  const unit = n > 0 && t >= 0 && bottles > 0 ? t / bottles : null

  async function save(e) {
    e.preventDefault(); setError('')
    if (target === 'set' && !setColors.length) return setError('لا توجد ألوان ضمن هذه المجموعة')
    if (!(n > 0) || !(t >= 0)) return setError('يرجى إدخال العدد والسعر الإجمالي')
    setBusy(true)
    const { error } = await supabase.rpc('ink_purchase', {
      p_ink: target === 'set' ? null : Number(target), p_count: n, p_total: t,
      p_date: exp.date, p_method: exp.method, p_expense: canExpense && exp.on, p_type: type,
    })
    setBusy(false)
    if (error) setError(dbError(error)); else onSaved()
  }

  return (
    <form className="form" onSubmit={save}>
      <div className="muted small">ما الذي اشتريته؟</div>
      <div className="chips">
        <button type="button" className={'chip' + (target === 'set' ? ' on' : '')} onClick={() => setTarget('set')}>مجموعة كاملة ({setColors.length} ألوان)</button>
        {ofType.map(x => (
          <button type="button" key={x.id} className={'chip' + (target === String(x.id) ? ' on' : '')} onClick={() => setTarget(String(x.id))}>
            <span className="ink-dot sm" style={{ background: x.color }} /> {x.name}
          </button>
        ))}
      </div>
      <div className="two even">
        <label>{target === 'set' ? 'عدد المجموعات' : 'عدد العبوات'}<input value={count} onChange={e => setCount(e.target.value)} inputMode="decimal" /></label>
        <label>السعر الإجمالي (ج.م)<input value={total} onChange={e => setTotal(e.target.value)} inputMode="decimal" /></label>
      </div>
      {unit != null && (
        <div className="hint-box">
          {target === 'set' ? <>سيُضاف {num(n, 0)} عبوة لكل لون ({setColors.map(x => x.name).join('، ')})</> : <>سيُضاف {num(n, 0)} عبوة</>}
          {' · '}سعر العبوة الواحدة <b>{money(unit)}</b>
        </div>
      )}
      {canExpense && <ExpenseFields e={exp} setE={setExp} />}
      {error && <div className="alert">{error}</div>}
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
        <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'تسجيل الشراء'}</button>
      </div>
    </form>
  )
}

function InkEditor({ ink, type, next, onClose, onSaved }) {
  const isNew = !ink
  const [f, setF] = useState({
    name: ink?.name || '', color: ink?.color || '#9e9e9e', ink_type: ink?.ink_type || type,
    orders_per_bottle: ink ? String(Number(ink.orders_per_bottle)) : '50',
    quantity: ink ? String(Number(ink.quantity)) : '0',
    avg_cost: ink && Number(ink.avg_cost) > 0 ? String(Number(Number(ink.avg_cost).toFixed(2))) : '',
    in_set: ink?.in_set ?? true, active: ink?.active ?? true,
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)

  async function save(e) {
    e.preventDefault(); setError('')
    const life = parseNum(f.orders_per_bottle), q = parseNum(f.quantity)
    const price = f.avg_cost.trim() === '' ? 0 : parseNum(f.avg_cost)
    if (!(price >= 0)) return setError('يرجى إدخال سعر العبوة بشكل صحيح')
    if (!f.name.trim()) return setError('يرجى إدخال اسم اللون')
    if (!(life > 0)) return setError('يرجى إدخال عدد مرات الطباعة التي تكفيها العبوة')
    if (!(q >= 0)) return setError('يرجى إدخال الرصيد بشكل صحيح')
    setBusy(true)
    const payload = { name: f.name.trim(), ink_type: f.ink_type, color: f.color, orders_per_bottle: life, quantity: q, avg_cost: price, in_set: f.in_set, active: f.active }
    const { error } = isNew
      ? await supabase.from('inks').insert({ ...payload, sort: next })
      : await supabase.from('inks').update(payload).eq('id', ink.id)
    setBusy(false)
    if (error) setError(dbError(error)); else onSaved()
  }
  async function remove() {
    setBusy(true)
    const { error } = await supabase.from('inks').delete().eq('id', ink.id)
    setBusy(false)
    if (error) setError(dbError(error)); else onSaved()
  }

  return (
    <>
      <form className="form" onSubmit={save}>
        <label>اسم اللون *<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="مثال: أزرق فاتح" autoFocus={isNew} /></label>
        <div className="chips">
          {SWATCHES.map(c => (
            <button type="button" key={c} className={'chip' + (f.color === c ? ' on' : '')} onClick={() => setF({ ...f, color: c })} aria-label={c}>
              <span className="ink-dot" style={{ background: c }} />
            </button>
          ))}
        </div>
        <div className="two even">
          <label>تكفي العبوة (عدد مرات الطباعة) *<input value={f.orders_per_bottle} onChange={e => setF({ ...f, orders_per_bottle: e.target.value })} inputMode="decimal" /></label>
          <label>الرصيد الحالي (عبوة)<input value={f.quantity} onChange={e => setF({ ...f, quantity: e.target.value })} inputMode="decimal" /></label>
        </div>
        <label>سعر العبوة الواحدة (ج.م)<input value={f.avg_cost} onChange={e => setF({ ...f, avg_cost: e.target.value })} inputMode="decimal" placeholder="مثال: 50" /></label>
        {parseNum(f.avg_cost) > 0 && parseNum(f.orders_per_bottle) > 0 && <div className="hint-box">تكلفة هذا اللون في المرة الواحدة: <b>{money(parseNum(f.avg_cost) / parseNum(f.orders_per_bottle))}</b></div>}
        <div className="muted small">يُستخدم عدد مرات الطباعة لحساب تكلفة المرة الواحدة من سعر العبوة. لإضافة عبوات مشتراة استخدم «تسجيل شراء» حتى يُحتسب سعرها ويُسجَّل في المصروفات.</div>
        <label className="check"><input type="checkbox" checked={f.in_set} onChange={e => setF({ ...f, in_set: e.target.checked })} /> ضمن المجموعة (يُضاف عند شراء مجموعة كاملة)</label>
        {!isNew && <label className="check"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> نشط (ألغِ التحديد إذا توقف استخدام هذا اللون)</label>}
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          {!isNew && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDel(true)}>حذف</button>}
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        </div>
      </form>
      {confirmDel && (
        <Modal title={`حذف حبر ${ink.name}`} onClose={() => setConfirmDel(false)}>
          <p>هل أنت متأكد؟ سيُحذف اللون وسجل حركته، وتبقى تكلفة الطلبات السابقة كما هي.</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setConfirmDel(false)}>رجوع</button>
            <button className="btn danger" onClick={remove}>حذف</button>
          </div>
        </Modal>
      )}
    </>
  )
}

function FinishConfirm({ ink, onClose, onSaved }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function go() {
    setBusy(true)
    const { error } = await supabase.rpc('ink_finish', { p_ink: ink.id })
    setBusy(false)
    if (error) setError(dbError(error)); else onSaved()
  }
  return (
    <Modal title={`نفاد عبوة حبر ${ink.name}`} onClose={onClose}>
      <p>سيُنقص رصيد اللون {ink.name} عبوة واحدة ليصبح {num(Number(ink.quantity) - 1, 0)} عبوة.</p>
      {error && <div className="alert">{error}</div>}
      <div className="modal-actions">
        <button className="btn ghost" onClick={onClose}>رجوع</button>
        <button className="btn primary" disabled={busy} onClick={go}>{busy ? 'جارٍ الحفظ…' : 'تأكيد'}</button>
      </div>
    </Modal>
  )
}
