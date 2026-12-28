import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import AudioFile from '../models/AudioFile.js';
import { generateSpeech, VOICES } from '../config/elevenlabs.js';
import logger from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Audio storage directory
const AUDIO_DIR = path.join(__dirname, '..', 'audio');

// Ensure audio directory exists
if (!fs.existsSync(AUDIO_DIR)) {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
}

// Generate hash for text
function generateTextHash(text, voiceType) {
  return crypto.createHash('md5').update(`${text}_${voiceType}`).digest('hex');
}

// Get local file path
function getLocalFilePath(textHash, voiceType) {
  return path.join(AUDIO_DIR, `${textHash}_${voiceType}.mp3`);
}

// Get public URL
function getPublicUrl(filename) {
  const baseUrl = process.env.BASE_URL || 'http://localhost:5001';
  return `${baseUrl}/audio/${filename}`;
}

/**
 * Three-tier audio lookup system
 * 1. Check local filesystem
 * 2. Check MongoDB
 * 3. Generate with ElevenLabs API
 */
export async function getOrGenerateAudio(text, voiceType = 'RACHEL', options = {}) {
  const {
    category = 'custom',
    isShared = false,
    moduleId = null,
  } = options;

  const textHash = generateTextHash(text, voiceType);
  const localPath = getLocalFilePath(textHash, voiceType);
  const filename = path.basename(localPath);

  if (fs.existsSync(localPath)) {
    // Update usage in MongoDB (async, non-blocking)
    AudioFile.findByTextHash(textHash, voiceType)
      .then(audioFile => {
        if (audioFile) audioFile.incrementUsage();
      })
      .catch(err => logger.error('Error updating audio usage', err));

    return {
      success: true,
      audioUrl: getPublicUrl(filename),
      source: 'local',
      cached: true,
    };
  }

  // TIER 2: Check MongoDB
  const audioFile = await AudioFile.findByTextHash(textHash, voiceType);

  if (audioFile) {
    // Write to local filesystem
    fs.writeFileSync(localPath, audioFile.audioBuffer);

    // Update usage
    await audioFile.incrementUsage();

    return {
      success: true,
      audioUrl: getPublicUrl(filename),
      source: 'mongodb',
      cached: true,
    };
  }

  // TIER 3: Generate with ElevenLabs API
  logger.info(`Generating audio with ElevenLabs for: ${text.substring(0, 30)}...`);

  try {
    const voiceId = VOICES[voiceType]?.id || VOICES.RACHEL.id;
    const audioBuffer = await generateSpeech(text, voiceId);
    const buffer = Buffer.from(audioBuffer);

    // Save to local filesystem
    fs.writeFileSync(localPath, buffer);

    // Save to MongoDB
    const newAudioFile = new AudioFile({
      text,
      textHash,
      voiceType,
      category,
      audioBuffer: buffer,
      audioSize: buffer.length,
      localPath,
      publicUrl: getPublicUrl(filename),
      isShared,
      moduleId,
      usageCount: 1,
    });

    await newAudioFile.save();

    return {
      success: true,
      audioUrl: getPublicUrl(filename),
      source: 'elevenlabs',
      cached: false,
      apiCallMade: true,
    };
  } catch (error) {
    logger.error('ElevenLabs generation failed', error);
    throw error;
  }
}

/**
 * Initialize shared audio library
 * Run once on server startup
 */
export async function initializeSharedAudioLibrary(voiceType = 'RACHEL') {
  logger.info('Initializing shared audio library...');

  const sharedPhrases = [
    { text: 'Hello, this is an automated call from Vok AI', category: 'greeting' },
    { text: 'Good morning, this is Vok AI calling', category: 'greeting' },
    { text: 'Hi, this is an automated call from Vok AI', category: 'greeting' },
    { text: 'Is now a good time to speak?', category: 'confirmation' },
    { text: 'Can I ask you a few questions?', category: 'confirmation' },
    { text: 'This will only take 2 to 3 minutes', category: 'confirmation' },
    { text: 'Thank you for your time', category: 'outro' },
    { text: 'Have a great day', category: 'outro' },
    { text: 'Your responses have been recorded', category: 'outro' },
    { text: 'I understand', category: 'response' },
    { text: 'Thank you for that information', category: 'response' },
  ];

  let generated = 0;
  let cached = 0;

  for (const phrase of sharedPhrases) {
    try {
      const result = await getOrGenerateAudio(phrase.text, voiceType, {
        category: phrase.category,
        isShared: true,
      });

      if (result.apiCallMade) {
        generated++;
      } else {
        cached++;
      }
    } catch (error) {
      logger.error(`Failed to generate shared audio: ${phrase.text}`, error);
    }
  }

  logger.success(`Shared audio library initialized: ${generated} generated, ${cached} cached`);
  return { generated, cached, total: sharedPhrases.length };
}
