// Checks each service key in backend/.env without showing any of them.
// Usage: npm run check-keys
import '../src/utils/loadEnv.js';
import twilio from 'twilio';
import { geminiModelName } from '../src/config/gemini.js';

const env = process.env;
const filled = (name) => Boolean(env[name]) && !/placeholder|^your_/i.test(env[name]);
const ok = (text) => console.log(`  OK    ${text}`);
const bad = (text) => { console.log(`  FIX   ${text}`); process.exitCode = 1; };

console.log('\nTwilio');
if (!filled('TWILIO_ACCOUNT_SID') || !filled('TWILIO_AUTH_TOKEN')) bad('Add TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN');
else {
  try {
    const client = twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
    const account = await client.api.v2010.accounts(env.TWILIO_ACCOUNT_SID).fetch();
    ok(`Keys work (${account.type} account)`);
    if (account.type === 'Trial') {
      // Trials use a shared number and hide these settings from us.
      console.log('  NOTE  Trial: calls go turn by turn, only to verified numbers in your own country');
      console.log('  NOTE  TWILIO_PHONE_NUMBER must be the "From" number on the Try out Voice page');
    } else {
      const numbers = await client.incomingPhoneNumbers.list({ phoneNumber: env.TWILIO_PHONE_NUMBER, limit: 1 });
      numbers.length ? ok('TWILIO_PHONE_NUMBER belongs to this account') : bad('TWILIO_PHONE_NUMBER is not one of your Twilio numbers');
      const india = await client.voice.v1.dialingPermissions.countries('IN').fetch();
      india.lowRiskNumbersEnabled ? ok('Calls to India are allowed') : bad('Allow India under Voice > Settings > Geo permissions');
    }
  } catch (error) { bad(`Twilio said: ${error.message}`); }
}

const probe = async (title, name, url, headers, describe) => {
  console.log(`\n${title}`);
  if (!filled(name)) return bad(`Add ${name}`);
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    response.ok ? ok(describe) : bad(`${title} rejected ${name} (error ${response.status})`);
  } catch { bad(`Could not reach ${title}`); }
};
await probe('Gemini', 'GEMINI_API_KEY', `https://generativelanguage.googleapis.com/v1beta/models/${geminiModelName()}`,
  { 'x-goog-api-key': env.GEMINI_API_KEY }, `Key works, model ${geminiModelName()} is available`);
await probe('Deepgram', 'DEEPGRAM_API_KEY', 'https://api.deepgram.com/v1/projects',
  { Authorization: `Token ${env.DEEPGRAM_API_KEY}` }, 'Key works');

console.log('\nngrok');
if (!filled('NGROK_AUTHTOKEN')) bad('Add NGROK_AUTHTOKEN');
else {
  try {
    const { default: ngrok } = await import('@ngrok/ngrok');
    const session = await new ngrok.SessionBuilder().authtoken(env.NGROK_AUTHTOKEN).connect();
    ok('Token works');
    await session.close();
  } catch { bad('ngrok rejected NGROK_AUTHTOKEN (or another ngrok is already running)'); }
}
console.log(process.exitCode ? '\nSome keys still need fixing.\n' : '\nEverything is ready for a real call.\n');
process.exit();
