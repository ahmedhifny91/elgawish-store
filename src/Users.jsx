import { useCallback, useEffect, useState } from 'react'
import { supabase, LOGIN_DOMAIN } from './supabase'
import { Modal } from './Modal.jsx'
import { formatDate } from './utils'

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

export default function Users({ myId }) {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [pwFor, setPwFor] = useState(null)
  const [deleting, setDeleting] = useState(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setUsers((await call('list')).users) }
    catch (e) { setError(e.message.includes('Failed to send') ? 'خدمة المستخدمين لسه مش متفعّلة في Supabase (Edge Function admin-users).' : e.message) }
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  async function act(action, payload) {
    try { await call(action, payload); load() } catch (e) { setError(e.message) }
  }

  return (
    <div>
      <div className="page-head">
        <div><h1>المستخدمين</h1><div className="muted">مين يقدر يدخل على السيستم</div></div>
        <div className="actions"><button className="btn primary" onClick={() => setAdding(true)}>+ مستخدم جديد</button></div>
      </div>
      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}
      {loading ? <div className="spinner" /> : (
        <div className="list">
          {users.map(u => (
            <div key={u.id} className={'card row' + (u.banned ? ' dimmed' : '')}>
              <div className="avatar">{(u.full_name || u.email).charAt(0).toUpperCase()}</div>
              <div className="grow">
                <div className="bold">
                  {u.full_name || displayLogin(u.email)}
                  {u.role === 'admin' && <span className="badge">أدمن</span>}
                  {u.banned && <span className="badge gray">موقوف</span>}
                  {u.id === myId && <span className="badge gray">أنت</span>}
                </div>
                <div className="muted small" dir="ltr" style={{ textAlign: 'right' }}>{displayLogin(u.email)}</div>
                <div className="muted small">آخر دخول: {u.last_sign_in_at ? formatDate(u.last_sign_in_at) : 'لسه مدخلش'}</div>
              </div>
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => setPwFor(u)}>تغيير الباسورد</button>
                {u.id !== myId && <>
                  <button className="btn ghost small" onClick={() => act('update', { id: u.id, role: u.role === 'admin' ? 'staff' : 'admin' })}>
                    {u.role === 'admin' ? 'شيل الأدمن' : 'خليه أدمن'}
                  </button>
                  <button className="btn ghost small" onClick={() => act('set_banned', { id: u.id, banned: !u.banned })}>{u.banned ? 'تفعيل' : 'إيقاف'}</button>
                  <button className="icon-btn" onClick={() => setDeleting(u)} title="حذف">🗑️</button>
                </>}
              </div>
            </div>
          ))}
        </div>
      )}

      {adding && <AddUser onClose={() => setAdding(false)} onDone={() => { setAdding(false); load() }} />}
      {pwFor && <SetPassword user={pwFor} onClose={() => setPwFor(null)} />}
      {deleting && (
        <Modal title="حذف مستخدم" onClose={() => setDeleting(null)}>
          <p>متأكد إنك عاوز تحذف <b>{deleting.full_name || displayLogin(deleting.email)}</b>؟ مش هيقدر يدخل تاني. (لو عاوز توقفه مؤقتاً استخدم "إيقاف".)</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setDeleting(null)}>إلغاء</button>
            <button className="btn danger" onClick={() => { act('delete', { id: deleting.id }); setDeleting(null) }}>حذف</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function AddUser({ onClose, onDone }) {
  const [f, setF] = useState({ full_name: '', username: '', password: '', role: 'staff' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('')
    try { await call('create', f); onDone() } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <Modal title="مستخدم جديد" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>الاسم اللي هيظهر<input value={f.full_name} onChange={set('full_name')} placeholder="نورهان" autoFocus /></label>
        <label>اسم المستخدم (للدخول) *
          <input value={f.username} onChange={e => setF({ ...f, username: e.target.value.replace(/\s/g, '').toLowerCase() })} dir="ltr" required placeholder="nourhan" />
          <span className="muted small">حروف إنجليزي أو أرقام، من غير مسافات</span>
        </label>
        <label>كلمة السر *<input value={f.password} onChange={set('password')} dir="ltr" required minLength={6} /></label>
        <label>الصلاحية
          <select value={f.role} onChange={set('role')}>
            <option value="staff">مستخدم عادي</option>
            <option value="admin">أدمن (يقدر يضيف مستخدمين)</option>
          </select>
        </label>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جاري الإضافة…' : 'إضافة'}</button>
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
    try { await call('set_password', { id: user.id, password }); setMsg('اتغيرت كلمة السر') } catch (err) { setError(err.message) }
  }
  return (
    <Modal title={`تغيير كلمة السر: ${user.full_name || displayLogin(user.email)}`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>كلمة السر الجديدة<input value={password} onChange={e => setPassword(e.target.value)} dir="ltr" minLength={6} required autoFocus /></label>
        {error && <div className="alert">{error}</div>}
        {msg && <div className="success">{msg}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>{msg ? 'تمام' : 'إلغاء'}</button>
          {!msg && <button className="btn primary">حفظ</button>}
        </div>
      </form>
    </Modal>
  )
}
