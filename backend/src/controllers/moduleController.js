import mongoose from 'mongoose';
import Module from '../models/Module.js';
import { translateToHindi } from '../config/gemini.js';
import logger from '../utils/logger.js';

const { ValidationError, CastError } = mongoose.Error;

/** Bad input is the caller's to fix; anything else is ours. */
const fail = (res, error, message) => {
    if (error instanceof ValidationError || error instanceof CastError) {
        return res.status(400).json({ error: 'Please check the module name, type and questions.' });
    }
    logger.error(message, error);
    res.status(500).json({ error: message });
};

const ownModule = (req) => ({ _id: req.params.id, userId: req.user._id, isDeleted: false });

/** An ID that cannot exist is simply not found. */
export const requireValidId = (req, res, next) =>
    (mongoose.isValidObjectId(req.params.id) ? next() : res.status(404).json({ error: 'Module not found' }));

/**
 * Get all modules for a user
 */
export const getModules = async (req, res) => {
    try {
        const modules = await Module.find({ userId: req.user._id, isDeleted: false });
        res.json({ success: true, modules });
    } catch (error) {
        fail(res, error, 'Failed to fetch modules');
    }
};

/**
 * Create a new module
 */
export const createModule = async (req, res) => {
    try {
        const { name, type, questions, systemPrompt } = req.body;
        if (!name) return res.status(400).json({ error: 'Module name is required' });

        const module = await Module.create({
            userId: req.user._id,
            name,
            type: type || 'custom',
            questions: questions || [],
            systemPrompt: systemPrompt || '',
            expiresAt: req.user.expiresAt
        });

        res.status(201).json({ success: true, module });
    } catch (error) {
        fail(res, error, 'Failed to create module');
    }
};

/**
 * Translate a question to Hindi
 */
export const translateQuestion = async (req, res) => {
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 500) return res.status(400).json({ error: 'Please enter a question of up to 500 characters.' });
    try {
        res.json({ success: true, text: await translateToHindi(text) });
    } catch (error) {
        logger.error('Translation failed', error);
        res.status(502).json({ error: 'Translation failed. Please try again.' });
    }
};

/**
 * Get single module by ID
 */
export const getModuleById = async (req, res) => {
    try {
        const module = await Module.findOne(ownModule(req));
        if (!module) return res.status(404).json({ error: 'Module not found' });
        res.json({ success: true, module });
    } catch (error) {
        fail(res, error, 'Failed to fetch module');
    }
};

/**
 * Update module
 */
export const updateModule = async (req, res) => {
    try {
        const { name, type, questions, systemPrompt } = req.body;
        const changes = Object.fromEntries(
            Object.entries({ name, type, questions, systemPrompt }).filter(([, value]) => value !== undefined)
        );
        const module = await Module.findOneAndUpdate(
            ownModule(req),
            changes,
            { new: true, runValidators: true }
        );
        if (!module) return res.status(404).json({ error: 'Module not found' });
        res.json({ success: true, module });
    } catch (error) {
        fail(res, error, 'Failed to update module');
    }
};

/**
 * Delete module (soft delete)
 */
export const deleteModule = async (req, res) => {
    try {
        const module = await Module.findOneAndUpdate(
            ownModule(req),
            { isDeleted: true, deletedAt: new Date() },
            { new: true }
        );
        if (!module) return res.status(404).json({ error: 'Module not found' });
        res.json({ success: true, message: 'Module deleted successfully' });
    } catch (error) {
        fail(res, error, 'Failed to delete module');
    }
};
