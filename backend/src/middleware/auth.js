import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import logger from '../utils/logger.js';
import { isDBConnected } from '../utils/dbUtils.js';

export const protect = async (req, res, next) => {
  try {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({ error: 'Not authorized, no token' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Not authorized, token failed' });
    }

    // Not a 401: the website signs people out on that, and their session is still good.
    if (!isDBConnected()) {
      return res.status(503).json({ error: 'The database is temporarily unavailable. Please try again.' });
    }

    req.user = await User.findById(decoded.id).select('-password');
    if (!req.user) {
      return res.status(401).json({ error: 'Not authorized, user no longer exists' });
    }
    next();
  } catch (error) {
    logger.error('Could not check the sign-in', error);
    res.status(503).json({ error: 'Could not check your sign-in. Please try again.' });
  }
};

export const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d',
  });
}; 