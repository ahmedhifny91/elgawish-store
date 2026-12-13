import { useCallback, useEffect, useState } from 'react'
import { useLive } from './live'
import { supabase, LOGIN_DOMAIN } from './supabase'
import { Modal } from './Modal.jsx'
import { formatDate } from './utils'
import { PERMISSION_GROUPS, PRESETS, ALL_PERMS } from './permissions'

async function call(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body: { action, ...payload } })
  if (error) {
    let msg = error.message
    try { msg = (await error.context.json()).error || msg } catch { /* ignore */ }
    throw new Error(msg)
  }
  if (data?.error) throw new Error(data.error)
  return data
}

const displayLogin = email => email?.endsWith('@' + LOGIN_DOMAIN) ? email.split('@')[0] : email

export default function Users({ myId, amOwner, myPerms }) {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // 'new' | user
  const [pwFor, setPwFor] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [tab, setTab] = useState('users')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setUsers((await call('list')).users) } catch (e) { setError(e.message) }
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  async function act(action, payload) {
    try { await call(action, payload); load() } catch (e) { setError(e.message) }
  }

  const canTouch = u => !u.is_owner || amOwner

  return (
    <div>
      <div className="page-head">
        <div><h1>المستخدمون والصلاحيات</h1><div className="muted">إدارة حسابات الدخول والمسميات الوظيفية وصلاحيات كل مستخدم</div></div>
        {tab === 'users' && <div className="actions"><button className="btn primary" onClick={() => setEditing('new')}>+ مستخدم جديد</button></div>}
      </div>
      <div className="tabs" style={{ marginBottom: 12 }}>
        <button className={'tab' + (tab === 'users' ? ' on' : '')} onClick={() => setTab('users')}>👥 المستخدمون</button>
        <button className={'tab' + (tab === 'log' ? ' on' : '')} onClick={() => setTab('log')}>📋 سجل النشاط</button>
      </div>
      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}
      {tab === 'log' ? <ActivityLog users={users} /> : loading ? <div className="spinner" /> : (
        <div className="list">
          {users.map(u => (
            <div key={u.id} className={'card row' + (u.banned ? ' dimmed' : '')}>
              <div className="avatar">{(u.full_name || u.email).charAt(0).toUpperCase()}</div>
              <div className="grow">
                <div className="bold">
                  {u.full_name || displayLogin(u.email)}
                  <span className={'badge' + (u.is_owner ? '' : ' soft')}>{u.is_owner ? '👑 المالك' : u.job_title || 'بدون مسمى'}</span>
                  {u.banned && <span className="badge gray">موقوف</span>}
                  {u.id === myId && <span className="badge gray">أنت</span>}
                </div>
                <div className="muted small" dir="ltr" style={{ textAlign: 'right' }}>{displayLogin(u.email)}</div>
                <div className="muted small">
                  {u.is_owner ? 'كل الصلاحيات' : `${u.permissions.length} من ${ALL_PERMS.length} صلاحية`}
                  {' · '}آخر دخول: {u.last_sign_in_at ? formatDate(u.last_sign_in_at) : 'لم يسجّل الدخول بعد'}
                </div>
              </div>
              {canTouch(u) && (
                <div className="row-actions">
                  <button className="btn ghost small" onClick={() => setEditing(u)}>{u.is_owner ? 'تعديل الاسم' : 'الصلاحيات'}</button>
                  <button className="btn ghost small" onClick={() => setPwFor(u)}>كلمة المرور</button>
                  {!u.is_owner && u.id !== myId && <>
                    <button className="btn ghost small" onClick={() => act('set_banned', { id: u.id, banned: !u.banned })}>{u.banned ? 'تفعيل' : 'إيقاف'}</button>
                    <button className="icon-btn" onClick={() => setDeleting(u)} title="حذف">🗑️</button>
                  </>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {editing && <UserForm user={editing === 'new' ? null : editing} myId={myId} myPerms={myPerms}
        onClose={() => setEditing(null)} onDone={() => { setEditing(null); load() }} />}
      {pwFor && <SetPassword user={pwFor} onClose={() => setPwFor(null)} />}
      {deleting && (
        <Modal title="حذف مستخدم" onClose={() => setDeleting(null)}>
          <p>هل أنت متأكد من حذف المستخدم <b>{deleting.full_name || displayLogin(deleting.email)}</b>؟ لن يتمكن من الدخول مرة أخرى. لإيقافه مؤقتاً استخدم "إيقاف".</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setDeleting(null)}>إلغاء</button>
            <button className="btn danger" onClick={() => { act('delete', { id: deleting.id }); setDeleting(null) }}>حذف</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function UserForm({ user, myId, myPerms, onClose, onDone }) {
  const isNew = !user
  const isOwner = user?.is_owner
  const isSelf = user?.id === myId
  const presetTitles = PRESETS.map(p => p.title)
  const [f, setF] = useState({
    full_name: user?.full_name || '',
    username: '',
    password: '',
    job_title: user?.job_title || 'موظف',
    permissions: user?.permissions || PRESETS.find(p => p.title === 'موظف').perms,
  })
  const [customTitle, setCustomTitle] = useState(user && !presetTitles.includes(user.job_title) && !isOwner)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const permsLocked = isOwner || isSelf

  function pickTitle(title) {
    if (title === '__custom') { setCustomTitle(true); setF({ ...f, job_title: '' }); return }
    setCustomTitle(false)
    const preset = PRESETS.find(p => p.title === title)
    setF({ ...f, job_title: title, permissions: preset.perms.filter(p => myPerms.includes(p)) })
  }
  const toggle = k => setF({ ...f, permissions: f.permissions.includes(k) ? f.permissions.filter(p => p !== k) : [...f.permissions, k] })
  const toggleGroup = g => {
    const keys = g.items.map(([k]) => k).filter(k => myPerms.includes(k))
    const allOn = keys.every(k => f.permissions.includes(k))
    setF({ ...f, permissions: allOn ? f.permissions.filter(p => !keys.includes(p)) : [...new Set([...f.permissions, ...keys])] })
  }

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      if (isNew) await call('create', f)
      else await call('update', { id: user.id, full_name: f.full_name, ...(permsLocked ? {} : { job_title: f.job_title, permissions: f.permissions }) })
      onDone()
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <Modal title={isNew ? 'مستخدم جديد' : `تعديل: ${user.full_name || displayLogin(user.email)}`} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="two even">
          <label>الاسم المعروض<input value={f.full_name} onChange={e => setF({ ...f, full_name: e.target.value })} placeholder="نورهان" autoFocus /></label>
          {!isOwner && (
            <label>المسمى الوظيفي
              {permsLocked ? <input value={f.job_title} disabled /> : (
                <select value={customTitle ? '__custom' : f.job_title} onChange={e => pickTitle(e.target.value)}>
                  {presetTitles.map(t => <option key={t} value={t}>{t}</option>)}
                  <option value="__custom">مسمى آخر…</option>
                </select>
              )}
              {customTitle && !permsLocked && <input value={f.job_title} onChange={e => setF({ ...f, job_title: e.target.value })} placeholder="مثال: مسؤول التوصيل" required />}
            </label>
          )}
        </div>
        {isNew && (
          <div className="two even">
            <label>اسم المستخدم (للدخول) *
              <input value={f.username} onChange={e => setF({ ...f, username: e.target.value.replace(/\s/g, '').toLowerCase() })} dir="ltr" required placeholder="nourhan" />
            </label>
            <label>كلمة المرور *<input value={f.password} onChange={e => setF({ ...f, password: e.target.value })} dir="ltr" required minLength={6} /></label>
          </div>
        )}

        {!isOwner && (
          <div>
            <div className="bold" style={{ marginBottom: 6 }}>الصلاحيات</div>
            {permsLocked && <div className="muted small">لا يمكنك تعديل صلاحياتك بنفسك.</div>}
            <div className="perm-grid">
              {PERMISSION_GROUPS.map(g => (
                <fieldset key={g.title} className="perm-group" disabled={permsLocked}>
                  <legend><button type="button" className="link" onClick={() => toggleGroup(g)}>{g.title}</button></legend>
                  {g.items.map(([k, label]) => (
                    <label key={k} className={'check' + (myPerms.includes(k) ? '' : ' disabled')}>
                      <input type="checkbox" checked={f.permissions.includes(k)} onChange={() => toggle(k)} disabled={!myPerms.includes(k)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
            {!permsLocked && <div className="muted small">يضبط اختيار المسمى صلاحيات مقترحة، ويمكنك بعد ذلك إضافة أي صلاحية أو إزالتها. اضغط على اسم القسم لتحديده بالكامل.</div>}
          </div>
        )}
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : isNew ? 'إضافة' : 'حفظ'}</button>
        </div>
      </form>
    </Modal>
  )
}

function SetPassword({ user, onClose }) {
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  async function save(e) {
    e.preventDefault(); setError('')
    try { await call('set_password', { id: user.id, password }); setMsg('تم تغيير كلمة المرور') } catch (err) { setError(err.message) }
  }
  return (
    <Modal title={`كلمة مرور جديدة: ${user.full_name || displayLogin(user.email)}`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>كلمة المرور الجديدة<input value={password} onChange={e => setPassword(e.target.value)} dir="ltr" minLength={6} required autoFocus /></label>
        {error && <div className="alert">{error}</div>}
        {msg && <div className="success">{msg}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>{msg ? 'إغلاق' : 'إلغاء'}</button>
          {!msg && <button className="btn primary">حفظ</button>}
        </div>
      </form>
    </Modal>
  )
}

/* ============================== سجل النشاط ============================== */

const ACT_ICON = { insert: '➕', update: '✏️', delete: '🗑️' }
const ENTITY = {
  customers: 'العملاء', materials: 'الخامات', stock_movements: 'المخزون', products: 'المنتجات', tools: 'الأدوات',
  orders: 'الطلبات', payments: 'الدفعات', expenses: 'المصروفات', purchase_invoices: 'المشتريات', store_settings: 'الإعدادات',
}
const dayKey = ts => new Date(ts).toLocaleDateString('en-CA')
const dayLabel = k => {
  const today = new Date().toLocaleDateString('en-CA')
  const y = new Date(Date.now() - 864e5).toLocaleDateString('en-CA')
  if (k === today) return 'اليوم'
  if (k === y) return 'أمس'
  return new Date(k + 'T00:00:00').toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

function ActivityLog({ users }) {
  const [rows, setRows] = useState(null)
  const [who, setWho] = useState('')
  const [what, setWhat] = useState('')
  const [limit, setLimit] = useState(200)

  const load = useCallback(async () => {
    let q = supabase.from('activity_log').select('*').order('created_at', { ascending: false }).limit(limit)
    if (who) q = q.eq('user_id', who)
    if (what) q = q.eq('entity', what)
    const { data } = await q
    setRows(data || [])
  }, [who, what, limit])
  useEffect(() => { load() }, [load])
  useLive(['activity_log'], load)

  const name = Object.fromEntries(users.map(u => [u.id, u.full_name || displayLogin(u.email)]))
  const groups = []
  ;(rows || []).forEach(r => {
    const k = dayKey(r.created_at)
    if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, items: [] })
    groups[groups.length - 1].items.push(r)
  })

  return (
    <div>
      <div className="log-filters">
        <select value={who} onChange={e => setWho(e.target.value)}>
          <option value="">كل المستخدمين</option>
          {users.map(u => <option key={u.id} value={u.id}>{name[u.id]}</option>)}
        </select>
        <select value={what} onChange={e => setWhat(e.target.value)}>
          <option value="">كل الأقسام</option>
          {Object.entries(ENTITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {!rows ? <div className="spinner" /> : rows.length === 0 ? (
        <div className="card empty"><div className="big-icon">📋</div><p className="muted">لا توجد عمليات مسجّلة بعد. سيظهر هنا كل ما يضيفه المستخدمون أو يعدّلونه أو يحذفونه.</p></div>
      ) : (
        <>
          {groups.map(g => (
            <div key={g.k} className="log-day">
              <div className="log-day-label">{dayLabel(g.k)}</div>
              <div className="card log-list">
                {g.items.map(r => (
                  <div key={r.id} className={'log-row a-' + r.action}>
                    <span className="log-icon">{ACT_ICON[r.action]}</span>
                    <div className="grow">
                      <div>{r.summary}</div>
                      <div className="muted small">{name[r.user_id] || 'مستخدم'} · {ENTITY[r.entity] || r.entity}</div>
                    </div>
                    <span className="muted small log-time">{new Date(r.created_at).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {rows.length >= limit && <button className="btn ghost block" onClick={() => setLimit(l => l + 200)}>عرض المزيد</button>}
        </>
      )}
    </div>
  )
}
