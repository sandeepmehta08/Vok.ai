import { WebSocketServer } from 'ws';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Call from '../models/Call.js';
import logger from '../utils/logger.js';

// Store active WebSocket connections per call
const liveCallClients = new Map(); // callId -> Set of WebSocket clients

/** Over, with nothing more to come. A completed call still waits for its verdict. */
export const isFinished = (call) => !call
  || ['failed', 'busy', 'no-answer', 'canceled'].includes(call.status)
  || (call.status === 'completed' && Boolean(call.evaluation?.result || call.summary));

/**
 * Initialize WebSocket server for live call monitoring
 * This runs alongside the existing Media Stream WebSocket without interference
 */
export function initializeLiveCallWebSocket() {
  // Browsers cannot set headers here, so the sign-in token travels as a subprotocol.
  const wss = new WebSocketServer({ noServer: true, handleProtocols: () => 'vokai' });

  wss.on('connection', async (ws, req) => {
    // Attached first: a socket error with no listener would stop the whole server.
    ws.on('error', (error) => logger.warn(`LiveCall WS error: ${error.message}`));

    // Extract callId from URL path: /live-call?callId=xxx
    // The Host header comes from the client, so it is not used to build the URL.
    const callId = new URL(req.url, 'http://localhost').searchParams.get('callId');

    if (!callId) {
      logger.warn('LiveCall WS connection rejected: No callId provided');
      ws.close(1008, 'Call ID required');
      return;
    }

    try {
      const token = (req.headers['sec-websocket-protocol'] || '').split(',')[1]?.trim();
      const { id } = jwt.verify(token, process.env.JWT_SECRET);
      if (!mongoose.isValidObjectId(callId) || !await Call.exists({ _id: callId, userId: id })) throw new Error('Not your call');
    } catch {
      ws.close(1008, 'Not authorized');
      return;
    }
    if (ws.readyState !== ws.OPEN) return;

    logger.debug(`LiveCall WS client connected for call: ${callId}`);

    // Add client to the call's client set
    if (!liveCallClients.has(callId)) {
      liveCallClients.set(callId, new Set());
    }
    liveCallClients.get(callId).add(ws);

    // Send initial connection confirmation
    ws.send(JSON.stringify({
      type: 'connection_established',
      callId: callId,
      timestamp: new Date().toISOString(),
      message: 'Connected to live call transcript'
    }));

    // Handle client disconnect
    ws.on('close', () => {
      logger.debug(`LiveCall WS client disconnected for call: ${callId}`);
      const clients = liveCallClients.get(callId);
      if (clients) {
        clients.delete(ws);
        if (clients.size === 0) {
          liveCallClients.delete(callId);
          logger.debug(`Cleaned up empty LiveCall client set for call: ${callId}`);
        }
      }
    });

    // Send ping to keep connection alive
    const pingInterval = setInterval(() => {
      if (ws.readyState === ws.OPEN) {
        ws.ping();
      } else {
        clearInterval(pingInterval);
      }
    }, 30000); // Ping every 30 seconds

    // The call may have ended while this client was connecting.
    try {
      if (isFinished(await Call.findById(callId).select('status summary evaluation'))) cleanupCallClients(callId);
    } catch (error) {
      logger.error(`Could not check whether call ${callId} has ended`, error);
    }
  });

  logger.success('Live Call WebSocket server initialized on /live-call');
  return wss;
}

/**
 * Broadcast transcript update to all clients watching a specific call
 * This is called from the call routes when transcript updates occur
 */
export function broadcastTranscriptUpdate(callId, data) {
  const clients = liveCallClients.get(callId);
  if (!clients || clients.size === 0) {
    // No clients watching this call - skip broadcast
    return;
  }

  const message = JSON.stringify({
    type: 'transcript_update',
    callId: callId,
    timestamp: new Date().toISOString(),
    ...data
  });

  let activeClients = 0;
  clients.forEach(client => {
    if (client.readyState === client.OPEN) {
      try {
        client.send(message);
        activeClients++;
      } catch (error) {
        logger.error(`Failed to send LiveCall update for call ${callId}`, error);
        clients.delete(client);
      }
    } else {
      // Remove dead connections
      clients.delete(client);
    }
  });

  if (activeClients > 0) {
    logger.debug(`Broadcasted transcript update to ${activeClients} clients for call: ${callId}`);
  }
}

/**
 * Broadcast call status update (started, completed, failed)
 */
export function broadcastCallStatus(callId, status, metadata = {}) {
  const clients = liveCallClients.get(callId);
  if (!clients || clients.size === 0) {
    return;
  }

  const message = JSON.stringify({
    type: 'call_status',
    callId: callId,
    status: status,
    timestamp: new Date().toISOString(),
    ...metadata
  });

  clients.forEach(client => {
    if (client.readyState === client.OPEN) {
      try {
        client.send(message);
      } catch (error) {
        logger.error(`Failed to send status update to LiveCall client [${callId}]`, error);
        clients.delete(client);
      }
    }
  });

  logger.debug(`Broadcasted status '${status}' to ${clients.size} clients for call: ${callId}`);
}

/**
 * Clean up all clients for a completed call
 */
export function cleanupCallClients(callId) {
  const clients = liveCallClients.get(callId);
  if (clients) {
    // Send final message before cleanup
    const finalMessage = JSON.stringify({
      type: 'call_completed',
      callId: callId,
      timestamp: new Date().toISOString(),
      message: 'Call has ended. Transcript is now stored.'
    });

    clients.forEach(client => {
      if (client.readyState === client.OPEN) {
        try {
          client.send(finalMessage);
          client.close(1000, 'Call completed');
        } catch (error) {
          logger.error(`Error during LiveCall cleanup for call ${callId}`, error);
        }
      }
    });

    liveCallClients.delete(callId);
    logger.info(`Cleaned up all LiveCall clients for completed call: ${callId}`);
  }
}
