/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] }

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

// 푸시: { title, body, url, tag }
self.addEventListener('push', event => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {}
  try { data = event.data?.json() ?? {} } catch { data = { title: event.data?.text() } }
  event.waitUntil(self.registration.showNotification(data.title || '코트사이드', {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag,
    data: { url: data.url || '/' },
    // 코트 호출은 눌러서 닫을 때까지 떠 있게
    requireInteraction: data.tag === 'call',
  } as NotificationOptions))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = new URL((event.notification.data?.url as string) || '/', self.location.origin).href
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const same = all.find(c => c.url.startsWith(self.location.origin))
    if (same) { await same.focus(); return (same as WindowClient).navigate(url) }
    return self.clients.openWindow(url)
  })())
})
