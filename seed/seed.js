require('dotenv').config();

const mongoose = require('mongoose');
const { connectDB } = require('../config/db');
const User = require('../models/User');
const Service = require('../models/Service');
const Booking = require('../models/Booking');
const Counter = require('../models/Counter');
const WalletTransaction = require('../models/WalletTransaction');
const Review = require('../models/Review');
const Notification = require('../models/Notification');
const PolicyFaq = require('../models/PolicyFaq');

const DEFAULT_AVAILABILITY = [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  date: null,
  startTime: '09:00',
  endTime: '19:00',
  isActive: true,
}));

async function seedDatabase() {
  await connectDB();
  console.log('Connected to MongoDB. Resetting collections for Sahulat seed...');

  await Promise.all([
    User.deleteMany({}),
    Service.deleteMany({}),
    Booking.deleteMany({}),
    Counter.deleteMany({}),
    WalletTransaction.deleteMany({}),
    Review.deleteMany({}),
    Notification.deleteMany({}),
    PolicyFaq.deleteMany({}),
  ]);

  // 1. Seed Users (1 Admin, 2 Verified Providers, 1 Pending Provider, 2 Customers)
  const admin = await User.create({
    name: 'Sahulat Operations Admin',
    email: 'admin@sahulat.pk',
    password: process.env.SEED_ADMIN_PASSWORD || 'Admin@123',
    role: 'admin',
    area: 'Clifton',
    walletBalance: 0,
  });

  const verifiedHomeProvider = await User.create({
    name: 'Tariq Mahmood',
    email: 'provider@sahulat.pk',
    password: process.env.SEED_PROVIDER_PASSWORD || 'Provider@123',
    role: 'provider',
    area: 'Gulshan-e-Iqbal',
    walletBalance: 7500,
    providerProfile: {
      category: 'Home',
      experienceYears: 7,
      bio: 'Certified HVAC, electrical, and residential plumbing specialist serving Karachi households.',
      documentUrls: [
        'https://res.cloudinary.com/demo/image/upload/v1/sahulat/cnic-tariq.jpg',
        'https://res.cloudinary.com/demo/image/upload/v1/sahulat/diploma-hvac.pdf',
      ],
      verificationStatus: 'verified',
      availabilitySlots: DEFAULT_AVAILABILITY,
    },
  });

  const verifiedHealthProvider = await User.create({
    name: 'Dr. Ayesha Siddiqui',
    email: 'dr.ayesha@sahulat.pk',
    password: process.env.SEED_PROVIDER_PASSWORD || 'Provider@123',
    role: 'provider',
    area: 'DHA Phase 6',
    walletBalance: 11200,
    providerProfile: {
      category: 'Health',
      experienceYears: 9,
      bio: 'PMDC-registered family physician and rehabilitation specialist offering home visits.',
      documentUrls: [
        'https://res.cloudinary.com/demo/image/upload/v1/sahulat/pmdc-ayesha.jpg',
      ],
      verificationStatus: 'verified',
      availabilitySlots: DEFAULT_AVAILABILITY,
    },
  });

  const pendingProvider = await User.create({
    name: 'Kamran Qureshi',
    email: 'pending.provider@sahulat.pk',
    password: process.env.SEED_PROVIDER_PASSWORD || 'Provider@123',
    role: 'provider',
    area: 'Johar Town',
    walletBalance: 5000,
    providerProfile: {
      category: 'Home',
      experienceYears: 4,
      bio: 'Appliance repair technician and solar inverter installer.',
      documentUrls: [
        'https://res.cloudinary.com/demo/image/upload/v1/sahulat/cnic-kamran.jpg',
      ],
      verificationStatus: 'pending',
      availabilitySlots: DEFAULT_AVAILABILITY,
    },
  });

  const customerOne = await User.create({
    name: 'Zainab Raza',
    email: 'customer@sahulat.pk',
    password: process.env.SEED_CUSTOMER_PASSWORD || 'Customer@123',
    role: 'customer',
    area: 'Gulshan-e-Iqbal',
    walletBalance: 12000,
  });

  const customerTwo = await User.create({
    name: 'Sana Tariq',
    email: 'sana.tariq@sahulat.pk',
    password: process.env.SEED_CUSTOMER_PASSWORD || 'Customer@123',
    role: 'customer',
    area: 'DHA Phase 6',
    walletBalance: 8500,
  });

  // 2. Seed Services (Home & Health)
  const services = await Service.insertMany([
    {
      title: 'Split AC Deep Service & Gas Pressure Check',
      category: 'Home',
      description: 'Complete indoor/outdoor coil jet wash, drain line cleaning, and cooling pressure inspection.',
      basePrice: 2500,
      area: 'Gulshan-e-Iqbal',
      providerId: verifiedHomeProvider._id,
      isActive: true,
    },
    {
      title: 'UPS & Home Breaker Panel Safety Audit',
      category: 'Home',
      description: 'Full home distribution board inspection, earthing check, and UPS wiring repair.',
      basePrice: 1800,
      area: 'Gulshan-e-Iqbal',
      providerId: verifiedHomeProvider._id,
      isActive: true,
    },
    {
      title: 'Water Motor & Concealed Plumbing Repair',
      category: 'Home',
      description: 'Diagnosis and repair of water pump pressure, mixer valves, and kitchen/bath leaks.',
      basePrice: 1500,
      area: 'Clifton',
      providerId: verifiedHomeProvider._id,
      isActive: true,
    },
    {
      title: 'General Physician At-Home Consultation',
      category: 'Health',
      description: '45-minute home consultation with vitals screening, fever/infection check, and prescription.',
      basePrice: 3000,
      area: 'DHA Phase 6',
      providerId: verifiedHealthProvider._id,
      isActive: true,
    },
    {
      title: 'Post-Surgery Physiotherapy Mobility Session',
      category: 'Health',
      description: 'Guided rehabilitation exercises and pain-relief therapy at the patient residence.',
      basePrice: 3500,
      area: 'DHA Phase 6',
      providerId: verifiedHealthProvider._id,
      isActive: true,
    },
    {
      title: 'Senior Care Vitals & Diabetes Monitoring',
      category: 'Health',
      description: 'Blood pressure, blood glucose, SpO2, and medication adherence review for elderly parents.',
      basePrice: 2000,
      area: 'Clifton',
      providerId: verifiedHealthProvider._id,
      isActive: true,
    },
  ]);

  // 3. Seed Sequential Bookings with Append-Only statusHistory
  const now = Date.now();
  const hour = 60 * 60 * 1000;

  const booking1 = await Booking.create({
    customerId: customerOne._id,
    providerId: verifiedHomeProvider._id,
    serviceId: services[0]._id,
    category: 'Home',
    area: 'Gulshan-e-Iqbal',
    address: 'House B-42, Block 13-D, Gulshan-e-Iqbal, Karachi',
    slotDate: '2026-12-01',
    slotTime: '11:00',
    amount: services[0].basePrice,
    status: 'Completed',
    paymentStatus: 'Paid',
    statusHistory: [
      {
        status: 'Requested',
        updatedBy: customerOne._id,
        note: 'AC cooling dropped in master bedroom',
        changedAt: new Date(now - 72 * hour),
      },
      {
        status: 'Accepted',
        updatedBy: verifiedHomeProvider._id,
        note: 'Confirmed slot with jet-wash kit',
        changedAt: new Date(now - 70 * hour),
      },
      {
        status: 'On the way',
        updatedBy: verifiedHomeProvider._id,
        note: 'Departed from Block 10',
        changedAt: new Date(now - 68 * hour),
      },
      {
        status: 'In Progress',
        updatedBy: verifiedHomeProvider._id,
        note: 'Coil cleaning and pressure check underway',
        changedAt: new Date(now - 67 * hour),
      },
      {
        status: 'Completed',
        updatedBy: verifiedHomeProvider._id,
        note: 'Service completed and tested at 18C vent output',
        changedAt: new Date(now - 66 * hour),
      },
    ],
  });

  const booking2 = await Booking.create({
    customerId: customerTwo._id,
    providerId: verifiedHealthProvider._id,
    serviceId: services[3]._id,
    category: 'Health',
    area: 'DHA Phase 6',
    address: 'Lane 4, Khayaban-e-Ittehad, DHA Phase 6, Karachi',
    slotDate: '2026-12-03',
    slotTime: '15:00',
    amount: services[3].basePrice,
    status: 'Completed',
    paymentStatus: 'Paid',
    statusHistory: [
      {
        status: 'Requested',
        updatedBy: customerTwo._id,
        note: 'Home checkup for elderly mother',
        changedAt: new Date(now - 48 * hour),
      },
      {
        status: 'Accepted',
        updatedBy: verifiedHealthProvider._id,
        note: 'Appointment accepted',
        changedAt: new Date(now - 46 * hour),
      },
      {
        status: 'On the way',
        updatedBy: verifiedHealthProvider._id,
        note: 'En route to DHA Phase 6',
        changedAt: new Date(now - 44 * hour),
      },
      {
        status: 'In Progress',
        updatedBy: verifiedHealthProvider._id,
        note: 'Vitals and consultation started',
        changedAt: new Date(now - 43 * hour),
      },
      {
        status: 'Completed',
        updatedBy: verifiedHealthProvider._id,
        note: 'Prescription shared with family',
        changedAt: new Date(now - 42 * hour),
      },
    ],
  });

  const booking3 = await Booking.create({
    customerId: customerOne._id,
    providerId: verifiedHomeProvider._id,
    serviceId: services[1]._id,
    category: 'Home',
    area: 'Gulshan-e-Iqbal',
    address: 'House B-42, Block 13-D, Gulshan-e-Iqbal, Karachi',
    slotDate: '2026-12-06',
    slotTime: '14:00',
    amount: services[1].basePrice,
    status: 'On the way',
    paymentStatus: 'Paid',
    statusHistory: [
      {
        status: 'Requested',
        updatedBy: customerOne._id,
        note: 'UPS breaker trips under load',
        changedAt: new Date(now - 5 * hour),
      },
      {
        status: 'Accepted',
        updatedBy: verifiedHomeProvider._id,
        note: 'Accepted electrical inspection job',
        changedAt: new Date(now - 3 * hour),
      },
      {
        status: 'On the way',
        updatedBy: verifiedHomeProvider._id,
        note: 'Arriving in 15 minutes',
        changedAt: new Date(now - 1 * hour),
      },
    ],
  });

  const booking4 = await Booking.create({
    customerId: customerTwo._id,
    providerId: verifiedHealthProvider._id,
    serviceId: services[4]._id,
    category: 'Health',
    area: 'DHA Phase 6',
    address: 'Lane 4, Khayaban-e-Ittehad, DHA Phase 6, Karachi',
    slotDate: '2026-12-07',
    slotTime: '12:00',
    amount: services[4].basePrice,
    status: 'Requested',
    paymentStatus: 'Unpaid',
    statusHistory: [
      {
        status: 'Requested',
        updatedBy: customerTwo._id,
        note: 'Requested follow-up physiotherapy session',
        changedAt: new Date(now - 30 * 60 * 1000),
      },
    ],
  });

  // 4. Seed Wallet Transactions (Customer Debits & Provider Credits)
  await WalletTransaction.insertMany([
    {
      idempotencyKey: 'seed-pay-sh-2026-0001',
      userId: customerOne._id,
      bookingId: booking1._id,
      amount: booking1.amount,
      type: 'debit',
      receiptCode: 'RCPT-2026-A101B2',
      status: 'completed',
      description: `Payment for booking ${booking1.trackingNumber}`,
    },
    {
      idempotencyKey: 'provider-credit:seed-pay-sh-2026-0001',
      userId: verifiedHomeProvider._id,
      bookingId: booking1._id,
      amount: booking1.amount,
      type: 'credit',
      receiptCode: 'RCPT-2026-A101C3',
      status: 'completed',
      description: `Payout received for booking ${booking1.trackingNumber}`,
    },
    {
      idempotencyKey: 'seed-pay-sh-2026-0002',
      userId: customerTwo._id,
      bookingId: booking2._id,
      amount: booking2.amount,
      type: 'debit',
      receiptCode: 'RCPT-2026-D204E5',
      status: 'completed',
      description: `Payment for booking ${booking2.trackingNumber}`,
    },
    {
      idempotencyKey: 'provider-credit:seed-pay-sh-2026-0002',
      userId: verifiedHealthProvider._id,
      bookingId: booking2._id,
      amount: booking2.amount,
      type: 'credit',
      receiptCode: 'RCPT-2026-D204F6',
      status: 'completed',
      description: `Payout received for booking ${booking2.trackingNumber}`,
    },
    {
      idempotencyKey: 'seed-pay-sh-2026-0003',
      userId: customerOne._id,
      bookingId: booking3._id,
      amount: booking3.amount,
      type: 'debit',
      receiptCode: 'RCPT-2026-G309H8',
      status: 'completed',
      description: `Payment for booking ${booking3.trackingNumber}`,
    },
  ]);

  // 5. Seed Reviews (triggers Review post-save hook to compute provider ratingAvg & ratingCount)
  await Review.create({
    bookingId: booking1._id,
    customerId: customerOne._id,
    providerId: verifiedHomeProvider._id,
    serviceId: services[0]._id,
    rating: 5,
    comment: 'Very punctual and thorough AC cleaning. Cooling improved immediately.',
  });

  await Review.create({
    bookingId: booking2._id,
    customerId: customerTwo._id,
    providerId: verifiedHealthProvider._id,
    serviceId: services[3]._id,
    rating: 5,
    comment: 'Dr. Ayesha was gentle, attentive, and explained every medicine clearly.',
  });

  // 6. Seed Notifications
  await Notification.insertMany([
    {
      recipientId: customerOne._id,
      title: 'Booking On the way',
      message: `Tariq Mahmood is on the way for booking ${booking3.trackingNumber}.`,
      bookingId: booking3._id,
      isRead: false,
    },
    {
      recipientId: verifiedHealthProvider._id,
      title: 'New Job Alert',
      message: `New booking ${booking4.trackingNumber} requested in DHA Phase 6 for 2026-12-07 at 12:00.`,
      bookingId: booking4._id,
      isRead: false,
    },
    {
      recipientId: admin._id,
      title: 'Provider Verification Pending',
      message: `${pendingProvider.name} is awaiting CNIC and document review in Johar Town.`,
      bookingId: null,
      isRead: false,
    },
  ]);

  // 7. Seed Policy FAQs aligned with Sahulat Data Pack
  await PolicyFaq.insertMany([
    {
      category: 'General',
      question: 'What services are available on Sahulat?',
      answer:
        'Sahulat connects households with verified professionals across Home Services (AC, electrical, plumbing, appliance repair) and Health Services (doctor home visits, physiotherapy, senior care).',
    },
    {
      category: 'General',
      question: 'How does Sahulat verify service providers?',
      answer:
        'Every provider submits government CNIC and trade/PMDC credentials during onboarding. Our operations admins review each document before granting the Verified badge.',
    },
    {
      category: 'Booking',
      question: 'How can I track my service booking in real time?',
      answer:
        'Every booking receives a unique tracking number (e.g., SH-2026-0001). Logged-in customers see live Socket.IO updates, and anyone with the tracking code can view limited status milestones on the public tracking page.',
    },
    {
      category: 'Booking',
      question: 'Can I cancel a booking after placing it?',
      answer:
        'Customers can cancel a booking while its status is Requested or Accepted. Once the provider is On the way, please contact Sahulat support for assistance.',
    },
    {
      category: 'Wallet',
      question: 'How does Sahulat Wallet prevent double charges?',
      answer:
        'All Sahulat Wallet payments require a unique Idempotency-Key header. If a network retry sends the same request twice, your wallet is charged only once and the existing receipt is returned.',
    },
    {
      category: 'Wallet',
      question: 'How do I add funds to my Sahulat Wallet?',
      answer:
        'New accounts start with a simulated PKR 5,000 balance. You can top up additional funds anytime from the Wallet section using the simulated top-up feature.',
    },
    {
      category: 'Provider',
      question: 'How do providers manage their weekly availability?',
      answer:
        'Verified providers can set their weekly or date-specific time slots. Sahulat automatically prevents overlapping slots and blocks customer bookings outside active hours.',
    },
    {
      category: 'Provider',
      question: 'Why are my services hidden until verification?',
      answer:
        'To protect household safety, only providers whose documents are approved by an admin can publish active listings and receive bookings.',
    },
    {
      category: 'Safety',
      question: 'Is my home address visible on the public QR tracking page?',
      answer:
        'No. The public tracking endpoint only shares the tracking number, service category, general area, slot time, and status timeline—never your street address or contact details.',
    },
    {
      category: 'Safety',
      question: 'Can booking status history be altered?',
      answer:
        'No. Sahulat enforces an append-only audit trail at the database level so status timestamps and transitions cannot be edited or deleted.',
    },
  ]);

  console.log('Sahulat database seeded successfully!');
  console.log('Seeded Accounts:');
  console.log('  Admin:            admin@sahulat.pk / Admin@123');
  console.log('  Verified Home:    provider@sahulat.pk / Provider@123');
  console.log('  Verified Health:  dr.ayesha@sahulat.pk / Provider@123');
  console.log('  Pending Provider: pending.provider@sahulat.pk / Provider@123');
  console.log('  Customer 1:       customer@sahulat.pk / Customer@123');
  console.log('  Customer 2:       sana.tariq@sahulat.pk / Customer@123');

  await mongoose.disconnect();
}

seedDatabase()
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('Seed script failed:', err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
