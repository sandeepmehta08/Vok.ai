import { randomBytes } from 'crypto';
import twilio from 'twilio';
import { canSpeak } from './streamingTTS.js';

export const publicUrl = () => process.env.NGROK_URL || process.env.BASE_URL || '';

const isReal = (value) => Boolean(value) && !/placeholder|^your_/i.test(value);

/** Names of the services still missing for real calls. */
export const missingCallServices = () => {
  const missing = [];
  // Placeholder values from env.example do not match these formats.
  if (!/^AC[0-9a-f]{32}$/i.test(process.env.TWILIO_ACCOUNT_SID || '') ||
      !/^[0-9a-f]{32}$/i.test(process.env.TWILIO_AUTH_TOKEN || '') ||
      !/^\+[1-9]\d{7,14}$/.test(process.env.TWILIO_PHONE_NUMBER || '') ||
      process.env.TWILIO_PHONE_NUMBER === '+15550000000') missing.push('Twilio');
  if (!isReal(process.env.GEMINI_API_KEY)) missing.push('Gemini');
  if (!isReal(process.env.DEEPGRAM_API_KEY)) missing.push('Deepgram');
  if (!publicUrl().startsWith('https://')) missing.push('a public address (ngrok)');
  return missing;
};

/** Why this user cannot place real calls, or null if they can. */
export const callingBlockedReason = (user) => {
  if (user.isDemo) return 'Demo visitors can only run simulated calls.';
  // Real calls cost the owner money, so an online copy only allows listed people.
  const allowed = (process.env.CALL_ALLOWED_EMAILS || '').toLowerCase().split(',').map((e) => e.trim()).filter(Boolean);
  if ((allowed.length || process.env.NODE_ENV === 'production') && !allowed.includes(user.email)) {
    return 'Real calls are limited to the project owner. Try a simulated call.';
  }
  const missing = missingCallServices();
  return missing.length ? `Real calls are not set up yet. Missing: ${missing.join(', ')}.` : null;
};

const twilioClient = () => twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

let accountType;
/** Trial accounts cannot stream live audio, so their calls go turn by turn. */
const isTrialAccount = async () => {
  accountType ??= (await twilioClient().api.v2010.accounts(process.env.TWILIO_ACCOUNT_SID).fetch()).type;
  return accountType === 'Trial';
};

export const languageBlockedReason = async (language) =>
  canSpeak(language) || await isTrialAccount() ? null : 'Hindi calls need a Google Text-to-Speech key. Please choose English.';

export const placeCall = async (phoneNumber, moduleId) => {
  const url = new URL('/api/calls/handle-call', publicUrl());
  url.searchParams.set('moduleId', moduleId.toString());
  const isTrial = await isTrialAccount();
  const webhookKey = isTrial ? randomBytes(32).toString('hex') : undefined;
  if (isTrial) {
    url.searchParams.set('mode', 'turns');
    url.searchParams.set('key', webhookKey);
  }
  const { sid, status } = await twilioClient().calls.create({
    url: url.toString(),
    to: phoneNumber,
    from: process.env.TWILIO_PHONE_NUMBER,
    statusCallback: new URL('/api/calls/status', publicUrl()).toString(),
    // Trial accounts reject any other option. Twilio's defaults still report the end of the call.
    ...(!isTrial && {
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
      timeLimit: 600,
    }),
  });
  return { sid, status, webhookKey };
};
