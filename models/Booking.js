const mongoose = require('mongoose');
const Counter = require('./Counter');

const BOOKING_STATUSES = [
  'Requested',
  'Accepted',
  'On the way',
  'In Progress',
  'Completed',
  'Cancelled',
];

const VALID_STATUS_TRANSITIONS = {
  Requested: ['Accepted', 'Cancelled'],
  Accepted: ['On the way', 'Cancelled'],
  'On the way': ['In Progress', 'Cancelled'],
  'In Progress': ['Completed'],
  Completed: [],
  Cancelled: [],
};

const statusHistoryEntrySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      required: true,
      immutable: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
      immutable: true,
    },
    changedAt: {
      type: Date,
      default: Date.now,
      required: true,
      immutable: true,
    },
  },
  { _id: true }
);

function cloneHistory(history = []) {
  return history.map((entry) => ({
    _id: entry._id ? entry._id.toString() : undefined,
    status: entry.status,
    updatedBy: entry.updatedBy ? entry.updatedBy.toString() : '',
    note: entry.note || '',
    changedAt: entry.changedAt ? new Date(entry.changedAt).getTime() : 0,
  }));
}

const bookingSchema = new mongoose.Schema(
  {
    trackingNumber: {
      type: String,
      unique: true,
      trim: true,
      immutable: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    category: {
      type: String,
      enum: ['Home', 'Health'],
      required: true,
    },
    area: {
      type: String,
      required: true,
      trim: true,
    },
    address: {
      type: String,
      required: [true, 'Service address is required'],
      trim: true,
      maxlength: 400,
    },
    slotDate: {
      type: String,
      required: [true, 'Slot date is required'],
      trim: true,
    },
    slotTime: {
      type: String,
      required: [true, 'Slot time is required'],
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: [1, 'Booking amount must be greater than 0'],
    },
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      default: 'Requested',
    },
    paymentStatus: {
      type: String,
      enum: ['Unpaid', 'Paid'],
      default: 'Unpaid',
    },
    statusHistory: {
      type: [statusHistoryEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

bookingSchema.index({ customerId: 1, createdAt: -1 });
bookingSchema.index({ providerId: 1, slotDate: 1, slotTime: 1 });
bookingSchema.index({ status: 1, category: 1, area: 1 });

// Track initial statusHistory snapshot when loaded from MongoDB
bookingSchema.post('init', function (doc) {
  doc.$locals.originalStatusHistory = cloneHistory(doc.statusHistory);
});

bookingSchema.post('save', function (doc) {
  doc.$locals.originalStatusHistory = cloneHistory(doc.statusHistory);
});

// Generate sequential trackingNumber (SH-2026-0001) before validation
bookingSchema.pre('validate', async function (next) {
  if (this.isNew && !this.trackingNumber) {
    try {
      const seq = await Counter.getNextSequence('booking_2026');
      this.trackingNumber = `SH-2026-${String(seq).padStart(4, '0')}`;
    } catch (err) {
      return next(err);
    }
  }
  return next();
});

// Append-only guard on document.save()
bookingSchema.pre('save', function (next) {
  if (!this.isNew && this.isModified('statusHistory')) {
    const original = this.$locals.originalStatusHistory || [];
    const current = cloneHistory(this.statusHistory || []);

    if (current.length < original.length) {
      return next(
        new Error('statusHistory is append-only: existing entries cannot be deleted.')
      );
    }

    for (let i = 0; i < original.length; i += 1) {
      const orig = original[i];
      const curr = current[i];
      if (
        orig.status !== curr.status ||
        orig.updatedBy !== curr.updatedBy ||
        orig.note !== curr.note ||
        orig.changedAt !== curr.changedAt
      ) {
        return next(
          new Error('statusHistory is append-only: existing entries cannot be edited.')
        );
      }
    }
  }
  return next();
});

// Append-only guard on query-level updates (findOneAndUpdate, updateOne, updateMany)
function guardQueryStatusHistoryMutation(next) {
  const update = this.getUpdate() || {};

  const forbiddenOps = ['$unset', '$pull', '$pop', '$pullAll'];
  for (const op of forbiddenOps) {
    if (update[op] && Object.keys(update[op]).some((k) => k.startsWith('statusHistory'))) {
      return next(
        new Error(`statusHistory is append-only: ${op} is forbidden on statusHistory.`)
      );
    }
  }

  if (update.statusHistory !== undefined) {
    return next(
      new Error('statusHistory is append-only: direct replacement is forbidden.')
    );
  }

  if (
    update.$set &&
    Object.keys(update.$set).some((k) => k === 'statusHistory' || k.startsWith('statusHistory.'))
  ) {
    return next(
      new Error('statusHistory is append-only: modifying existing entries via $set is forbidden.')
    );
  }

  return next();
}

bookingSchema.pre('findOneAndUpdate', guardQueryStatusHistoryMutation);
bookingSchema.pre('updateOne', guardQueryStatusHistoryMutation);
bookingSchema.pre('updateMany', guardQueryStatusHistoryMutation);
bookingSchema.pre('replaceOne', guardQueryStatusHistoryMutation);

const Booking = mongoose.model('Booking', bookingSchema);

module.exports = Booking;
module.exports.BOOKING_STATUSES = BOOKING_STATUSES;
module.exports.VALID_STATUS_TRANSITIONS = VALID_STATUS_TRANSITIONS;
