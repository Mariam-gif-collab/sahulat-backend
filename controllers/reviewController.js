const Booking = require('../models/Booking');
const Review = require('../models/Review');
const User = require('../models/User');
const { isNonEmptyString, isValidObjectId } = require('../utils/validators');

exports.createReview = async (req, res, next) => {
  try {
    const { bookingId, rating, comment } = req.body || {};

    if (!isValidObjectId(bookingId)) {
      return res.status(400).json({ success: false, message: 'Valid bookingId is required.' });
    }

    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({
        success: false,
        message: 'Rating must be an integer between 1 and 5.',
      });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (booking.customerId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only review your own completed bookings.',
      });
    }

    if (booking.status !== 'Completed') {
      return res.status(400).json({
        success: false,
        message: 'Reviews can only be submitted once a booking is Completed.',
      });
    }

    const existingReview = await Review.findOne({ bookingId: booking._id });
    if (existingReview) {
      return res.status(409).json({
        success: false,
        message: 'You have already submitted a review for this booking.',
      });
    }

    const review = await Review.create({
      bookingId: booking._id,
      customerId: req.user._id,
      providerId: booking.providerId,
      serviceId: booking.serviceId,
      rating: numericRating,
      comment: isNonEmptyString(comment) ? comment.trim() : '',
    });

    const updatedProvider = await User.findById(booking.providerId).select(
      'providerProfile.ratingAvg providerProfile.ratingCount'
    );

    return res.status(201).json({
      success: true,
      message: 'Review submitted successfully.',
      review,
      providerRating: {
        ratingAvg: updatedProvider?.providerProfile?.ratingAvg || numericRating,
        ratingCount: updatedProvider?.providerProfile?.ratingCount || 1,
      },
    });
  } catch (err) {
    return next(err);
  }
};

exports.getProviderReviews = async (req, res, next) => {
  try {
    const { providerId } = req.params;
    if (!isValidObjectId(providerId)) {
      return res.status(400).json({ success: false, message: 'Invalid providerId.' });
    }

    const [provider, reviews] = await Promise.all([
      User.findOne({ _id: providerId, role: 'provider' }).select(
        'name providerProfile.ratingAvg providerProfile.ratingCount'
      ),
      Review.find({ providerId })
        .populate('customerId', 'name area')
        .populate('serviceId', 'title category')
        .sort({ createdAt: -1 }),
    ]);

    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider not found.' });
    }

    return res.status(200).json({
      success: true,
      ratingAvg: provider.providerProfile?.ratingAvg || 0,
      ratingCount: provider.providerProfile?.ratingCount || 0,
      reviews,
    });
  } catch (err) {
    return next(err);
  }
};
