import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isConfigured = Boolean(url && key)
export const supabase = isConfigured ? createClient(url, key) : null

// الدخول باسم مستخدم بسيط: "nourhan" بيتحول لـ nourhan@elgawish.app
// (لازم المستخدم يتضاف في Supabase بنفس الإيميل ده)
export const LOGIN_DOMAIN = 'elgawish.app'
export function toEmail(login) {
  const v = login.trim().toLowerCase()
  return v.includes('@') ? v : `${v}@${LOGIN_DOMAIN}`
}
