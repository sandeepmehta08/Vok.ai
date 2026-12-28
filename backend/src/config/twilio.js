import twilio from 'twilio';
import Call from '../models/Call.js';
import { publicUrl } from '../services/callService.js';
import logger from '../utils/logger.js';

/** Accept a webhook only if Twilio signed it with our auth token. */
export const validateTwilioRequest = (req, res, next) => {
  // Twilio signs the exact public URL it was given.
  const url = publicUrl().replace(/\/$/, '') + req.originalUrl;
  const signature = req.headers['x-twilio-signature'] || '';
  if (twilio.validateRequest(process.env.TWILIO_AUTH_TOKEN || '', signature, url, req.body || {})) return next();
  logger.warn('Rejected a webhook without a valid Twilio signature');
  return res.status(403).send('Invalid signature');
};

/**
 * Turn-by-turn requests come through Twilio's trial relay, which breaks the
 * signature. Accept them only with the secret made for that one call.
 */
export const validateTurnRequest = async (req, res, next) => {
  const { key } = req.query;
  const callSid = req.body?.CallSid;
  try {
    if (typeof key === 'string' && key.length === 64 && typeof callSid === 'string'
      && await Call.exists({ twilioCallSid: callSid, webhookKey: key })) return next();
  } catch (error) {
    logger.error('Could not check a call request', error);
  }
  logger.warn('Rejected a call request without a valid key');
  return res.status(403).send('Invalid key');
};
