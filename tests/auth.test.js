const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const app = require('../src/app');
const db = require('../src/db');
const config = require('../src/config/env');
const authenticate = require('../src/middleware/authenticate');
const requireRole = require('../src/middleware/requireRole');
const { errorHandler } = require('../src/middleware/errorHandler');

const ACME_ORG_ID = '11111111-1111-4111-8111-111111111101';
const GLOBEX_ORG_ID = '22222222-2222-4222-8222-222222222202';
const ACME_ADMIN_ID = '11111111-1111-4111-8111-111111111201';
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

// Lightweight Express app for testing RBAC middleware with real JWTs
function createRbacTestApp() {
  const testApp = express();
  testApp.use(express.json());
  testApp.get('/admin-only', authenticate, requireRole('ADMIN'), (req, res) => {
    res.status(200).json({ ok: true, user: req.user });
  });
  testApp.get('/read-access', authenticate, requireRole('ADMIN', 'VIEWER'), (req, res) => {
    res.status(200).json({ ok: true, user: req.user });
  });
  testApp.use(errorHandler);
  return testApp;
}

describe('Phase 3: Authentication, Organisations & RBAC', () => {
  after(async () => {
    await db.closePool();
  });

  it('1. Successful login returns JWT and user profile without password_hash', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'admin@acme.test',
        password: SEED_PASSWORD,
        organisationName: 'Acme Corp',
      });

    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, 'admin@acme.test');
    assert.equal(res.body.user.role, 'ADMIN');
    assert.equal(res.body.user.organisation.id, ACME_ORG_ID);
    assert.equal(res.body.user.organisation.name, 'Acme Corp');
    assert.equal(res.body.user.password_hash, undefined);

    const decoded = jwt.verify(res.body.token, config.jwt.secret);
    assert.equal(decoded.userId, ACME_ADMIN_ID);
    assert.equal(decoded.organisationId, ACME_ORG_ID);
    assert.equal(decoded.role, 'ADMIN');
  });

  it('2. Incorrect password returns 401', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'admin@acme.test',
        password: 'WrongPassword!',
        organisationId: ACME_ORG_ID,
      });

    assert.equal(res.status, 401);
    assert.equal(res.body.token, undefined);
  });

  it('3. Missing credentials returns 400', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@acme.test' });

    assert.equal(res.status, 400);
  });

  it('4. Missing authentication token returns 401', async () => {
    const res = await request(app).get('/api/auth/me');
    assert.equal(res.status, 401);
  });

  it('5. Invalid token returns 401', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');

    assert.equal(res.status, 401);
  });

  it('6. Expired token returns 401', async () => {
    const expiredToken = jwt.sign(
      { userId: ACME_ADMIN_ID, organisationId: ACME_ORG_ID, role: 'ADMIN' },
      config.jwt.secret,
      { expiresIn: -10 }
    );

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);

    assert.equal(res.status, 401);
  });

  it('7. Admin authorisation allows ADMIN-only routes', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'admin@acme.test',
        password: SEED_PASSWORD,
        organisationId: ACME_ORG_ID,
      });

    const rbacApp = createRbacTestApp();
    const res = await request(rbacApp)
      .get('/admin-only')
      .set('Authorization', `Bearer ${loginRes.body.token}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, 'ADMIN');
  });

  it('8. Viewer authorisation returns 403 on ADMIN-only routes and 200 on read routes', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'viewer@acme.test',
        password: SEED_PASSWORD,
        organisationId: ACME_ORG_ID,
      });

    const rbacApp = createRbacTestApp();

    const forbiddenRes = await request(rbacApp)
      .get('/admin-only')
      .set('Authorization', `Bearer ${loginRes.body.token}`);
    assert.equal(forbiddenRes.status, 403);

    const allowedRes = await request(rbacApp)
      .get('/read-access')
      .set('Authorization', `Bearer ${loginRes.body.token}`);
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.body.user.role, 'VIEWER');
  });

  it('9. Access to GET /api/auth/me returns authenticated user profile', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'viewer@globex.test',
        password: SEED_PASSWORD,
        organisationName: 'Globex Ltd',
      });

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.token}`);

    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.email, 'viewer@globex.test');
    assert.equal(meRes.body.user.role, 'VIEWER');
    assert.equal(meRes.body.user.organisation.id, GLOBEX_ORG_ID);
    assert.equal(meRes.body.user.organisation.name, 'Globex Ltd');
    assert.equal(meRes.body.user.password_hash, undefined);
  });

  it('10. Cross-organisation identity isolation prevents logging into another org or overriding org via request', async () => {
    // Cannot log in with Acme email against Globex organisation
    const crossLoginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'admin@acme.test',
        password: SEED_PASSWORD,
        organisationId: GLOBEX_ORG_ID,
      });
    assert.equal(crossLoginRes.status, 401);

    // Valid Acme token cannot override organisationId via query/body
    const acmeLogin = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'admin@acme.test',
        password: SEED_PASSWORD,
        organisationId: ACME_ORG_ID,
      });

    const meRes = await request(app)
      .get(`/api/auth/me?organisationId=${GLOBEX_ORG_ID}`)
      .set('Authorization', `Bearer ${acmeLogin.body.token}`);

    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.organisation.id, ACME_ORG_ID);
  });
});
