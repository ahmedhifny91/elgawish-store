import { useEffect, useState } from 'react'
import { supabase, isConfigured } from './supabase'
import Login from './Login.jsx'
import Layout from './Layout.jsx'
import InvoiceOpener from './InvoiceOpener.jsx'

const invoiceCode = new URLSearchParams(window.location.search).get('i')

export default function App() {
  if (invoiceCode) return <InvoiceOpener code={invoiceCode} />
  return <StaffApp />
}

function StaffApp() {
  const [session, setSession] = useState(undefined)

  useEffect(() => {
    if (!isConfigured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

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
  if (session === undefined) return <div className="center-page"><div className="spinner" /></div>
  if (!session) return <Login />
  return <Layout session={session} />
}
