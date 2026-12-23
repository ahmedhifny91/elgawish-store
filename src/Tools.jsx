import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useLive } from './live'
import { Modal } from './Modal.jsx'
import { parseNum, money, num, dbError } from './utils'
import { METHODS, shortDate } from './orderUtils'
import Inks, { InkPanel } from './Inks.jsx'

const CATS = ['طباعة', 'أحبار', 'قوالب', 'أجهزة ومعدات', 'أدوات يدوية', 'أخرى']
const todayStr = () => new Date().toLocaleDateString('en-CA')

export default function Tools({ can }) {
  const canExpense = can('expenses.edit')
  const [tools, setTools] = useState([])
  const [usage, setUsage] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [renewing, setRenewing] = useState(null)
  const [showOff, setShowOff] = useState(false)
  const [inkCost, setInkCost] = useState(0)
  const [inkEdit, setInkEdit] = useState(null)

  const load = useCallback(async () => {
    const [t, u] = await Promise.all([
      supabase.from('tools').select('*').order('name'),
      supabase.from('order_tools').select('tool_id, uses, created_at'),
    ])
    if (t.error) setError(dbError(t.error))
    const list = t.data || []
    const since = Object.fromEntries(list.map(x => [x.id, x.renewed_at]))
    const use = {}
    ;(u.data || []).forEach(r => { if (r.created_at >= since[r.tool_id]) use[r.tool_id] = (use[r.tool_id] || 0) + Number(r.uses) })
    setTools(list); setUsage(use); setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])
  useLive(['tools', 'order_tools'], load)

  const shown = tools.filter(t => showOff || t.active)
  const autoSum = tools.filter(t => t.active && t.auto_apply).reduce((s, t) => s + Number(t.per_use_cost), 0) + inkCost

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>الأدوات والمستهلكات</h1>
          <div className="muted">تُضاف الأدوات والأحبار إلى كل منتج من صفحة المنتجات · التحميل التلقائي على الطلب الخاص {money(autoSum)}</div>
        </div>
        <div className="actions"><button className="btn primary" onClick={() => setEditing('new')}>+ أداة جديدة</button></div>
      </div>
      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}
      <Inks onCost={setInkCost} onEdit={setInkEdit} />

      <div className="section-title" style={{ margin: '18px 0 8px' }}>🧰 الأدوات والأجهزة</div>
      {tools.some(t => !t.active) && (
        <label className="check" style={{ marginBottom: 8 }}><input type="checkbox" checked={showOff} onChange={e => setShowOff(e.target.checked)} /> عرض الأدوات الموقوفة</label>
      )}

      {loading ? <div className="spinner" /> : shown.length === 0 ? (
        <div className="card empty">
          <div className="big-icon">🧰</div>
          <p className="muted">أضف الأدوات والمستلزمات التي تُستهلك أثناء العمل، مثل الطابعة والقوالب.<br />
            أدخل سعرها والعدد التقريبي لمرات استخدامها، وسيحتسب النظام نصيب كل قطعة منها في التكلفة.</p>
        </div>
      ) : (
        <div className="tools-grid">
          {shown.map(t => {
            const used = usage[t.id] || 0
            const pct = Math.min(used / Number(t.life_uses) * 100, 100)
            const done = used >= Number(t.life_uses)
            return (
              <div key={t.id} className={'card tool-card' + (t.active ? '' : ' off')}>
                <div className="tool-top">
                  <div className="grow">
                    <div className="bold">{t.name}</div>
                    <div className="muted small">{t.category || 'بدون تصنيف'}{t.bought_at && ` · تاريخ الشراء ${shortDate(t.bought_at)}`}</div>
                  </div>
                  {t.auto_apply && t.active && <span className="badge soft" title="تُحتسب تلقائياً على الطلبات الخاصة">تلقائي</span>}
                  {!t.active && <span className="badge soft">موقوفة</span>}
                </div>
                <div className="tool-nums">
                  <div><span className="muted small">السعر</span><b>{money(t.price)}</b></div>
                  <div><span className="muted small">العمر التقديري</span><b>{num(t.life_uses)} مرة</b></div>
                  <div><span className="muted small">تكلفة المرة</span><b>{money(t.per_use_cost)}</b></div>
                </div>
                <div className="life">
                  <div className="life-bar"><div className={done ? 'over' : pct > 80 ? 'near' : ''} style={{ width: pct + '%' }} /></div>
                  <div className="small">{done
                    ? <span className="neg bold">انتهى العمر التقديري ({num(used)} من {num(t.life_uses)}) · يلزم التجديد</span>
                    : <span className="muted">استُخدمت في {num(used)} من {num(t.life_uses)} · المتبقي {num(Number(t.life_uses) - used)}</span>}</div>
                </div>
                <div className="tool-actions">
                  <button className="btn ghost small" onClick={() => setEditing(t)}>✏️ تعديل</button>
                  <button className="btn ghost small" onClick={() => setRenewing(t)}>🔄 تجديد / شراء بديل</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {editing && <ToolForm tool={editing === 'new' ? null : editing} canExpense={canExpense} used={editing !== 'new' ? usage[editing.id] || 0 : 0}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
      {inkEdit && <ToolForm tool={null} inkEdit={inkEdit} canExpense={canExpense} used={0} onClose={() => setInkEdit(null)} onSaved={() => setInkEdit(null)} />}
      {renewing && <RenewForm tool={renewing} canExpense={canExpense} onClose={() => setRenewing(null)} onSaved={() => { setRenewing(null); load() }} />}
    </div>
  )
}

export function ExpenseFields({ e, setE, dateAlways, canExpense = true }) {
  return (
    <>
      {canExpense && <label className="check"><input type="checkbox" checked={e.on} onChange={x => setE({ ...e, on: x.target.checked })} /> تسجيل السعر ضمن المصروفات (أدوات ومعدات)</label>}
      {dateAlways && !(canExpense && e.on) && <label>تاريخ الشراء<input type="date" value={e.date} max={todayStr()} onChange={x => setE({ ...e, date: x.target.value })} /></label>}
      {canExpense && e.on && (
        <div className="two even">
          <label>تاريخ الشراء<input type="date" value={e.date} max={todayStr()} onChange={x => setE({ ...e, date: x.target.value })} /></label>
          <label>طريقة الدفع<select value={e.method} onChange={x => setE({ ...e, method: x.target.value })}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
        </div>
      )}
    </>
  )
}

async function addExpense(e, amount, name) {
  if (!e.on || !(amount > 0)) return
  const { error } = await supabase.from('expenses').insert({ category: 'أدوات ومعدات', amount, expense_date: e.date, method: e.method, note: name })
  if (error) throw error
}

function ToolForm({ tool, inkEdit, canExpense, used, onClose, onSaved }) {
  const isNew = !tool
  const [f, setF] = useState({
    name: tool?.name || '', category: inkEdit ? 'أحبار' : tool?.category || '', price: tool ? String(Number(tool.price)) : '',
    life_uses: tool ? String(Number(tool.life_uses)) : '', auto_apply: tool?.auto_apply ?? false,
    active: tool?.active ?? true, notes: tool?.notes || '',
  })
  const [exp, setExp] = useState({ on: isNew && canExpense, date: tool?.bought_at || todayStr(), method: 'نقداً' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const price = parseNum(f.price), life = parseNum(f.life_uses)
  const per = price >= 0 && life > 0 ? price / life : null

  async function save(e) {
    e.preventDefault(); setError('')
    if (!f.name.trim()) return setError('يرجى إدخال اسم الأداة')
    if (!(price >= 0) || !(life > 0)) return setError('يرجى إدخال السعر والعمر التقديري بعدد مرات الاستخدام')
    setBusy(true)
    try {
      const payload = { name: f.name.trim(), category: f.category || null, price, life_uses: life, auto_apply: f.auto_apply, active: f.active, notes: f.notes.trim() || null }
      if (isNew) {
        const { error } = await supabase.from('tools').insert({ ...payload, bought_at: exp.date || todayStr() })
        if (error) throw error
        await addExpense(exp, price, f.name.trim())
      } else {
        const { error } = await supabase.from('tools').update({ ...payload, bought_at: exp.date || tool.bought_at }).eq('id', tool.id)
        if (error) throw error
        await addExpense(exp, price, f.name.trim())
      }
      onSaved()
    } catch (err) { setError(dbError(err)) }
    setBusy(false)
  }

  async function remove() {
    setBusy(true)
    const { error } = await supabase.from('tools').delete().eq('id', tool.id)
    setBusy(false)
    if (error) setError(dbError(error)); else onSaved()
  }

  return (
    <Modal title={inkEdit ? 'الأحبار' : isNew ? 'أداة / مستلزم جديد' : `تعديل ${tool.name}`} onClose={onClose}>
      <div className="chips" style={{ marginBottom: 10 }}>
        {CATS.filter(c => isNew || c !== 'أحبار').map(c => <button type="button" key={c} className={'chip' + (f.category === c ? ' on' : '')} onClick={() => setF({ ...f, category: f.category === c ? '' : c })}>{c}</button>)}
      </div>
      {isNew && f.category === 'أحبار' ? <InkPanel canExpense={canExpense} initial={inkEdit} onClose={onClose} onSaved={onSaved} /> : (
      <form className="form" onSubmit={save}>
        <label>الاسم *<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="مثال: طابعة إبسون، قالب شمع على شكل قلب" autoFocus={isNew} /></label>
        <div className="two even">
          <label>السعر (ج.م) *<input value={f.price} onChange={e => setF({ ...f, price: e.target.value })} inputMode="decimal" /></label>
          <label>العمر التقديري (عدد مرات الاستخدام) *<input value={f.life_uses} onChange={e => setF({ ...f, life_uses: e.target.value })} inputMode="decimal" placeholder="مثال: 300" /></label>
        </div>
        {per != null && <div className="hint-box">تكلفة الاستخدام الواحد: <b>{money(per)}</b>{!isNew && Number(tool.price) !== price && ' (يُطبَّق السعر الجديد على الطلبات القادمة فقط)'}</div>}
        <label className="check"><input type="checkbox" checked={f.auto_apply} onChange={e => setF({ ...f, auto_apply: e.target.checked })} /> تُحتسب تلقائياً على الطلبات الخاصة</label>
        <div className="muted small">الطلب الخاص هو طلب بلا منتج مسجّل. أما المنتجات فتُحدَّد أدواتها من صفحة المنتجات، وتُحتسب على الطلب حسب الكمية.</div>
        {!isNew && <label className="check"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> نشطة (ألغِ التحديد إذا تعطّلت الأداة أو توقف استخدامها)</label>}
        <label>ملاحظات<input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></label>
        <ExpenseFields e={exp} setE={setExp} dateAlways canExpense={canExpense} />
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          {!isNew && used === 0 && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDel(true)}>حذف</button>}
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        </div>
      </form>
      )}
      {confirmDel && (
        <Modal title={`حذف ${tool.name}`} onClose={() => setConfirmDel(false)}>
          <p>هل أنت متأكد؟ إذا كانت الأداة محتسبة على طلبات سابقة فستُزال تكلفتها منها.</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setConfirmDel(false)}>رجوع</button>
            <button className="btn danger" onClick={remove}>حذف</button>
          </div>
        </Modal>
      )}
    </Modal>
  )
}

function RenewForm({ tool, canExpense, onClose, onSaved }) {
  const [f, setF] = useState({ price: String(Number(tool.price)), life_uses: String(Number(tool.life_uses)) })
  const [exp, setExp] = useState({ on: canExpense, date: todayStr(), method: 'نقداً' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e) {
    e.preventDefault(); setError('')
    const price = parseNum(f.price), life = parseNum(f.life_uses)
    if (!(price >= 0) || !(life > 0)) return setError('يرجى إدخال السعر والعمر التقديري بعدد مرات الاستخدام')
    setBusy(true)
    try {
      const { error } = await supabase.from('tools').update({ price, life_uses: life, renewed_at: new Date().toISOString(), bought_at: exp.on ? exp.date : todayStr(), active: true }).eq('id', tool.id)
      if (error) throw error
      await addExpense(exp, price, tool.name + ' (تجديد)')
      onSaved()
    } catch (err) { setError(dbError(err)) }
    setBusy(false)
  }
  return (
    <Modal title={`🔄 تجديد: ${tool.name}`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p className="muted small">سيُعاد تصفير عدّاد الاستخدام، وتبقى تكلفة الطلبات السابقة كما هي.</p>
        <div className="two even">
          <label>السعر (ج.م)<input value={f.price} onChange={e => setF({ ...f, price: e.target.value })} inputMode="decimal" autoFocus /></label>
          <label>العمر التقديري (عدد مرات الاستخدام)<input value={f.life_uses} onChange={e => setF({ ...f, life_uses: e.target.value })} inputMode="decimal" /></label>
        </div>
        {canExpense && <ExpenseFields e={exp} setE={setExp} />}
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        </div>
      </form>
    </Modal>
  )
}
