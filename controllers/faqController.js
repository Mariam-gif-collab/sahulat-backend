const PolicyFaq = require('../models/PolicyFaq');
const { isNonEmptyString, isValidObjectId, escapeRegex } = require('../utils/validators');

const FAQ_CATEGORIES = ['General', 'Booking', 'Wallet', 'Provider', 'Safety'];

exports.getFaqs = async (req, res, next) => {
  try {
    const { category, search } = req.query;
    const query = {};

    if (isNonEmptyString(category) && FAQ_CATEGORIES.includes(category)) {
      query.category = category;
    }

    if (isNonEmptyString(search)) {
      const safeSearch = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [{ question: safeSearch }, { answer: safeSearch }];
    }

    const faqs = await PolicyFaq.find(query).sort({ category: 1, createdAt: 1 });

    return res.status(200).json({
      success: true,
      count: faqs.length,
      faqs,
    });
  } catch (err) {
    return next(err);
  }
};

exports.createFaq = async (req, res, next) => {
  try {
    const { question, answer, category } = req.body || {};

    if (!isNonEmptyString(question) || !isNonEmptyString(answer)) {
      return res.status(400).json({
        success: false,
        message: 'Question and answer are required.',
      });
    }

    if (!FAQ_CATEGORIES.includes(category)) {
      return res.status(400).json({
        success: false,
        message: `Category must be one of: ${FAQ_CATEGORIES.join(', ')}.`,
      });
    }

    const faq = await PolicyFaq.create({
      question: question.trim(),
      answer: answer.trim(),
      category,
    });

    return res.status(201).json({
      success: true,
      faq,
    });
  } catch (err) {
    return next(err);
  }
};

exports.deleteFaq = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid FAQ ID.' });
    }

    const deleted = await PolicyFaq.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'FAQ not found.' });
    }

    return res.status(200).json({
      success: true,
      message: 'FAQ deleted successfully.',
    });
  } catch (err) {
    return next(err);
  }
};
