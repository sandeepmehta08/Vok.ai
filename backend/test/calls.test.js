import { test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import twilio from 'twilio';
import Call from '../src/models/Call.js';
import { formatPhoneNumber } from '../src/utils/phoneUtils.js';
import { analyzeCall, generateConversationalResponseStream } from '../src/config/gemini.js';
import { validateTwilioRequest, validateTurnRequest } from '../src/config/twilio.js';
import { callingBlockedReason } from '../src/services/callService.js';
import { buildConversation, sampleCalls, SAMPLE_MODULE } from '../src/services/simulationService.js';
import StreamingCallHandler from '../src/services/streamingCallHandler.js';
import Module from '../src/models/Module.js';
import { startTurnCall, continueTurnCall } from '../src/services/turnCallService.js';
import StreamingTTS from '../src/services/streamingTTS.js';

const savedEnv = { ...process.env };
afterEach(() => { mock.restoreAll(); process.env = { ...savedEnv }; });

const configure = () => Object.assign(process.env, {
  TWILIO_ACCOUNT_SID: `AC${'a'.repeat(32)}`, TWILIO_AUTH_TOKEN: 'b'.repeat(32), TWILIO_PHONE_NUMBER: '+12025550100',
  GEMINI_API_KEY: 'g', DEEPGRAM_API_KEY: 'd', NGROK_URL: 'https://x.ngrok.app',
});

test('phone numbers: common Indian formats, including ones starting with 91', () => {
  for (const input of ['9123456789', '09123456789', '919123456789', '+91 91234 56789', '91234-56789']) {
    assert.equal(formatPhoneNumber(input), '+919123456789', input);
  }
  for (const input of ['', null, '12345', '1234567890', '+12025550100']) assert.equal(formatPhoneNumber(input), null);
});

test('real calls are blocked for demos, strangers online, and missing keys', () => {
  const owner = { email: 'me@example.com' };
  assert.match(callingBlockedReason(owner), /Twilio/);
  configure();
  assert.equal(callingBlockedReason(owner), null);
  assert.match(callingBlockedReason({ isDemo: true }), /simulated/);
  process.env.NODE_ENV = 'production';
  assert.match(callingBlockedReason(owner), /limited/);
  process.env.CALL_ALLOWED_EMAILS = 'Me@example.com';
  assert.equal(callingBlockedReason(owner), null);
  assert.match(callingBlockedReason({ email: 'other@example.com' }), /limited/);
});

test('webhooks need a valid Twilio signature', () => {
  configure();
  const originalUrl = '/api/calls/handle-call?moduleId=1';
  const body = { CallSid: 'CA1' };
  const signature = twilio.getExpectedTwilioSignature(process.env.TWILIO_AUTH_TOKEN, process.env.NGROK_URL + originalUrl, body);
  const check = (sig) => {
    let passed = false;
    const res = { status: () => res, send: () => res };
    validateTwilioRequest({ originalUrl, body, headers: { 'x-twilio-signature': sig } }, res, () => { passed = true; });
    return passed;
  };
  assert.equal(check(signature), true);
  assert.equal(check('forged'), false);
});

test('turn requests need the secret of that exact call', async () => {
  const key = 'a'.repeat(64);
  mock.method(Call, 'exists', async (q) => q.twilioCallSid === 'CA1' && q.webhookKey === key);
  const check = async (query, body) => {
    let passed = false;
    const res = { status: () => res, send: () => res };
    await validateTurnRequest({ query, body }, res, () => { passed = true; });
    return passed;
  };
  assert.equal(await check({ key }, { CallSid: 'CA1' }), true);
  assert.equal(await check({ key }, { CallSid: 'CA2' }), false);
  assert.equal(await check({ key: 'b'.repeat(64) }, { CallSid: 'CA1' }), false);
  assert.equal(await check({}, { CallSid: 'CA1' }), false);
  assert.equal(await check({ key: { $ne: null } }, { CallSid: 'CA1' }), false);
});

test('analysis maps answers to questions and survives bad output', async () => {
  const good = await analyzeCall('t', ['Mr. or Ms.?', 'Age?'], 'loan', async () =>
    JSON.stringify({ answers: ['Mr'], result: 'YES', reason: 'Fits.', summary: 'Ok.' }));
  assert.deepEqual(good.responses, { 'Mr or Ms?': 'Mr', 'Age?': 'Not answered' });
  assert.equal(good.result, 'YES');
  assert.equal((await analyzeCall('t', ['Q'], 'loan', async () => 'not json')).result, 'INVESTIGATION_REQUIRED');
});

test('a busy or slow AI model is replaced by the backup, without repeating words', async () => {
  let clock = Date.now();
  mock.method(Date, 'now', () => clock);
  const words = async function* (...texts) { for (const t of texts) yield { text: () => t }; };
  const reply = async (main) => {
    clock += 10 * 60 * 1000; // past any earlier failure
    const models = [];
    let spoken = '';
    const start = (model) => { models.push(model); return models.length === 1 ? main() : words('Hello.'); };
    await generateConversationalResponseStream('', '', (t) => { spoken += t; }, { start, patience: 20 }).catch(() => {});
    return [models.length, spoken];
  };
  assert.deepEqual(await reply(async () => { throw new Error('503'); }), [2, 'Hello.']);
  assert.deepEqual(await reply(() => new Promise(() => {})), [2, 'Hello.']);
  assert.deepEqual(await reply(async () => words('Fine.')), [1, 'Fine.']);
  assert.deepEqual(await reply(async () => (async function* () { yield { text: () => 'Half' }; throw new Error('cut'); })()), [1, 'Half']);
  // Still inside the pause after that failure, so the backup is used directly.
  const used = [];
  await generateConversationalResponseStream('', '', null, { start: async (m) => { used.push(m); return words('Hi.'); } });
  assert.deepEqual(used, ['gemini-flash-lite-latest']);
});

const handlerWith = (reply) => {
  mock.method(Call, 'updateOne', async () => {});
  const handler = new StreamingCallHandler({ _id: '1', customerName: 'Rahul', language: 'english' }, reply);
  handler.useModule({ name: 'Loans', questions: [{ question: 'Age?', order: 0 }] });
  handler.spoken = '';
  handler.on('aiResponseChunk', (text) => { handler.spoken += text; });
  return handler;
};

test('the AI speaks first and says it is an AI', async () => {
  const handler = handlerWith();
  await handler.greet();
  assert.match(handler.spoken, /Hello Rahul, this is an AI assistant/);
});

test('the hang-up marker ends the call and is never spoken', async () => {
  const handler = handlerWith(async (s, h, onChunk) => { ['Thanks, bye! ', '[END', '_CALL]'].forEach(onChunk); });
  let ended = false;
  handler.on('endCall', () => { ended = true; });
  await handler.processFinalTranscript('No thanks');
  assert.equal(handler.spoken.trim(), 'Thanks, bye!');
  assert.equal(ended, true);
});

test('speech during a reply is answered, and an AI failure is not fatal', async () => {
  let calls = 0;
  const handler = handlerWith(async (s, h, onChunk) => { calls++; await new Promise((r) => setTimeout(r, 10)); onChunk('Ok.'); });
  await Promise.all([handler.processFinalTranscript('One'), handler.processFinalTranscript('Two')]);
  assert.equal(calls, 2);
  const failing = handlerWith(async () => { throw new Error('down'); });
  await failing.processFinalTranscript('Hi');
  assert.match(failing.spoken, /say it again/);
});

test('speech uses Deepgram in phone format and stops when interrupted', async () => {
  delete process.env.GOOGLE_TTS_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  const urls = [];
  mock.method(globalThis, 'fetch', async (url) => { urls.push(String(url)); return new Response('audio'); });
  const tts = new StreamingTTS('PRABHAT');
  const heard = [];
  tts.on('audio', (a) => heard.push(a));
  tts.processTextChunk('One. Two. Thr');
  tts.flush();
  await tts.whenIdle();
  assert.equal(heard.length, 3);
  assert.match(urls[0], /encoding=mulaw&sample_rate=8000&container=none/);
  tts.processTextChunk('Four. Five. ');
  tts.clear();
  await tts.whenIdle();
  assert.equal(heard.length, 3);
});

test('simulated calls answer the question asked, and sample data is labelled', () => {
  const { responses, evaluation } = buildConversation(SAMPLE_MODULE, 'Rahul', 'unqualified');
  assert.match(responses['Do you know your CIBIL credit score?'], /540/);
  assert.match(responses['What is your current age?'], /23/);
  assert.match(responses['How much would you like to borrow?'], /8 lakh/);
  assert.equal(evaluation.result, 'NO');
  const samples = sampleCalls({ _id: 'u' }, { ...SAMPLE_MODULE, _id: 'm' });
  assert.equal(samples.length, 20);
  assert.ok(samples.every((call) => call.isSimulated));
});

const startTurns = async (sid, reply) => {
  configure();
  mock.method(Call, 'findOneAndUpdate', async () => ({ _id: '1', webhookKey: 'k', customerName: 'Rahul', language: 'english' }));
  mock.method(Call, 'updateOne', async () => {});
  mock.method(Module, 'findById', async () => ({ name: 'Loans', questions: [{ question: 'Age?', order: 0 }] }));
  return startTurnCall(sid, reply);
};

test('turn-by-turn calls greet, reply, and hang up at the goodbye', async () => {
  const replies = ['How old are you?', 'Thanks, bye! [END_CALL]'];
  const first = await startTurns('CA1', async (s, h, onChunk) => onChunk(replies.shift()));
  assert.match(first, /<Gather[^>]*action="https:\/\/x\.ngrok\.app\/api\/calls\/turn\?key=k"[^>]*><Say[^>]*>Hello Rahul, this is an AI/);
  assert.match(await continueTurnCall('CA1', 'Sure'), /<Gather.*How old are you\?/);
  assert.match(await continueTurnCall('CA1', '32'), /Thanks, bye!<\/Say><Hangup\/>/);
});

test('turn-by-turn calls survive silence, slow replies and the trial request limit', async () => {
  await startTurns('CA2', async () => {});
  assert.match(await continueTurnCall('CA2', ''), /did not hear you/);
  assert.match(await continueTurnCall('CA2', ''), /Goodbye!<\/Say><Hangup\/>/);

  await startTurns('CA3', async (s, h, onChunk) => { await new Promise((r) => setTimeout(r, 3300)); onChunk('Late reply.'); });
  assert.match(await continueTurnCall('CA3', 'Yes'), /<Pause length="1"\/><Redirect[^>]*>[^<]*wait=1/);
  assert.match(await continueTurnCall('CA3', undefined, true), /<Gather.*Late reply\./);

  await startTurns('CA4', async (s, h, onChunk) => onChunk('Next?'));
  let requests = 1;
  for (let twiml = ''; !twiml.includes('<Hangup/>'); requests++) twiml = await continueTurnCall('CA4', 'Yes');
  assert.ok(requests < 10, String(requests));
});
