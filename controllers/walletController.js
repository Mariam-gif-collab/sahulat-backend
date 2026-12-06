const crypto = require('crypto');
const Booking = require('../models/Booking');
const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const { emitBookingStatusUpdated, createNotification } = require('../sockets/socketHandler');
const { isNonEmptyString, isValidObjectId } = require('../utils/validators');

function generateReceiptCode() {
  return `RCPT-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

exports.getWallet = async (req, res, next) => {
  try {
    const transactions = await WalletTransaction.find({ userId: req.user._id })
      .populate('bookingId', 'trackingNumber category area slotDate slotTime status')
      .sort({ createdAt: -1 })
      .limit(50);

    return res.status(200).json({
      success: true,
      walletBalance: req.user.walletBalance,
      transactions,
    });
  } catch (err) {
    return next(err);
  }
};

exports.payForBooking = async (req, res, next) => {
  try {
    const idempotencyKey = req.get('Idempotency-Key');
    const { bookingId } = req.body || {};

    if (!isNonEmptyString(idempotencyKey) || idempotencyKey.trim().length < 8 || idempotencyKey.trim().length > 128) {
      return res.status(400).json({
        success: false,
        message: 'A valid Idempotency-Key header (8-128 characters) is required.',
      });
    }

    if (!isValidObjectId(bookingId)) {
      return res.status(400).json({
        success: false,
        message: 'A valid bookingId is required.',
      });
    }

    const cleanKey = idempotencyKey.trim();

    // 1. Check for existing transaction with this Idempotency-Key
    const existingTx = await WalletTransaction.findOne({ idempotencyKey: cleanKey });
    if (existingTx) {
      if (
        existingTx.userId.toString() !== req.user._id.toString() ||
        (existingTx.bookingId && existingTx.bookingId.toString() !== bookingId)
      ) {
        return res.status(409).json({
          success: false,
          message: 'Idempotency-Key conflict: key was already used for a different request.',
        });
      }

      const existingBooking = await Booking.findById(bookingId)
        .populate('serviceId', 'title category')
        .populate('providerId', 'name area');

      return res.status(200).json({
        success: true,
        idempotentReplay: true,
        message: 'Payment already processed (idempotent replay).',
        transaction: existingTx,
        booking: existingBooking,
        walletBalance: req.user.walletBalance,
      });
    }

    // 2. Load booking and enforce ownership & eligibility
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (booking.customerId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only pay for your own bookings.',
      });
    }

    if (booking.status === 'Cancelled') {
      return res.status(400).json({
        success: false,
        message: 'Cannot pay for a cancelled booking.',
      });
    }

    if (booking.paymentStatus === 'Paid') {
      return res.status(409).json({
        success: false,
        message: 'This booking has already been paid.',
      });
    }

    // 3. Atomic conditional debit from customer wallet
    const debitedCustomer = await User.findOneAndUpdate(
      { _id: req.user._id, walletBalance: { $gte: booking.amount } },
      { $inc: { walletBalance: -booking.amount } },
      { new: true }
    );

    if (!debitedCustomer) {
      return res.status(400).json({
        success: false,
        message: `Insufficient Sahulat Wallet balance. Required: PKR ${booking.amount}, Available: PKR ${req.user.walletBalance}.`,
      });
    }

    // 4. Record debit transaction (protected by unique idempotencyKey index)
    let customerTx;
    try {
      customerTx = await WalletTransaction.create({
        idempotencyKey: cleanKey,
        userId: req.user._id,
        bookingId: booking._id,
        amount: booking.amount,
        type: 'debit',
        receiptCode: generateReceiptCode(),
        status: 'completed',
        description: `Payment for booking ${booking.trackingNumber}`,
      });
    } catch (txError) {
      // Compensate atomic debit if concurrent request raced on the same idempotencyKey
      await User.findByIdAndUpdate(req.user._id, {
        $inc: { walletBalance: booking.amount },
      });

      if (txError.code === 11000) {
        const racedTx = await WalletTransaction.findOne({ idempotencyKey: cleanKey });
        const refreshedUser = await User.findById(req.user._id);
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          message: 'Payment already processed (concurrent idempotent replay).',
          transaction: racedTx,
          booking,
          walletBalance: refreshedUser ? refreshedUser.walletBalance : req.user.walletBalance,
        });
      }
      throw txError;
    }

    // 5. Credit provider wallet & mark booking as Paid
    await User.findByIdAndUpdate(booking.providerId, {
      $inc: { walletBalance: booking.amount },
    });

    await WalletTransaction.create({
      idempotencyKey: `provider-credit:${cleanKey}`,
      userId: booking.providerId,
      bookingId: booking._id,
      amount: booking.amount,
      type: 'credit',
      receiptCode: generateReceiptCode(),
      status: 'completed',
      description: `Payout received for booking ${booking.trackingNumber}`,
    });

    booking.paymentStatus = 'Paid';
    await booking.save();

    await emitBookingStatusUpdated({
      recipientId: booking.providerId,
      customerId: booking.customerId,
      providerId: booking.providerId,
      booking,
      title: 'Wallet Payment Received',
      message: `PKR ${booking.amount} paid via Sahulat Wallet for ${booking.trackingNumber} (Receipt: ${customerTx.receiptCode}).`,
    });

    const populatedBooking = await Booking.findById(booking._id)
      .populate('serviceId', 'title category basePrice')
      .populate('providerId', 'name area providerProfile.verificationStatus')
      .populate('customerId', 'name area');

    return res.status(200).json({
      success: true,
      idempotentReplay: false,
      message: 'Payment completed via Sahulat Wallet.',
      transaction: customerTx,
      booking: populatedBooking,
      walletBalance: debitedCustomer.walletBalance,
    });
  } catch (err) {
    return next(err);
  }
};

exports.topUpWallet = async (req, res, next) => {
  try {
    const { amount } = req.body || {};
    const parsedAmount = Number(amount);

    if (Number.isNaN(parsedAmount) || parsedAmount < 100 || parsedAmount > 100000) {
      return res.status(400).json({
        success: false,
        message: 'Top-up amount must be between PKR 100 and PKR 100,000.',
      });
    }

    const headerKey = req.get('Idempotency-Key');
    const idempotencyKey = isNonEmptyString(headerKey)
      ? `topup:${req.user._id.toString()}:${headerKey.trim()}`
      : `topup:${req.user._id.toString()}:${crypto.randomUUID()}`;

    const existingTx = await WalletTransaction.findOne({ idempotencyKey });
    if (existingTx) {
      return res.status(200).json({
        success: true,
        idempotentReplay: true,
        message: 'Wallet top-up already processed.',
        transaction: existingTx,
        walletBalance: req.user.walletBalance,
      });
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $inc: { walletBalance: parsedAmount } },
      { new: true }
    );

    const tx = await WalletTransaction.create({
      idempotencyKey,
      userId: req.user._id,
      bookingId: null,
      amount: parsedAmount,
      type: 'credit',
      receiptCode: generateReceiptCode(),
      status: 'completed',
      description: `Sahulat Wallet top-up of PKR ${parsedAmount}`,
    });

    await createNotification({
      recipientId: req.user._id,
      title: 'Wallet Topped Up',
      message: `PKR ${parsedAmount} added to your Sahulat Wallet. New balance: PKR ${updatedUser.walletBalance}.`,
    });

    return res.status(200).json({
      success: true,
      message: 'Wallet topped up successfully.',
      transaction: tx,
      walletBalance: updatedUser.walletBalance,
    });
  } catch (err) {
    return next(err);
  }
};

exports.getBookingReceipt = async (req, res, next) => {
  try {
    const { bookingId } = req.params;
    if (!isValidObjectId(bookingId)) {
      return res.status(400).json({ success: false, message: 'Invalid bookingId.' });
    }

    const booking = await Booking.findById(bookingId)
      .populate('serviceId', 'title category basePrice')
      .populate('customerId', 'name email area')
      .populate('providerId', 'name area providerProfile.verificationStatus');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const userId = req.user._id.toString();
    const isAuthorized =
      booking.customerId._id.toString() === userId ||
      booking.providerId._id.toString() === userId ||
      req.user.role === 'admin';

    if (!isAuthorized) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You cannot access this receipt.',
      });
    }

    const transaction = await WalletTransaction.findOne({
      bookingId: booking._id,
      type: 'debit',
      status: 'completed',
    });

    return res.status(200).json({
      success: true,
      receipt: {
        trackingNumber: booking.trackingNumber,
        receiptCode: transaction ? transaction.receiptCode : null,
        paymentStatus: booking.paymentStatus,
        amount: booking.amount,
        paidAt: transaction ? transaction.createdAt : null,
        slotDate: booking.slotDate,
        slotTime: booking.slotTime,
        area: booking.area,
        service: booking.serviceId,
        customer: booking.customerId,
        provider: booking.providerId,
      },
    });
  } catch (err) {
    return next(err);
  }
};
