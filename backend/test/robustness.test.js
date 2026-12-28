import { test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import WebSocket from 'ws';
import Call from '../src/models/Call.js';
import Module from '../src/models/Module.js';
import User from '../src/models/User.js';
import logger from '../src/utils/logger.js';
import { protect } from '../src/middleware/auth.js';
import { updateModule, requireValidId } from '../src/controllers/moduleController.js';
import { initializeLiveCallWebSocket } from '../src/websocket/liveCallServer.js';
import { setupMediaStreamWebSocket } from '../src/routes/mediaStream.js';
import { startSimulatedCall } from '../src/services/simulationService.js';
import { startTurnCall } from '../src/services/turnCallService.js';

process.env.JWT_SECRET = 'test-secret';
const id = 'a'.repeat(24);
const servers = [];
afterEach(() => {
  mock.restoreAll();
  servers.splice(0).forEach((server) => { server.closeAllConnections(); server.close(); });
});

const listen = async (wss) => {
  const server = http.createServer();
  server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req)));
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
};

const respond = () => {
  const res = { statusCode: 200, status(code) { res.statusCode = code; return res; }, json(body) { res.body = body; return res; } };
  return res;
};

const closed = (ws) => new Promise((resolve) => { ws.on('error', () => {}); ws.on('close', resolve); });

// An error escaping from either connection would fail this test.
test('a malformed live-call connection cannot stop the server', async () => {
  const port = await listen(initializeLiveCallWebSocket());
  for (const host of ['x', 'a b']) {
    const socket = net.connect(port, '127.0.0.1');
    socket.on('error', () => {});
    const done = new Promise((resolve) => socket.on('close', resolve));
    socket.once('data', () => socket.write(Buffer.from([0xff, 0xff, 0xff, 0xff])));
    socket.write(`GET /live-call HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n\r\n`);
    await done;
  }
});

test('watching a call that has already ended reports the end', async () => {
  mock.method(Call, 'exists', async () => true);
  mock.method(Call, 'findById', () => ({ select: async () => ({ status: 'completed', summary: 'Done.' }) }));
  const port = await listen(initializeLiveCallWebSocket());
  const ws = new WebSocket(`ws://127.0.0.1:${port}/live-call?callId=${id}`, ['vokai', jwt.sign({ id }, 'test-secret')]);
  const types = [];
  ws.on('message', (data) => types.push(JSON.parse(data).type));
  await closed(ws);
  assert.deepEqual(types, ['connection_established', 'call_completed']);
});

test('the audio stream accepts only a real call ID, not a database query', async () => {
  const find = mock.method(Call, 'findOne', async () => null);
  const port = await listen(setupMediaStreamWebSocket());
  for (const callSid of [{ $ne: null }, 'SIM-1', undefined]) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on('open', () => ws.send(JSON.stringify({ event: 'start', start: { streamSid: 'MZ1', callSid } })));
    await closed(ws);
  }
  assert.equal(find.mock.callCount(), 0);
});

test('a database outage does not sign people out or let them in as someone else', async () => {
  const check = async (token) => {
    const res = respond();
    let passed = false;
    await protect({ headers: { authorization: `Bearer ${token}` } }, res, () => { passed = true; });
    return [res.statusCode, passed];
  };
  const good = jwt.sign({ id }, 'test-secret');
  assert.deepEqual(await check(good), [503, false]); // not connected in tests
  assert.deepEqual(await check('forged'), [401, false]);
  mongoose.connection._readyState = 1;
  try {
    mock.method(User, 'findById', () => ({ select: async () => { throw new Error('timeout'); } }));
    assert.deepEqual(await check(good), [503, false]);
  } finally {
    mongoose.connection._readyState = 0;
  }
});

test('bad module input is reported as bad input, and deleted modules stay deleted', async () => {
  let res = respond();
  requireValidId({ params: { id: 'nope' } }, res, () => assert.fail('should not continue'));
  assert.equal(res.statusCode, 404);
  const update = mock.method(Module, 'findOneAndUpdate', async () => { throw new mongoose.Error.ValidationError(); });
  res = respond();
  await updateModule({ params: { id }, user: { _id: id }, body: { name: '' } }, res);
  assert.equal(res.statusCode, 400);
  const [filter, , options] = update.mock.calls[0].arguments;
  assert.equal(filter.isDeleted, false);
  assert.equal(options.runValidators, true);
});

test('logging an error that contains itself does not throw', () => {
  const written = mock.method(console, 'error', () => {});
  const error = { message: 'socket failed' };
  error.self = error;
  logger.error('Speech', error);
  assert.match(written.mock.calls[0].arguments[0], /socket failed/);
});

test('an unknown simulated customer falls back to a real one', async () => {
  mock.method(Call, 'create', async () => ({ _id: id }));
  mock.method(Call, 'updateOne', async () => {});
  const module = { _id: id, name: 'Loans', questions: [{ question: 'Age?', order: 0 }] };
  const { finished } = await startSimulatedCall({ _id: id }, module, 'Rahul', 'constructor', { pace: 0 });
  await finished;
});

test('every male voice sounds male on turn-by-turn calls', async () => {
  process.env.NGROK_URL = 'https://x.ngrok.app';
  mock.method(Call, 'updateOne', async () => {});
  mock.method(Module, 'findById', async () => ({ name: 'Loans', questions: [] }));
  const speak = async (voice) => {
    mock.method(Call, 'findOneAndUpdate', async () => ({ _id: id, webhookKey: 'k', customerName: 'A', language: 'english', voice }));
    return startTurnCall(`CA-${voice}`);
  };
  for (const voice of ['PRABHAT', 'KAVYA', 'RAVI']) assert.match(await speak(voice), /Standard-B/, voice);
  for (const voice of ['NEERJA', undefined]) assert.match(await speak(voice), /Kajal/, String(voice));
});
