import express from 'express';
import rateLimit from 'express-rate-limit';
import * as moduleController from '../controllers/moduleController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

// Each translation uses the AI quota that real calls need.
const translateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  keyGenerator: (req) => req.user._id.toString(),
  message: { error: 'Too many translations. Please try again later.' },
});

router.use(protect);
router.post('/translate', translateLimiter, moduleController.translateQuestion);
router.use('/:id', moduleController.requireValidId);

router.get('/', moduleController.getModules);
router.post('/', moduleController.createModule);
router.get('/:id', moduleController.getModuleById);
router.put('/:id', moduleController.updateModule);
router.delete('/:id', moduleController.deleteModule);

export default router;