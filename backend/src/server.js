import './utils/loadEnv.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';


// Validate environment variables
import { validateEnvironment } from './utils/envValidator.js';
if (!validateEnvironment()) {
  logger.error('CRITICAL: Server cannot start due to missing environment variables');
  process.exit(1);
}

// Import database and utilities
import connectDB from './config/database.js';
import { initializeDatabase, checkDatabaseHealth, checkAudioDirectoryHealth } from './utils/initDB.js';
import { initializeSharedAudioLibrary } from './services/audioCache.js';

// Import routes
import authRoutes from './routes/auth.js';
import moduleRoutes from './routes/modules.js';
import callRoutes from './routes/calls.js';
import { setupMediaStreamWebSocket } from './routes/mediaStream.js';
import { initializeLiveCallWebSocket } from './websocket/liveCallServer.js';
import { initTelegramBot } from './services/botService.js';
import { finishLostCalls } from './services/callCompletion.js';
import logger from './utils/logger.js';
import http from 'http';


const app = express();
const httpServer = http.createServer(app);
const PORT = process.env.PORT || 5001;

// Serve generated audio files statically with proper headers
app.use('/audio', (req, res, next) => {
  // Set CORS headers for audio files
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, ngrok-skip-browser-warning');
  res.header('Cross-Origin-Resource-Policy', 'cross-origin');
  res.header('Cross-Origin-Embedder-Policy', 'unsafe-none');
  res.header('Cache-Control', 'public, max-age=86400'); // Cache for 24 hours
  next();
}, express.static(path.resolve('src/audio')));

// Security middleware with relaxed settings for audio
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false // Allow OAuth popups to communicate back
}));

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.request(req, res, duration);
  });
  next();
});

// CORS configuration - Allow all origins in development
const corsOptions = {
  origin: process.env.NODE_ENV === 'production'
    ? (process.env.FRONTEND_URL || '').split(',').map((url) => url.trim()).filter(Boolean)
    : true, // Allow all origins in development
  credentials: true,
  optionsSuccessStatus: 200,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'ngrok-skip-browser-warning', 'Accept'],
  exposedHeaders: ['Content-Type', 'Authorization']
};
app.use(cors(corsOptions));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Trust proxy for rate limiting in production
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500, // limit each IP to 500 requests per windowMs
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  message: { error: 'Too many requests. Please try again in a few minutes.' },
  // Twilio's webhooks share a few addresses and carry their own signature or key
  skip: (req) => ['/api/health', '/api/calls/handle-call', '/api/calls/turn', '/api/calls/status'].includes(req.path)
});
app.use(limiter);

// Connect to MongoDB and initialize
const startServer = async () => {
  try {
    // Start Database and Services
    logger.info('Initializing services...');
    await connectDB();
    await initializeDatabase();

    // Log configuration status
    logger.info('Service Configuration:');
    logger.info(`Google TTS: ${process.env.GOOGLE_TTS_API_KEY ? 'Enabled' : 'Disabled'}`);
    logger.info(`ElevenLabs: ${process.env.ELEVENLABS_API_KEY ? 'Enabled' : 'Disabled'}`);
    logger.info(`Environment: ${process.env.NODE_ENV}`);

    // Initialize shared audio library (only if ElevenLabs API key is set)
    // This will check cache first, so it won't regenerate existing audio
    if (process.env.ELEVENLABS_API_KEY) {
      logger.info('Initializing shared audio library...');
      try {
        await initializeSharedAudioLibrary('RACHEL'); // Assuming seedAudioLibrary was a typo in the instruction and initializeSharedAudioLibrary is the correct function.
        logger.success('Shared audio library ready');
      } catch (error) {
        logger.error('Failed to initialize shared audio library', error);
      }
    } else {
      logger.warn('ELEVENLABS_API_KEY not set - skipping audio library initialization');
    }

    // One upgrade handler for both sockets; separate ones would reject each other's connections
    const sockets = {
      '/api/streams/twilio': setupMediaStreamWebSocket(),
      '/live-call': initializeLiveCallWebSocket(),
    };
    httpServer.on('upgrade', (req, socket, head) => {
      const wss = Object.hasOwn(sockets, req.url.split('?')[0]) && sockets[req.url.split('?')[0]];
      if (!wss) return socket.destroy();
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    });

    // Initialize Telegram Bot
    initTelegramBot();

    // Start the server
    httpServer.listen(PORT, () => {
      logger.success(`SERVER RUNNING ON PORT ${PORT}`);
      logger.info(`Health Check: http://localhost:${PORT}/api/health`);
      openTunnel(PORT);
      finishLostCalls();
      setInterval(finishLostCalls, 10 * 60 * 1000).unref();
    });
  } catch (error) {
    logger.error('CRITICAL STARTUP ERROR', error);
    process.exit(1);
  }
};

// Twilio must be able to reach this computer during local development
const openTunnel = async (port) => {
  if (process.env.NODE_ENV === 'production' || !process.env.NGROK_AUTHTOKEN || process.env.NGROK_AUTHTOKEN === 'placeholder') return;
  try {
    const { default: ngrok } = await import('@ngrok/ngrok');
    const listener = await ngrok.forward({ addr: port, authtoken: process.env.NGROK_AUTHTOKEN });
    process.env.NGROK_URL = listener.url();
    logger.success(`Public address for Twilio: ${process.env.NGROK_URL}`);
  } catch (error) {
    logger.error('Could not open the ngrok tunnel', error.message);
  }
};

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/modules', moduleRoutes);
app.use('/api/calls', callRoutes);

// Health check with detailed database info
app.get('/api/health', async (req, res) => {
  try {
    const dbHealth = await checkDatabaseHealth();
    const audioHealth = await checkAudioDirectoryHealth();

    res.json({
      status: 'OK',
      message: 'Vok.AI API is running',
      database: dbHealth,
      audio: audioHealth,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Health check failed',
      timestamp: new Date().toISOString()
    });
  }
});

// Database status endpoint
app.get('/api/db/status', async (req, res) => {
  try {
    const dbHealth = await checkDatabaseHealth();
    res.json(dbHealth);
  } catch (error) {
    res.status(500).json({
      error: 'Failed to get database status'
    });
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Error handling middleware
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  // Malformed or oversized requests are the caller's mistake, not a server fault.
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'The request could not be read.' });
  logger.error('Global Error Handler caught an error', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

// Start the server
startServer();