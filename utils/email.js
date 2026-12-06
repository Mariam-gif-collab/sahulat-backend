const nodemailer = require('nodemailer');

function isSmtpConfigured() {
  return Boolean(
    process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS
  );
}

async function sendPasswordResetEmail({ to, name, resetUrl }) {
  if (!isSmtpConfigured()) {
    // Graceful fallback when SMTP credentials are not set
    console.info(`[Sahulat Mail Fallback] Password reset link for ${to}: ${resetUrl}`);
    return { delivered: false, fallback: 'console' };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  const fromAddress = process.env.SMTP_FROM || 'noreply@sahulat.pk';

  await transporter.sendMail({
    from: `"Sahulat Support" <${fromAddress}>`,
    to,
    subject: 'Sahulat Password Reset Request',
    text: `Assalam-o-Alaikum ${name},\n\nYou requested a password reset for your Sahulat account. Open this link within 15 minutes:\n${resetUrl}\n\nIf you did not request this, please ignore this email.`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937;">
        <h2 style="color: #0f766e;">Sahulat Password Reset</h2>
        <p>Assalam-o-Alaikum <strong>${String(name).replace(/[<>&"]/g, '')}</strong>,</p>
        <p>You requested a password reset for your Sahulat account. Click the button below within 15 minutes:</p>
        <p>
          <a href="${resetUrl}" style="display:inline-block;padding:10px 18px;background:#0f766e;color:#ffffff;text-decoration:none;border-radius:6px;">
            Reset Password
          </a>
        </p>
        <p style="font-size:12px;color:#6b7280;">If you did not request this, you can safely ignore this email.</p>
      </div>
    `,
  });

  return { delivered: true, fallback: null };
}

module.exports = {
  isSmtpConfigured,
  sendPasswordResetEmail,
};
