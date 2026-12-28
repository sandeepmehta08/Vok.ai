import mongoose from 'mongoose';
import logger from '../utils/logger.js';

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI);
    logger.success(`MongoDB Connected: ${conn.connection.host}`);
  } catch (error) {
    logger.error('Error connecting to MongoDB', error);
    // Nothing works without it, so stop here and let the host restart us.
    throw new Error('Could not connect to MongoDB. Check MONGODB_URI and the Atlas IP access list.');
  }
};

export default connectDB; 