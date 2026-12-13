import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabase'
import { money, num, dbError, whatsappLink } from './utils'
import { elementToPdf, downloadFile } from './pdf'
import { STATUS, PAY_KIND, remaining } from './orderUtils'

const fmtDate = d => new Date(d + (d.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' })

export default function Invoice({ order: o, items, payments, customer, settings, canEditSettings, onClose, onSettings }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const paperRef = useRef(null)
  const s = settings || {}
  const rem = remaining(o)
  const fileName = `فاتورة-الجاويش-${o.id}.pdf`

  async function makePdf() {
    return elementToPdf(paperRef.current, fileName)
  }

  // يرفع الـ PDF (مخزن خاص) ويعمل لينك صالح ٣٠ يوم، ويفتح محادثة العميل والرسالة جاهزة
  async function send() {
    if (!customer?.phone) { setMsg('العميل ملوش رقم تليفون'); return }
    setBusy('send'); setMsg('')
    // نفتح الصفحة فوراً مع الضغطة علشان المتصفح ميمنعهاش
    const win = window.open('', '_blank')
    if (win) win.document.write('<p dir="rtl" style="font-family:sans-serif;padding:20px">جاري تجهيز الفاتورة…</p>')
    try {
      const file = await makePdf()
      const path = `orders/${o.id}/${crypto.randomUUID()}.pdf`
      const up = await supabase.storage.from('invoices').upload(path, file, { contentType: 'application/pdf' })
      if (up.error) throw up.error
      // لينك قصير على موقع المحل
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
      const rnd = crypto.getRandomValues(new Uint8Array(10))
      const code = Array.from(rnd, b => alphabet[b % alphabet.length]).join('')
      const ins = await supabase.from('invoice_links').insert({ code, order_id: o.id, path })
      if (ins.error) throw ins.error
      const shortUrl = new URL(`./?i=${code}`, window.location.href.split('?')[0].split('#')[0]).href
      const text = [
        `أهلاً ${customer.name} 🤍`,
        `شكراً إنك اخترت ${s.store_name || 'الجاويش'}، ويارب الشغل يعجبك.`,
        '',
        `🧾 فاتورة أوردرك رقم #${o.id}`,
        `الإجمالي: ${money(o.total)}`,
        Number(o.paid) > 0 ? `المدفوع: ${money(o.paid)}` : null,
        rem > 0 ? `الباقي: ${money(rem)}` : 'خالص ✓',
        '',
        `تقدر تشوف الفاتورة وتحملها من هنا:`,
        shortUrl,
        s.invoice_footer ? `\n${s.invoice_footer}` : null,
      ].filter(x => x !== null).join('\n')
      const url = `${whatsappLink(customer.phone)}?text=${encodeURIComponent(text)}`
      if (win) win.location.href = url
      else window.location.href = url
    } catch (e) {
      if (win) win.close()
      setMsg('حصلت مشكلة في تجهيز الفاتورة: ' + e.message)
    }
    setBusy('')
  }

  async function download() {
    setBusy('dl'); setMsg('')
    try { downloadFile(await makePdf()) } catch (e) { setMsg('حصلت مشكلة في عمل الـ PDF: ' + e.message) }
    setBusy('')
  }

  return createPortal(
    <div className="invoice-screen">
      <div className="invoice-toolbar no-print">
        <button className="btn ghost" onClick={onClose}>← رجوع</button>
        <div className="grow" />
        {canEditSettings && <button className="btn ghost" onClick={() => setEditing(true)}>⚙️ بيانات المحل</button>}
        <button className="btn ghost" onClick={download} disabled={!!busy}>{busy === 'dl' ? 'جاري التجهيز…' : '⬇️ تحميل PDF'}</button>
        <button className="btn ghost" onClick={() => window.print()}>🖨️ طباعة</button>
        <button className="btn primary" onClick={send} disabled={!!busy}>{busy === 'send' ? 'جاري التجهيز…' : '💬 إرسال على واتساب'}</button>
      </div>
      {msg && <div className="invoice-msg no-print">{msg}</div>}

      <div className="invoice-paper print-area" ref={paperRef}>
        <header className="inv-head">
          <img src="./logo.png" alt="الجاويش" className="inv-logo" />
          <div className="inv-store">
            <div className="inv-store-name">{s.store_name || 'الجاويش هاند ميد ستور'}</div>
            {s.address && <div>{s.address}</div>}
            {s.phone && <div dir="ltr">{s.phone}</div>}
            {s.social && <div>{s.social}</div>}
          </div>
        </header>

        <div className="inv-title-row">
          <div>
            <div className="inv-title">فاتورة</div>
            <div className="inv-no">رقم #{o.id}</div>
          </div>
          <div className="inv-meta">
            <div><span>التاريخ</span><b>{fmtDate(o.order_date)}</b></div>
            {o.due_date && <div><span>التسليم</span><b>{fmtDate(o.due_date)}</b></div>}
            <div><span>الحالة</span><b>{STATUS[o.status].label}</b></div>
          </div>
        </div>

        <div className="inv-customer">
          <div className="inv-label">العميل</div>
          <div className="bold">{customer?.name || '—'}</div>
          {customer?.phone && <div dir="ltr" style={{ textAlign: 'right' }}>{customer.phone}</div>}
          <div>{o.delivery_method === 'pickup' ? 'استلام من المحل' : (o.delivery_address || 'توصيل')}</div>
        </div>

        <table className="inv-table">
          <thead><tr><th>#</th><th>الصنف</th><th>العدد</th><th>السعر</th><th>الإجمالي</th></tr></thead>
          <tbody>
            {items.map((i, n) => (
              <tr key={i.id}>
                <td>{n + 1}</td>
                <td>{i.description}{i.notes && <div className="inv-note">{i.notes}</div>}</td>
                <td>{num(i.quantity)}</td>
                <td>{money(i.unit_price)}</td>
                <td>{money(i.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="inv-bottom">
          <div className="inv-pays">
            {payments.length > 0 && <>
              <div className="inv-label">الدفعات</div>
              {payments.map(p => (
                <div key={p.id} className="inv-pay">{PAY_KIND[p.kind]} · {p.method} · {fmtDate(p.paid_at.slice(0, 10))}: <b>{p.kind === 'refund' ? '-' : ''}{money(p.amount)}</b></div>
              ))}
            </>}
            {o.notes && <><div className="inv-label" style={{ marginTop: 8 }}>ملاحظات</div><div className="inv-note">{o.notes}</div></>}
          </div>
          <div className="inv-totals">
            <div><span>الأصناف</span><span>{money(o.subtotal)}</span></div>
            {Number(o.delivery_fee) > 0 && <div><span>التوصيل</span><span>{money(o.delivery_fee)}</span></div>}
            {Number(o.discount) > 0 && <div><span>الخصم</span><span>-{money(o.discount)}</span></div>}
            <div className="inv-grand"><span>الإجمالي</span><span>{money(o.total)}</span></div>
            <div><span>المدفوع</span><span>{money(o.paid)}</span></div>
            <div className="inv-rem"><span>الباقي</span><span>{rem > 0 ? money(rem) : 'خالص ✓'}</span></div>
          </div>
        </div>

        {s.invoice_footer && <footer className="inv-footer">{s.invoice_footer}</footer>}
      </div>

      {editing && <SettingsForm settings={s} onClose={() => setEditing(false)} onSaved={ns => { onSettings(ns); setEditing(false) }} />}
    </div>,
    document.body,
  )
}

function SettingsForm({ settings, onClose, onSaved }) {
  const [f, setF] = useState({
    store_name: settings.store_name || '', phone: settings.phone || '', address: settings.address || '',
    social: settings.social || '', invoice_footer: settings.invoice_footer || '',
  })
  const [error, setError] = useState('')
  const set = k => e => setF({ ...f, [k]: e.target.value })
  async function save(e) {
    e.preventDefault()
    const { data, error } = await supabase.from('store_settings').update(f).eq('id', 1).select().single()
    if (error) setError(dbError(error)); else onSaved(data)
  }
  return (
    <div className="overlay no-print" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal form" onSubmit={save}>
        <div className="modal-head"><h3>بيانات المحل في الفاتورة</h3><button type="button" className="icon-btn" onClick={onClose}>✕</button></div>
        <label>اسم المحل<input value={f.store_name} onChange={set('store_name')} required /></label>
        <div className="two even">
          <label>التليفون / واتساب<input value={f.phone} onChange={set('phone')} dir="ltr" /></label>
          <label>العنوان<input value={f.address} onChange={set('address')} /></label>
        </div>
        <label>انستجرام / فيسبوك<input value={f.social} onChange={set('social')} placeholder="@elgawish.store" dir="ltr" /></label>
        <label>رسالة آخر الفاتورة<input value={f.invoice_footer} onChange={set('invoice_footer')} /></label>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary">حفظ</button>
        </div>
      </form>
    </div>
  )
}
