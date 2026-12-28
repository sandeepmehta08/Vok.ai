import mongoose from 'mongoose';
import User from '../models/User.js';
import Module from '../models/Module.js';
import Call from '../models/Call.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import logger from './logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize database indexes and validation
export const initializeDatabase = async () => {
  try {
    logger.info('Initializing database...');

    // Create audio directory if it doesn't exist
    const audioDir = path.join(__dirname, '..', 'audio');
    if (!fs.existsSync(audioDir)) {
      fs.mkdirSync(audioDir, { recursive: true });
      logger.success('Audio directory created', audioDir);
    } else {
      logger.debug('Audio directory confirmed', audioDir);
    }

    // Create a test audio file to verify the directory is writable
    const testFile = path.join(audioDir, 'test.txt');
    fs.writeFileSync(testFile, 'Audio directory is writable');
    logger.debug('Audio directory permissions verified');

    // Clean up test file
    fs.unlinkSync(testFile);

    // Create indexes for better performance
    await User.createIndexes();
    await Module.createIndexes();
    await Call.createIndexes();

    logger.success('Database indexes verified');

    // Validate database connection
    const dbState = mongoose.connection.readyState;
    if (dbState === 1) {
      logger.success('Database connection is healthy');

      // Get database stats
      const stats = await mongoose.connection.db.stats();
      logger.debug(`Database stats: ${stats.collections} collections, ${stats.dataSize} bytes`);

      return true;
    } else {
      logger.warn('Database connection is not ready');
      return false;
    }
  } catch (error) {
    logger.error('Database initialization failed', error);
    return false;
  }
};

// Database health check
export const checkDatabaseHealth = async () => {
  try {
    const dbState = mongoose.connection.readyState;
    const states = {
      0: 'disconnected',
      1: 'connected',
      2: 'connecting',
      3: 'disconnecting'
    };

    const health = {
      status: states[dbState] || 'unknown',
      connected: dbState === 1
    };

    // This page is public, so prove the database answers without describing it.
    if (dbState === 1) await mongoose.connection.db.admin().ping();

    return health;
  } catch (error) {
    logger.error('Database health check failed', error);
    return {
      status: 'error',
      connected: false
    };
  }
};

export const checkAudioDirectoryHealth = async () => {
  try {
    // Check if audio directory exists and is writable
    const audioDir = path.join(__dirname, '..', 'audio');
    const audioDirExists = fs.existsSync(audioDir);
    if (audioDirExists) fs.accessSync(audioDir, fs.constants.W_OK);

    return {
      status: 'healthy',
      audioDirectory: {
        exists: audioDirExists,
        writable: audioDirExists
      },
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    logger.error('Audio directory health check failed', error);
    return {
      status: 'unhealthy',
      timestamp: new Date().toISOString()
    };
  }
}; 