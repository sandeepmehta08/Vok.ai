import Call from '../models/Call.js';
import { GOOGLE_VOICES } from '../config/googleTTS.js';
import StreamingCallHandler from './streamingCallHandler.js';
import { generateFastReply } from '../config/gemini.js';
import { completeCall } from './callCompletion.js';
import { publicUrl } from './callService.js';
import { createTwiMLResponse } from '../utils/twimlHelpers.js';
import { broadcastTranscriptUpdate } from '../websocket/liveCallServer.js';

/**
 * Turn-by-turn calls, for Twilio trial accounts where live audio is blocked.
 * Twilio speaks our text, listens, and sends back what the customer said.
 */

// Trials end a call after 10 requests, so say goodbye before that.
const MAX_REQUESTS = 9;
// Trials wait at most 5 seconds for each answer from us, including network delays.
const ANSWER_WITHIN_MS = 3000;

const VOICES = {
  english: { FEMALE: 'Polly.Kajal-Neural', MALE: 'Google.en-IN-Standard-B', language: 'en-IN' },
  hindi: { FEMALE: 'Polly.Kajal-Neural', MALE: 'Google.hi-IN-Standard-B', language: 'hi-IN' },
};
const GOODBYE = { english: 'Thank you for your time. Goodbye!', hindi: 'आपके समय के लिए धन्यवाद। नमस्ते!' };
const REPEAT = { english: 'Sorry, I did not hear you. Are you still there?', hindi: 'माफ़ कीजिए, आवाज़ नहीं आई। क्या आप सुन रहे हैं?' };

const sessions = new Map();

const speech = (session) => {
  const voices = VOICES[session.handler.language];
  return { voice: voices[GOOGLE_VOICES[session.call.voice]?.gender] || voices.FEMALE, language: voices.language };
};

const turnUrl = ({ call }, isWaiting = false) => {
  const url = new URL('/api/calls/turn', publicUrl());
  url.searchParams.set('key', call.webhookKey);
  if (isWaiting) url.searchParams.set('wait', '1');
  return url.toString();
};

/** Say everything waiting to be said, then listen or hang up. */
const speakAndListen = (session) => {
  const twiml = createTwiMLResponse();
  const voice = speech(session);
  const text = session.toSay.splice(0).join(' ');
  if (session.isEnding) {
    twiml.say(voice, text || GOODBYE[session.handler.language]);
    twiml.hangup();
  } else {
    const gather = twiml.gather({
      input: 'speech', language: voice.language, speechTimeout: 'auto', timeout: 6,
      actionOnEmptyResult: true, action: turnUrl(session), method: 'POST',
    });
    if (text) gather.say(voice, text);
  }
  return twiml.toString();
};

export const startTurnCall = async (callSid, generateReply = generateFastReply) => {
  const call = await Call.findOneAndUpdate(
    { twilioCallSid: callSid }, { status: 'in-progress' }, { new: true, select: '+webhookKey' }
  );
  if (!call) throw new Error('No record of this call');
  const callId = call._id.toString();
  const handler = new StreamingCallHandler(call, generateReply);
  await handler.initialize();

  const session = { call, handler, startedAt: Date.now(), toSay: [], requests: 1, silences: 0, isEnding: false };
  handler.on('aiResponseComplete', (text) => {
    if (!text) return;
    session.toSay.push(text);
    broadcastTranscriptUpdate(callId, { source: 'ai', text, isFinal: true });
  });
  handler.on('endCall', () => { session.isEnding = true; });
  sessions.set(callSid, session);

  await handler.greet();
  return speakAndListen(session);
};

export const continueTurnCall = async (callSid, said, isWaiting = false) => {
  const session = sessions.get(callSid);
  if (!session) {
    const twiml = createTwiMLResponse();
    twiml.hangup();
    return twiml.toString();
  }
  const { handler } = session;
  session.requests++;
  const isLast = session.requests >= MAX_REQUESTS;

  if (!isWaiting) {
    const text = String(said || '').trim();
    if (!text) {
      session.silences++;
      if (session.silences > 1) session.isEnding = true;
      else session.toSay.push(REPEAT[handler.language]);
      if (isLast) session.isEnding = true;
      return speakAndListen(session);
    }
    session.silences = 0;
    broadcastTranscriptUpdate(session.call._id.toString(), { source: 'user', text, isFinal: true });
    // Leave room for one more request in case this reply is slow.
    if (session.requests >= MAX_REQUESTS - 1) {
      handler.systemPrompt += '\n\nThis is your last reply. Ask nothing more: thank them and say goodbye.';
      session.isFinalReply = true;
    }
    session.pending = handler.processFinalTranscript(text);
  }

  let timer;
  const isReady = await Promise.race([
    session.pending?.then(() => true) ?? true,
    new Promise((resolve) => { timer = setTimeout(() => resolve(false), ANSWER_WITHIN_MS); }),
  ]);
  clearTimeout(timer);

  if (!isReady && !isLast) {
    const twiml = createTwiMLResponse();
    twiml.pause({ length: 1 });
    twiml.redirect({ method: 'POST' }, turnUrl(session, true));
    return twiml.toString();
  }
  if (isLast || session.isFinalReply) session.isEnding = true;
  return speakAndListen(session);
};

/** Twilio reported that the call is over. */
export const finishTurnCall = async (callSid) => {
  const session = sessions.get(callSid);
  if (!session) return;
  sessions.delete(callSid);
  await completeCall(session);
};
