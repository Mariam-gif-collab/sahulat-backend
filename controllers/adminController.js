const Booking = require('../models/Booking');
const { BOOKING_STATUSES } = require('../models/Booking');
const User = require('../models/User');
const {
  isNonEmptyString,
  isValidDateString,
  escapeRegex,
  sanitizeCsvCell,
} = require('../utils/validators');

exports.getAdminOverview = async (req, res, next) => {
  try {
    const {
      status,
      category,
      area,
      search,
      startDate,
      endDate,
      page = '1',
      limit = '25',
      export: exportFormat,
    } = req.query;

    const filter = {};

    if (isNonEmptyString(status) && BOOKING_STATUSES.includes(status)) {
      filter.status = status;
    }

    if (isNonEmptyString(category) && ['Home', 'Health'].includes(category)) {
      filter.category = category;
    }

    if (isNonEmptyString(area)) {
      filter.area = new RegExp(`^${escapeRegex(area.trim())}$`, 'i');
    }

    if (isValidDateString(startDate) || isValidDateString(endDate)) {
      filter.slotDate = {};
      if (isValidDateString(startDate)) filter.slotDate.$gte = startDate.trim();
      if (isValidDateString(endDate)) filter.slotDate.$lte = endDate.trim();
    }

    if (isNonEmptyString(search)) {
      const safeSearch = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [
        { trackingNumber: safeSearch },
        { area: safeSearch },
        { address: safeSearch },
      ];
    }

    // CSV export mode returns all matching filtered bookings safely formatted
    if (exportFormat === 'csv') {
      const exportBookings = await Booking.find(filter)
        .populate('customerId', 'name email')
        .populate('providerId', 'name email')
        .populate('serviceId', 'title')
        .sort({ createdAt: -1 });

      const header = [
        'Tracking Number',
        'Service',
        'Category',
        'Area',
        'Slot Date',
        'Slot Time',
        'Amount (PKR)',
        'Status',
        'Payment Status',
        'Customer Name',
        'Customer Email',
        'Provider Name',
        'Created At',
      ];

      const rows = exportBookings.map((b) => [
        b.trackingNumber,
        b.serviceId?.title || '',
        b.category,
        b.area,
        b.slotDate,
        b.slotTime,
        b.amount,
        b.status,
        b.paymentStatus,
        b.customerId?.name || '',
        b.customerId?.email || '',
        b.providerId?.name || '',
        b.createdAt ? new Date(b.createdAt).toISOString() : '',
      ]);

      const csvLines = [header, ...rows]
        .map((row) => row.map(sanitizeCsvCell).join(','))
        .join('\n');

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="sahulat-bookings-report.csv"'
      );
      return res.status(200).send(csvLines);
    }

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 25, 1), 100);
    const skip = (pageNum - 1) * limitNum;

    const [
      revenueAgg,
      statusCounts,
      categoryCounts,
      areaCounts,
      userCounts,
      totalFiltered,
      bookings,
    ] = await Promise.all([
      Booking.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalRevenue: {
              $sum: {
                $cond: [{ $eq: ['$paymentStatus', 'Paid'] }, '$amount', 0],
              },
            },
            pendingRevenue: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$paymentStatus', 'Unpaid'] },
                      { $ne: ['$status', 'Cancelled'] },
                    ],
                  },
                  '$amount',
                  0,
                ],
              },
            },
            totalBookings: { $sum: 1 },
          },
        },
      ]),
      Booking.aggregate([
        { $match: filter },
        { $group: { _id: '$status', count: { $sum: 1 }, revenue: { $sum: '$amount' } } },
        { $sort: { count: -1 } },
      ]),
      Booking.aggregate([
        { $match: filter },
        { $group: { _id: '$category', count: { $sum: 1 }, revenue: { $sum: '$amount' } } },
        { $sort: { count: -1 } },
      ]),
      Booking.aggregate([
        { $match: filter },
        { $group: { _id: '$area', count: { $sum: 1 }, revenue: { $sum: '$amount' } } },
        { $sort: { count: -1 } },
      ]),
      User.aggregate([
        {
          $group: {
            _id: {
              role: '$role',
              verificationStatus: '$providerProfile.verificationStatus',
            },
            count: { $sum: 1 },
          },
        },
      ]),
      Booking.countDocuments(filter),
      Booking.find(filter)
        .populate('customerId', 'name email area')
        .populate('providerId', 'name email area providerProfile.verificationStatus')
        .populate('serviceId', 'title category basePrice')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
    ]);

    const summary = revenueAgg[0] || {
      totalRevenue: 0,
      pendingRevenue: 0,
      totalBookings: 0,
    };

    const usersSummary = {
      customers: 0,
      verifiedProviders: 0,
      pendingProviders: 0,
      rejectedProviders: 0,
      admins: 0,
    };

    for (const item of userCounts) {
      const { role, verificationStatus } = item._id;
      if (role === 'customer') usersSummary.customers += item.count;
      else if (role === 'admin') usersSummary.admins += item.count;
      else if (role === 'provider') {
        if (verificationStatus === 'verified') usersSummary.verifiedProviders += item.count;
        else if (verificationStatus === 'pending') usersSummary.pendingProviders += item.count;
        else if (verificationStatus === 'rejected') usersSummary.rejectedProviders += item.count;
      }
    }

    return res.status(200).json({
      success: true,
      overview: {
        totalRevenue: summary.totalRevenue,
        pendingRevenue: summary.pendingRevenue,
        totalBookings: summary.totalBookings,
        usersSummary,
        countsByStatus: statusCounts.map((s) => ({
          status: s._id,
          count: s.count,
          revenue: s.revenue,
        })),
        countsByCategory: categoryCounts.map((c) => ({
          category: c._id,
          count: c.count,
          revenue: c.revenue,
        })),
        countsByArea: areaCounts.map((a) => ({
          area: a._id,
          count: a.count,
          revenue: a.revenue,
        })),
      },
      pagination: {
        total: totalFiltered,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(totalFiltered / limitNum) || 1,
      },
      bookings,
    });
  } catch (err) {
    return next(err);
  }
};
