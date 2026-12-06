const Service = require('../models/Service');
const Booking = require('../models/Booking');
const { isNonEmptyString, isValidObjectId, escapeRegex } = require('../utils/validators');

exports.getServices = async (req, res, next) => {
  try {
    const { category, area, search, providerId, verifiedOnly = 'true' } = req.query;

    const query = { isActive: true };

    if (isNonEmptyString(category) && ['Home', 'Health'].includes(category)) {
      query.category = category;
    }

    if (isNonEmptyString(area)) {
      query.area = new RegExp(`^${escapeRegex(area.trim())}$`, 'i');
    }

    if (isNonEmptyString(providerId)) {
      if (!isValidObjectId(providerId)) {
        return res.status(400).json({ success: false, message: 'Invalid providerId filter.' });
      }
      query.providerId = providerId;
    }

    if (isNonEmptyString(search)) {
      const safeSearch = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [
        { title: safeSearch },
        { description: safeSearch },
        { area: safeSearch },
      ];
    }

    let services = await Service.find(query)
      .populate(
        'providerId',
        'name area providerProfile.category providerProfile.experienceYears providerProfile.verificationStatus providerProfile.ratingAvg providerProfile.ratingCount'
      )
      .sort({ createdAt: -1 });

    if (verifiedOnly === 'true') {
      services = services.filter(
        (svc) =>
          svc.providerId &&
          svc.providerId.providerProfile &&
          svc.providerId.providerProfile.verificationStatus === 'verified'
      );
    }

    return res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (err) {
    return next(err);
  }
};

exports.getServiceById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    }

    const service = await Service.findById(id).populate(
      'providerId',
      'name area providerProfile.category providerProfile.experienceYears providerProfile.bio providerProfile.verificationStatus providerProfile.ratingAvg providerProfile.ratingCount providerProfile.availabilitySlots'
    );

    if (!service || !service.isActive) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    return res.status(200).json({
      success: true,
      service,
    });
  } catch (err) {
    return next(err);
  }
};

exports.createService = async (req, res, next) => {
  try {
    if (req.user.providerProfile?.verificationStatus !== 'verified') {
      return res.status(403).json({
        success: false,
        message: 'Only verified providers can publish services. Please complete verification first.',
      });
    }

    const { title, category, description, basePrice, area } = req.body || {};

    if (!isNonEmptyString(title) || !isNonEmptyString(description) || !isNonEmptyString(area)) {
      return res.status(400).json({
        success: false,
        message: 'Title, description, and area are required.',
      });
    }

    if (!['Home', 'Health'].includes(category)) {
      return res.status(400).json({
        success: false,
        message: 'Category must be "Home" or "Health".',
      });
    }

    const price = Number(basePrice);
    if (Number.isNaN(price) || price <= 0) {
      return res.status(400).json({
        success: false,
        message: 'basePrice must be a positive number.',
      });
    }

    const service = await Service.create({
      title: title.trim(),
      category,
      description: description.trim(),
      basePrice: price,
      area: area.trim(),
      providerId: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: 'Service created successfully.',
      service,
    });
  } catch (err) {
    return next(err);
  }
};

exports.updateService = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    }

    const service = await Service.findById(id);
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    if (
      req.user.role !== 'admin' &&
      service.providerId.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only update your own services.',
      });
    }

    const { title, category, description, basePrice, area, isActive } = req.body || {};

    if (isNonEmptyString(title)) service.title = title.trim();
    if (isNonEmptyString(description)) service.description = description.trim();
    if (isNonEmptyString(area)) service.area = area.trim();
    if (category !== undefined) {
      if (!['Home', 'Health'].includes(category)) {
        return res.status(400).json({ success: false, message: 'Invalid category.' });
      }
      service.category = category;
    }
    if (basePrice !== undefined) {
      const price = Number(basePrice);
      if (Number.isNaN(price) || price <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid basePrice.' });
      }
      service.basePrice = price;
    }
    if (isActive !== undefined) {
      service.isActive = Boolean(isActive);
    }

    await service.save();

    return res.status(200).json({
      success: true,
      message: 'Service updated successfully.',
      service,
    });
  } catch (err) {
    return next(err);
  }
};

exports.deleteService = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    }

    const service = await Service.findById(id);
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    if (
      req.user.role !== 'admin' &&
      service.providerId.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only delete your own services.',
      });
    }

    const activeBookingCount = await Booking.countDocuments({
      serviceId: service._id,
      status: { $in: ['Requested', 'Accepted', 'On the way', 'In Progress'] },
    });

    if (activeBookingCount > 0) {
      service.isActive = false;
      await service.save();
      return res.status(200).json({
        success: true,
        message: 'Service deactivated because active bookings reference it.',
      });
    }

    await service.deleteOne();
    return res.status(200).json({
      success: true,
      message: 'Service deleted successfully.',
    });
  } catch (err) {
    return next(err);
  }
};
