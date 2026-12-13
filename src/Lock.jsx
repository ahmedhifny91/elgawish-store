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

export function LockScreen({ session, name, onUnlock }) {
  const user = session.user
  const hasBio = bioEnabled(user.id)
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function bio() {
    setError('')
    try { await bioUnlock(user.id); touchActive(); onUnlock() }
    catch { setError('تعذّر التحقق بالبصمة. يمكنك إدخال كلمة المرور.') }
  }
  useEffect(() => { if (hasBio) bio() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function withPassword(e) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: user.email, password: pw })
    setBusy(false)
    if (error) return setError('كلمة المرور غير صحيحة')
    touchActive(); onUnlock()
  }

  return (
    <div className="center-page lock-page">
      <form className="card narrow form" onSubmit={withPassword}>
        <img src="./logo.png" alt="الجاويش" className="logo-lg" />
        <div className="lock-icon">🔒</div>
        <h2 className="text-center">تم قفل النظام</h2>
        <p className="muted text-center small">لحماية بياناتك، يُقفل النظام عند إعادة فتحه أو تحديث الصفحة، وبعد ١٥ دقيقة من عدم الاستخدام.</p>
        {name && <div className="text-center bold">{name}</div>}
        {hasBio && <button type="button" className="btn primary block" onClick={bio}>👆 الدخول بالبصمة / بصمة الوجه</button>}
        <label>كلمة المرور<input type="password" value={pw} onChange={e => setPw(e.target.value)} autoFocus={!hasBio} autoComplete="current-password" /></label>
        {error && <div className="alert">{error}</div>}
        <button className={'btn block ' + (hasBio ? 'ghost' : 'primary')} disabled={busy || !pw}>{busy ? 'جارٍ التحقق…' : 'فتح القفل'}</button>
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>تسجيل الخروج</button>
      </form>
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
