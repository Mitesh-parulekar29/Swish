
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const User = require('./models/User');
const { getJwtSecret } = require('./utils/generateToken');
const Conversation = require('./models/Conversation');

const allowedOrigins = (
  process.env.CLIENT_URL ||
  'http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const userRoom = (userId) => `user:${userId}`;
const conversationRoom = (id) => `conversation:${id}`;

const includesId = (list, id) =>
  (list || []).some((item) => item.equals(id));

const initializeSocket = (httpServer) => {
  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }

        return callback(new Error('Origin not allowed by CORS'));
      },
      methods: ['GET', 'POST'],
    },
  });

  // Authenticate every socket connection using JWT.
  io.use(async (socket, next) => {
    try {
      let token =
        socket.handshake.auth?.token ||
        socket.handshake.headers.authorization;

      if (typeof token !== 'string') {
        return next(new Error('Authentication required'));
      }

      token = token.replace(/^Bearer\s+/i, '').trim();

      if (!token) {
        return next(new Error('Authentication token missing'));
      }

      const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });

      if (!decoded.id || !mongoose.Types.ObjectId.isValid(decoded.id)) {
        return next(new Error('Invalid authentication token'));
      }

      const user = await User.findById(decoded.id).select(
        '_id username isSuspended isVerified tokenVersion'
      );

      if (!user) {
        return next(new Error('User not found'));
      }

      const decodedVersion = Number.isInteger(decoded.tv) ? decoded.tv : 0;
      if (decodedVersion !== (user.tokenVersion || 0)) {
        return next(new Error('Session is no longer valid'));
      }

      if (!user.isVerified) {
        return next(new Error('Account not verified'));
      }

      if (user.isSuspended) {
        return next(new Error('Account suspended'));
      }

      socket.userId = user._id.toString();
      socket.username = user.username;

      return next();
    } catch (error) {
      console.error('Socket authentication error:', error.message);
      return next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.username}`);

    // Each user automatically joins their own private room.
    socket.join(userRoom(socket.userId));

    // Join a conversation only after verifying membership
    // and ensuring neither participant has blocked the other.
    socket.on('conversation:join', async (payload = {}, callback) => {
      try {
        const conversationId = payload.conversationId;

        if (!mongoose.Types.ObjectId.isValid(conversationId)) {
          return callback?.({
            success: false,
            message: 'Invalid conversation ID',
          });
        }

        const conversation = await Conversation.findOne({
          _id: conversationId,
          participants: socket.userId,
        }).select('participants');

        if (!conversation) {
          return callback?.({
            success: false,
            message: 'Conversation not found',
          });
        }

        const otherUserId = conversation.participants.find(
          (id) => id.toString() !== socket.userId
        );

        const users = await User.find({
          _id: { $in: [socket.userId, otherUserId] },
        }).select('_id blockedUsers isSuspended');

        const currentUser = users.find(
          (user) => user._id.toString() === socket.userId
        );

        const otherUser = users.find(
          (user) => user._id.toString() === otherUserId.toString()
        );

        if (
          !currentUser ||
          !otherUser ||
          currentUser.isSuspended ||
          otherUser.isSuspended ||
          includesId(currentUser.blockedUsers, otherUserId) ||
          includesId(otherUser.blockedUsers, socket.userId)
        ) {
          return callback?.({
            success: false,
            message: 'You cannot access this conversation',
          });
        }

        socket.join(conversationRoom(conversationId));

        return callback?.({
          success: true,
          message: 'Joined conversation successfully',
        });
      } catch (error) {
        console.error('Conversation join error:', error);

        return callback?.({
          success: false,
          message: 'Unable to join conversation',
        });
      }
    });

    // Leave a conversation room.
    socket.on('conversation:leave', (payload = {}) => {
      const conversationId = payload.conversationId;

      if (
        mongoose.Types.ObjectId.isValid(conversationId) &&
        socket.rooms.has(conversationRoom(conversationId))
      ) {
        socket.leave(conversationRoom(conversationId));
      }
    });

    // Notify other members when this user starts typing.
    socket.on('typing:start', (payload = {}) => {
      const conversationId = payload.conversationId;
      const room = conversationRoom(conversationId);

      if (
        !mongoose.Types.ObjectId.isValid(conversationId) ||
        !socket.rooms.has(room)
      ) {
        return;
      }

      socket.to(room).emit('typing:update', {
        conversationId,
        userId: socket.userId,
        username: socket.username,
        isTyping: true,
      });
    });

    // Notify other members when this user stops typing.
    socket.on('typing:stop', (payload = {}) => {
      const conversationId = payload.conversationId;
      const room = conversationRoom(conversationId);

      if (
        !mongoose.Types.ObjectId.isValid(conversationId) ||
        !socket.rooms.has(room)
      ) {
        return;
      }

      socket.to(room).emit('typing:update', {
        conversationId,
        userId: socket.userId,
        username: socket.username,
        isTyping: false,
      });
    });

    socket.on('disconnect', (reason) => {
      console.log(
        `User disconnected: ${socket.username} (${reason})`
      );
    });
  });

  return io;
};

module.exports = initializeSocket;
