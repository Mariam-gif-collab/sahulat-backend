const mongoose = require('mongoose');

const walletTransactionSchema = new mongoose.Schema(
  {
    idempotencyKey: {
      type: String,
      required: [true, 'Idempotency key is required'],
      unique: true,
      trim: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      default: null,
    },
    amount: {
      type: Number,
      required: true,
      min: [1, 'Transaction amount must be positive'],
    },
    type: {
      type: String,
      enum: ['debit', 'credit'],
      required: true,
    },
    receiptCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['pending', 'completed', 'failed'],
      default: 'completed',
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

walletTransactionSchema.index({ userId: 1, createdAt: -1 });
walletTransactionSchema.index({ bookingId: 1 });

module.exports = mongoose.model('WalletTransaction', walletTransactionSchema);
