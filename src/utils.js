const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩'
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

// يحول الأرقام العربية لإنجليزي ويشيل المسافات والشرط
export function normalizePhone(raw = '') {
  let s = String(raw)
    .replace(/[٠-٩]/g, d => AR_DIGITS.indexOf(d))
    .replace(/[۰-۹]/g, d => FA_DIGITS.indexOf(d))
    .replace(/[^\d+]/g, '')
  if (s.startsWith('+20')) s = '0' + s.slice(3)
  else if (s.startsWith('0020')) s = '0' + s.slice(4)
  else if (s.startsWith('20') && s.length === 12) s = '0' + s.slice(2)
  else if (/^1[0125]\d{8}$/.test(s)) s = '0' + s
  return s
}

export function isEgyptMobile(phone) {
  return /^01[0125]\d{8}$/.test(phone)
}

export function whatsappLink(phone) {
  const p = normalizePhone(phone)
  return isEgyptMobile(p) ? `https://wa.me/2${p}` : `https://wa.me/${p.replace(/^\+/, '')}`
}

export function formatDate(iso) {
  return new Date(iso).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' })
}

// يقرأ نص ملصوق من Excel أو واتساب: كل سطر فيه اسم ورقم
export function parseCustomerLines(text) {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const latin = line.replace(/[٠-٩]/g, d => AR_DIGITS.indexOf(d))
      const m = latin.match(/(\+?\d[\d\s-]{8,}\d)/)
      const phone = m ? normalizePhone(m[1]) : ''
      const name = (m ? latin.replace(m[1], ' ') : latin)
        .replace(/[\t,;:|\-–_]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      return { name, phone, valid: Boolean(name && phone) }
    })
}

// تاريخ اليوم المحلي YYYY-MM-DD (toISOString يحوّل إلى UTC فيرجع يوماً للخلف بتوقيت مصر)
export function localDate(d = new Date()) {
  const x = new Date(d), p = n => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`
}

// يقرا رقم مكتوب بالعربي أو الإنجليزي (١٢٫٥ أو 12.5 أو 12,5)
export function parseNum(v) {
  if (v === null || v === undefined || v === '') return NaN
  const raw = String(v).replace(/[٠-٩]/g, d => AR_DIGITS.indexOf(d)).replace(/[۰-۹]/g, d => FA_DIGITS.indexOf(d))
  // كسور: 1/15 = جزء من ١٥
  const frac = raw.replace(/\s/g, '').match(/^(\d+(?:[.٫]\d+)?)\/(\d+(?:[.٫]\d+)?)$/)
  if (frac) {
    const d = Number(frac[2].replace('٫', '.'))
    return d ? Number(frac[1].replace('٫', '.')) / d : NaN
  }
  // 1,500 = ألف وخمسمائة، أما 12,5 فهي 12.5
  const plain = raw.replace(/[\s٬]/g, '')
  const s = (/^-?[1-9]\d{0,2}(,\d{3})+([.٫]\d+)?$/.test(plain) ? plain.replace(/,/g, '') : plain)
    .replace(/[٫,]/g, '.')
    .replace(/[^\d.-]/g, '')
  return s === '' ? NaN : Number(s)
}

export function num(n, digits = 2) {
  const v = Number(n || 0)
  return v.toLocaleString('en-US', { maximumFractionDigits: digits })
}

export function money(n) {
  return `${num(n, 2)} ج.م`
}

export function roundPrice(n) {
  // تقريب سعر البيع لأقرب ٥ جنيه
  return Math.ceil(Math.round(Number(n || 0) * 100) / 500) * 5
}

export function dbError(error) {
  if (!error) return ''
  if (error.code === '23505') return 'هذا الاسم مسجّل مسبقاً'
  if (error.code === '23503') return 'لا يمكن الحذف لارتباط هذا العنصر ببيانات أخرى (منتجات أو حركات مخزون). يمكنك إيقافه بدلاً من حذفه.'
  if (error.code === '42501') return 'ليست لديك صلاحية لتنفيذ هذه العملية'
  return error.message
}
