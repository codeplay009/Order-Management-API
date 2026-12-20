const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const app = require('../src/app');
const db = require('../src/db');

const ACME_ORG_ID = '11111111-1111-4111-8111-111111111101';
const GLOBEX_ORG_ID = '22222222-2222-4222-8222-222222222202';
const ACME_CUSTOMER_1_ID = '11111111-1111-4111-8111-111111111301';
const GLOBEX_CUSTOMER_1_ID = '22222222-2222-4222-8222-222222222301';
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

describe('Phase 4A: Customer Management APIs', () => {
  let acmeAdminToken;
  let acmeViewerToken;
  let globexAdminToken;
  const createdCustomerIds = [];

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
    if (createdCustomerIds.length > 0) {
      await db.query('DELETE FROM customers WHERE id = ANY($1::uuid[])', [
        createdCustomerIds,
      ]);
    }
    await db.closePool();
  });

  it('1. ADMIN can create a customer and duplicate email returns 409', async () => {
    const email = `created-${Date.now()}@acme-client.test`;
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        name: 'New Acme Client',
        email,
        phone: '+1-555-9999',
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.customer.name, 'New Acme Client');
    assert.equal(res.body.customer.email, email);
    assert.equal(res.body.customer.organisation_id, ACME_ORG_ID);
    createdCustomerIds.push(res.body.customer.id);

    const dupRes = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        name: 'Duplicate Email Client',
        email,
      });
    assert.equal(dupRes.status, 409);
  });

  it('2. VIEWER cannot create a customer (403)', async () => {
    const res = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${acmeViewerToken}`)
      .send({
        name: 'Blocked Customer',
        email: 'blocked@acme-client.test',
      });

    assert.equal(res.status, 403);
  });

  it('3. Both ADMIN and VIEWER can list their own organisation customers', async () => {
    const [adminRes, viewerRes] = await Promise.all([
      request(app)
        .get('/api/customers')
        .set('Authorization', `Bearer ${acmeAdminToken}`),
      request(app)
        .get('/api/customers')
        .set('Authorization', `Bearer ${acmeViewerToken}`),
    ]);

    assert.equal(adminRes.status, 200);
    assert.equal(viewerRes.status, 200);
    assert.ok(adminRes.body.customers.length >= 2);
    assert.equal(adminRes.body.customers.length, viewerRes.body.customers.length);
  });

  it('4. A user cannot see customers from another organisation', async () => {
    const res = await request(app)
      .get('/api/customers')
      .set('Authorization', `Bearer ${acmeAdminToken}`);

    assert.equal(res.status, 200);
    const orgIds = new Set(res.body.customers.map((c) => c.organisation_id));
    assert.deepEqual([...orgIds], [ACME_ORG_ID]);
    assert.equal(
      res.body.customers.some((c) => c.id === GLOBEX_CUSTOMER_1_ID),
      false
    );
  });

  it('5. A user cannot retrieve another organisation customer by ID (404)', async () => {
    const res = await request(app)
      .get(`/api/customers/${GLOBEX_CUSTOMER_1_ID}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`);

    assert.equal(res.status, 404);
  });

  it('6. ADMIN can update their own organisation customer', async () => {
    const createRes = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        name: 'Before Update',
        email: `update-${Date.now()}@acme-client.test`,
      });
    assert.equal(createRes.status, 201);
    const customerId = createRes.body.customer.id;
    createdCustomerIds.push(customerId);

    const updateRes = await request(app)
      .patch(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        name: 'After Update',
        phone: '+1-555-8888',
      });

    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.customer.name, 'After Update');
    assert.equal(updateRes.body.customer.phone, '+1-555-8888');
    assert.equal(updateRes.body.customer.organisation_id, ACME_ORG_ID);
  });

  it('7. VIEWER cannot update a customer (403)', async () => {
    const res = await request(app)
      .patch(`/api/customers/${ACME_CUSTOMER_1_ID}`)
      .set('Authorization', `Bearer ${acmeViewerToken}`)
      .send({ name: 'Viewer Hack' });

    assert.equal(res.status, 403);
  });

  it('8. A user cannot update another organisation customer (404)', async () => {
    const res = await request(app)
      .patch(`/api/customers/${ACME_CUSTOMER_1_ID}`)
      .set('Authorization', `Bearer ${globexAdminToken}`)
      .send({ name: 'Cross Org Hack' });

    assert.equal(res.status, 404);
  });

  it('9. Invalid customer data is rejected with 400', async () => {
    const badCreate = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({ name: '', email: 'not-an-email' });
    assert.equal(badCreate.status, 400);

    const badUpdate = await request(app)
      .patch(`/api/customers/${ACME_CUSTOMER_1_ID}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({});
    assert.equal(badUpdate.status, 400);
  });

  it('10. Missing authentication returns 401', async () => {
    const res = await request(app).get('/api/customers');
    assert.equal(res.status, 401);
  });

  it('11. Pagination works correctly', async () => {
    const page1 = await request(app)
      .get('/api/customers?page=1&limit=1')
      .set('Authorization', `Bearer ${acmeAdminToken}`);

    assert.equal(page1.status, 200);
    assert.equal(page1.body.customers.length, 1);
    assert.equal(page1.body.pagination.page, 1);
    assert.equal(page1.body.pagination.limit, 1);
    assert.ok(page1.body.pagination.total >= 2);
    assert.ok(page1.body.pagination.totalPages >= 2);

    const page2 = await request(app)
      .get('/api/customers?page=2&limit=1')
      .set('Authorization', `Bearer ${acmeAdminToken}`);
    assert.equal(page2.status, 200);
    assert.equal(page2.body.customers.length, 1);
    assert.notEqual(page1.body.customers[0].id, page2.body.customers[0].id);
  });

  it('12. Request cannot override organisation ownership via organisationId in body', async () => {
    const createRes = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        name: 'Org Override Attempt',
        email: `override-${Date.now()}@acme-client.test`,
        organisationId: GLOBEX_ORG_ID,
        organisation_id: GLOBEX_ORG_ID,
      });

    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.customer.organisation_id, ACME_ORG_ID);
    const customerId = createRes.body.customer.id;
    createdCustomerIds.push(customerId);

    const updateRes = await request(app)
      .patch(`/api/customers/${customerId}`)
      .set('Authorization', `Bearer ${acmeAdminToken}`)
      .send({
        name: 'Still Acme',
        organisationId: GLOBEX_ORG_ID,
        organisation_id: GLOBEX_ORG_ID,
      });

    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.customer.organisation_id, ACME_ORG_ID);
  });
});
