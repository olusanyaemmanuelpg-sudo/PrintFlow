const nodemailer = require('nodemailer');
const { config } = require('../config');

let transporter;

async function sendVerificationEmail(email, token) {
  if (!config.email.smtpUrl || !config.email.from) {
    const error = new Error('Email delivery is not configured');
    error.code = 'EMAIL_NOT_CONFIGURED';
    throw error;
  }

  if (!transporter) {
    transporter = nodemailer.createTransport(config.email.smtpUrl);
  }

  const verificationUrl = new URL(
    config.email.verificationUrl || '/verify-email',
    config.clientOrigin,
  );
  verificationUrl.searchParams.set('token', token);

  await transporter.sendMail({
    from: config.email.from,
    to: email,
    subject: 'Verify your PrintFlow account',
    text: `Use this link to verify your PrintFlow account: ${verificationUrl.toString()}\n\nThe link expires in 24 hours.`,
  });
}

module.exports = { sendVerificationEmail };
