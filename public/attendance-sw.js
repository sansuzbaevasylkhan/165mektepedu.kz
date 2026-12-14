self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { message = { body: event.data?.text() || '' }; }
  event.waitUntil(self.registration.showNotification(message.title || '165 мектеп', {
    body: message.body || 'Жаңа хабарлама келді.',
    icon: '/favicon.ico',
    data: { url: message.url || '/cabinet' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/cabinet', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const client = clients.find((item) => item.url.startsWith(self.location.origin));
    return client ? client.navigate(target).then(() => client.focus()) : self.clients.openWindow(target);
  }));
});
