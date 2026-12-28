import express from 'express';
import * as callController from '../controllers/callController.js';
import { protect } from '../middleware/auth.js';
import { validateTwilioRequest, validateTurnRequest } from '../config/twilio.js';

const router = express.Router();

// Called by Twilio, so checked by signature or per-call key instead of sign-in.
router.post('/handle-call', (req, res, next) =>
  (req.query.mode === 'turns' ? validateTurnRequest : validateTwilioRequest)(req, res, next), callController.handleCallWebhook);
router.post('/turn', validateTurnRequest, callController.handleTurn);
router.post('/status', validateTwilioRequest, callController.handleStatus);

router.use(protect);
router.get('/config', callController.getCallConfig);
router.post('/initiate', callController.initiateCall);
router.post('/simulate', callController.simulateCall);
router.get('/history', callController.getCallHistory);
router.get('/:id', callController.getCall);
router.delete('/:id', callController.deleteCall);

export default router;
