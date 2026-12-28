import { randomBytes, randomInt } from 'crypto';
import User from '../models/User.js';
import Module from '../models/Module.js';
import Call from '../models/Call.js';
import { SAMPLE_MODULE, sampleCalls } from '../services/simulationService.js';
import { generateToken } from '../middleware/auth.js';
import { verifyGoogleAccessToken, GoogleIdentityError } from '../services/googleIdentity.js';
import logger from '../utils/logger.js';

const publicUser = (user) => ({
    _id: user._id,
    name: user.name,
    email: user.isDemo ? '' : user.email,
    isDemo: Boolean(user.isDemo),
    totalCallsMade: user.totalCallsMade,
    createdAt: user.createdAt,
});

/**
 * Handles Google OAuth login/signup
 */
export const googleAuth = async (req, res) => {
    try {
        const { email, name, googleId } = await verifyGoogleAccessToken(req.body?.accessToken);

        let user = await User.findOne({ googleId }) || await User.findOne({ email });

        if (!user) {
            user = await User.create({ email, name, googleId });
        } else if (!user.googleId) {
            user.googleId = googleId;
            await user.save();
        } else if (user.googleId !== googleId) {
            return res.status(403).json({ error: 'This email is linked to a different Google account.' });
        }

        const token = generateToken(user._id);

        res.json({
            success: true,
            user: publicUser(user),
            token,
        });
    } catch (error) {
        if (error instanceof GoogleIdentityError) {
            logger.warn(`Google sign-in rejected: ${error.message}`);
            return res.status(error.status).json({ error: error.message });
        }
        logger.error('Authentication failed', error);
        res.status(500).json({ error: 'Authentication failed' });
    }
};

/**
 * Get current user profile
 */
export const getProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select('-googleId');
        if (!user) return res.status(404).json({ error: 'User not found' });

        res.json({
            success: true,
            user: publicUser(user)
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch profile', message: error.message });
    }
};

/**
 * Update user profile
 */
export const updateProfile = async (req, res) => {
    try {
        const { name } = req.body;
        if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ error: 'Name is required' });

        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ error: 'User not found' });

        user.name = name.trim();
        await user.save();

        res.json({
            success: true,
            message: 'Profile updated successfully',
            user: publicUser(user)
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to update profile', message: error.message });
    }
};

/**
 * Start a private 24-hour demo with sample data. No account needed.
 */
export const startDemo = async (req, res) => {
    try {
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        const user = await User.create({
            email: `demo-${randomBytes(8).toString('hex')}@demo.invalid`,
            name: 'Demo visitor',
            isDemo: true,
            expiresAt,
        });
        const module = await Module.create({ ...SAMPLE_MODULE, userId: user._id, expiresAt });
        await Call.insertMany(sampleCalls(user, module));
        res.status(201).json({ success: true, user: publicUser(user), token: generateToken(user._id) });
    } catch (error) {
        logger.error('Could not start a demo', error);
        res.status(500).json({ error: 'Could not start the demo' });
    }
};

/**
 * Generate Telegram linking code
 */
export const generateTelegramCode = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ error: 'User not found' });

        const characters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let code = '';
        for (let i = 0; i < 6; i++) {
            code += characters.charAt(randomInt(characters.length));
        }

        user.telegram = {
            ...user.telegram,
            linkingCode: { code, expiresAt: new Date(Date.now() + 10 * 60 * 1000) }
        };

        await user.save();
        res.json({ success: true, code, expiresAt: user.telegram.linkingCode.expiresAt });
    } catch (error) {
        res.status(500).json({ error: 'Failed to generate linking code' });
    }
};

/**
 * Real call counts for the signed-in user
 */
export const getAnalytics = async (req, res) => {
    try {
        const counts = await Call.aggregate([
            { $match: { userId: req.user._id } },
            { $group: {
                _id: null,
                total: { $sum: 1 },
                completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
                qualified: { $sum: { $cond: [{ $eq: ['$evaluation.result', 'YES'] }, 1, 0] } },
            } },
        ]);
        const { total = 0, completed = 0, qualified = 0 } = counts[0] || {};
        res.json({ success: true, analytics: { calls: { total, completed, qualified } } });
    } catch (error) {
        logger.error('Could not load analytics', error);
        res.status(500).json({ error: 'Failed to fetch analytics' });
    }
};
