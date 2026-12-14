// Service worker: تثبيت التطبيق + فتح سريع حتى لو النت ضعيف + استقبال الإشعارات
const CACHE = 'elg-shell-v1'
const SHELL = ['./', './index.html', './logo.png', './icon-192.png']

self.addEventListener('install', e => {
  self.skipWaiting()
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}))
})
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k)
  await self.clients.claim()
})()))

self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return  // Supabase والخطوط: من النت مباشرة
  if (req.mode === 'navigate') {
    // الصفحة: من النت الأول (علشان التحديثات)، ولو النت وقع أو اتأخر نستخدم النسخة المحفوظة
    e.respondWith((async () => {
      const cache = await caches.open(CACHE)
      try {
        const net = await Promise.race([fetch(req), new Promise((_, r) => setTimeout(() => r(new Error('slow')), 6000))])
        cache.put('./', net.clone())
        return net
      } catch {
        return (await cache.match('./')) || (await cache.match('./index.html')) || fetch(req)
      }
    })())
    return
  }
  if (url.pathname.includes('/assets/') || /\.(png|webmanifest)$/.test(url.pathname)) {
    // ملفات التطبيق (أسماؤها بتتغير مع كل تحديث): من المحفوظ، ولو مش موجودة من النت ونحفظها
    e.respondWith((async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(req)
      if (hit) return hit
      const net = await fetch(req)
      if (net.ok) cache.put(req, net.clone())
      return net
    })())
  }
})

self.addEventListener('push', e => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { title: 'El Gawish Store', body: e.data ? e.data.text() : '' } }
  e.waitUntil(self.registration.showNotification(d.title || 'El Gawish Store', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', dir: 'rtl', lang: 'ar',
    tag: d.tag, renotify: !!d.tag, data: { url: d.url || './' },
  }))
})

self.addEventListener('notificationclick', e => {
  e.notification.close()
  const target = new URL(e.notification.data?.url || './', self.registration.scope).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus()
    return self.clients.openWindow(target)
  }))
})
