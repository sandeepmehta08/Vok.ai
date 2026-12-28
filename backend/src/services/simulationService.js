import { randomUUID } from 'crypto';
import Call from '../models/Call.js';
import { broadcastTranscriptUpdate, broadcastCallStatus, cleanupCallClients } from '../websocket/liveCallServer.js';
import logger from '../utils/logger.js';

/** Scripted customers, so the product can be tried without phone or AI services. */
export const PERSONAS = {
  qualified: {
    result: 'YES',
    opening: 'Yes, sure. Go ahead.',
    reason: 'Interested, with a steady income and a good credit score.',
    answers: {
      credit: 'It was around 740 when I last checked.', emi: 'Just a small bike loan, about 3,000 a month.',
      income: 'I earn about 65,000 rupees a month.', job: 'I work full time at an IT company.',
      amount: 'Around 5 lakh rupees.', city: 'I live in Pune, Maharashtra.', age: "I'm 32.",
      time: 'As soon as possible, ideally this month.', purpose: 'It is for renovating our home.',
      other: 'Yes, that works for me.',
    },
  },
  unqualified: {
    result: 'NO',
    opening: 'Okay, but please be quick.',
    reason: 'Income and credit score are below the minimum.',
    answers: {
      credit: 'I think it is about 540.', emi: 'Yes, two loans, and I missed a payment.',
      income: 'Around 14,000 a month.', job: 'I am between jobs, doing some part-time work.',
      amount: 'I was hoping for 8 lakh.', city: 'I am in Nagpur.', age: "I'm 23.",
      time: 'I need it urgently.', purpose: 'To pay off my other loans.',
      other: 'No, not really.',
    },
  },
  undecided: {
    result: 'MAYBE',
    opening: 'I have a minute, tell me.',
    reason: 'Could qualify, but wants to talk to family first and asked for a call back.',
    answers: {
      credit: 'I am not sure, I have never checked.', emi: 'I would have to check.',
      income: 'About 38,000 a month.', job: 'I run a small shop.',
      amount: 'Maybe 3 lakh, I have not decided.', city: 'I live in Jaipur.', age: "I'm 41.",
      time: 'I will discuss it with my family first.', purpose: 'Perhaps to expand the shop.',
      other: "I'm not sure. Can you call me next week?",
    },
  },
};

const TOPICS = [
  ['credit', /cibil|credit score/i], ['emi', /\bemis?\b|existing loan/i],
  ['income', /income|salary|earn/i], ['job', /employ|occupation|\bjob\b|profession|do you work/i],
  ['amount', /how much|amount|budget/i], ['city', /city|\bstate\b|location|where|\blive\b/i],
  ['age', /\bage\b|how old/i], ['time', /\bwhen\b|timeline|how soon/i], ['purpose', /purpose|\bwhy\b|reason/i],
];

const answerFor = (persona, question) =>
  persona.answers[TOPICS.find(([, pattern]) => pattern.test(question))?.[0] ?? 'other'];

export const buildConversation = (module, customerName, personaName) => {
  const persona = PERSONAS[personaName];
  const questions = [...module.questions].sort((a, b) => a.order - b.order).map((q) => q.question);
  const lines = [
    ['ai', `Hello ${customerName}, this is an AI assistant calling about ${module.name}. Is this a good time for a few quick questions?`],
    ['user', persona.opening],
  ];
  const responses = {};
  questions.forEach((question, i) => {
    const answer = answerFor(persona, question);
    lines.push(['ai', `${i === 0 ? 'Great, thank you. ' : 'Got it. '}${question}`], ['user', answer]);
    responses[question.replace(/\./g, '').replace(/^\$/, '')] = answer;
  });
  lines.push(['ai', `Thank you for your time, ${customerName}. Someone from our team will follow up if needed. Goodbye!`]);
  return {
    lines,
    responses,
    evaluation: { result: persona.result, comments: [persona.reason] },
    summary: `Simulated call. ${persona.reason}`,
  };
};

const toTranscript = (lines) => lines.map(([who, text]) => `${who === 'ai' ? 'AI' : 'User'}: ${text}`).join('\n');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const startSimulatedCall = async (user, module, customerName, personaName, { pace = 1 } = {}) => {
  const names = Object.keys(PERSONAS);
  const chosen = Object.hasOwn(PERSONAS, personaName ?? '') ? personaName : names[Math.floor(Math.random() * names.length)];
  const call = await Call.create({
    userId: user._id, moduleId: module._id, customerName, phoneNumber: 'Simulated',
    twilioCallSid: `SIM-${randomUUID()}`, status: 'in-progress', isSimulated: true, expiresAt: user.expiresAt,
  });
  const finished = play(call, buildConversation(module, customerName, chosen), pace).catch(async (error) => {
    logger.error('Simulated call failed', error);
    await Call.updateOne({ _id: call._id }, { status: 'failed' }).catch(() => {});
    cleanupCallClients(call._id.toString());
  });
  return { call, finished };
};

const play = async (call, conversation, pace) => {
  const id = call._id.toString();
  const startedAt = Date.now();
  await wait(1500 * pace);
  const said = [];
  for (const [source, text] of conversation.lines) {
    // Reveal a few words at a time, like live speech.
    const words = text.split(' ');
    for (let n = 3; n < words.length; n += 3) {
      broadcastTranscriptUpdate(id, { source, text: words.slice(0, n).join(' '), isFinal: false });
      await wait(220 * pace);
    }
    said.push([source, text]);
    await Call.updateOne({ _id: call._id }, { transcription: toTranscript(said) });
    broadcastTranscriptUpdate(id, { source, text, isFinal: true });
    await wait(600 * pace);
  }
  await Call.updateOne({ _id: call._id }, {
    status: 'completed',
    duration: Math.round((Date.now() - startedAt) / 1000),
    responses: conversation.responses,
    evaluation: conversation.evaluation,
    summary: conversation.summary,
  }, { runValidators: true });
  broadcastCallStatus(id, 'completed');
  cleanupCallClients(id);
};

export const SAMPLE_MODULE = {
  name: 'Personal Loan Check',
  type: 'loan',
  questions: [
    'What is your current age?',
    'What is your monthly income in rupees?',
    'Are you employed full time or self-employed?',
    'How much would you like to borrow?',
    'Do you know your CIBIL credit score?',
  ].map((question, order) => ({ question, order, required: true })),
};

const SAMPLE_LEADS = [
  ['Aarav', 'qualified'], ['Diya', 'undecided'], ['Kabir', 'no-answer'], ['Meera', 'qualified'],
  ['Rohan', 'unqualified'], ['Isha', 'qualified'], ['Vikram', 'busy'], ['Ananya', 'undecided'],
  ['Arjun', 'unqualified'], ['Priya', 'qualified'], ['Sahil', 'no-answer'], ['Nisha', 'unqualified'],
  ['Dev', 'qualified'], ['Tara', 'no-answer'], ['Karan', 'undecided'], ['Leela', 'unqualified'],
  ['Neel', 'qualified'], ['Zoya', 'failed'], ['Imran', 'no-answer'], ['Kavita', 'undecided'],
];

export const sampleCalls = (user, module, now = Date.now()) => SAMPLE_LEADS.map(([customerName, outcome], i) => {
  const createdAt = new Date(now - i * 16 * 60 * 60 * 1000 - 60 * 60 * 1000);
  const base = {
    userId: user._id, moduleId: module._id, customerName, phoneNumber: 'Sample',
    twilioCallSid: `SIM-${randomUUID()}`, isSimulated: true, expiresAt: user.expiresAt,
    createdAt, updatedAt: createdAt,
  };
  if (!PERSONAS[outcome]) return { ...base, status: outcome };
  const { lines, ...results } = buildConversation(module, customerName, outcome);
  return { ...base, ...results, status: 'completed', transcription: toTranscript(lines), duration: 70 + ((i * 17) % 55) };
});
