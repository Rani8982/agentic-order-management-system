import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { createProduct, createUser, resetDatabase } from '../helpers/db';

let app: Express;

/** Registers a user through the API and returns a ready-to-use bearer header. */
async function authHeaderFor(role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER') {
  const email = `api-${Math.random().toString(36).slice(2, 10)}@test.dev`;

  await request(app)
    .post('/api/auth/register')
    .send({ email, password: 'Passw0rd!', name: 'API Test' })
    .expect(201);

  if (role === 'ADMIN') {
    await prisma.user.update({ where: { email }, data: { role: 'ADMIN' } });
  }

  // Log in again so the token carries the (possibly updated) role.
  const login = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'Passw0rd!' })
    .expect(200);

  return `Bearer ${login.body.token as string}`;
}

describe('HTTP API', () => {
  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('health', () => {
    it('reports database connectivity', async () => {
      const res = await request(app).get('/health').expect(200);
      expect(res.body).toMatchObject({ status: 'ok', database: 'connected' });
    });
  });

  describe('registration and login', () => {
    it('registers a customer and returns a token', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ email: 'New.Person@Test.dev', password: 'Passw0rd!', name: 'New Person' })
        .expect(201);

      expect(res.body.token).toEqual(expect.any(String));
      expect(res.body.user).toMatchObject({ email: 'new.person@test.dev', role: 'CUSTOMER' });
      // A password hash must never cross the wire.
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    });

    it('refuses to let a client assign itself the admin role', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ email: 'sneaky@test.dev', password: 'Passw0rd!', name: 'Sneaky', role: 'ADMIN' })
        .expect(201);

      expect(res.body.user.role).toBe('CUSTOMER');
    });

    it('rejects a duplicate email with 409', async () => {
      await createUser({ email: 'taken@test.dev' });

      const res = await request(app)
        .post('/api/auth/register')
        .send({ email: 'taken@test.dev', password: 'Passw0rd!', name: 'Dup' })
        .expect(409);

      expect(res.body.error.code).toBe('CONFLICT');
    });

    it('returns a field-level error envelope for invalid input', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ email: 'nope', password: 'short', name: '' })
        .expect(422);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'body.email' })]),
      );
    });

    it('gives the same 401 for an unknown email and a wrong password', async () => {
      await createUser({ email: 'known@test.dev', password: 'Passw0rd!' });

      const wrongPassword = await request(app)
        .post('/api/auth/login')
        .send({ email: 'known@test.dev', password: 'nope' })
        .expect(401);

      const unknownEmail = await request(app)
        .post('/api/auth/login')
        .send({ email: 'ghost@test.dev', password: 'nope' })
        .expect(401);

      // Identical responses — no account enumeration.
      expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
    });
  });

  describe('bearer tokens', () => {
    it('rejects a missing token', async () => {
      const res = await request(app).get('/api/auth/me').expect(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects a malformed token', async () => {
      await request(app).get('/api/auth/me').set('authorization', 'Bearer garbage').expect(401);
    });

    it('rejects a non-bearer scheme', async () => {
      await request(app).get('/api/auth/me').set('authorization', 'Basic abc123').expect(401);
    });

    it('accepts a valid token', async () => {
      const auth = await authHeaderFor();
      const res = await request(app).get('/api/auth/me').set('authorization', auth).expect(200);
      expect(res.body.user.email).toEqual(expect.any(String));
    });
  });

  describe('role-based access', () => {
    it('blocks a customer from creating a product', async () => {
      const auth = await authHeaderFor('CUSTOMER');

      const res = await request(app)
        .post('/api/products')
        .set('authorization', auth)
        .send({ sku: 'AAA-1', name: 'X', category: 'Y', price: 1 })
        .expect(403);

      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('allows an admin to create a product', async () => {
      const auth = await authHeaderFor('ADMIN');

      await request(app)
        .post('/api/products')
        .set('authorization', auth)
        .send({ sku: 'AAA-1', name: 'Widget', category: 'Test', price: 4.5, stock: 3 })
        .expect(201);
    });

    it('keeps the inventory dashboard admin-only', async () => {
      await request(app)
        .get('/api/inventory/stats')
        .set('authorization', await authHeaderFor('CUSTOMER'))
        .expect(403);

      await request(app)
        .get('/api/inventory/stats')
        .set('authorization', await authHeaderFor('ADMIN'))
        .expect(200);
    });

    it('hides deactivated products from customers even when asked for', async () => {
      const product = await createProduct({ name: 'Retired' });
      await prisma.product.update({ where: { id: product.id }, data: { isActive: false } });

      const asCustomer = await request(app)
        .get('/api/products?includeInactive=true')
        .set('authorization', await authHeaderFor('CUSTOMER'))
        .expect(200);
      expect(asCustomer.body.pagination.total).toBe(0);

      const asAdmin = await request(app)
        .get('/api/products?includeInactive=true')
        .set('authorization', await authHeaderFor('ADMIN'))
        .expect(200);
      expect(asAdmin.body.pagination.total).toBe(1);
    });
  });

  describe('ordering over HTTP', () => {
    it('places an order and serialises money as a number', async () => {
      const auth = await authHeaderFor();
      await createProduct({ sku: 'PC-SH-1', price: 6.49, stock: 10 });

      const res = await request(app)
        .post('/api/orders')
        .set('authorization', auth)
        .send({ items: [{ sku: 'PC-SH-1', quantity: 2 }], shippingAddress: '1 Test Way' })
        .expect(201);

      expect(res.body.data.totalAmount).toBe(12.98);
      expect(typeof res.body.data.totalAmount).toBe('number');
      expect(res.body.data.orderNumber).toMatch(/^SC-/);
    });

    it('surfaces an out-of-stock attempt as 409 with machine-readable details', async () => {
      const auth = await authHeaderFor();
      await createProduct({ sku: 'PC-SH-1', stock: 1 });

      const res = await request(app)
        .post('/api/orders')
        .set('authorization', auth)
        .send({ items: [{ sku: 'PC-SH-1', quantity: 5 }] })
        .expect(409);

      expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
      expect(res.body.error.details).toMatchObject({ requested: 5, available: 1 });
    });

    it('exposes the legal next statuses so the UI need not hardcode them', async () => {
      const auth = await authHeaderFor();
      await createProduct({ sku: 'PC-SH-1', stock: 10 });

      const created = await request(app)
        .post('/api/orders')
        .set('authorization', auth)
        .send({ items: [{ sku: 'PC-SH-1', quantity: 1 }] })
        .expect(201);

      const res = await request(app)
        .get(`/api/orders/${created.body.data.orderNumber as string}`)
        .set('authorization', auth)
        .expect(200);

      expect(res.body.allowedTransitions).toEqual(['CONFIRMED', 'CANCELLED']);
    });
  });

  describe('error handling', () => {
    it('returns 400 for malformed JSON rather than 500', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set('content-type', 'application/json')
        .send('{"email": ')
        .expect(400);

      expect(res.body.error.code).toBe('MALFORMED_JSON');
    });

    it('404s an unknown route with the method and path', async () => {
      const res = await request(app).get('/api/does-not-exist').expect(404);
      expect(res.body.error.message).toContain('/api/does-not-exist');
    });

    it('attaches a request id to every error', async () => {
      const res = await request(app).get('/api/does-not-exist').expect(404);
      expect(res.body.error.requestId).toEqual(expect.any(String));
      expect(res.headers['x-request-id']).toBe(res.body.error.requestId);
    });

    it('echoes a caller-supplied request id for tracing', async () => {
      const res = await request(app)
        .get('/api/does-not-exist')
        .set('x-request-id', 'trace-me-123')
        .expect(404);

      expect(res.body.error.requestId).toBe('trace-me-123');
    });
  });
});
