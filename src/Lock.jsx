import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { bioEnabled, bioUnlock, bioSupported, enableBio, markBioAsked, touchActive } from './security'

export function Welcome({ name }) {
  return (
    <div className="welcome">
      <img src="./logo.png" alt="الجاويش" className="welcome-logo" />
      <h1>مرحباً بك{name ? `، ${name}` : ''}</h1>
      <p>نظام إدارة الجاويش هاند ميد ستور</p>
      <div className="welcome-bar"><span /></div>
    </div>
  )
}

const FingerIcon = () => (
  <svg viewBox="9 8 30 33" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M12 18c2.6-5 7.2-8 12-8s9.4 3 12 8" />
    <path d="M15.5 33c-1.2-2.4-1.5-5-1.5-7 0-5.5 4.5-10 10-10s10 4.5 10 10c0 1.6-.1 3-.4 4.4" />
    <path d="M19 37c-.9-2-1.5-4.8-1.5-8 0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5c0 3-.6 6-1.8 8.6" />
    <path d="M24 29c0 4-.8 7.6-2.4 10.4" />
    <path d="M34.5 34.5c-.6 1.8-1.4 3.4-2.3 4.8" />
  </svg>
)

export function LockScreen({ session, name, onUnlock }) {
  const user = session.user
  const hasBio = bioEnabled(user.id)
  const first = (name || '').trim().split(/\s+/)[0]
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPw, setShowPw] = useState(!hasBio)

  async function bio(auto = false) {
    setError('')
    try { await bioUnlock(user.id); touchActive(); onUnlock() }
    catch { if (!auto) { setError('تعذّر التحقق بالبصمة، حاول مرة أخرى أو استخدم كلمة المرور.'); setShowPw(true) } }
  }
  // بعض الأجهزة بتسمح بالبصمة أوتوماتيك، والباقي محتاج ضغطة على الزرار
  useEffect(() => { if (hasBio) bio(true) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function withPassword(e) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: user.email, password: pw })
    setBusy(false)
    if (error) return setError('كلمة المرور غير صحيحة')
    touchActive(); onUnlock()
  }

  return (
    <div className="auth-screen">
      <div className="auth-head">
        <img src="./logo.png" alt="الجاويش" className="auth-logo" />
        <h1 className="auth-title">أهلاً{first ? ` ${first}` : ''}</h1>
      </div>
      <div className="auth-body">
        {hasBio && (
          <div className="bio-wrap">
            <button type="button" className="bio-btn" onClick={() => bio()} aria-label="الدخول بالبصمة"><FingerIcon /></button>
            <div className="auth-hint">الدخول بالبصمة</div>
          </div>
        )}
        {showPw ? (
          <form className="auth-form" onSubmit={withPassword}>
            <input type="password" value={pw} onChange={e => setPw(e.target.value)} placeholder="كلمة المرور" autoComplete="current-password" autoFocus={!hasBio} />
            <button className="btn primary block" disabled={busy || !pw}>{busy ? 'جارٍ التحقق…' : 'دخول'}</button>
          </form>
        ) : (
          <button type="button" className="auth-link" onClick={() => setShowPw(true)}>الدخول بكلمة المرور</button>
        )}
        {error && <div className="auth-error">{error}</div>}
      </div>
      <button type="button" className="auth-link auth-foot" onClick={() => supabase.auth.signOut()}>تسجيل الخروج</button>
    </div>
  )
}

export function BioOffer({ session, name, onDone }) {
  const [error, setError] = useState('')
  async function enable() {
    setError('')
    try { await enableBio(session.user, name); onDone(true) }
    catch { setError('لم يكتمل التفعيل. يمكنك المحاولة لاحقاً.') }
  }
  return (
    <div className="overlay">
      <div className="modal">
        <div className="modal-head"><h3>👆 تفعيل الدخول بالبصمة</h3></div>
        <p>هل تريد استخدام البصمة أو بصمة الوجه أو رمز قفل هذا الجهاز لفتح النظام بدلاً من كلمة المرور؟</p>
        <p className="muted small">يتم التفعيل مرة واحدة فقط على هذا الجهاز، ولا تُرسل بيانات البصمة إلى النظام.</p>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => { markBioAsked(session.user.id); onDone(false) }}>ليس الآن</button>
          <button className="btn primary" onClick={enable}>تفعيل</button>
        </div>
      </div>
    </div>
  )
}

export { bioSupported }
