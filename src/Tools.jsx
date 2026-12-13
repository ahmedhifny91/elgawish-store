import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { Modal } from './Modal.jsx'
import { parseNum, money, num, dbError } from './utils'
import { METHODS, shortDate } from './orderUtils'

const CATS = ['طباعة وأحبار', 'قوالب', 'أجهزة ومعدات', 'أدوات يدوية', 'أخرى']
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

  const load = useCallback(async () => {
    setLoading(true)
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

  const shown = tools.filter(t => showOff || t.active)
  const autoSum = tools.filter(t => t.active && t.auto_apply).reduce((s, t) => s + Number(t.per_use_cost), 0)

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>الأدوات والمستهلكات</h1>
          <div className="muted">الطابعة والأحبار والقوالب… سعرها بيتوزّع على الأوردرات · على كل أوردر أوتوماتيك {money(autoSum)}</div>
        </div>
        <div className="actions"><button className="btn primary" onClick={() => setEditing('new')}>+ أداة جديدة</button></div>
      </div>
      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}
      {tools.some(t => !t.active) && (
        <label className="check" style={{ marginBottom: 8 }}><input type="checkbox" checked={showOff} onChange={e => setShowOff(e.target.checked)} /> اعرض الأدوات المتوقفة</label>
      )}

      {loading ? <div className="spinner" /> : shown.length === 0 ? (
        <div className="card empty">
          <div className="big-icon">🧰</div>
          <p className="muted">ضيف الحاجات اللي بتشتريها وبتستهلك مع الشغل، زي الطابعة والأحبار والقوالب.<br />
            اكتب سعرها وبتكفي كام أوردر تقريباً، والسيستم يحسب نصيب كل أوردر منها في التكلفة والربح.</p>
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
                    <div className="muted small">{t.category || 'بدون تصنيف'}{t.bought_at && ` · اتشرت ${shortDate(t.bought_at)}`}</div>
                  </div>
                  {t.auto_apply && t.active && <span className="badge soft" title="بتتحسب على كل أوردر جديد">كل أوردر</span>}
                  {!t.active && <span className="badge soft">متوقفة</span>}
                </div>
                <div className="tool-nums">
                  <div><span className="muted small">السعر</span><b>{money(t.price)}</b></div>
                  <div><span className="muted small">بتكفي</span><b>{num(t.life_uses)} أوردر</b></div>
                  <div><span className="muted small">على الأوردر</span><b>{money(t.per_use_cost)}</b></div>
                </div>
                <div className="life">
                  <div className="life-bar"><div className={done ? 'over' : pct > 80 ? 'near' : ''} style={{ width: pct + '%' }} /></div>
                  <div className="small">{done
                    ? <span className="neg bold">خلصت عمرها ({num(used)} من {num(t.life_uses)}) · وقت التجديد</span>
                    : <span className="muted">اتحسبت على {num(used)} من {num(t.life_uses)} · فاضل {num(Number(t.life_uses) - used)}</span>}</div>
                </div>
                <div className="tool-actions">
                  <button className="btn ghost small" onClick={() => setEditing(t)}>✏️ تعديل</button>
                  <button className="btn ghost small" onClick={() => setRenewing(t)}>🔄 اشتريت جديدة</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {editing && <ToolForm tool={editing === 'new' ? null : editing} canExpense={canExpense} used={editing !== 'new' ? usage[editing.id] || 0 : 0}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
      {renewing && <RenewForm tool={renewing} canExpense={canExpense} onClose={() => setRenewing(null)} onSaved={() => { setRenewing(null); load() }} />}
    </div>
  )
}

function ExpenseFields({ e, setE }) {
  return (
    <>
      <label className="check"><input type="checkbox" checked={e.on} onChange={x => setE({ ...e, on: x.target.checked })} /> سجّل السعر في المصروفات (أدوات ومعدات)</label>
      {e.on && (
        <div className="two even">
          <label>تاريخ الشرا<input type="date" value={e.date} max={todayStr()} onChange={x => setE({ ...e, date: x.target.value })} /></label>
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

function ToolForm({ tool, canExpense, used, onClose, onSaved }) {
  const isNew = !tool
  const [f, setF] = useState({
    name: tool?.name || '', category: tool?.category || '', price: tool ? String(Number(tool.price)) : '',
    life_uses: tool ? String(Number(tool.life_uses)) : '', auto_apply: tool?.auto_apply ?? true,
    active: tool?.active ?? true, notes: tool?.notes || '',
  })
  const [exp, setExp] = useState({ on: isNew && canExpense, date: todayStr(), method: 'كاش' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const price = parseNum(f.price), life = parseNum(f.life_uses)
  const per = price >= 0 && life > 0 ? price / life : null

  async function save(e) {
    e.preventDefault(); setError('')
    if (!f.name.trim()) return setError('اكتب اسم الأداة')
    if (!(price >= 0) || !(life > 0)) return setError('اكتب السعر وبتكفي كام أوردر')
    setBusy(true)
    try {
      const payload = { name: f.name.trim(), category: f.category || null, price, life_uses: life, auto_apply: f.auto_apply, active: f.active, notes: f.notes.trim() || null }
      if (isNew) {
        const { error } = await supabase.from('tools').insert({ ...payload, bought_at: exp.on ? exp.date : todayStr() })
        if (error) throw error
        await addExpense(exp, price, f.name.trim())
      } else {
        const { error } = await supabase.from('tools').update(payload).eq('id', tool.id)
        if (error) throw error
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
    <Modal title={isNew ? 'أداة / مستهلك جديد' : `تعديل ${tool.name}`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>الاسم *<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="مثلاً: طابعة إبسون، علبة حبر أسود، قالب شمع قلب" autoFocus={isNew} /></label>
        <div className="chips">
          {CATS.map(c => <button type="button" key={c} className={'chip' + (f.category === c ? ' on' : '')} onClick={() => setF({ ...f, category: f.category === c ? '' : c })}>{c}</button>)}
        </div>
        <div className="two even">
          <label>السعر (ج.م) *<input value={f.price} onChange={e => setF({ ...f, price: e.target.value })} inputMode="decimal" /></label>
          <label>بتكفي كام أوردر تقريباً؟ *<input value={f.life_uses} onChange={e => setF({ ...f, life_uses: e.target.value })} inputMode="decimal" placeholder="مثلاً 300" /></label>
        </div>
        {per != null && <div className="hint-box">نصيب كل أوردر: <b>{money(per)}</b>{!isNew && Number(tool.price) !== price && ' (السعر الجديد هيتحسب على الأوردرات الجاية بس)'}</div>}
        <label className="check"><input type="checkbox" checked={f.auto_apply} onChange={e => setF({ ...f, auto_apply: e.target.checked })} /> تتحسب على كل أوردر جديد أوتوماتيك</label>
        <div className="muted small">{f.auto_apply ? 'زي الطابعة والحبر اللي بيدخلوا في كل أوردر.' : 'زي قالب معيّن: تضيفها بنفسك من شاشة الأوردر لما تستخدمها.'}</div>
        {!isNew && <label className="check"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> شغّالة (شيلها لو الأداة باظت أو مش بتستخدمها)</label>}
        <label>ملاحظات<input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></label>
        {isNew && canExpense && <ExpenseFields e={exp} setE={setExp} />}
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          {!isNew && used === 0 && <button type="button" className="btn ghost danger-text" onClick={() => setConfirmDel(true)}>حذف</button>}
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ'}</button>
        </div>
      </form>
      {confirmDel && (
        <Modal title={`حذف ${tool.name}`} onClose={() => setConfirmDel(false)}>
          <p>متأكد؟ لو الأداة اتحسبت على أوردرات قديمة، تكلفتها هتتشال منهم.</p>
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
  const [exp, setExp] = useState({ on: canExpense, date: todayStr(), method: 'كاش' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e) {
    e.preventDefault(); setError('')
    const price = parseNum(f.price), life = parseNum(f.life_uses)
    if (!(price >= 0) || !(life > 0)) return setError('اكتب السعر وبتكفي كام أوردر')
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
    <Modal title={`🔄 ${tool.name} جديدة`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p className="muted small">العدّاد هيبدأ من الأول، والأوردرات القديمة تفضل بتكلفتها زي ما هي.</p>
        <div className="two even">
          <label>السعر (ج.م)<input value={f.price} onChange={e => setF({ ...f, price: e.target.value })} inputMode="decimal" autoFocus /></label>
          <label>بتكفي كام أوردر<input value={f.life_uses} onChange={e => setF({ ...f, life_uses: e.target.value })} inputMode="decimal" /></label>
        </div>
        {canExpense && <ExpenseFields e={exp} setE={setExp} />}
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ'}</button>
        </div>
      </form>
    </Modal>
  )
}
