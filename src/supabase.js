import { createClient } from '@supabase/supabase-js'

// المفتاح ده (publishable) معمول إنه يبقى علني في التطبيق.
// البيانات محمية بتسجيل الدخول وسياسات RLS في قاعدة البيانات.
// متحطش هنا أبداً الـ secret أو service_role key.
const url = import.meta.env.VITE_SUPABASE_URL || 'https://ijkukdzfvmsfhewxgszg.supabase.co'
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_jX-r1b_pcG6JIkjuMQqSJw_CP9A8E_b'

export const SUPABASE_URL = url
export const SUPABASE_KEY = key
export const isConfigured = Boolean(url && key)
export const supabase = isConfigured ? createClient(url, key) : null

// الدخول باسم مستخدم بسيط: "nourhan" بيتحول لـ nourhan@elgawish.app
// (لازم المستخدم يتضاف في Supabase بنفس الإيميل ده)
export const LOGIN_DOMAIN = 'elgawish.app'
export function toEmail(login) {
  const v = login.trim().toLowerCase()
  return v.includes('@') ? v : `${v}@${LOGIN_DOMAIN}`
}
