import { test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import Call from '../src/models/Call.js';
import { translateToHindi } from '../src/config/gemini.js';
import { handleStatus } from '../src/controllers/callController.js';
import { translateQuestion } from '../src/controllers/moduleController.js';
import { finishLostCalls } from '../src/services/callCompletion.js';

afterEach(() => mock.restoreAll());

const respond = () => {
  const res = { statusCode: 200, status(code) { res.statusCode = code; return res; }, json(body) { res.body = body; return res; }, sendStatus(code) { res.statusCode = code; res.headersSent = true; } };
  return res;
};

test('a translation must really be Hindi', async () => {
  assert.equal(await translateToHindi('Your age?', async () => '{"hindi": " आपकी उम्र क्या है? "}'), 'आपकी उम्र क्या है?');
  for (const bad of ['{"hindi": "Your age?"}', '{}', 'not json']) {
    await assert.rejects(translateToHindi('Your age?', async () => bad), bad);
  }
});

test('an empty, long or odd translation request is refused', async () => {
  for (const text of ['  ', 'a'.repeat(501), { $ne: 1 }, undefined]) {
    const res = respond();
    await translateQuestion({ body: { text } }, res);
    assert.equal(res.statusCode, 400);
  }
});

test('a late update cannot reopen a finished call', async () => {
  const update = mock.method(Call, 'findOneAndUpdate', async () => null);
  await handleStatus({ body: { CallSid: 'CA1', CallStatus: 'ringing' } }, respond());
  await handleStatus({ body: { CallSid: 'CA1', CallStatus: 'busy' } }, respond());
  const [late, final] = update.mock.calls.map((call) => call.arguments[0]);
  assert.ok(late.status.$nin.includes('completed'));
  assert.equal(final.status, undefined);
});

test('calls that were cut off are finished instead of staying in progress', async () => {
  const lost = [
    { _id: '1', status: 'in-progress', transcription: 'AI: Hello', moduleId: { questions: [] } },
    { _id: '2', status: 'completed', transcription: '', moduleId: null },
    { _id: '3', status: 'in-progress', transcription: 'AI: Hi\nUser: Yes', moduleId: { questions: [] }, isSimulated: true },
  ];
  const find = mock.method(Call, 'find', () => ({ limit: () => ({ populate: async () => lost }) }));
  const update = mock.method(Call, 'updateOne', async () => {});
  await finishLostCalls();
  assert.deepEqual(update.mock.calls.map((call) => call.arguments[1].status), ['failed', 'completed', 'failed']);
  assert.ok(update.mock.calls.every((call) => call.arguments[1].summary));
  // Calls still going on are left alone.
  const quietFor = Date.now() - find.mock.calls[0].arguments[0].updatedAt.$lt;
  assert.ok(quietFor >= 30 * 60 * 1000);
});
