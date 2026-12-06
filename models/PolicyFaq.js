const mongoose = require('mongoose');

const policyFaqSchema = new mongoose.Schema(
  {
    question: {
      type: String,
      required: [true, 'Question is required'],
      trim: true,
      maxlength: 300,
    },
    answer: {
      type: String,
      required: [true, 'Answer is required'],
      trim: true,
      maxlength: 2000,
    },
    category: {
      type: String,
      enum: ['General', 'Booking', 'Wallet', 'Provider', 'Safety'],
      required: [true, 'FAQ category is required'],
    },
  },
  {
    timestamps: true,
  }
);

policyFaqSchema.index({ category: 1 });

module.exports = mongoose.model('PolicyFaq', policyFaqSchema);
