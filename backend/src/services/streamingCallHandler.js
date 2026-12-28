import EventEmitter from 'events';
import { generateConversationalResponseStream } from '../config/gemini.js';
import Call from '../models/Call.js';
import Module from '../models/Module.js';
import logger from '../utils/logger.js';

const END_MARKER = '[END_CALL]';

const PHRASES = {
  english: {
    greeting: (name, topic) => `Hello ${name}, this is an AI assistant calling about ${topic}. Is this a good time for a few quick questions?`,
    trouble: 'Sorry, I missed that. Could you say it again?',
  },
  hindi: {
    greeting: (name, topic) => `नमस्ते ${name}, मैं एक AI असिस्टेंट हूँ और ${topic} के बारे में कॉल कर रही हूँ। क्या अभी कुछ सवालों के लिए सही समय है?`,
    trouble: 'माफ़ कीजिए, मैं सुन नहीं पाई। क्या आप दोबारा कह सकते हैं?',
  },
};

/** Runs the conversation for one live call: greeting, replies and hanging up. */
class StreamingCallHandler extends EventEmitter {
  constructor(call, generateReply = generateConversationalResponseStream) {
    super();
    this.call = call;
    this.generateReply = generateReply;
    this.language = PHRASES[call.language] ? call.language : 'english';
    this.chatHistory = '';
    this.systemPrompt = '';
    this.isProcessing = false;
    this.hasPending = false;
    this.hasCustomerSpoken = false;
    this.isEnding = false;
  }

  async initialize() {
    const module = await Module.findById(this.call.moduleId);
    if (!module) throw new Error('Module not found');
    this.useModule(module);
  }

  useModule(module) {
    this.module = module;
    const questions = [...module.questions]
      .sort((a, b) => a.order - b.order)
      .map((q, i) => `${i + 1}. ${q.question}`)
      .join('\n');

    this.systemPrompt = `${module.systemPrompt?.trim() || `You are a friendly voice assistant calling about ${module.name}.`}
You are on a phone call with ${this.call.customerName}. You have already greeted them.

Get answers to these questions:
${questions}

Rules:
1. Reply in ${this.language === 'hindi' ? 'Hindi, in Devanagari script' : 'English'} with one or two short spoken sentences. No lists, symbols or formatting.
2. Ask one question at a time and react naturally to the answers.
3. If asked, say honestly that you are an AI assistant.
4. If you do not know something, say a person will follow up. Never invent facts, prices or approvals.
5. When every question is answered, or the customer is busy, not interested or wants to stop, thank them, say goodbye and finish with ${END_MARKER}.`;
  }

  /** The AI speaks first, so the customer never picks up to silence. */
  async greet() {
    await this.say(PHRASES[this.language].greeting(this.call.customerName, this.module.name));
  }

  async say(text) {
    this.chatHistory += `\nAI: ${text}`;
    this.emit('aiResponseChunk', text);
    this.emit('aiResponseComplete', text);
    await this.saveTranscript();
  }

  async processFinalTranscript(transcript) {
    if (!transcript.trim() || this.isEnding) return;
    this.hasCustomerSpoken = true;
    this.chatHistory += `\nUser: ${transcript}`;

    // Speech that arrives mid-reply is answered next instead of being lost.
    if (this.isProcessing) {
      this.hasPending = true;
      return;
    }

    this.isProcessing = true;
    try {
      do {
        this.hasPending = false;
        await this.respond();
      } while (this.hasPending && !this.isEnding);
    } catch (error) {
      logger.error('Could not generate a reply', error);
      await this.say(PHRASES[this.language].trouble);
    } finally {
      this.isProcessing = false;
    }
  }

  async respond() {
    let raw = '';
    let spoken = '';
    await this.generateReply(this.systemPrompt, this.chatHistory, (chunk) => {
      raw += chunk;
      // Hold back anything from "[" on, so the end marker is never spoken.
      const speakable = raw.split('[')[0];
      if (speakable.length > spoken.length) {
        this.emit('aiResponseChunk', speakable.slice(spoken.length));
        spoken = speakable;
      }
    });

    const reply = spoken.trim();
    if (reply) this.chatHistory += `\nAI: ${reply}`;
    this.isEnding = raw.includes(END_MARKER);
    this.emit('aiResponseComplete', reply);
    if (this.isEnding) this.emit('endCall');
    await this.saveTranscript();
  }

  async saveTranscript() {
    try {
      await Call.updateOne({ _id: this.call._id }, { transcription: this.chatHistory.trim() });
    } catch (error) {
      logger.error('Could not save the transcript', error);
    }
  }
}

export default StreamingCallHandler;
