import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { normalizePhone, isEgyptMobile, whatsappLink, formatDate, parseCustomerLines } from './utils'

const EMPTY = { name: '', phone: '', phone2: '', city: 'أسوان', address: '', notes: '' }

function friendlyError(error) {
  if (!error) return ''
  if (error.code === '23505') return 'رقم التليفون ده متسجل لعميل تاني بالفعل'
  return 'حصلت مشكلة: ' + error.message
}

export default function Customers() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null) // null | {..customer}
  const [deleting, setDeleting] = useState(null)
  const [importing, setImporting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.from('customers').select('*').order('created_at', { ascending: false })
    setLoading(false)
    if (error) setError(friendlyError(error))
    else setRows(data)
  }, [])

  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => {
    const term = q.trim()
    if (!term) return rows
    const digits = normalizePhone(term)
    return rows.filter(r =>
      r.name.includes(term) ||
      (digits && (r.phone.includes(digits) || (r.phone2 || '').includes(digits))) ||
      (r.address || '').includes(term) || (r.notes || '').includes(term))
  }, [rows, q])

  async function remove() {
    const { error } = await supabase.from('customers').delete().eq('id', deleting.id)
    if (error) setError(friendlyError(error))
    setDeleting(null)
    load()
  }

  function exportCsv() {
    const head = ['الاسم', 'التليفون', 'تليفون تاني', 'المدينة', 'العنوان', 'ملاحظات', 'تاريخ الإضافة']
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [head, ...rows.map(r => [r.name, r.phone, r.phone2, r.city, r.address, r.notes, formatDate(r.created_at)])]
      .map(l => l.map(esc).join(','))
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `عملاء-الجاويش-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>العملاء</h1>
          <div className="muted">{rows.length} عميل</div>
        </div>
        <div className="actions">
          <button className="btn ghost" onClick={() => setImporting(true)}>إضافة مجموعة</button>
          <button className="btn ghost" onClick={exportCsv} disabled={!rows.length}>تصدير Excel</button>
          <button className="btn primary" onClick={() => setEditing({ ...EMPTY })}>+ عميل جديد</button>
        </div>
      </div>

      <input className="search" placeholder="ابحث بالاسم أو رقم التليفون…" value={q} onChange={e => setQ(e.target.value)} />

      {error && <div className="alert" onClick={() => setError('')}>{error}</div>}

      {loading ? <div className="spinner" /> : filtered.length === 0 ? (
        <div className="card empty">
          <div className="big-icon">👥</div>
          <p className="muted">{rows.length ? 'مفيش نتايج للبحث ده' : 'لسه مفيش عملاء. ابدأ بإضافة أول عميل.'}</p>
        </div>
      ) : (
        <div className="list">
          {filtered.map(c => (
            <div key={c.id} className="card row">
              <div className="avatar">{c.name.trim().charAt(0)}</div>
              <div className="grow">
                <div className="bold">{c.name}</div>
                <div className="muted small" dir="ltr" style={{ textAlign: 'right' }}>
                  {c.phone}{c.phone2 ? ` · ${c.phone2}` : ''}
                </div>
                {(c.address || c.city) && <div className="muted small">{[c.city, c.address].filter(Boolean).join(' - ')}</div>}
                {c.notes && <div className="note small">{c.notes}</div>}
              </div>
              <div className="row-actions">
                <a className="icon-btn" href={`tel:${c.phone}`} title="اتصال">📞</a>
                <a className="icon-btn" href={whatsappLink(c.phone)} target="_blank" rel="noreferrer" title="واتساب">💬</a>
                <button className="icon-btn" onClick={() => setEditing(c)} title="تعديل">✏️</button>
                <button className="icon-btn" onClick={() => setDeleting(c)} title="حذف">🗑️</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && <CustomerForm initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
      {importing && <BulkImport onClose={() => setImporting(false)} onDone={() => { setImporting(false); load() }} />}
      {deleting && (
        <Modal title="حذف عميل" onClose={() => setDeleting(null)}>
          <p>متأكد إنك عاوز تحذف <b>{deleting.name}</b>؟</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setDeleting(null)}>إلغاء</button>
            <button className="btn danger" onClick={remove}>حذف</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Modal({ title, children, onClose }) {
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function CustomerForm({ initial, onClose, onSaved }) {
  const [f, setF] = useState({ ...EMPTY, ...initial })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const phone = normalizePhone(f.phone)
  const phoneWarn = f.phone && !isEgyptMobile(phone)

  async function save(e) {
    e.preventDefault()
    setBusy(true); setError('')
    const payload = {
      name: f.name.trim(),
      phone,
      phone2: f.phone2 ? normalizePhone(f.phone2) : null,
      city: f.city?.trim() || null,
      address: f.address?.trim() || null,
      notes: f.notes?.trim() || null,
    }
    const { error } = initial.id
      ? await supabase.from('customers').update(payload).eq('id', initial.id)
      : await supabase.from('customers').insert(payload)
    setBusy(false)
    if (error) setError(friendlyError(error))
    else onSaved()
  }

  return (
    <Modal title={initial.id ? 'تعديل بيانات العميل' : 'عميل جديد'} onClose={onClose}>
      <form onSubmit={save} className="form">
        <label>الاسم *<input value={f.name} onChange={set('name')} required autoFocus /></label>
        <label>رقم التليفون *
          <input value={f.phone} onChange={set('phone')} required inputMode="tel" dir="ltr" placeholder="01xxxxxxxxx" />
          {phoneWarn && <span className="warn small">الرقم مش شكل رقم موبايل مصري (11 رقم يبدأ بـ 01). تقدر تحفظه برضه.</span>}
        </label>
        <label>رقم تاني<input value={f.phone2 || ''} onChange={set('phone2')} inputMode="tel" dir="ltr" /></label>
        <div className="two">
          <label>المدينة<input value={f.city || ''} onChange={set('city')} /></label>
          <label>العنوان<input value={f.address || ''} onChange={set('address')} /></label>
        </div>
        <label>ملاحظات<textarea rows="2" value={f.notes || ''} onChange={set('notes')} placeholder="مثلاً: بتحب اللون البيج، عميلة دايمة…" /></label>
        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'جاري الحفظ…' : 'حفظ'}</button>
        </div>
      </form>
    </Modal>
  )
}

function BulkImport({ onClose, onDone }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const parsed = useMemo(() => parseCustomerLines(text), [text])
  const valid = parsed.filter(p => p.valid)

  async function run() {
    setBusy(true)
    // نشيل التكرار جوه النص نفسه
    const unique = [...new Map(valid.map(p => [p.phone, { name: p.name, phone: p.phone }])).values()]
    const { data, error } = await supabase.from('customers')
      .upsert(unique, { onConflict: 'phone', ignoreDuplicates: true }).select('id')
    setBusy(false)
    if (error) return setResult(friendlyError(error))
    const added = data?.length ?? 0
    setResult(`اتضاف ${added} عميل. ${unique.length - added ? `${unique.length - added} كانوا متسجلين قبل كده.` : ''}`)
    setText('')
  }

  return (
    <Modal title="إضافة مجموعة عملاء" onClose={result ? onDone : onClose}>
      <p className="muted small">الصق كل عميل في سطر: الاسم والرقم. ينفع تنسخ عمودين من Excel أو من جهات الاتصال.</p>
      <textarea rows="8" value={text} onChange={e => { setText(e.target.value); setResult('') }}
        placeholder={'منى أحمد 01012345678\nسارة محمد - 01123456789'} />
      {parsed.length > 0 && (
        <div className="small">
          <b>{valid.length}</b> سطر سليم
          {parsed.length - valid.length > 0 && <span className="warn"> · {parsed.length - valid.length} سطر ناقص اسم أو رقم وهيتجاهل</span>}
        </div>
      )}
      {result && <div className="success">{result}</div>}
      <div className="modal-actions">
        <button className="btn ghost" onClick={result ? onDone : onClose}>{result ? 'تمام' : 'إلغاء'}</button>
        <button className="btn primary" disabled={busy || !valid.length} onClick={run}>{busy ? 'جاري الإضافة…' : `إضافة ${valid.length}`}</button>
      </div>
    </Modal>
  )
}
