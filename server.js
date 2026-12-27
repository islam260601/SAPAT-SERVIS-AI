require('dotenv').config();
const express = require('express');
const { neon } = require('@neondatabase/serverless');
const path = require('path');
const crypto = require('crypto');
const webpush = require('web-push');

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);


const app = express();
const sql = neon(process.env.DATABASE_URL);

app.use(express.json());

const createDialog = require('./dialog');
const handleDialog = createDialog(sql);

app.post('/api/dialog', async (req, res) => {
  try {
    const { phone, message } = req.body;

    if (!phone || !message) {
      return res.status(400).json({
        error: 'Укажите телефон и сообщение'
      });
    }

    const result = await handleDialog(phone, message);
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('Dialog error:', error);
    res.status(500).json({ error: 'Ошибка обработки сообщения' });
  }
});


function adminAuth(req, res, next) {
  const expected = process.env.ADMIN_TOKEN || '';
  const received = req.headers['x-admin-token'] || '';

  if (!expected || received.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected))) {
    return res.status(401).json({ error: 'Нет доступа' });
  }
  next();
}

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/sw.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'sw.js'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get('/api/push/public-key', (req, res) => {
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

app.post('/api/push/subscribe', adminAuth, async (req, res) => {
  try {
    const subscription = req.body;
    if (!subscription || !subscription.endpoint ||
        !subscription.keys || !subscription.keys.p256dh ||
        !subscription.keys.auth) {
      return res.status(400).json({ error: 'Некорректная подписка' });
    }

    await sql`
      INSERT INTO push_subscriptions (endpoint, subscription)
      VALUES (${subscription.endpoint}, ${JSON.stringify(subscription)}::jsonb)
      ON CONFLICT (endpoint)
      DO UPDATE SET subscription = EXCLUDED.subscription
    `;

    res.json({ success: true, message: 'Подписка сохранена' });
  } catch (error) {
    console.error('Push subscribe error:', error);
    res.status(500).json({ error: 'Не удалось сохранить подписку' });
  }
});

app.post('/api/requests', async (req, res) => {
  try {
    const {
      name, phone, language = 'ru',
      request_type, description,
      preferred_date, preferred_time
    } = req.body;

    if (!name || !phone || !request_type || !description) {
      return res.status(400).json({ error: 'Заполните обязательные поля' });
    }

    const customer = await sql`
      INSERT INTO customers (name, phone, language)
      VALUES (${name}, ${phone}, ${language})
      RETURNING id
    `;

    const request = await sql`
      INSERT INTO service_requests
      (customer_id, request_type, description, preferred_date, preferred_time)
      VALUES (
        ${customer[0].id}, ${request_type}, ${description},
        ${preferred_date || null}, ${preferred_time || null}
      )
      RETURNING id, status, created_at
    `;

    const subscriptions = await sql`
      SELECT id, subscription FROM push_subscriptions
    `;

    const pushPayload = JSON.stringify({
      title: 'Новая заявка SAPAT SERVIS',
      body: `${name}: ${request_type}`,
      url: '/admin'
    });

    await Promise.all(subscriptions.map(async item => {
      try {
        await webpush.sendNotification(item.subscription, pushPayload);
      } catch (pushError) {
        console.error('Push delivery error:', pushError.statusCode || pushError.message);

        if (pushError.statusCode === 404 || pushError.statusCode === 410) {
          await sql`DELETE FROM push_subscriptions WHERE id = ${item.id}`;
        }
      }
    }));

    res.json({ success: true, message: 'Заявка сохранена', request: request[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

app.get('/api/admin/requests', adminAuth, async (req, res) => {
  try {
    const requests = await sql`
      SELECT r.*, c.name, c.phone, c.language
      FROM service_requests r
      JOIN customers c ON c.id = r.customer_id
      ORDER BY r.created_at DESC
    `;
    res.json(requests);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});
app.patch('/api/admin/requests/:id/seen', adminAuth, async (req, res) => {
  try {
    const updated = await sql`
      UPDATE service_requests
      SET admin_seen = TRUE
      WHERE id = ${req.params.id}
      RETURNING id, admin_seen
    `;

    if (!updated.length) {
      return res.status(404).json({ error: 'Заявка не найдена' });
    }

    res.json({ success: true, request: updated[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});
app.patch('/api/admin/requests/:id', adminAuth, async (req, res) => {
  try {
    const { status, estimated_price } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Недопустимый статус' });
    }

    let price = null;
    if (estimated_price !== '' && estimated_price !== null &&
        estimated_price !== undefined) {
      price = Number(estimated_price);
      if (!Number.isFinite(price) || price < 0) {
        return res.status(400).json({ error: 'Некорректная стоимость' });
      }
    }

    const updated = await sql`
      UPDATE service_requests
      SET status = ${status},
          estimated_price = ${price},
          admin_approved = ${status === 'approved'}
      WHERE id = ${req.params.id}
      RETURNING id, status, estimated_price, admin_approved
    `;

    if (!updated.length) {
      return res.status(404).json({ error: 'Заявка не найдена' });
    }

    res.json({ success: true, request: updated[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`SAPAT SERVIS AI running on port ${PORT}`);
});
