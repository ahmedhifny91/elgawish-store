// تفعيل إشعارات الموبايل/الكمبيوتر (Web Push)
import { supabase } from './supabase'

const VAPID_PUBLIC = 'BDM2c3qC59itSrHVYQlOiA_s9FMEgqBvRfEPeukD_7FagmRT6353fL6u3EL9wrAbYplaZjXvvvpK-iOhB_tHdis'
const toBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0))

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) || navigator.serviceWorker.register('./sw.js')
}

async function save(sub) {
  const j = sub.toJSON()
  const { error } = await supabase.from('push_subscriptions')
    .upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: 'endpoint' })
  if (error) throw error
}

// الحالة على الجهاز ده: unsupported | needs-install | denied | off | on
export async function pushState() {
  if (!pushSupported()) return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = reg && await reg.pushManager.getSubscription()
  if (sub && Notification.permission === 'granted') { save(sub).catch(() => {}); return 'on' }
  return 'off'
}

export async function enablePush() {
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('denied')
  const reg = await registration()
  await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ||
    await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(VAPID_PUBLIC) })
  await save(sub)
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = reg && await reg.pushManager.getSubscription()
  if (sub) {
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
    await sub.unsubscribe()
  }
}
