const User = require('../models/User');
const Service = require('../models/Service');
const Review = require('../models/Review');
const Booking = require('../models/Booking');
const { uploadDocument } = require('../config/cloudinary');
const { createNotification } = require('../sockets/socketHandler');
const {
  isNonEmptyString,
  isValidObjectId,
  escapeRegex,
  parseTimeToMinutes,
  isValidDateString,
} = require('../utils/validators');

exports.getProviders = async (req, res, next) => {
  try {
    const { category, area, status, search } = req.query;
    const isAdmin = req.user && req.user.role === 'admin';

    const query = { role: 'provider' };

    if (isAdmin && isNonEmptyString(status)) {
      if (['unverified', 'pending', 'verified', 'rejected'].includes(status)) {
        query['providerProfile.verificationStatus'] = status;
      }
    } else if (!isAdmin) {
      // Non-admin callers only browse verified providers
      query['providerProfile.verificationStatus'] = 'verified';
    }

    if (isNonEmptyString(category) && ['Home', 'Health'].includes(category)) {
      query['providerProfile.category'] = category;
    }

    if (isNonEmptyString(area)) {
      query.area = new RegExp(`^${escapeRegex(area.trim())}$`, 'i');
    }

    if (isNonEmptyString(search)) {
      const safeSearch = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [
        { name: safeSearch },
        { area: safeSearch },
        { 'providerProfile.bio': safeSearch },
      ];
    }

    const projection = isAdmin
      ? '-password'
      : 'name area role providerProfile.category providerProfile.experienceYears providerProfile.bio providerProfile.verificationStatus providerProfile.ratingAvg providerProfile.ratingCount providerProfile.availabilitySlots createdAt';

    const providers = await User.find(query)
      .select(projection)
      .sort({ 'providerProfile.ratingAvg': -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: providers.length,
      providers,
    });
  } catch (err) {
    return next(err);
  }
};

exports.getProviderById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid provider ID.' });
    }

    const isAdminOrSelf =
      req.user && (req.user.role === 'admin' || req.user._id.toString() === id);

    const provider = await User.findOne({ _id: id, role: 'provider' }).select(
      isAdminOrSelf
        ? '-password'
        : 'name area role providerProfile.category providerProfile.experienceYears providerProfile.bio providerProfile.verificationStatus providerProfile.ratingAvg providerProfile.ratingCount providerProfile.availabilitySlots createdAt'
    );

    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider not found.' });
    }

    if (!isAdminOrSelf && provider.providerProfile.verificationStatus !== 'verified') {
      return res.status(404).json({ success: false, message: 'Verified provider not found.' });
    }

    const [services, reviews] = await Promise.all([
      Service.find({ providerId: id, isActive: true }).sort({ createdAt: -1 }),
      Review.find({ providerId: id })
        .populate('customerId', 'name area')
        .populate('serviceId', 'title category')
        .sort({ createdAt: -1 })
        .limit(20),
    ]);

    return res.status(200).json({
      success: true,
      provider,
      services,
      reviews,
    });
  } catch (err) {
    return next(err);
  }
};

exports.onboardProvider = async (req, res, next) => {
  try {
    const { category, experienceYears, bio, area } = req.body || {};

    if (!isNonEmptyString(category) || !['Home', 'Health'].includes(category.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Category is required and must be either "Home" or "Health".',
      });
    }

    const parsedYears = Number(experienceYears);
    if (Number.isNaN(parsedYears) || parsedYears < 0 || parsedYears > 60) {
      return res.status(400).json({
        success: false,
        message: 'Experience years must be a number between 0 and 60.',
      });
    }

    const files = Array.isArray(req.files) ? req.files : [];
    const existingDocs = req.user.providerProfile?.documentUrls || [];
    if (files.length === 0 && existingDocs.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'At least one verification document (CNIC/certificate) is required.',
      });
    }

    const uploadedUrls = [];
    for (const file of files) {
      const uploaded = await uploadDocument(file);
      uploadedUrls.push(uploaded.url);
    }

    if (isNonEmptyString(area)) {
      req.user.area = area.trim();
    }

    req.user.providerProfile.category = category.trim();
    req.user.providerProfile.experienceYears = parsedYears;
    req.user.providerProfile.bio = isNonEmptyString(bio) ? bio.trim() : '';
    req.user.providerProfile.documentUrls =
      uploadedUrls.length > 0 ? uploadedUrls : existingDocs;
    req.user.providerProfile.verificationStatus = 'pending';
    req.user.providerProfile.rejectionReason = '';

    await req.user.save();

    // Notify admins of new pending verification request
    const admins = await User.find({ role: 'admin' }).select('_id');
    await Promise.all(
      admins.map((admin) =>
        createNotification({
          recipientId: admin._id,
          title: 'Provider Verification Pending',
          message: `${req.user.name} submitted onboarding documents for ${req.user.providerProfile.category} services in ${req.user.area}.`,
        })
      )
    );

    return res.status(200).json({
      success: true,
      message: 'Onboarding documents submitted. Your profile is pending admin verification.',
      user: req.user,
    });
  } catch (err) {
    return next(err);
  }
};

exports.updateAvailability = async (req, res, next) => {
  try {
    const { availabilitySlots } = req.body || {};

    if (!Array.isArray(availabilitySlots)) {
      return res.status(400).json({
        success: false,
        message: 'availabilitySlots must be an array.',
      });
    }

    const normalizedSlots = [];

    for (let i = 0; i < availabilitySlots.length; i += 1) {
      const slot = availabilitySlots[i];
      if (!slot || typeof slot !== 'object') {
        return res.status(400).json({
          success: false,
          message: `Invalid slot object at index ${i}.`,
        });
      }

      const dayOfWeek = Number(slot.dayOfWeek);
      if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
        return res.status(400).json({
          success: false,
          message: `Slot ${i + 1}: dayOfWeek must be an integer between 0 (Sun) and 6 (Sat).`,
        });
      }

      const startMins = parseTimeToMinutes(slot.startTime);
      const endMins = parseTimeToMinutes(slot.endTime);
      if (startMins === null || endMins === null || startMins >= endMins) {
        return res.status(400).json({
          success: false,
          message: `Slot ${i + 1}: startTime and endTime must be valid HH:mm values with startTime < endTime.`,
        });
      }

      let normalizedDate = null;
      if (slot.date !== undefined && slot.date !== null && slot.date !== '') {
        if (!isValidDateString(slot.date)) {
          return res.status(400).json({
            success: false,
            message: `Slot ${i + 1}: date must follow YYYY-MM-DD format.`,
          });
        }
        normalizedDate = slot.date.trim();
      }

      const isActive = slot.isActive !== undefined ? Boolean(slot.isActive) : true;

      normalizedSlots.push({
        dayOfWeek,
        date: normalizedDate,
        startTime: slot.startTime.trim(),
        endTime: slot.endTime.trim(),
        isActive,
        _startMins: startMins,
        _endMins: endMins,
      });
    }

    // Check internal overlapping slots on the same day/date
    const activeSlots = normalizedSlots.filter((s) => s.isActive);
    for (let i = 0; i < activeSlots.length; i += 1) {
      for (let j = i + 1; j < activeSlots.length; j += 1) {
        const a = activeSlots[i];
        const b = activeSlots[j];

        const sameBucket =
          (a.date && b.date && a.date === b.date) ||
          (!a.date && !b.date && a.dayOfWeek === b.dayOfWeek);

        if (sameBucket && a._startMins < b._endMins && b._startMins < a._endMins) {
          return res.status(409).json({
            success: false,
            message: `Availability slot conflict detected between ${a.startTime}-${a.endTime} and ${b.startTime}-${b.endTime}.`,
          });
        }
      }
    }

    // Check conflicts against active (non-completed, non-cancelled) bookings
    const activeBookings = await Booking.find({
      providerId: req.user._id,
      status: { $in: ['Requested', 'Accepted', 'On the way', 'In Progress'] },
    }).select('trackingNumber slotDate slotTime');

    for (const booking of activeBookings) {
      const bookingMins = parseTimeToMinutes(booking.slotTime);
      if (bookingMins === null) continue;
      const bookingDay = new Date(`${booking.slotDate}T00:00:00Z`).getUTCDay();

      const hasCoveringSlot = activeSlots.some((slot) => {
        const matchesDayOrDate = slot.date
          ? slot.date === booking.slotDate
          : slot.dayOfWeek === bookingDay;
        return matchesDayOrDate && bookingMins >= slot._startMins && bookingMins < slot._endMins;
      });

      if (activeSlots.length > 0 && !hasCoveringSlot) {
        return res.status(409).json({
          success: false,
          message: `Cannot remove availability covering active booking ${booking.trackingNumber} (${booking.slotDate} at ${booking.slotTime}).`,
        });
      }
    }

    req.user.providerProfile.availabilitySlots = normalizedSlots.map(
      ({ _startMins, _endMins, ...cleanSlot }) => cleanSlot
    );
    await req.user.save();

    return res.status(200).json({
      success: true,
      message: 'Availability schedule updated successfully.',
      availabilitySlots: req.user.providerProfile.availabilitySlots,
    });
  } catch (err) {
    return next(err);
  }
};

exports.verifyProvider = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, rejectionReason } = req.body || {};

    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid provider ID.' });
    }

    if (!['verified', 'rejected'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Verification status must be either "verified" or "rejected".',
      });
    }

    if (status === 'rejected' && !isNonEmptyString(rejectionReason)) {
      return res.status(400).json({
        success: false,
        message: 'A rejectionReason is required when rejecting a provider.',
      });
    }

    const provider = await User.findOne({ _id: id, role: 'provider' });
    if (!provider) {
      return res.status(404).json({ success: false, message: 'Provider not found.' });
    }

    provider.providerProfile.verificationStatus = status;
    provider.providerProfile.rejectionReason =
      status === 'rejected' ? rejectionReason.trim() : '';

    await provider.save();

    await createNotification({
      recipientId: provider._id,
      title:
        status === 'verified'
          ? 'Provider Account Verified'
          : 'Provider Verification Rejected',
      message:
        status === 'verified'
          ? 'Congratulations! Your Sahulat provider profile is now verified and visible to customers.'
          : `Your verification was rejected: ${provider.providerProfile.rejectionReason}`,
    });

    return res.status(200).json({
      success: true,
      message: `Provider marked as ${status}.`,
      provider,
    });
  } catch (err) {
    return next(err);
  }
};
