// Service worker بسيط: يخلّي التطبيق قابل للتثبيت، ومن غير تخزين بيانات علشان التحديثات توصل على طول
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {})
