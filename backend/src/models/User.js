import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
  },
  googleId: {
    type: String,
    unique: true,
    sparse: true,
  },
  isDemo: {
    type: Boolean,
    default: false,
  },
  // Set on demo users only; MongoDB deletes them after this time.
  expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
  isActive: {
    type: Boolean,
    default: true,
  },
  totalCallsMade: {
    type: Number,
    default: 0,
  },
  subscription: {
    tier: {
      type: String,
      enum: ['free', 'pro', 'enterprise'],
      default: 'free',
    },
    status: {
      type: String,
      enum: ['active', 'canceled', 'expired'],
      default: 'active',
    },
    startDate: Date,
    endDate: Date,
  },
  dailyUsage: {
    date: String,
    callsMade: {
      type: Number,
      default: 0,
    },
    lastResetAt: Date,
  },
  telegram: {
    chatId: {
      type: String,
      unique: true,
      sparse: true,
    },
    linkingCode: {
      code: String,
      expiresAt: Date,
    },
  },
}, {
  timestamps: true,
});

// Static method to find user by email
userSchema.statics.findByEmail = function (email) {
  return this.findOne({ email: email.toLowerCase() });
};

const User = mongoose.model('User', userSchema);

export default User; 