const mongoose = require('mongoose');
const User = require('./User');

const reviewSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      unique: true,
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
    rating: {
      type: Number,
      required: [true, 'Rating is required'],
      min: [1, 'Rating must be between 1 and 5'],
      max: [5, 'Rating must be between 1 and 5'],
    },
    comment: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

reviewSchema.index({ providerId: 1, createdAt: -1 });

reviewSchema.statics.recalculateProviderRating = async function (providerId) {
  const stats = await this.aggregate([
    { $match: { providerId: new mongoose.Types.ObjectId(providerId) } },
    {
      $group: {
        _id: '$providerId',
        avgRating: { $avg: '$rating' },
        count: { $sum: 1 },
      },
    },
  ]);

  if (stats.length > 0) {
    await User.findByIdAndUpdate(providerId, {
      'providerProfile.ratingAvg': Math.round(stats[0].avgRating * 100) / 100,
      'providerProfile.ratingCount': stats[0].count,
    });
  } else {
    await User.findByIdAndUpdate(providerId, {
      'providerProfile.ratingAvg': 0,
      'providerProfile.ratingCount': 0,
    });
  }
};

reviewSchema.post('save', async function () {
  await this.constructor.recalculateProviderRating(this.providerId);
});

reviewSchema.post('findOneAndDelete', async function (doc) {
  if (doc) {
    await doc.constructor.recalculateProviderRating(doc.providerId);
  }
});

module.exports = mongoose.model('Review', reviewSchema);
