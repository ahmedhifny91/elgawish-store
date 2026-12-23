import { useEffect, useRef, useState } from 'react'
import { supabase, isConfigured } from './supabase'
import Login from './Login.jsx'
import Layout from './Layout.jsx'
import InvoiceOpener from './InvoiceOpener.jsx'
import { Welcome, LockScreen, BioOffer } from './Lock.jsx'
import { isExpired, touchActive, bioSupported, bioEnabled, bioAsked } from './security'

const invoiceCode = new URLSearchParams(window.location.search).get('i')

export default function App() {
  if (invoiceCode) return <InvoiceOpener code={invoiceCode} />
  return <StaffApp />
}

function StaffApp() {
  const [session, setSession] = useState(undefined)
  const [locked, setLocked] = useState(false)
  const [welcome, setWelcome] = useState(!sessionStorage.getItem('elg_welcomed'))
  const [name, setName] = useState('')
  const [offerBio, setOfferBio] = useState(false)
  const lastWrite = useRef(0)

  useEffect(() => {
    if (!isConfigured) return
    supabase.auth.getSession().then(({ data }) => {
      // أي فتح أو Refresh للصفحة بيطلب فتح القفل (بالبصمة أو كلمة المرور)
      if (data.session) setLocked(true)
      setSession(data.session)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const uid = session?.user?.id
  useEffect(() => {
    if (!uid) return
    supabase.from('profiles').select('full_name').eq('id', uid).maybeSingle().then(({ data }) => setName(data?.full_name || ''))
    bioSupported().then(ok => { if (ok && !bioEnabled(uid) && !bioAsked(uid)) setOfferBio(true) })
  }, [uid])

  // متابعة النشاط والقفل بعد ١٥ دقيقة
  useEffect(() => {
    if (!uid || locked) return
    const onAct = () => { const n = Date.now(); if (n - lastWrite.current > 15000) { lastWrite.current = n; touchActive() } }
    const check = () => { if (isExpired()) setLocked(true) }
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel']
    evs.forEach(ev => window.addEventListener(ev, onAct, { passive: true }))
    document.addEventListener('visibilitychange', onVis)
    const t = setInterval(check, 20000)
    return () => { evs.forEach(ev => window.removeEventListener(ev, onAct)); document.removeEventListener('visibilitychange', onVis); clearInterval(t) }
  }, [uid, locked])

  useEffect(() => {
    if (!welcome || !session) return
    const t = setTimeout(() => { sessionStorage.setItem('elg_welcomed', '1'); setWelcome(false) }, 2200)
    return () => clearTimeout(t)
  }, [welcome, session])

  if (!isConfigured) {
    return (
      <div className="center-page">
        <div className="card narrow">
          <img src="./logo.png" alt="الجاويش" className="logo-lg" />
          <h2>يتطلب التطبيق الربط بـ Supabase</h2>
          <p className="muted">يرجى إضافة VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY وفقاً لما هو موضح في ملف README.</p>
        </div>
      </div>
    )
  }
  if (session === undefined) return <div className="auth-screen boot"><img src="./logo.png" alt="El Gawish Store" className="auth-logo" /><div className="spinner" /></div>
  if (!session) return <Login />
  if (locked) return <LockScreen session={session} name={name} onUnlock={() => setLocked(false)} />
  if (welcome) return <Welcome name={name} />
  return (
    <>
      <Layout session={session} />
      {offerBio && <BioOffer session={session} name={name} onDone={() => setOfferBio(false)} />}
    </>
  )
}
