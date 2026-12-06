const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Service title is required'],
      trim: true,
      minlength: 3,
      maxlength: 120,
    },
    category: {
      type: String,
      enum: ['Home', 'Health'],
      required: [true, 'Service category must be Home or Health'],
    },
    description: {
      type: String,
      required: [true, 'Service description is required'],
      trim: true,
      maxlength: 1500,
    },
    basePrice: {
      type: Number,
      required: [true, 'Base price is required'],
      min: [1, 'Base price must be greater than 0'],
    },
    area: {
      type: String,
      required: [true, 'Service area is required'],
      trim: true,
    },
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Provider reference is required'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

serviceSchema.index({ category: 1, area: 1, isActive: 1 });
serviceSchema.index({ providerId: 1 });

module.exports = mongoose.model('Service', serviceSchema);
