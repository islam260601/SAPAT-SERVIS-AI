self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'SAPAT SERVIS', body: 'Новая заявка' };
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'SAPAT SERVIS', {
      body: data.body || 'Поступила новая заявка',
      data: { url: data.url || '/admin' },
      tag: 'sapat-servis-request'
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.openWindow(event.notification.data.url || '/admin')
  );
});
