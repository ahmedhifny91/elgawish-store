import { useEffect, useState } from 'react'
import { SUPABASE_URL, SUPABASE_KEY } from './supabase'

// صفحة العميل: بتفتح الفاتورة من اللينك القصير
export default function InvoiceOpener({ code }) {
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')

  useEffect(() => {
    fetch(`${SUPABASE_URL}/functions/v1/invoice-link?c=${encodeURIComponent(code)}`, { headers: { apikey: SUPABASE_KEY } })
      .then(r => r.json())
      .then(d => {
        if (d.url) { setUrl(d.url); window.location.replace(d.url) }
        else setError(d.error || 'الفاتورة مش متاحة')
      })
      .catch(() => setError('حصلت مشكلة في الاتصال، جرّب تاني'))
  }, [code])

  return (
    <div className="center-page login-bg">
      <div className="card narrow text-center">
        <img src="./logo.png" alt="الجاويش" className="logo-lg" />
        {error ? (
          <>
            <h3>{error}</h3>
          </>
        ) : (
          <>
            <div className="spinner" style={{ margin: '10px auto' }} />
            <h3>جاري فتح الفاتورة…</h3>
            {url && <a className="btn primary block" href={url}>افتح الفاتورة</a>}
          </>
        )}
      </div>
    </div>
  )
}
