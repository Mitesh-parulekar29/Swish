const crypto = require('crypto');
const nodemailer = require('nodemailer');

const EXPIRES_HOURS = Number(process.env.EMAIL_VERIFY_EXPIRES_HOURS) || 24;

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Sets a fresh token on the user doc (caller must save) and returns the RAW token for the email.
const issueVerificationToken = (user) => {
  const raw = crypto.randomBytes(32).toString('hex');
  user.emailVerificationToken = hashToken(raw);
  user.emailVerificationExpires = new Date(Date.now() + EXPIRES_HOURS * 60 * 60 * 1000);
  return raw;
};

let transporter = null;
const getTransporter = () => {
  if (!process.env.SMTP_HOST) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT) || 465;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    });
  }
  return transporter;
};

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const clientBase = () =>
  (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/$/, '');

const sendVerificationEmail = async (user, rawToken) => {
  const link = `${clientBase()}/verify-email?token=${rawToken}`;
  const mailer = getTransporter();

  // Dev fallback: no SMTP configured -> print the link so signup can still be tested.
  if (!mailer) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[email-verification] SMTP not configured. Verify link for ${user.email}:\n${link}`);
    }
    return;
  }

  await mailer.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: user.email,
    subject: 'Verify your Swish account',
    text: `Hi ${user.name},\n\nVerify your email to continue with your Swish account:\n${link}\n\nThis link expires in ${EXPIRES_HOURS} hours. If you did not sign up, ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px">
      <h2 style="margin:0 0 12px">Welcome to Swish, ${escapeHtml(user.name)}</h2>
      <p>Confirm your campus email to continue.</p>
      <p><a href="${link}" style="display:inline-block;padding:12px 22px;background:#111;color:#fff;border-radius:10px;text-decoration:none;font-weight:600">Verify email</a></p>
      <p style="color:#86868b;font-size:13px">Or paste this link into your browser:<br>${link}</p>
      <p style="color:#86868b;font-size:13px">Expires in ${EXPIRES_HOURS} hours. If you didn't sign up, ignore this email.</p>
    </div>`,
  });
};

module.exports = { hashToken, issueVerificationToken, sendVerificationEmail };
