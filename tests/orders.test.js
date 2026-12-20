const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const app = require('../src/app');
const db = require('../src/db');

const ACME_ORG_ID = '11111111-1111-4111-8111-111111111101';
const GLOBEX_ORG_ID = '22222222-2222-4222-8222-222222222202';
const ACME_CUSTOMER_1_ID = '11111111-1111-4111-8111-111111111301';
const GLOBEX_CUSTOMER_1_ID = '22222222-2222-4222-8222-222222222301';
const ACME_ORDER_1_ID = '11111111-1111-4111-8111-111111111401';
const GLOBEX_ORDER_1_ID = '22222222-2222-4222-8222-222222222401';
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

describe('Phase 4B: Order Management APIs', () => {
  let acmeAdminToken;
  let acmeViewerToken;
  let globexAdminToken;
  const createdOrderIds = [];

  before(async () => {
    const [acmeAdminRes, acmeViewerRes, globexAdminRes] = await Promise.all([
      request(app).post('/api/auth/login').send({
        email: 'admin@acme.test',
        password: SEED_PASSWORD,
        organisationId: ACME_ORG_ID,
      }),
      request(app).post('/api/auth/login').send({
        email: 'viewer@acme.test',
        password: SEED_PASSWORD,
        organisationId: ACME_ORG_ID,
      }),
      request(app).post('/api/auth/login').send({
        email: 'admin@globex.test',
        password: SEED_PASSWORD,
        organisationId: GLOBEX_ORG_ID,
      }),
    ]);

    acmeAdminToken = acmeAdminRes.body.token;
    acmeViewerToken = acmeViewerRes.body.token;
    globexAdminToken = globexAdminRes.body.token;
  });

  after(async () => {
    if (createdOrderIds.length > 0) {
      await db.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [
        createdOrderIds,
      ]);
    }
    await db.closePool();
  });

  it('1. ADMIN can create an order', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        customerId: ACME_CUSTOMER_1_ID,
        items: [{ productName: 'Desk Lamp', quantity: 2, unitPrice: 19.99 }],
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.order.organisation_id, ACME_ORG_ID);
    assert.equal(res.body.order.status, 'DRAFT');
    assert.equal(res.body.order.items.length, 1);
    createdOrderIds.push(res.body.order.id);
  });

  it('2. VIEWER cannot create an order (403)', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${acmeViewerToken}`)
      .send({
        customerId: ACME_CUSTOMER_1_ID,
        items: [{ productName: 'Notebook', quantity: 1, unitPrice: 5.0 }],
      });

    assert.equal(res.status, 403);
  });

  it('3-5. Server calculates line totals and order total across multiple items and ignores client total', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        customerId: ACME_CUSTOMER_1_ID,
        organisationId: GLOBEX_ORG_ID,
        totalAmount: 1.0,
        total_amount: 1.0,
        items: [
          { productName: 'Widget A', quantity: 3, unitPrice: 10.15 },
          { productName: 'Widget B', quantity: 2, unitPrice: 25.5 },
        ],
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.order.organisation_id, ACME_ORG_ID);
    assert.equal(res.body.order.total_amount, '81.45');
    assert.equal(res.body.order.items.length, 2);
    assert.equal(res.body.order.items[0].line_total, '30.45');
    assert.equal(res.body.order.items[1].line_total, '51.00');
    createdOrderIds.push(res.body.order.id);
  });

  it('6. Invalid item data is rejected with 400', async () => {
    const badQty = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        customerId: ACME_CUSTOMER_1_ID,
        items: [{ productName: 'Bad Qty', quantity: 0, unitPrice: 10 }],
      });
    assert.equal(badQty.status, 400);

    const badPrice = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        customerId: ACME_CUSTOMER_1_ID,
        items: [{ productName: 'Bad Price', quantity: 1, unitPrice: -5 }],
      });
    assert.equal(badPrice.status, 400);

    const emptyItems = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ customerId: ACME_CUSTOMER_1_ID, items: [] });
    assert.equal(emptyItems.status, 400);
  });

  it('7. An order cannot be created for another organisation customer (404)', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        customerId: GLOBEX_CUSTOMER_1_ID,
        items: [{ productName: 'Cross Org Item', quantity: 1, unitPrice: 10 }],
      });

    assert.equal(res.status, 404);
  });

  it('8. Failed item insertion rolls back the order transaction', async () => {
    const countBeforeRes = await db.query(
      'SELECT COUNT(*)::int AS total FROM orders WHERE organisation_id = $1',
      [ACME_ORG_ID]
    );
    const countBefore = countBeforeRes.rows[0].total;

    const originalGetClient = db.getClient;
    db.getClient = async () => {
      const realClient = await originalGetClient();
      const originalQuery = realClient.query;
      const originalRelease = realClient.release;

      realClient.query = async (sql, params) => {
        if (typeof sql === 'string' && sql.includes('INSERT INTO order_items')) {
          throw new Error('Simulated item insert failure');
        }
        return originalQuery.call(realClient, sql, params);
      };

      realClient.release = (...args) => {
        realClient.query = originalQuery;
        realClient.release = originalRelease;
        return originalRelease.apply(realClient, args);
      };

      return realClient;
    };

    try {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${acmeAdminToken}`)
        .send({
          customerId: ACME_CUSTOMER_1_ID,
          items: [{ productName: 'Rollback Item', quantity: 1, unitPrice: 50 }],
        });
      assert.equal(res.status, 500);
    } finally {
      db.getClient = originalGetClient;
    }

    const countAfterRes = await db.query(
      'SELECT COUNT(*)::int AS total FROM orders WHERE organisation_id = $1',
      [ACME_ORG_ID]
    );
    assert.equal(countAfterRes.rows[0].total, countBefore);
  });

  it('9. ADMIN and VIEWER can list their organisation orders', async () => {
    const [adminRes, viewerRes] = await Promise.all([
      request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${acmeAdminToken}`),
      request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${acmeViewerToken}`),
    ]);

    assert.equal(adminRes.status, 200);
    assert.equal(viewerRes.status, 200);
    assert.ok(adminRes.body.orders.length >= 2);
    const orgIds = new Set(adminRes.body.orders.map((o) => o.organisation_id));
    assert.deepEqual([...orgIds], [ACME_ORG_ID]);
  });

  it('10. Pagination works correctly', async () => {
    const page1 = await request(app)
      .get('/api/orders?page=1&limit=1')
      .set('Authorization', `Bearer ${acmeAdminToken}`);

    assert.equal(page1.status, 200);
    assert.equal(page1.body.orders.length, 1);
    assert.equal(page1.body.pagination.page, 1);
    assert.equal(page1.body.pagination.limit, 1);
    assert.ok(page1.body.pagination.total >= 2);

    const page2 = await request(app)
      .get('/api/orders?page=2&limit=1')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    assert.equal(page2.status, 200);
    assert.equal(page2.body.orders.length, 1);
    assert.notEqual(page1.body.orders[0].id, page2.body.orders[0].id);
  });

  it('11. Status filtering works correctly', async () => {
    const res = await request(app)
      .get('/api/orders?status=CONFIRMED')
      .set('Authorization', `Bearer ${acmeAdminToken}`);

    assert.equal(res.status, 200);
    assert.ok(res.body.orders.length >= 1);
    for (const order of res.body.orders) {
      assert.equal(order.status, 'CONFIRMED');
    }

    const invalidFilter = await request(app)
      .get('/api/orders?status=UNKNOWN')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    assert.equal(invalidFilter.status, 400);
  });

  it('12. A user cannot retrieve another organisation order (404)', async () => {
    const res = await request(app)
      .get(`/api/orders/${GLOBEX_ORDER_1_ID}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`);

    assert.equal(res.status, 404);
  });

  it('13. VIEWER cannot update order status (403)', async () => {
    const res = await request(app)
      .patch(`/api/orders/${ACME_ORDER_1_ID}/status`)
      .set('Authorization', `Bearer ${acmeViewerToken}`)
      .send({ status: 'SHIPPED' });

    assert.equal(res.status, 403);
  });

  it('14-15. ADMIN can perform valid status transitions and invalid transitions are rejected with 400', async () => {
    const createRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        customerId: ACME_CUSTOMER_1_ID,
        items: [{ productName: 'Workflow Item', quantity: 1, unitPrice: 30 }],
      });
    assert.equal(createRes.status, 201);
    const orderId = createRes.body.order.id;
    createdOrderIds.push(orderId);

    // Invalid jump: DRAFT -> DELIVERED
    const invalidRes = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ status: 'DELIVERED' });
    assert.equal(invalidRes.status, 400);

    // Valid: DRAFT -> CONFIRMED -> SHIPPED -> DELIVERED
    const confirmedRes = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ status: 'CONFIRMED' });
    assert.equal(confirmedRes.status, 200);
    assert.equal(confirmedRes.body.order.status, 'CONFIRMED');

    const shippedRes = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ status: 'SHIPPED' });
    assert.equal(shippedRes.status, 200);
    assert.equal(shippedRes.body.order.status, 'SHIPPED');

    const deliveredRes = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ status: 'DELIVERED' });
    assert.equal(deliveredRes.status, 200);
    assert.equal(deliveredRes.body.order.status, 'DELIVERED');

    // Terminal state: DELIVERED -> CANCELLED rejected
    const cancelDelivered = await request(app)
      .patch(`/api/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ status: 'CANCELLED' });
    assert.equal(cancelDelivered.status, 400);
  });

  it('16. An order cannot be updated by another organisation (404)', async () => {
    const updateRes = await request(app)
      .patch(`/api/orders/${ACME_ORDER_1_ID}`)
      .set('Authorization', `Bearer ${globexAdminToken}`)
      .send({ items: [{ productName: 'Hack', quantity: 1, unitPrice: 1 }] });
    assert.equal(updateRes.status, 404);

    const statusRes = await request(app)
      .patch(`/api/orders/${ACME_ORDER_1_ID}/status`)
      .set('Authorization', `Bearer ${globexAdminToken}`)
      .send({ status: 'CANCELLED' });
    assert.equal(statusRes.status, 404);
  });

  it('17. Missing authentication returns 401', async () => {
    const res = await request(app).get('/api/orders');
    assert.equal(res.status, 401);
  });
});
