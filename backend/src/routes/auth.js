import express from 'express';
import rateLimit from 'express-rate-limit';
import * as authController from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

const demoLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  message: { error: 'Too many demos started. Please try again later.' },
});

// Public routes
router.post('/google', authController.googleAuth);
router.post('/demo', demoLimiter, authController.startDemo);

// Protected routes
router.use(protect);
router.get('/me', authController.getProfile);
router.put('/profile', authController.updateProfile);
router.get('/analytics', authController.getAnalytics);
router.post('/telegram/link-code', authController.generateTelegramCode);

export default router;