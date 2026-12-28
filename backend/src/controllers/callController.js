import mongoose from 'mongoose';
import Call, { FINISHED } from '../models/Call.js';
import Module from '../models/Module.js';
import User from '../models/User.js';
import * as callService from '../services/callService.js';
import { startTurnCall, continueTurnCall, finishTurnCall } from '../services/turnCallService.js';
import { startSimulatedCall } from '../services/simulationService.js';
import { createTwiMLResponse, addMediaStream } from '../utils/twimlHelpers.js';
import { formatPhoneNumber } from '../utils/phoneUtils.js';
import { broadcastCallStatus } from '../websocket/liveCallServer.js';
import { sendUpdateByUserId } from '../services/botService.js';
import logger from '../utils/logger.js';

const isId = (value) => typeof value === 'string' && mongoose.isValidObjectId(value);

const findModule = (user, id) => (isId(id) ? Module.findOne({ _id: id, userId: user._id, isDeleted: false }) : null);

const cleanName = (value) => (typeof value === 'string' ? value.trim().slice(0, 80) : '');

const fail = (res, error, message) => {
  logger.error(message, error);
  res.status(500).json({ error: message });
};

/** The shape the website expects. */
const present = (call) => {
  const { moduleId: module, ...rest } = call.toObject({ flattenMaps: true });
  return { ...rest, module: module ? { _id: module._id, name: module.name } : null, moduleName: module?.name || 'Deleted module' };
};

const sendTurn = async (res, next) => {
  try {
    res.type('text/xml').send(await next());
  } catch (error) {
    logger.error('Could not continue the call', error);
    const twiml = createTwiMLResponse();
    twiml.hangup();
    res.type('text/xml').send(twiml.toString());
  }
};

export const getCallConfig = (req, res) => {
  const reason = callService.callingBlockedReason(req.user);
  res.json({ success: true, callingEnabled: !reason, reason });
};

export const initiateCall = async (req, res) => {
  try {
    const { moduleId, phoneNumber, selectedVoice, selectedLanguage } = req.body;
    const customerName = cleanName(req.body.customerName);
    if (!phoneNumber || !customerName || !moduleId) return res.status(400).json({ error: 'Name, phone number and module are required.' });

    const language = selectedLanguage === 'hindi' ? 'hindi' : 'english';
    const blocked = callService.callingBlockedReason(req.user) || await callService.languageBlockedReason(language);
    if (blocked) return res.status(403).json({ error: blocked });

    const phone = formatPhoneNumber(String(phoneNumber));
    if (!phone) return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });

    const module = await findModule(req.user, moduleId);
    if (!module) return res.status(404).json({ error: 'Module not found' });

    let placed;
    try {
      placed = await callService.placeCall(phone, module._id);
    } catch (error) {
      logger.error('Twilio refused the call', error);
      return res.status(502).json({ error: `Twilio could not place the call: ${error.message}` });
    }

    const call = await Call.create({
      userId: req.user._id, moduleId: module._id, customerName, phoneNumber: phone,
      twilioCallSid: placed.sid, webhookKey: placed.webhookKey, status: placed.status || 'initiated', language,
      voice: typeof selectedVoice === 'string' ? selectedVoice : undefined,
    });
    await User.updateOne({ _id: req.user._id }, { $inc: { totalCallsMade: 1 } });
    sendUpdateByUserId(req.user._id, `Calling ${customerName} about ${module.name}`);
    res.json({ success: true, call: { _id: call._id, customerName, phoneNumber: phone, status: call.status } });
  } catch (error) {
    fail(res, error, 'Failed to start the call');
  }
};

export const simulateCall = async (req, res) => {
  try {
    const module = await findModule(req.user, req.body.moduleId);
    if (!module) return res.status(404).json({ error: 'Module not found' });
    if (module.questions.length === 0) return res.status(400).json({ error: 'This module has no questions yet.' });
    const { call } = await startSimulatedCall(req.user, module, cleanName(req.body.customerName) || 'Rahul', req.body.persona);
    res.status(201).json({ success: true, call });
  } catch (error) {
    fail(res, error, 'Failed to start the simulated call');
  }
};

/** Twilio asks what to do when the customer picks up. */
export const handleCallWebhook = async (req, res) => {
  if (req.query.mode === 'turns') return sendTurn(res, () => startTurnCall(String(req.body.CallSid)));
  const twiml = createTwiMLResponse();
  // Nothing follows the stream, so closing it hangs up.
  addMediaStream(twiml, callService.publicUrl());
  res.type('text/xml').send(twiml.toString());
};

export const handleTurn = (req, res) =>
  sendTurn(res, () => continueTurnCall(String(req.body.CallSid), req.body.SpeechResult, req.query.wait === '1'));

export const handleStatus = async (req, res) => {
  const { CallSid, CallStatus, CallDuration } = req.body;
  try {
    const update = { status: CallStatus };
    if (CallDuration) update.duration = Number(CallDuration);
    // Updates can arrive out of order, and a late "ringing" must not reopen a finished call.
    const filter = { twilioCallSid: String(CallSid), ...(!FINISHED.includes(CallStatus) && { status: { $nin: FINISHED } }) };
    const call = await Call.findOneAndUpdate(filter, update, { new: true, runValidators: true });
    if (call) {
      broadcastCallStatus(call._id.toString(), CallStatus);
      if (FINISHED.includes(CallStatus)) {
        sendUpdateByUserId(call.userId, `Call to ${call.customerName}: ${CallStatus}`);
      }
    }
    res.sendStatus(200);
    // After replying: working out the verdict can take a while.
    if (CallStatus === 'completed') await finishTurnCall(String(CallSid));
  } catch (error) {
    logger.error('Status update error', error);
    if (!res.headersSent) res.sendStatus(500);
  }
};

export const getCallHistory = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 20));
    const query = { userId: req.user._id };
    const [calls, total] = await Promise.all([
      // The list shows neither of these, and transcripts are long.
      Call.find(query).select('-transcription -responses').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('moduleId', 'name'),
      Call.countDocuments(query),
    ]);
    res.json({ success: true, calls: calls.map(present), pagination: { total, page, pages: Math.ceil(total / limit) } });
  } catch (error) {
    fail(res, error, 'Failed to fetch history');
  }
};

export const getCall = async (req, res) => {
  try {
    const call = isId(req.params.id) && await Call.findOne({ _id: req.params.id, userId: req.user._id }).populate('moduleId', 'name');
    if (!call) return res.status(404).json({ error: 'Call not found' });
    res.json({ success: true, call: present(call) });
  } catch (error) {
    fail(res, error, 'Failed to fetch the call');
  }
};

export const deleteCall = async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Call not found' });
    const { deletedCount } = await Call.deleteOne({ _id: req.params.id, userId: req.user._id });
    if (!deletedCount) return res.status(404).json({ error: 'Call not found' });
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete call');
  }
};
