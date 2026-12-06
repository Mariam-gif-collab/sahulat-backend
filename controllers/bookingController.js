const Booking = require('../models/Booking');
const { BOOKING_STATUSES, VALID_STATUS_TRANSITIONS } = require('../models/Booking');
const Service = require('../models/Service');
const User = require('../models/User');
const { emitNewJobAlert, emitBookingStatusUpdated } = require('../sockets/socketHandler');
const {
  isNonEmptyString,
  isValidObjectId,
  isValidDateString,
  parseTimeToMinutes,
  escapeRegex,
} = require('../utils/validators');

exports.createBooking = async (req, res, next) => {
  try {
    const { serviceId, slotDate, slotTime, address, area, note } = req.body || {};

    if (!isValidObjectId(serviceId)) {
      return res.status(400).json({ success: false, message: 'Valid serviceId is required.' });
    }
    if (!isValidDateString(slotDate)) {
      return res.status(400).json({
        success: false,
        message: 'slotDate is required in YYYY-MM-DD format.',
      });
    }
    const requestedMins = parseTimeToMinutes(slotTime);
    if (requestedMins === null) {
      return res.status(400).json({
        success: false,
        message: 'slotTime is required in HH:mm (24-hour) format.',
      });
    }
    if (!isNonEmptyString(address)) {
      return res.status(400).json({ success: false, message: 'Service address is required.' });
    }

    const service = await Service.findById(serviceId);
    if (!service || !service.isActive) {
      return res.status(404).json({ success: false, message: 'Service not found or inactive.' });
    }

    const provider = await User.findById(service.providerId);
    if (!provider || provider.role !== 'provider') {
      return res.status(404).json({ success: false, message: 'Assigned provider not found.' });
    }

    if (provider.providerProfile?.verificationStatus !== 'verified') {
      return res.status(400).json({
        success: false,
        message: 'This provider is not currently verified for bookings.',
      });
    }

    if (provider._id.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You cannot book your own service.',
      });
    }

    // Validate against provider availability schedule if configured
    const activeSlots = (provider.providerProfile?.availabilitySlots || []).filter(
      (s) => s.isActive
    );
    if (activeSlots.length > 0) {
      const requestedDay = new Date(`${slotDate.trim()}T00:00:00Z`).getUTCDay();
      const withinAvailability = activeSlots.some((slot) => {
        const dayMatch = slot.date ? slot.date === slotDate.trim() : slot.dayOfWeek === requestedDay;
        const startMins = parseTimeToMinutes(slot.startTime);
        const endMins = parseTimeToMinutes(slot.endTime);
        return (
          dayMatch &&
          startMins !== null &&
          endMins !== null &&
          requestedMins >= startMins &&
          requestedMins < endMins
        );
      });

      if (!withinAvailability) {
        return res.status(409).json({
          success: false,
          message: 'Provider is unavailable at the selected date and time slot.',
        });
      }
    }

    // Prevent double-booking the same provider slot
    const conflictingBooking = await Booking.findOne({
      providerId: provider._id,
      slotDate: slotDate.trim(),
      slotTime: slotTime.trim(),
      status: { $ne: 'Cancelled' },
    });

    if (conflictingBooking) {
      return res.status(409).json({
        success: false,
        message: 'This time slot is already booked for the provider. Please choose another slot.',
      });
    }

    const booking = await Booking.create({
      customerId: req.user._id,
      providerId: provider._id,
      serviceId: service._id,
      category: service.category,
      area: isNonEmptyString(area) ? area.trim() : service.area,
      address: address.trim(),
      slotDate: slotDate.trim(),
      slotTime: slotTime.trim(),
      amount: service.basePrice,
      status: 'Requested',
      paymentStatus: 'Unpaid',
      statusHistory: [
        {
          status: 'Requested',
          updatedBy: req.user._id,
          note: isNonEmptyString(note) ? note.trim() : 'Booking requested by customer',
          changedAt: new Date(),
        },
      ],
    });

    await emitNewJobAlert({
      providerId: provider._id,
      booking,
    });

    const populated = await Booking.findById(booking._id)
      .populate('serviceId', 'title category basePrice area')
      .populate('providerId', 'name area providerProfile.verificationStatus providerProfile.ratingAvg')
      .populate('customerId', 'name area');

    return res.status(201).json({
      success: true,
      message: 'Booking created successfully.',
      booking: populated,
    });
  } catch (err) {
    return next(err);
  }
};

exports.getBookings = async (req, res, next) => {
  try {
    const { status, category, area, search } = req.query;
    const query = {};

    if (req.user.role === 'customer') {
      query.customerId = req.user._id;
    } else if (req.user.role === 'provider') {
      query.providerId = req.user._id;
    }

    if (isNonEmptyString(status) && BOOKING_STATUSES.includes(status)) {
      query.status = status;
    }
    if (isNonEmptyString(category) && ['Home', 'Health'].includes(category)) {
      query.category = category;
    }
    if (isNonEmptyString(area)) {
      query.area = new RegExp(`^${escapeRegex(area.trim())}$`, 'i');
    }
    if (isNonEmptyString(search)) {
      const safeSearch = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [
        { trackingNumber: safeSearch },
        { area: safeSearch },
      ];
    }

    const bookings = await Booking.find(query)
      .populate('serviceId', 'title category basePrice')
      .populate('customerId', 'name email area')
      .populate('providerId', 'name email area providerProfile.verificationStatus providerProfile.ratingAvg')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (err) {
    return next(err);
  }
};

exports.getBookingById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' });
    }

    const booking = await Booking.findById(id)
      .populate('serviceId', 'title category basePrice area description')
      .populate('customerId', 'name email area')
      .populate('providerId', 'name email area providerProfile.verificationStatus providerProfile.ratingAvg')
      .populate('statusHistory.updatedBy', 'name role');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const userId = req.user._id.toString();
    const isOwner =
      booking.customerId._id.toString() === userId ||
      booking.providerId._id.toString() === userId ||
      req.user.role === 'admin';

    if (!isOwner) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not have permission to view this booking.',
      });
    }

    return res.status(200).json({
      success: true,
      booking,
    });
  } catch (err) {
    return next(err);
  }
};

exports.trackBookingPublic = async (req, res, next) => {
  try {
    const { trackingNumber } = req.params;
    if (!isNonEmptyString(trackingNumber) || !/^SH-\d{4}-\d{4,}$/i.test(trackingNumber.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid tracking number format. Expected format: SH-2026-0001.',
      });
    }

    const booking = await Booking.findOne({
      trackingNumber: trackingNumber.trim().toUpperCase(),
    })
      .populate('serviceId', 'title category')
      .populate('providerId', 'name providerProfile.verificationStatus');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'No booking found for this tracking number.',
      });
    }

    // Limited public tracking payload: strictly omits customer PII (name, email, exact street address)
    return res.status(200).json({
      success: true,
      tracking: {
        trackingNumber: booking.trackingNumber,
        status: booking.status,
        category: booking.category,
        area: booking.area,
        slotDate: booking.slotDate,
        slotTime: booking.slotTime,
        paymentStatus: booking.paymentStatus,
        serviceTitle: booking.serviceId ? booking.serviceId.title : null,
        providerName: booking.providerId ? booking.providerId.name : null,
        providerVerified:
          booking.providerId?.providerProfile?.verificationStatus === 'verified',
        statusHistory: booking.statusHistory.map((entry) => ({
          status: entry.status,
          note: entry.note,
          changedAt: entry.changedAt,
        })),
        updatedAt: booking.updatedAt,
      },
    });
  } catch (err) {
    return next(err);
  }
};

exports.updateBookingStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status: nextStatus, note } = req.body || {};

    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID.' });
    }

    if (!BOOKING_STATUSES.includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed values: ${BOOKING_STATUSES.join(', ')}.`,
      });
    }

    const booking = await Booking.findById(id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const userId = req.user._id.toString();
    const isCustomer = booking.customerId.toString() === userId;
    const isProvider = booking.providerId.toString() === userId;
    const isAdmin = req.user.role === 'admin';

    if (!isCustomer && !isProvider && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not have permission to update this booking.',
      });
    }

    const allowedNext = VALID_STATUS_TRANSITIONS[booking.status] || [];
    if (!allowedNext.includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status transition from "${booking.status}" to "${nextStatus}".`,
      });
    }

    // Role-based transition permissions
    if (isCustomer && !isAdmin) {
      if (nextStatus !== 'Cancelled') {
        return res.status(403).json({
          success: false,
          message: 'Customers can only cancel eligible bookings.',
        });
      }
    }

    if (nextStatus === 'Cancelled' && !isAdmin && booking.status === 'On the way') {
      return res.status(403).json({
        success: false,
        message: 'Only an admin can cancel a booking once the provider is on the way.',
      });
    }

    booking.status = nextStatus;
    booking.statusHistory.push({
      status: nextStatus,
      updatedBy: req.user._id,
      note: isNonEmptyString(note) ? note.trim() : `Status changed to ${nextStatus}`,
      changedAt: new Date(),
    });

    await booking.save();

    // Notify counterpart in real-time + MongoDB
    const notifyRecipientId = isCustomer ? booking.providerId : booking.customerId;
    await emitBookingStatusUpdated({
      recipientId: notifyRecipientId,
      customerId: booking.customerId,
      providerId: booking.providerId,
      booking,
      title: `Booking ${nextStatus}`,
      message: `Booking ${booking.trackingNumber} status updated to "${nextStatus}".`,
    });

    const populated = await Booking.findById(booking._id)
      .populate('serviceId', 'title category basePrice')
      .populate('customerId', 'name area')
      .populate('providerId', 'name area providerProfile.verificationStatus')
      .populate('statusHistory.updatedBy', 'name role');

    return res.status(200).json({
      success: true,
      message: `Booking status updated to "${nextStatus}".`,
      booking: populated,
    });
  } catch (err) {
    return next(err);
  }
};
