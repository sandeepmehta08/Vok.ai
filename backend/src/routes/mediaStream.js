import { WebSocketServer } from 'ws';
import DeepgramService from '../services/deepgramService.js';
import Call, { FINISHED } from '../models/Call.js';
import StreamingCallHandler from '../services/streamingCallHandler.js';
import StreamingTTS from '../services/streamingTTS.js';
import { completeCall } from '../services/callCompletion.js';
import { broadcastTranscriptUpdate } from '../websocket/liveCallServer.js';
import logger from '../utils/logger.js';

const LISTENING = {
  english: {
    model: 'nova-2',
    language: 'en-IN',
    keywords: ['yes:2', 'no:2', 'maybe:2', 'okay:2', 'interested:2', 'CIBIL:2', 'lakh:2'],
  },
  hindi: { model: 'nova-2', language: 'hi', keywords: [] },
};

const startSession = async (session, send, callSid) => {
  // Anyone can open this socket, so accept only a real call ID, never a query object.
  if (typeof callSid !== 'string' || !/^CA[0-9a-f]{32}$/i.test(callSid)) throw new Error('Invalid call ID');
  const call = await Call.findOne({ twilioCallSid: callSid, status: { $nin: FINISHED } });
  if (!call) throw new Error('No call record for this stream');
  const callId = call._id.toString();
  const handler = new StreamingCallHandler(call);
  await handler.initialize();
  // The customer may have hung up while the call was loading.
  if (session.isClosed) return;

  const tts = new StreamingTTS(call.voice, handler.language);
  const deepgram = new DeepgramService();
  Object.assign(session, { call, handler, tts, deepgram, startedAt: Date.now() });

  let partialReply = '';
  handler.on('aiResponseChunk', (text) => {
    partialReply += text;
    tts.processTextChunk(text);
    broadcastTranscriptUpdate(callId, { source: 'ai', text: partialReply, isFinal: false });
  });
  handler.on('aiResponseComplete', (text) => {
    partialReply = '';
    tts.flush();
    if (text) broadcastTranscriptUpdate(callId, { source: 'ai', text, isFinal: true });
  });
  // Twilio echoes the mark back once the goodbye has finished playing.
  handler.on('endCall', async () => {
    await tts.whenIdle();
    send({ event: 'mark', mark: { name: 'goodbye' } });
  });
  tts.on('audio', (payload) => send({ event: 'media', media: { payload } }));

  deepgram.on('partialTranscript', ({ text }) => {
    if (text.trim().length > 3 && !handler.isEnding) {
      send({ event: 'clear' });
      tts.clear();
    }
    broadcastTranscriptUpdate(callId, { source: 'user', text, isFinal: false });
  });
  deepgram.on('finalTranscript', ({ text }) => {
    broadcastTranscriptUpdate(callId, { source: 'user', text, isFinal: true });
    handler.processFinalTranscript(text);
  });
  deepgram.on('error', (error) => logger.error('Speech recognition error', error));

  await deepgram.createLiveConnection(LISTENING[handler.language]);
  await handler.greet();
};

/** Twilio streams the live call audio here and plays back whatever we send. */
export function setupMediaStreamWebSocket() {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
    const session = {};
    let streamSid;
    const send = (message) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ ...message, streamSid }));
    };

    ws.on('message', async (data) => {
      try {
        const message = JSON.parse(data);
        if (message.event === 'start') {
          if (streamSid) return;
          streamSid = message.start.streamSid;
          await startSession(session, send, message.start.callSid);
        } else if (message.event === 'media') {
          session.deepgram?.sendAudio(Buffer.from(message.media.payload, 'base64'));
        } else if (message.event === 'mark' && message.mark?.name === 'goodbye') {
          ws.close();
        } else if (message.event === 'stop') {
          ws.close();
        }
      } catch (error) {
        logger.error('Media stream error', error);
        if (!session.handler) ws.close();
      }
    });

    ws.on('close', () => {
      session.isClosed = true;
      session.deepgram?.close();
      session.tts?.clear();
      completeCall(session);
    });
    ws.on('error', (error) => logger.error('Media stream connection error', error));
  });

  return wss;
}
