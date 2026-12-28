import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import User from '../src/models/User.js';
import { googleAuth } from '../src/controllers/authController.js';

const CLIENT_ID = 'our-app.apps.googleusercontent.com';
const rahul = { aud: CLIENT_ID, sub: 'g-rahul', email: 'Rahul@example.com', email_verified: 'true' };

// Stand-in for Google: replies with the given token details and profile.
const googleSays = (info, { status = 200, profile = { sub: info?.sub, name: 'Rahul' } } = {}) =>
  mock.method(globalThis, 'fetch', async (url) =>
    String(url).includes('tokeninfo')
      ? Response.json(info ?? {}, { status })
      : Response.json(profile));

// Stand-in for the database.
const usersInDb = (...users) => {
  mock.method(User, 'findOne', async (query) =>
    users.find((u) => Object.entries(query).every(([k, v]) => u[k] === v)) ?? null);
  return mock.method(User, 'create', async (data) => ({ _id: 'new-id', ...data }));
};

const login = async (body) => {
  const res = { code: 200 };
  res.status = (code) => { res.code = code; return res; };
  res.json = (data) => { res.body = data; return res; };
  await googleAuth({ body }, res);
  return res;
};

beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  process.env.JWT_SECRET = 'test-secret';
});
afterEach(() => mock.restoreAll());

test('rejects the old fake login that only claims an email', async () => {
  const create = usersInDb({ _id: '1', email: 'rahul@example.com', googleId: 'g-rahul' });
  const res = await login({ email: 'rahul@example.com', name: 'Rahul', googleId: 'g-rahul' });
  assert.equal(res.code, 400);
  assert.equal(res.body.token, undefined);
  assert.equal(create.mock.callCount(), 0);
});

test('rejects a token Google does not recognise', async () => {
  usersInDb();
  googleSays(null, { status: 400 });
  assert.equal((await login({ accessToken: 'made-up' })).code, 401);
});

test('rejects a real token issued to another app', async () => {
  usersInDb();
  googleSays({ ...rahul, aud: 'another-app' });
  assert.equal((await login({ accessToken: 't' })).code, 401);
});

test('rejects an unverified email', async () => {
  usersInDb();
  googleSays({ ...rahul, email_verified: 'false' });
  assert.equal((await login({ accessToken: 't' })).code, 401);
});

test('rejects when the profile belongs to someone else', async () => {
  usersInDb();
  googleSays(rahul, { profile: { sub: 'g-other', name: 'Other' } });
  assert.equal((await login({ accessToken: 't' })).code, 401);
});

test('rejects an email already linked to a different Google account', async () => {
  usersInDb({ _id: '1', email: 'rahul@example.com', googleId: 'g-someone-else' });
  googleSays(rahul);
  assert.equal((await login({ accessToken: 't' })).code, 403);
});

test('refuses all sign-ins when the client ID is not configured', async () => {
  delete process.env.GOOGLE_CLIENT_ID;
  assert.equal((await login({ accessToken: 't' })).code, 503);
});

test('reports Google being unreachable as temporary', async () => {
  mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  assert.equal((await login({ accessToken: 't' })).code, 503);
});

test('creates a new user from Google details, ignoring what the browser claims', async () => {
  const create = usersInDb();
  googleSays(rahul);
  const res = await login({ accessToken: 't', email: 'victim@example.com', googleId: 'g-victim' });
  assert.equal(res.code, 200);
  assert.deepEqual(create.mock.calls[0].arguments[0],
    { email: 'rahul@example.com', name: 'Rahul', googleId: 'g-rahul' });
  assert.equal(jwt.verify(res.body.token, 'test-secret').id, 'new-id');
});

test('signs in a returning user without creating a duplicate', async () => {
  const create = usersInDb({ _id: '1', email: 'rahul@example.com', googleId: 'g-rahul', name: 'Rahul' });
  googleSays(rahul);
  const res = await login({ accessToken: 't' });
  assert.equal(jwt.verify(res.body.token, 'test-secret').id, '1');
  assert.equal(create.mock.callCount(), 0);
});
