import mongoose from 'mongoose';

/** Statuses of a call that is over. */
export const FINISHED = ['completed', 'failed', 'busy', 'no-answer', 'canceled'];

const callSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  moduleId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Module',
    required: true,
  },
  customerName: {
    type: String,
    required: true,
  },
  phoneNumber: {
    type: String,
    required: true,
  },
  twilioCallSid: {
    type: String,
    required: true,
    unique: true,
  },
  status: {
    type: String,
    enum: ['initiated', 'queued', 'ringing', 'in-progress', 'answered', 'completed', 'failed', 'busy', 'no-answer', 'canceled'],
    default: 'initiated',
  },
  duration: {
    type: Number,
    default: 0,
  },
  responses: {
    type: Map,
    of: String,
    default: new Map(),
  },
  transcription: {
    type: String,
    default: '',
  },
  summary: {
    type: String,
    default: '',
  },
  evaluation: {
    result: {
      type: String,
      enum: ['YES', 'NO', 'MAYBE', 'INVESTIGATION_REQUIRED', 'DECLINED'],
      default: null,
    },
    comments: [{
      type: String,
    }],
  },
  recordingUrl: {
    type: String,
    default: '',
  },
  voice: String,
  language: {
    type: String,
    enum: ['english', 'hindi'],
    default: 'english',
  },
  // Secret that Twilio's trial relay must present, as it cannot pass on a valid signature.
  webhookKey: { type: String, select: false },
  isSimulated: {
    type: Boolean,
    default: false,
  },
  // Set on demo data only; MongoDB deletes it after this time.
  expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
}, {
  timestamps: true,
});

// The call history lists one person's calls, newest first.
callSchema.index({ userId: 1, createdAt: -1 });

const Call = mongoose.model('Call', callSchema);

export default Call; 