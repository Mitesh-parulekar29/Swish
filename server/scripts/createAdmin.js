#!/usr/bin/env node
/**
 * Trusted server-side CLI script to provision an initial Administrator account.
 * Usage:
 *   node scripts/createAdmin.js --name "Campus Admin" --email "admin@campus.edu" --password "StrongPassword1"
 * Or set ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD in the environment.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const generateUsername = require('../utils/generateUsername');
const { validateNameAndEmail, validatePasswordStrength } = require('../middleware/validateAuth');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--allow-additional') {
      args.allowAdditional = true;
    } else if (token.startsWith('--') && i + 1 < argv.length) {
      const key = token.slice(2);
      args[key] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const name = args.name || process.env.ADMIN_NAME;
  const email = args.email || process.env.ADMIN_EMAIL;
  const password = args.password || process.env.ADMIN_PASSWORD;

  if (!process.env.MONGO_URI) {
    console.error('Error: MONGO_URI is not set.');
    process.exit(1);
  }

  if (!name || !email || !password) {
    console.error(
      'Usage: node scripts/createAdmin.js --name "<Name>" --email "<Email>" --password "<Password>" [--allow-additional]'
    );
    process.exit(1);
  }

  const identity = validateNameAndEmail({ name, email });
  if (identity.error) {
    console.error(`Validation error: ${identity.error}`);
    process.exit(1);
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    console.error(`Validation error: ${passwordError}`);
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);

  try {
    const existingAdminCount = await User.countDocuments({ role: 'admin' });
    if (existingAdminCount > 0 && !args.allowAdditional) {
      console.error(
        'An administrator account already exists. Use --allow-additional or POST /api/admin/users/admin from an existing admin session.'
      );
      process.exitCode = 1;
      return;
    }

    const existingUser = await User.findOne({ email: identity.email });
    if (existingUser) {
      console.error('A user with this email already exists.');
      process.exitCode = 1;
      return;
    }

    const username = await generateUsername(identity.email);
    const admin = await User.create({
      name: identity.name,
      email: identity.email,
      password,
      role: 'admin',
      username,
      isVerified: true,
      verificationStatus: 'verified',
      verificationMethod: 'admin_provisioned',
      verifiedAt: new Date(),
    });

    console.log(`Administrator created: id=${admin._id}, username=${admin.username}, email=${admin.email}`);
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((error) => {
  console.error('Failed to provision administrator:', error.message);
  process.exit(1);
});
