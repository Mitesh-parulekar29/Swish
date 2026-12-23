const { PUBLIC_REGISTRATION_ROLES } = require('../models/User');

const EMAIL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validatePasswordStrength(password) {
  if (typeof password !== 'string') {
    return 'Password must be a string';
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters long';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must contain at least one letter and one number';
  }
  return null;
}

function validateNameAndEmail(body) {
  const { name, email } = body;
  if (typeof name !== 'string' || typeof email !== 'string') {
    return { error: 'Name and email must be valid strings' };
  }

  const trimmedName = name.trim();
  if (trimmedName.length < 2 || trimmedName.length > 80 || CONTROL_CHARS_REGEX.test(trimmedName)) {
    return { error: 'Name must be between 2 and 80 valid characters' };
  }

  const normalizedEmail = email.toLowerCase().trim();
  if (!normalizedEmail || normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
    return { error: 'Please provide a valid email address' };
  }

  return { name: trimmedName, email: normalizedEmail };
}

function validateRegisterInput(req, res, next) {
  if (!isPlainObject(req.body)) {
    return res.status(400).json({ success: false, message: 'Invalid request payload' });
  }

  const { name, email, password, role, department, course, batch } = req.body;

  if (name === undefined || email === undefined || password === undefined) {
    return res.status(400).json({
      success: false,
      message: 'Name, email and password are required',
    });
  }

  // Explicitly block any attempt to self-assign admin or privileged roles.
  if (role !== undefined) {
    if (typeof role !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid role format' });
    }
    const normalizedRole = role.trim().toLowerCase();
    if (normalizedRole === 'admin') {
      return res.status(403).json({
        success: false,
        code: 'UNAUTHORIZED_ROLE_ASSIGNMENT',
        message: 'Administrator accounts cannot be created through public registration',
      });
    }
    if (!PUBLIC_REGISTRATION_ROLES.includes(normalizedRole)) {
      return res.status(400).json({
        success: false,
        message: 'Role must be either student or faculty',
      });
    }
  }

  const identity = validateNameAndEmail({ name, email });
  if (identity.error) {
    return res.status(400).json({ success: false, message: identity.error });
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    return res.status(400).json({ success: false, message: passwordError });
  }

  const optionalFields = {};
  for (const [key, maxLen] of [
    ['department', 80],
    ['course', 80],
    ['batch', 20],
  ]) {
    if (req.body[key] !== undefined) {
      if (typeof req.body[key] !== 'string') {
        return res.status(400).json({ success: false, message: `${key} must be a string` });
      }
      const trimmed = req.body[key].trim();
      if (trimmed.length > maxLen || CONTROL_CHARS_REGEX.test(trimmed)) {
        return res.status(400).json({
          success: false,
          message: `${key} must be ${maxLen} characters or fewer`,
        });
      }
      optionalFields[key] = trimmed;
    }
  }

  req.validatedBody = {
    name: identity.name,
    email: identity.email,
    password,
    requestedRole: typeof role === 'string' ? role.trim().toLowerCase() : null,
    ...optionalFields,
  };

  return next();
}

function validateLoginInput(req, res, next) {
  if (!isPlainObject(req.body)) {
    return res.status(400).json({ success: false, message: 'Invalid request payload' });
  }

  const { email, password } = req.body;
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Email and password are required',
    });
  }

  const normalizedEmail = email.toLowerCase().trim();
  if (!normalizedEmail || normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a valid email address',
    });
  }

  if (!password || password.length > 128) {
    return res.status(400).json({
      success: false,
      message: 'Email and password are required',
    });
  }

  req.validatedBody = {
    email: normalizedEmail,
    password,
  };

  return next();
}

function validateChangePasswordInput(req, res, next) {
  if (!isPlainObject(req.body)) {
    return res.status(400).json({ success: false, message: 'Invalid request payload' });
  }
  const { currentPassword, newPassword } = req.body;
  if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 128) {
    return res.status(400).json({ success: false, message: 'Current password is required' });
  }
  const problem = validatePasswordStrength(newPassword);
  if (problem) {
    return res.status(400).json({ success: false, message: problem });
  }
  if (newPassword === currentPassword) {
    return res.status(400).json({ success: false, message: 'New password must be different from the current one' });
  }
  req.validatedBody = { currentPassword, newPassword };
  return next();
}

// Shared by deactivate + delete: both require the current password; delete also needs the typed word.
const validateAccountActionInput = (requireConfirmWord) => (req, res, next) => {
  if (!isPlainObject(req.body)) {
    return res.status(400).json({ success: false, message: 'Invalid request payload' });
  }
  const { password, confirmation } = req.body;
  if (typeof password !== 'string' || !password || password.length > 128) {
    return res.status(400).json({ success: false, message: 'Password is required' });
  }
  if (requireConfirmWord && confirmation !== 'DELETE') {
    return res.status(400).json({ success: false, message: 'Type DELETE to confirm account deletion' });
  }
  req.validatedBody = { password };
  return next();
};

module.exports = {
  EMAIL_REGEX,
  isPlainObject,
  validatePasswordStrength,
  validateNameAndEmail,
  validateRegisterInput,
  validateLoginInput,
  validateChangePasswordInput,
  validateAccountActionInput,
};
