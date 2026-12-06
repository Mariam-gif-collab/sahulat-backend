const { Server } = require('socket.io');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { verifyJwtToken } = require('../utils/jwt');

let ioInstance = null;

function initSocketIO(httpServer, allowedOrigins = []) {
  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins.length > 0 ? allowedOrigins : ['http://localhost:5173', 'http://localhost:3000'],
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // JWT authentication middleware for every Socket.IO handshake
  io.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth && socket.handshake.auth.token;
      const headerAuth = socket.handshake.headers && socket.handshake.headers.authorization;
      let token = null;

      if (typeof authToken === 'string' && authToken.trim()) {
        token = authToken.startsWith('Bearer ') ? authToken.slice(7).trim() : authToken.trim();
      } else if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
        token = headerAuth.slice(7).trim();
      }

      if (!token) {
        return next(new Error('Unauthorized: Missing socket authentication token.'));
      }

      const decoded = verifyJwtToken(token);
      const user = await User.findById(decoded.sub);
      if (!user) {
        return next(new Error('Unauthorized: User not found.'));
      }

      socket.user = user;
      return next();
    } catch (_err) {
      return next(new Error('Unauthorized: Invalid or expired socket token.'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.user._id.toString();
    const joinedRooms = [`user_${userId}`];

    socket.join(`user_${userId}`);

    if (socket.user.role === 'provider') {
      const providerRoom = `provider_${userId}`;
      socket.join(providerRoom);
      joinedRooms.push(providerRoom);
    }

    if (socket.user.role === 'admin') {
      socket.join('admin_room');
      joinedRooms.push('admin_room');
    }

    socket.emit('socket_authenticated', {
      userId,
      role: socket.user.role,
      rooms: joinedRooms,
    });

    socket.on('disconnect', () => {
      // Room memberships are automatically cleaned up by Socket.IO
    });
  });

  ioInstance = io;
  return io;
}

function getIO() {
  return ioInstance;
}

/**
 * Persists a Notification document in MongoDB and emits real-time Socket.IO events
 * when a persistent Socket.IO server is active.
 */
async function createNotification({ recipientId, title, message, bookingId = null }) {
  const notification = await Notification.create({
    recipientId,
    title,
    message,
    bookingId,
    isRead: false,
  });

  if (ioInstance) {
    ioInstance.to(`user_${recipientId.toString()}`).emit('notification', {
      notification,
    });
  }

  return notification;
}

async function emitNewJobAlert({ providerId, booking, title, message }) {
  const notification = await createNotification({
    recipientId: providerId,
    title: title || 'New Job Alert',
    message:
      message ||
      `New booking ${booking.trackingNumber} requested in ${booking.area} for ${booking.slotDate} at ${booking.slotTime}.`,
    bookingId: booking._id,
  });

  if (ioInstance) {
    const payload = {
      bookingId: booking._id,
      trackingNumber: booking.trackingNumber,
      category: booking.category,
      area: booking.area,
      slotDate: booking.slotDate,
      slotTime: booking.slotTime,
      amount: booking.amount,
      status: booking.status,
      notification,
    };
    ioInstance.to(`provider_${providerId.toString()}`).emit('new_job_alert', payload);
    ioInstance.to('admin_room').emit('new_job_alert', payload);
  }

  return notification;
}

async function emitBookingStatusUpdated({
  recipientId,
  customerId,
  providerId,
  booking,
  title,
  message,
}) {
  const notification = await createNotification({
    recipientId,
    title: title || `Booking ${booking.status}`,
    message:
      message ||
      `Booking ${booking.trackingNumber} is now "${booking.status}".`,
    bookingId: booking._id,
  });

  if (ioInstance) {
    const payload = {
      bookingId: booking._id,
      trackingNumber: booking.trackingNumber,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      statusHistory: booking.statusHistory,
      notification,
    };

    if (customerId) {
      ioInstance.to(`user_${customerId.toString()}`).emit('booking_status_updated', payload);
    }
    if (providerId) {
      ioInstance.to(`provider_${providerId.toString()}`).emit('booking_status_updated', payload);
    }
    ioInstance.to('admin_room').emit('booking_status_updated', payload);
  }

  return notification;
}

module.exports = {
  initSocketIO,
  getIO,
  createNotification,
  emitNewJobAlert,
  emitBookingStatusUpdated,
};
