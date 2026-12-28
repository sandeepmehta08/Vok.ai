import EventEmitter from 'events';
import { GOOGLE_VOICES } from '../config/googleTTS.js';
import logger from '../utils/logger.js';

const googleKey = () => process.env.GOOGLE_TTS_API_KEY || process.env.GOOGLE_API_KEY;

const DEEPGRAM_VOICES = { FEMALE: 'aura-2-thalia-en', MALE: 'aura-2-apollo-en' };

/** Hindi speech needs Google Text-to-Speech; Deepgram's voices here are English. */
export const canSpeak = (language) => language !== 'hindi' || Boolean(googleKey());

const failure = async (service, response) =>
  new Error(`${service} text-to-speech failed (${response.status}): ${(await response.text()).slice(0, 200)}`);

const speakWithGoogle = async (text, voice) => {
  const response = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleKey() },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: voice.language, name: voice.id },
      audioConfig: { audioEncoding: 'MULAW', sampleRateHertz: 8000 },
    }),
  });
  if (!response.ok) throw await failure('Google', response);
  return (await response.json()).audioContent;
};

const speakWithDeepgram = async (text, voice) => {
  const query = new URLSearchParams({
    model: DEEPGRAM_VOICES[voice.gender] || DEEPGRAM_VOICES.FEMALE,
    encoding: 'mulaw',
    sample_rate: '8000',
    container: 'none',
  });
  const response = await fetch(`https://api.deepgram.com/v1/speak?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Token ${process.env.DEEPGRAM_API_KEY}` },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) throw await failure('Deepgram', response);
  return Buffer.from(await response.arrayBuffer()).toString('base64');
};

/** Speaks streamed text sentence by sentence as phone-quality (mulaw, 8 kHz) audio. */
class StreamingTTS extends EventEmitter {
  constructor(voiceName = 'NEERJA', language = 'english') {
    super();
    const name = language === 'hindi' ? `${voiceName}_HI` : voiceName;
    this.voice = GOOGLE_VOICES[name] || GOOGLE_VOICES[language === 'hindi' ? 'NEERJA_HI' : 'NEERJA'];
    this.textBuffer = '';
    this.queue = [];
    this.isProcessing = false;
    this.generation = 0;
  }

  processTextChunk(chunk) {
    this.textBuffer += chunk;
    const sentences = this.textBuffer.split(/(?<=[.?!।])\s+/);
    this.textBuffer = sentences.pop();
    this.queue.push(...sentences.filter((s) => s.trim()));
    this.processQueue();
  }

  flush() {
    if (this.textBuffer.trim()) this.queue.push(this.textBuffer.trim());
    this.textBuffer = '';
    this.processQueue();
  }

  /** The customer interrupted: drop everything not yet spoken. */
  clear() {
    this.generation++;
    this.queue = [];
    this.textBuffer = '';
  }

  /** Resolves once everything queued so far has been sent. */
  whenIdle() {
    if (!this.isProcessing && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.once('idle', resolve));
  }

  async processQueue() {
    if (this.isProcessing || this.queue.length === 0) return;
    this.isProcessing = true;
    while (this.queue.length > 0) {
      const text = this.queue.shift();
      const generation = this.generation;
      try {
        const audio = await (googleKey() ? speakWithGoogle : speakWithDeepgram)(text, this.voice);
        if (audio && generation === this.generation) this.emit('audio', audio);
      } catch (error) {
        logger.error('Could not speak a sentence', error);
      }
    }
    this.isProcessing = false;
    this.emit('idle');
  }
}

export default StreamingTTS;
