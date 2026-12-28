import Call, { FINISHED } from '../models/Call.js';
import '../models/Module.js';
import { analyzeCall } from '../config/gemini.js';
import { cleanupCallClients } from '../websocket/liveCallServer.js';
import logger from '../utils/logger.js';

/** What the finished conversation told us, ready to save. */
const judge = async (transcript, module) => {
  const questions = [...module.questions].sort((a, b) => a.order - b.order).map((q) => q.question);
  const { responses, summary, result, reason } = await analyzeCall(transcript, questions, module.type);
  return { responses, summary, evaluation: { result, comments: [reason] } };
};

/** Save the answers, verdict and summary once a call is over. */
export const completeCall = async (session) => {
  if (session.isCompleted || !session.handler) return;
  session.isCompleted = true;
  const { call, handler } = session;

  try {
    const update = {
      status: 'completed',
      transcription: handler.chatHistory.trim(),
      duration: Math.round((Date.now() - session.startedAt) / 1000),
    };
    if (handler.hasCustomerSpoken) {
      Object.assign(update, await judge(handler.chatHistory, handler.module));
    } else {
      update.summary = 'The call connected but the customer did not speak.';
    }
    await Call.updateOne({ _id: call._id }, update, { runValidators: true });
  } catch (error) {
    logger.error('Could not save the finished call', error);
  }
  cleanupCallClients(call._id.toString());
};

// Calls are limited to 10 minutes, so one this quiet was cut off, for example by a server restart.
const LOST_AFTER_MS = 30 * 60 * 1000;

/** Finish calls that were cut off, so they do not show as in progress for ever. */
export const finishLostCalls = async () => {
  try {
    const lost = await Call.find({
      updatedAt: { $lt: new Date(Date.now() - LOST_AFTER_MS) },
      $or: [{ status: { $nin: FINISHED } }, { status: 'completed', summary: '', 'evaluation.result': null }],
    }).limit(20).populate('moduleId');

    for (const call of lost) {
      const hasSpoken = /^User:/m.test(call.transcription);
      const update = hasSpoken && call.moduleId && !call.isSimulated
        ? { status: 'completed', ...await judge(call.transcription, call.moduleId) }
        : { status: call.status === 'completed' ? 'completed' : 'failed', summary: 'The call was cut off before it finished.' };
      await Call.updateOne({ _id: call._id }, update, { runValidators: true });
      cleanupCallClients(call._id.toString());
    }
    if (lost.length) logger.info(`Finished ${lost.length} calls that had been cut off`);
  } catch (error) {
    logger.error('Could not finish the calls that were cut off', error);
  }
};
