const mongoose = require('mongoose');

let cached = global.__sahulatMongooseCache;
if (!cached) {
  cached = global.__sahulatMongooseCache = { conn: null, promise: null };
}

/**
 * Connects to MongoDB via Mongoose using connection caching so both
 * localhost and serverless environments (Vercel) reuse active connections.
 */
async function connectDB() {
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri || !mongoUri.trim()) {
    throw new Error('MONGODB_URI environment variable is not configured.');
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(mongoUri.trim(), {
        bufferCommands: false,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000,
      })
      .then((mongooseInstance) => mongooseInstance)
      .catch((err) => {
        cached.promise = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

module.exports = { connectDB };
