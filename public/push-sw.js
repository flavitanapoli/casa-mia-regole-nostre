/* Accordia: promemoria push. Testo neutro, nessun dettaglio privato sulla schermata di blocco. */
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (e) { data = {} }
  const title = typeof data.title === 'string' ? data.title : 'Accordia'
  const body = typeof data.body === 'string' ? data.body : 'Hai qualcosa da guardare in Accordia.'
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'accordia-promemoria',
    renotify: false,
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) { if ('focus' in c) return c.focus() }
    return self.clients.openWindow('/')
  })())
})
