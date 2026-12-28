import logger from './logger.js';

const REQUIRED_VARS = {
  // Core
  'PORT': { required: false, default: '5001' },
  'NODE_ENV': { required: false, default: 'development' },

  // Database
  'MONGODB_URI': { required: true, description: 'MongoDB connection string' },

  // Authentication
  'JWT_SECRET': { required: true, description: 'JWT secret for token signing' },

  'GOOGLE_CLIENT_ID': { required: false, description: 'Google OAuth client ID - sign-in is disabled without it' },

  // Only real phone calls need the services below
  'TWILIO_ACCOUNT_SID': { required: false, description: 'Twilio Account SID' },
  'TWILIO_AUTH_TOKEN': { required: false, description: 'Twilio Auth Token' },
  'TWILIO_PHONE_NUMBER': { required: false, description: 'Twilio Phone Number' },

  // AI Services
  'GEMINI_API_KEY': { required: false, description: 'Google Gemini API key for the conversation' },
  'DEEPGRAM_API_KEY': { required: false, description: 'Deepgram API key for listening and speaking' },

  // Optional
  'ELEVENLABS_API_KEY': { required: false, description: 'ElevenLabs API key for voice synthesis' },
  'BASE_URL': { required: false, description: 'Base URL for webhooks' },
  'NGROK_AUTHTOKEN': { required: false, description: 'ngrok token, gives Twilio a way to reach this computer' },
};

export function validateEnvironment() {
  logger.info('Validating environment variables...');

  const missing = [];
  const warnings = [];

  for (const [key, config] of Object.entries(REQUIRED_VARS)) {
    const value = process.env[key];

    if (!value || value.trim() === '') {
      if (config.required) {
        missing.push({ key, description: config.description });
      } else if (config.default) {
        warnings.push(`${key} not set, using default: ${config.default}`);
      } else {
        warnings.push(`${key} not set (optional): ${config.description}`);
      }
    } else {
      // Never log the actual value, just that it's set
      logger.debug(`${key}: SET`);
    }
  }

  // Print warnings
  if (warnings.length > 0) {
    warnings.forEach(w => logger.warn(w));
  }

  // Handle missing required variables
  if (missing.length > 0) {
    logger.error('MISSING REQUIRED ENVIRONMENT VARIABLES');
    missing.forEach(({ key, description }) => {
      logger.error(`${key}: ${description}`);
    });
    return false;
  }

  logger.success('All required environment variables are verified');
  return true;
}
