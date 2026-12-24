const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const app = require('../server');
const User = require('../models/User');
const generateToken = require('../utils/generateToken');
const { AVATARS_UPLOAD_DIR } = require('../middleware/uploadMiddleware');

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase2_profile_test';
  return url.toString();
}

// Minimal valid 1x1 PNG buffer
const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
// Minimal valid JPEG SOI + APP0 header bytes
const VALID_JPEG_BYTES = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

let server;
let baseUrl;
const createdAvatarFiles = new Set();

async function api(route, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: payload,
  });

  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  return { status: response.status, headers: response.headers, body: json, text };
}

async function createVerifiedUser({ name, email, role = 'student', isVerified = true }) {
  const username = `${email.split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '')}${Math.floor(Math.random() * 10000)}`;
  return User.create({
    name,
    email,
    password: 'Password123',
    role,
    username,
    isVerified,
    verificationStatus: isVerified ? 'verified' : 'pending',
    verificationMethod: 'admin_provisioned',
    verifiedAt: isVerified ? new Date() : null,
  });
}

describe('SWISH Phase 2 Stage 1 - Profile Management (FR-02)', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set');
    assert.ok(process.env.JWT_SECRET, 'JWT_SECRET must be set');

    process.env.CORS_ORIGIN = 'http://localhost:5173';
    process.env.API_RATE_LIMIT_MAX = '1000';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';

    await mongoose.connect(buildTestMongoUri(process.env.MONGO_URI));
    await User.init();
    await User.deleteMany({});

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    for (const filename of createdAvatarFiles) {
      const target = path.join(AVATARS_UPLOAD_DIR, path.basename(filename));
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  beforeEach(async () => {
    await User.deleteMany({});
  });

  it('views, updates, and persists own profile bio and basic information across refresh', async () => {
    const alice = await createVerifiedUser({
      name: 'Alice Original',
      email: 'alice.profile@campus.test.edu',
      role: 'student',
    });
    const token = generateToken(alice);

    const initialMe = await api('/api/users/me', { token });
    assert.equal(initialMe.status, 200);
    assert.equal(initialMe.body.data.user.isMe, true);
    assert.equal(initialMe.body.data.user.name, 'Alice Original');

    const updateRes = await api('/api/users/me', {
      method: 'PATCH',
      token,
      body: {
        name: 'Alice Updated',
        bio: 'Computer Science sophomore building campus tools.',
        department: 'Computer Science',
        course: 'B.Tech',
        batch: '2027',
      },
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.user.name, 'Alice Updated');
    assert.equal(updateRes.body.data.user.bio, 'Computer Science sophomore building campus tools.');
    assert.equal(updateRes.body.data.user.department, 'Computer Science');
    assert.equal(updateRes.body.data.user.course, 'B.Tech');
    assert.equal(updateRes.body.data.user.batch, '2027');

    // Verify persistence on simulated page refresh (/api/auth/me and /api/users/:username)
    const refreshMe = await api('/api/auth/me', { token });
    assert.equal(refreshMe.status, 200);
    assert.equal(refreshMe.body.data.user.name, 'Alice Updated');
    assert.equal(refreshMe.body.data.user.bio, 'Computer Science sophomore building campus tools.');
    assert.equal(refreshMe.body.data.user.department, 'Computer Science');

    const profileView = await api(`/api/users/${alice.username}`, { token });
    assert.equal(profileView.status, 200);
    assert.equal(profileView.body.data.user.isMe, true);
    assert.equal(profileView.body.data.user.course, 'B.Tech');
    assert.equal(profileView.body.data.user.batch, '2027');
  });

  it('validates profile input constraints on backend', async () => {
    const user = await createVerifiedUser({ name: 'Val User', email: 'val@campus.test.edu' });
    const token = generateToken(user);

    const shortName = await api('/api/users/me', {
      method: 'PATCH',
      token,
      body: { name: 'A' },
    });
    assert.equal(shortName.status, 400);

    const longBio = await api('/api/users/me', {
      method: 'PATCH',
      token,
      body: { bio: 'x'.repeat(301) },
    });
    assert.equal(longBio.status, 400);

    const emptyUpdate = await api('/api/users/me', {
      method: 'PATCH',
      token,
      body: {},
    });
    assert.equal(emptyUpdate.status, 400);
  });

  it('uploads, replaces, serves, and deletes profile avatar while rejecting invalid/oversized files', async () => {
    const user = await createVerifiedUser({ name: 'Photo User', email: 'photo@campus.test.edu' });
    const token = generateToken(user);

    // Reject missing file
    const missingFileRes = await api('/api/users/me/avatar', {
      method: 'POST',
      token,
      body: new FormData(),
    });
    assert.equal(missingFileRes.status, 400);

    // Reject non-image MIME type
    const textForm = new FormData();
    textForm.append('avatar', new Blob(['hello world'], { type: 'text/plain' }), 'notes.txt');
    const badMimeRes = await api('/api/users/me/avatar', {
      method: 'POST',
      token,
      body: textForm,
    });
    assert.equal(badMimeRes.status, 400);

    // Reject spoofed MIME with invalid file magic bytes
    const spoofedForm = new FormData();
    spoofedForm.append('avatar', new Blob(['not-really-a-png'], { type: 'image/png' }), 'fake.png');
    const spoofedRes = await api('/api/users/me/avatar', {
      method: 'POST',
      token,
      body: spoofedForm,
    });
    assert.equal(spoofedRes.status, 400);

    // Reject oversized (> 5 MB) file
    const oversizedBuf = Buffer.alloc(5 * 1024 * 1024 + 1024, 0);
    VALID_PNG_BYTES.copy(oversizedBuf, 0);
    const oversizedForm = new FormData();
    oversizedForm.append('avatar', new Blob([oversizedBuf], { type: 'image/png' }), 'huge.png');
    const oversizedRes = await api('/api/users/me/avatar', {
      method: 'POST',
      token,
      body: oversizedForm,
    });
    assert.equal(oversizedRes.status, 400);

    // Valid PNG upload succeeds
    const pngForm = new FormData();
    pngForm.append('avatar', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'avatar.png');
    const uploadRes = await api('/api/users/me/avatar', {
      method: 'POST',
      token,
      body: pngForm,
    });
    assert.equal(uploadRes.status, 200);
    const firstUrl = uploadRes.body.data.profileImage;
    assert.ok(/^https:\/\//.test(firstUrl), 'avatar must be a Cloudinary https URL');
    const firstFile = path.basename(firstUrl);
    createdAvatarFiles.add(firstFile);

    // Uploaded avatar is served publicly via /uploads/avatars/...
    const served = await fetch(`${baseUrl}${firstUrl}`);
    assert.equal(served.status, 200);

    // Replace with JPEG cleans up old local file
    const jpgForm = new FormData();
    jpgForm.append('avatar', new Blob([VALID_JPEG_BYTES], { type: 'image/jpeg' }), 'avatar.jpg');
    const replaceRes = await api('/api/users/me/avatar', {
      method: 'POST',
      token,
      body: jpgForm,
    });
    assert.equal(replaceRes.status, 200);
    const secondUrl = replaceRes.body.data.profileImage;
    assert.ok(/^https:\/\//.test(secondUrl), 'avatar must be a Cloudinary https URL');
    const secondFile = path.basename(secondUrl);
    createdAvatarFiles.add(secondFile);
    assert.equal(fs.existsSync(path.join(AVATARS_UPLOAD_DIR, firstFile)), false);
    assert.equal(fs.existsSync(path.join(AVATARS_UPLOAD_DIR, secondFile)), true);

    // Persistence check after refresh
    const meAfter = await api('/api/auth/me', { token });
    assert.equal(meAfter.body.data.user.profileImage, secondUrl);

    // Delete avatar clears profileImage and removes file
    const deleteRes = await api('/api/users/me/avatar', {
      method: 'DELETE',
      token,
    });
    assert.equal(deleteRes.status, 200);
    assert.equal(deleteRes.body.data.user.profileImage, '');
    assert.equal(fs.existsSync(path.join(AVATARS_UPLOAD_DIR, secondFile)), false);
  });

  it('enforces auth, ownership, and blocks attempts to modify another user or privileged fields', async () => {
    const owner = await createVerifiedUser({ name: 'Owner', email: 'owner@campus.test.edu', role: 'student' });
    const other = await createVerifiedUser({ name: 'Other', email: 'other@campus.test.edu', role: 'student' });
    const unverified = await createVerifiedUser({
      name: 'Unverified',
      email: 'unver@campus.test.edu',
      isVerified: false,
    });

    const ownerToken = generateToken(owner);
    const unverifiedToken = generateToken(unverified);

    // Unauthenticated & unverified requests denied
    const unauthUpdate = await api('/api/users/me', { method: 'PATCH', body: { bio: 'nope' } });
    assert.equal(unauthUpdate.status, 401);

    const unverifiedUpdate = await api('/api/users/me', {
      method: 'PATCH',
      token: unverifiedToken,
      body: { bio: 'nope' },
    });
    assert.equal(unverifiedUpdate.status, 403);

    // Attempt to modify another user's profile via URL param
    const crossUserPatch = await api(`/api/users/${other._id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { bio: 'Hacked bio' },
    });
    assert.equal(crossUserPatch.status, 403);
    assert.equal(crossUserPatch.body.code, 'FORBIDDEN_PROFILE_UPDATE');

    // Attempt to upload avatar to another user's ID
    const crossAvatarForm = new FormData();
    crossAvatarForm.append('avatar', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'a.png');
    const crossAvatarRes = await api(`/api/users/${other._id}/avatar`, {
      method: 'POST',
      token: ownerToken,
      body: crossAvatarForm,
    });
    assert.equal(crossAvatarRes.status, 403);

    // Attempt to spoof userId in body on /api/users/me
    const spoofBodyRes = await api('/api/users/me', {
      method: 'PATCH',
      token: ownerToken,
      body: { userId: String(other._id), bio: 'Spoofed' },
    });
    assert.equal(spoofBodyRes.status, 403);

    // Verify other user's bio remained untouched
    const freshOther = await User.findById(other._id);
    assert.equal(freshOther.bio, '');

    // Attempt to modify privileged fields (role, isVerified, password, tokenVersion, email)
    for (const maliciousPayload of [
      { bio: 'ok', role: 'admin' },
      { name: 'Owner', isVerified: false },
      { name: 'Owner', tokenVersion: 99 },
      { name: 'Owner', password: 'HackedPassword1' },
      { name: 'Owner', email: 'spoof@campus.test.edu' },
      { name: 'Owner', isSuspended: true },
    ]) {
      const privRes = await api('/api/users/me', {
        method: 'PATCH',
        token: ownerToken,
        body: maliciousPayload,
      });
      assert.equal(privRes.status, 403);
      assert.equal(privRes.body.code, 'PRIVILEGED_FIELD_FORBIDDEN');
    }

    const freshOwner = await User.findById(owner._id);
    assert.equal(freshOwner.role, 'student');
    assert.equal(freshOwner.isVerified, true);
    assert.equal(freshOwner.tokenVersion, 0);
    assert.equal(freshOwner.email, 'owner@campus.test.edu');
  });

  it('omits private email on other-user profile, search, suggestions, and follow endpoints while preserving own email (NFR-03)', async () => {
    const viewer = await createVerifiedUser({
      name: 'Viewer User',
      email: 'viewer.privacy@campus.test.edu',
    });
    const target = await createVerifiedUser({
      name: 'Target User',
      email: 'target.secret@campus.test.edu',
    });
    const viewerToken = generateToken(viewer._id, viewer.tokenVersion);

    // Self endpoints include own email
    const meRes = await api('/api/users/me', { token: viewerToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.email, 'viewer.privacy@campus.test.edu');

    const ownByUsername = await api(`/api/users/${viewer.username}`, { token: viewerToken });
    assert.equal(ownByUsername.status, 200);
    assert.equal(ownByUsername.body.data.user.email, 'viewer.privacy@campus.test.edu');

    // Other-user endpoints omit email
    const otherProfile = await api(`/api/users/${target.username}`, { token: viewerToken });
    assert.equal(otherProfile.status, 200);
    assert.equal(otherProfile.body.data.user.email, undefined);

    const searchRes = await api('/api/users/search?q=Target', { token: viewerToken });
    assert.equal(searchRes.status, 200);
    const foundTarget = searchRes.body.data.users.find((u) => u.username === target.username);
    assert.ok(foundTarget);
    assert.equal(foundTarget.email, undefined);

    const suggestRes = await api('/api/users/suggestions', { token: viewerToken });
    assert.equal(suggestRes.status, 200);
    for (const suggested of suggestRes.body.data.users) {
      assert.equal(suggested.email, undefined);
    }

    const followRes = await api(`/api/users/${target._id}/follow`, {
      method: 'POST',
      token: viewerToken,
    });
    assert.equal(followRes.status, 200);
    assert.equal(followRes.body.data.user.email, undefined);
  });
});
