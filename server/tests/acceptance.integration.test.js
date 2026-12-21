const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.API_RATE_LIMIT_MAX = '1000';
process.env.SMTP_HOST = ''; // never send real email from tests
    process.env.AUTH_RATE_LIMIT_MAX = '1000';

const app = require('../server');
const User = require('../models/User');
const Post = require('../models/Post');
const Report = require('../models/Report');
const Notification = require('../models/Notification');
const CampusMember = require('../models/CampusMember');
const { issueVerificationToken } = require('../utils/emailVerification');
const { POSTS_UPLOAD_DIR } = require('../middleware/uploadMiddleware');

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase10_acceptance_test';
  return url.toString();
}

const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

let server;
let baseUrl;
const createdPostFiles = new Set();

async function api(route, { method = 'GET', body, rawBody, token, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
  } else if (body instanceof FormData) {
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
  return { status: response.status, body: json, text };
}

async function createVerifiedUser({ name, email, role = 'student' }) {
  const username = `${email.split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '')}${Math.floor(Math.random() * 10000)}`;
  const user = await User.create({
    name,
    email,
    password: 'Password123',
    role,
    username,
    isVerified: true,
    verificationStatus: 'verified',
    verificationMethod: 'admin_provisioned',
    verifiedAt: new Date(),
  });
  const loginRes = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'Password123' },
  });
  assert.equal(loginRes.status, 200);
  return { user, token: loginRes.body.data.token };
}

describe('SWISH Phase 10 - End-to-End Acceptance & Server Resilience Suite (AC-01..AC-06)', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set');
    assert.ok(process.env.JWT_SECRET, 'JWT_SECRET must be set');

    process.env.CAMPUS_VERIFICATION_MODE = 'domain_or_roster';
    process.env.ALLOWED_CAMPUS_DOMAINS = 'campus.edu';
    process.env.EMAIL_VERIFICATION_REQUIRED = 'true';

    await mongoose.connect(buildTestMongoUri(process.env.MONGO_URI));
    await Promise.all([
      User.init(),
      Post.init(),
      Report.init(),
      Notification.init(),
      CampusMember.init(),
    ]);
    await Promise.all([
      User.deleteMany({}),
      Post.deleteMany({}),
      Report.deleteMany({}),
      Notification.deleteMany({}),
      CampusMember.deleteMany({}),
    ]);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    for (const filename of createdPostFiles) {
      const target = path.join(POSTS_UPLOAD_DIR, path.basename(filename));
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
    await Promise.all([
      User.deleteMany({}),
      Post.deleteMany({}),
      Report.deleteMany({}),
      Notification.deleteMany({}),
      CampusMember.deleteMany({}),
    ]);
  });

  it('verifies server health check, public verification-config, 404 fallback, and malformed JSON rejection', async () => {
    const health = await api('/');
    assert.equal(health.status, 200);
    assert.equal(health.body.success, true);
    assert.equal(health.body.message, 'Swish backend is running');

    const config = await api('/api/auth/verification-config');
    assert.equal(config.status, 200);
    assert.equal(config.body.data.mode, 'domain_or_roster');
    assert.deepEqual(config.body.data.allowedDomains, ['campus.edu']);

    const unknown = await api('/api/does-not-exist');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.success, false);
    assert.equal(unknown.body.message, 'Route not found');

    const malformed = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      rawBody: '{"email": "broken-json',
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.success, false);
    assert.equal(malformed.body.message, 'Malformed JSON request body');
  });

  it('validates AC-01..AC-06 in a complete end-to-end campus workflow', async () => {
    // AC-01: Non-campus registration is rejected; campus registration starts unverified and cannot log in
    const externalReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'External User',
        email: 'outsider@gmail.com',
        password: 'Password123',
        role: 'student',
      },
    });
    assert.equal(externalReg.status, 403);
    assert.equal(externalReg.body.code, 'CAMPUS_ELIGIBILITY_REQUIRED');

    const campusReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Student One',
        email: 'student.ac@campus.edu',
        password: 'Password123',
        role: 'student',
      },
    });
    assert.equal(campusReg.status, 201);
    assert.equal(campusReg.body.data.user.isVerified, false);

    const blockedLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'student.ac@campus.edu', password: 'Password123' },
    });
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.body.code, 'EMAIL_NOT_VERIFIED');

    // Confirm the email (token minted directly; the real one is only in the email), still needs approval
    const studentDoc = await User.findOne({ email: 'student.ac@campus.edu' }).select(
      '+emailVerificationToken +emailVerificationExpires'
    );
    const rawEmailToken = issueVerificationToken(studentDoc);
    await studentDoc.save();
    const emailOk = await api('/api/auth/verify-email', { method: 'POST', body: { token: rawEmailToken } });
    assert.equal(emailOk.status, 200);

    const stillBlocked = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'student.ac@campus.edu', password: 'Password123' },
    });
    assert.equal(stillBlocked.status, 403);
    assert.equal(stillBlocked.body.code, 'ACCOUNT_UNVERIFIED');

    // Provision verified actors (Admin verifies Student One; Faculty & Student Two join)
    const { token: adminToken } = await createVerifiedUser({
      name: 'Campus Admin',
      email: 'admin.ac@campus.edu',
      role: 'admin',
    });
    const verifyRes = await api(`/api/admin/users/${campusReg.body.data.user.id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { approved: true },
    });
    assert.equal(verifyRes.status, 200);

    const studentOneLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'student.ac@campus.edu', password: 'Password123' },
    });
    assert.equal(studentOneLogin.status, 200);
    const aliceToken = studentOneLogin.body.data.token;
    const aliceId = studentOneLogin.body.data.user.id;
    const aliceUsername = studentOneLogin.body.data.user.username;

    const { user: bob, token: bobToken } = await createVerifiedUser({
      name: 'Faculty Two',
      email: 'faculty.ac@campus.edu',
      role: 'faculty',
    });

    // AC-05: Bob follows Alice -> follower/following counts update on both profiles
    const followRes = await api(`/api/users/${aliceId}/follow`, {
      method: 'POST',
      token: bobToken,
    });
    assert.equal(followRes.status, 200);
    assert.equal(followRes.body.data.isFollowing, true);
    assert.equal(followRes.body.data.user.followersCount, 1);
    assert.equal(followRes.body.data.currentUserFollowingCount, 1);

    const aliceProfile = await api(`/api/users/${aliceUsername}`, { token: aliceToken });
    const bobProfile = await api(`/api/users/${bob.username}`, { token: bobToken });
    assert.equal(aliceProfile.body.data.user.followersCount, 1);
    assert.equal(bobProfile.body.data.user.followingCount, 1);

    // AC-02: Verified user creates an image post with caption and sees it in feed
    const form = new FormData();
    form.append('caption', 'Acceptance test campus photo');
    form.append('image', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'campus.png');

    const createRes = await api('/api/posts', {
      method: 'POST',
      token: aliceToken,
      body: form,
    });
    assert.equal(createRes.status, 201);
    const createdPost = createRes.body.data.post;
    assert.ok(/^https:\/\//.test(createdPost.image), 'post image must be a Cloudinary https URL');
    createdPostFiles.add(createdPost.image);

    const feedRes = await api('/api/posts/feed', { token: bobToken });
    assert.equal(feedRes.status, 200);
    const inFeed = feedRes.body.data.posts.find((p) => p.id === createdPost.id);
    assert.ok(inFeed);
    assert.equal(inFeed.caption, 'Acceptance test campus photo');

    // AC-03: Liking a post updates its like count accurately
    const likeRes = await api(`/api/posts/${createdPost.id}/like`, {
      method: 'POST',
      token: bobToken,
    });
    assert.equal(likeRes.status, 200);
    assert.equal(likeRes.body.data.liked, true);
    assert.equal(likeRes.body.data.likesCount, 1);

    // AC-04: Commenting persists and appears on the post
    const commentRes = await api(`/api/posts/${createdPost.id}/comments`, {
      method: 'POST',
      token: bobToken,
      body: { text: 'Great campus update!' },
    });
    assert.equal(commentRes.status, 201);
    assert.equal(commentRes.body.data.commentsCount, 1);

    const postDetail = await api(`/api/posts/${createdPost.id}`, { token: aliceToken });
    assert.equal(postDetail.status, 200);
    assert.equal(postDetail.body.data.post.likesCount, 1);
    assert.equal(postDetail.body.data.post.commentsCount, 1);
    assert.equal(postDetail.body.data.post.comments[0].text, 'Great campus update!');

    // Notifications check for Alice (follow + like + comment = 3 unread)
    const notifRes = await api('/api/notifications/unread-count', { token: aliceToken });
    assert.equal(notifRes.status, 200);
    assert.equal(notifRes.body.data.unreadCount, 3);

    // AC-06: User reports post; admin reviews and removes it cleanly
    const reportRes = await api(`/api/posts/${createdPost.id}/report`, {
      method: 'POST',
      token: bobToken,
      body: { reason: 'inappropriate_content', description: 'Acceptance check' },
    });
    assert.equal(reportRes.status, 201);
    const reportId = reportRes.body.data.report.id;

    const moderateRes = await api(`/api/admin/reports/${reportId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { action: 'remove_post', notes: 'Removed during AC-06 validation' },
    });
    assert.equal(moderateRes.status, 200);
    assert.equal(moderateRes.body.data.report.status, 'resolved');
    assert.equal(moderateRes.body.data.report.moderationAction, 'post_removed');

    const deletedLookup = await api(`/api/posts/${createdPost.id}`, { token: aliceToken });
    assert.equal(deletedLookup.status, 404);

    // Local post image & post-based notifications cleaned up
    const localImagePath = path.join(POSTS_UPLOAD_DIR, path.basename(createdPost.image));
    assert.equal(fs.existsSync(localImagePath), false);
    const notifAfterDelete = await api('/api/notifications/unread-count', { token: aliceToken });
    assert.equal(notifAfterDelete.body.data.unreadCount, 1); // Only follow notification remains
  });
});
