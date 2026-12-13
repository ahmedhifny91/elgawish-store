import { useState } from 'react'
import { supabase, toEmail } from './supabase'
import { touchActive } from './security'

export default function Login() {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    touchActive()
    const { error } = await supabase.auth.signInWithPassword({ email: toEmail(login), password })
    setBusy(false)
    if (error) setError('اسم المستخدم أو كلمة المرور غير صحيحة')
  }

  return (
    <div className="auth-screen">
      <div className="auth-head">
        <img src="./logo.png" alt="الجاويش" className="auth-logo" />
        <h1 className="auth-title">تسجيل الدخول</h1>
      </div>
      <div className="auth-body">
        <form className="auth-form" onSubmit={submit}>
          <input value={login} onChange={e => setLogin(e.target.value)} placeholder="اسم المستخدم" autoComplete="username" dir="auto" required />
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="كلمة المرور" autoComplete="current-password" required />
          <button className="btn primary block" disabled={busy}>{busy ? 'جارٍ تسجيل الدخول…' : 'دخول'}</button>
        </form>
        {error && <div className="auth-error">{error}</div>}
      </div>
      <div className="auth-foot muted small">الجاويش هاند ميد ستور</div>
    </div>
  )
}
