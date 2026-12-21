require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const connectDB = require('./config/db');
const { getJwtSecret } = require('./utils/generateToken');
const { apiLimiter } = require('./middleware/rateLimiters');
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const postRoutes = require('./routes/postRoutes');
const userRoutes = require('./routes/userRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const messageRoutes = require('./routes/messageRoutes');
const initializeSocket = require('./socket');

const app = express();

if (process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

// Security headers (allow cross-origin media loading for uploaded images)
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

function getAllowedCorsOrigins() {
  const configured = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (configured.length > 0) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    return [];
  }

  return ['http://localhost:5173', 'http://127.0.0.1:5173'];
}

app.use(
  cors({
    origin(origin, callback) {
      // Allow requests without an Origin header (CLI, curl, same-origin server calls)
      if (!origin) {
        return callback(null, true);
      }
      const allowedOrigins = getAllowedCorsOrigins();
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('CORS_NOT_ALLOWED'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// Bounded body parsers to mitigate payload DoS
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

// General API rate limit
app.use('/api', apiLimiter);

// Legacy locally stored files (pre-Cloudinary). New uploads are served from Cloudinary.
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Health check route to confirm the server is running.
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Swish backend is running',
  });
});

// Auth API
app.use('/api/auth', authRoutes);

// Admin API (strictly restricted to verified administrators)
app.use('/api/admin', adminRoutes);

// Posts API
app.use('/api/posts', postRoutes);

// Users API
app.use('/api/users', userRoutes);

// Notifications API
app.use('/api/notifications', notificationRoutes);

// Direct messages API
app.use('/api/messages', messageRoutes);

// Fallback for unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
  });
});

// Global error handler (never leaks stack traces or internal details to clients)
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON request body',
    });
  }

  if (err && err.message === 'CORS_NOT_ALLOWED') {
    return res.status(403).json({
      success: false,
      message: 'Cross-origin request denied by CORS policy',
    });
  }

  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ success: false, message: 'Image must be 5 MB or smaller' });
  }

  if (err && err.code === 'CLOUDINARY_NOT_CONFIGURED') {
    return res.status(503).json({ success: false, message: 'Image uploads are temporarily unavailable' });
  }

  if (err && (err.name === 'CastError' || err.name === 'ValidationError')) {
    return res.status(400).json({
      success: false,
      message: 'Invalid request data',
    });
  }

  console.error('SERVER ERROR:', err && err.stack ? err.stack : err);
  return res.status(500).json({
    success: false,
    message: 'Something went wrong on the server',
  });
});

async function startServer() {
  const secret = getJwtSecret();
  if (secret.length < 32) {
    console.warn('[security] JWT_SECRET is shorter than 32 characters; use a strong random secret in production.');
  }

  await connectDB();

  const PORT = process.env.PORT || 5000;
  const server = http.createServer(app);
  // Live messaging: controllers emit through app.get('io'); REST polling on the client is the fallback.
  app.set('io', initializeSocket(server));
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  });
}

module.exports = app;
