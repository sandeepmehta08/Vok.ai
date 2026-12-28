import mongoose from 'mongoose';

// Check if database is connected
export const isDBConnected = () => {
  return mongoose.connection.readyState === 1;
}; 