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
