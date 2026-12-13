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
    <div className="center-page login-bg">
      <form className="card narrow" onSubmit={submit}>
        <img src="./logo.png" alt="الجاويش" className="logo-lg" />
        <h2 className="text-center">تسجيل الدخول</h2>
        <label>اسم المستخدم
          <input value={login} onChange={e => setLogin(e.target.value)} autoComplete="username" dir="ltr" required autoFocus />
        </label>
        <label>كلمة المرور
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" dir="ltr" required />
        </label>
        {error && <div className="alert">{error}</div>}
        <button className="btn primary block" disabled={busy}>{busy ? 'جارٍ تسجيل الدخول…' : 'تسجيل الدخول'}</button>
      </form>
    </div>
  )
}
