const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const app = require('../server');
const User = require('../models/User');
const Post = require('../models/Post');
const CampusMember = require('../models/CampusMember');
const generateToken = require('../utils/generateToken');
const { authorize } = require('../middleware/authMiddleware');

const { issueVerificationToken } = require('../utils/emailVerification');

// Mints a fresh raw email-verification token (the real one only exists inside the email).
async function mintEmailToken(email) {
  const doc = await User.findOne({ email }).select('+emailVerificationToken +emailVerificationExpires');
  const raw = issueVerificationToken(doc);
  await doc.save();
  return raw;
}

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase1_test';
  return url.toString();
}

let server;
let baseUrl;

async function api(route, { method = 'GET', body, token, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }
  let payload;
  if (body !== undefined) {
    if (typeof body === 'string') {
      payload = body;
      reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
    } else {
      payload = JSON.stringify(body);
      reqHeaders['Content-Type'] = 'application/json';
    }
  }

  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: reqHeaders,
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

async function createUserDirect({
  name,
  email,
  password = 'Password123',
  role = 'student',
  isVerified = true,
  isSuspended = false,
  verificationStatus = isVerified ? 'verified' : 'pending',
}) {
  const username = email.split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '') + Math.floor(Math.random() * 1000);
  return User.create({
    name,
    email,
    password,
    role,
    username,
    isVerified,
    verificationStatus,
    verificationMethod: 'admin_provisioned',
    verifiedAt: isVerified ? new Date() : null,
    isSuspended,
  });
}

describe('SWISH Phase 1 Authentication, Authorization & Regression Suite', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set in server/.env to run integration tests');
    assert.ok(process.env.JWT_SECRET, 'JWT_SECRET must be set in server/.env to run integration tests');

    process.env.CAMPUS_VERIFICATION_MODE = 'domain_or_roster';
    process.env.ALLOWED_CAMPUS_DOMAINS = 'campus.test.edu';
    process.env.CORS_ORIGIN = 'http://localhost:5173';
    process.env.SMTP_HOST = ''; // never send real email from tests
    process.env.AUTH_RATE_LIMIT_MAX = '1000';
    process.env.API_RATE_LIMIT_MAX = '1000';

    const testUri = buildTestMongoUri(process.env.MONGO_URI);
    await mongoose.connect(testUri);
    await Promise.all([User.init(), CampusMember.init(), Post.init()]);
    await Promise.all([User.deleteMany({}), CampusMember.deleteMany({}), Post.deleteMany({})]);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  beforeEach(async () => {
    process.env.CAMPUS_VERIFICATION_MODE = 'domain_or_roster';
    process.env.ALLOWED_CAMPUS_DOMAINS = 'campus.test.edu';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';
    process.env.API_RATE_LIMIT_MAX = '1000';
    await Promise.all([User.deleteMany({}), CampusMember.deleteMany({}), Post.deleteMany({})]);
  });

  it('rejects self-registration with admin role and never trusts frontend role escalation', async () => {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Sneaky User',
        email: 'sneaky@campus.test.edu',
        password: 'Password123',
        role: 'admin',
      },
    });

    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'UNAUTHORIZED_ROLE_ASSIGNMENT');
    const created = await User.findOne({ email: 'sneaky@campus.test.edu' });
    assert.equal(created, null);
  });

  it('blocks non-campus emails unless approved in CampusMember roster or configured domain', async () => {
    const blockedRes = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'External Person',
        email: 'outsider@gmail.com',
        password: 'Password123',
        role: 'student',
      },
    });
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedRes.body.code, 'CAMPUS_ELIGIBILITY_REQUIRED');

    // Now add the email to CampusMember roster via an Admin and verify roster-gated registration works
    const admin = await createUserDirect({
      name: 'Root Admin',
      email: 'admin@campus.test.edu',
      role: 'admin',
    });
    const adminToken = generateToken(admin);

    const rosterRes = await api('/api/admin/campus-members', {
      method: 'POST',
      token: adminToken,
      body: { email: 'invited@external.org', role: 'faculty', name: 'Visiting Faculty' },
    });
    assert.equal(rosterRes.status, 201);

    // Mismatched role vs roster designation should be rejected
    const mismatchRes = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Visiting Faculty',
        email: 'invited@external.org',
        password: 'Password123',
        role: 'student',
      },
    });
    assert.equal(mismatchRes.status, 403);

    // Matching role succeeds and starts unverified
    const okRes = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Visiting Faculty',
        email: 'invited@external.org',
        password: 'Password123',
        role: 'faculty',
      },
    });
    assert.equal(okRes.status, 201);
    assert.equal(okRes.body.data.user.isVerified, false);
    assert.equal(okRes.body.data.user.role, 'faculty');
    assert.equal(okRes.body.data.token, undefined);
  });

  it('validates registration inputs and handles duplicate registration safely', async () => {
    const malformed = await api('/api/auth/register', {
      method: 'POST',
      body: '{"name": "Bad JSON"',
    });
    assert.equal(malformed.status, 400);

    const weakPwd = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice', email: 'alice@campus.test.edu', password: 'short' },
    });
    assert.equal(weakPwd.status, 400);

    const injectionAttempt = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice', email: { $gt: '' }, password: 'Password123' },
    });
    assert.equal(injectionAttempt.status, 400);

    const valid = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice Student', email: 'alice@campus.test.edu', password: 'Password123', role: 'student' },
    });
    assert.equal(valid.status, 201);
    assert.equal(valid.body.data.user.isVerified, false);

    const duplicate = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice Student', email: 'alice@campus.test.edu', password: 'Password123', role: 'student' },
    });
    assert.equal(duplicate.status, 409);
  });

  it('requires email verification AND admin approval before login, and claims roster on approval', async () => {
    const admin = await createUserDirect({
      name: 'Approval Admin',
      email: 'approval.admin@campus.test.edu',
      role: 'admin',
    });
    const adminToken = generateToken(admin);

    const rosterRes = await api('/api/admin/campus-members', {
      method: 'POST',
      token: adminToken,
      body: { email: 'bob@campus.test.edu', role: 'student', name: 'Bob Student' },
    });
    assert.equal(rosterRes.status, 201);

    const regRes = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob Student', email: 'bob@campus.test.edu', password: 'Password123', role: 'student' },
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.body.data.user.isVerified, false);
    assert.equal(regRes.body.data.emailSent, true);

    // Step 1: login denied until the email link is used
    const emailLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@campus.test.edu', password: 'Password123' },
    });
    assert.equal(emailLogin.status, 403);
    assert.equal(emailLogin.body.code, 'EMAIL_NOT_VERIFIED');

    // Bad / malformed tokens are rejected; resend never reveals whether an account exists
    const badToken = await api('/api/auth/verify-email', { method: 'POST', body: { token: '0'.repeat(64) } });
    assert.equal(badToken.status, 400);
    const shortToken = await api('/api/auth/verify-email', { method: 'POST', body: { token: 'abc' } });
    assert.equal(shortToken.status, 400);
    const resendKnown = await api('/api/auth/resend-verification', { method: 'POST', body: { email: 'bob@campus.test.edu' } });
    const resendUnknown = await api('/api/auth/resend-verification', { method: 'POST', body: { email: 'ghost@campus.test.edu' } });
    assert.equal(resendKnown.status, 200);
    assert.deepEqual(resendUnknown.body, resendKnown.body);

    // Using the link verifies the email once; the token is single-use
    const rawToken = await mintEmailToken('bob@campus.test.edu');
    const verifyMail = await api('/api/auth/verify-email', { method: 'POST', body: { token: rawToken } });
    assert.equal(verifyMail.status, 200);
    assert.equal(verifyMail.body.data.approved, false);
    const reuse = await api('/api/auth/verify-email', { method: 'POST', body: { token: rawToken } });
    assert.equal(reuse.status, 400);

    // Step 2: still denied while awaiting admin approval
    const unverifiedLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@campus.test.edu', password: 'Password123' },
    });
    assert.equal(unverifiedLogin.status, 403);
    assert.equal(unverifiedLogin.body.code, 'ACCOUNT_UNVERIFIED');

    // Even with a minted JWT, unverified user is blocked from protected social APIs
    const bobDoc = await User.findOne({ email: 'bob@campus.test.edu' });
    const unverifiedToken = generateToken(bobDoc);
    const meBlocked = await api('/api/auth/me', { token: unverifiedToken });
    assert.equal(meBlocked.status, 403);
    const feedBlocked = await api('/api/posts/feed', { token: unverifiedToken });
    assert.equal(feedBlocked.status, 403);


    // Admin approves student account and claims campus roster entry
    const approveRes = await api(`/api/admin/users/${bobDoc._id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { approved: true },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.user.isVerified, true);

    const claimedRoster = await CampusMember.findOne({ email: 'bob@campus.test.edu' });
    assert.equal(String(claimedRoster.claimedBy), String(bobDoc._id));

    // Now student logs in directly using email and password without OTP
    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@campus.test.edu', password: 'Password123' },
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.body.data.token);
    assert.equal(loginRes.body.data.user.email, 'bob@campus.test.edu');

    const meRes = await api('/api/auth/me', { token: loginRes.body.data.token });
    assert.equal(meRes.status, 200);
  });

  it('handles incorrect password, missing/invalid/expired tokens, session restoration, and logout revocation', async () => {
    const user = await createUserDirect({
      name: 'Carol Faculty',
      email: 'carol@campus.test.edu',
      role: 'faculty',
      isVerified: true,
    });

    const wrongPwd = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'carol@campus.test.edu', password: 'WrongPassword1' },
    });
    assert.equal(wrongPwd.status, 401);

    const missingTok = await api('/api/auth/me');
    assert.equal(missingTok.status, 401);
    assert.equal(missingTok.body.code, 'NO_TOKEN');

    const invalidTok = await api('/api/auth/me', { token: 'not-a-valid-jwt' });
    assert.equal(invalidTok.status, 401);
    assert.equal(invalidTok.body.code, 'INVALID_TOKEN');

    const expiredToken = jwt.sign(
      { id: String(user._id), role: user.role, tv: 0 },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '-10s' }
    );
    const expiredRes = await api('/api/auth/me', { token: expiredToken });
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredRes.body.code, 'TOKEN_EXPIRED');

    // Successful login + session restoration
    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'carol@campus.test.edu', password: 'Password123' },
    });
    assert.equal(loginRes.status, 200);
    const activeToken = loginRes.body.data.token;

    const meRes = await api('/api/auth/me', { token: activeToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.role, 'faculty');

    // Logout revokes the token server-side
    const logoutRes = await api('/api/auth/logout', { method: 'POST', token: activeToken });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await api('/api/auth/me', { token: activeToken });
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.body.code, 'TOKEN_REVOKED');
  });

  it('maintains backward compatibility with legacy verified user documents', async () => {
    const bcrypt = require('bcryptjs');
    const hashedPassword = await bcrypt.hash('LegacyPass123', 12);
    const insertRes = await mongoose.connection.db.collection('users').insertOne({
      name: 'Legacy Student',
      username: 'legacystudent',
      email: 'legacy@gmail.com',
      password: hashedPassword,
      role: 'student',
      isVerified: true,
      isSuspended: false,
      followers: [],
      following: [],
      blockedUsers: [],
      postsCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'legacy@gmail.com', password: 'LegacyPass123' },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.data.user.id, String(insertRes.insertedId));
    assert.equal(loginRes.body.data.user.isVerified, true);

    const meRes = await api('/api/auth/me', { token: loginRes.body.data.token });
    assert.equal(meRes.status, 200);
  });

  it('changes password, rejects wrong current password, and revokes older sessions', async () => {
    const user = await createUserDirect({ name: 'Pat Password', email: 'pat@campus.test.edu' });
    const oldToken = generateToken(user);

    const wrong = await api('/api/auth/change-password', {
      method: 'POST',
      token: oldToken,
      body: { currentPassword: 'WrongPass123', newPassword: 'NewPassword456' },
    });
    assert.equal(wrong.status, 401);

    const weak = await api('/api/auth/change-password', {
      method: 'POST',
      token: oldToken,
      body: { currentPassword: 'Password123', newPassword: 'short' },
    });
    assert.equal(weak.status, 400);

    const same = await api('/api/auth/change-password', {
      method: 'POST',
      token: oldToken,
      body: { currentPassword: 'Password123', newPassword: 'Password123' },
    });
    assert.equal(same.status, 400);

    const ok = await api('/api/auth/change-password', {
      method: 'POST',
      token: oldToken,
      body: { currentPassword: 'Password123', newPassword: 'NewPassword456' },
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.data.token);

    // Old session is revoked, the fresh one works, and only the new password logs in
    assert.equal((await api('/api/auth/me', { token: oldToken })).status, 401);
    assert.equal((await api('/api/auth/me', { token: ok.body.data.token })).status, 200);
    const oldLogin = await api('/api/auth/login', { method: 'POST', body: { email: 'pat@campus.test.edu', password: 'Password123' } });
    assert.equal(oldLogin.status, 401);
    const newLogin = await api('/api/auth/login', { method: 'POST', body: { email: 'pat@campus.test.edu', password: 'NewPassword456' } });
    assert.equal(newLogin.status, 200);

    // No token -> blocked
    const anon = await api('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword: 'x', newPassword: 'NewPassword789' },
    });
    assert.equal(anon.status, 401);
  });

  it('lets a user deactivate (reversible) or permanently delete their account', async () => {
    const alice = await createUserDirect({ name: 'Alice Leaving', email: 'alice.leaving@campus.test.edu' });
    const bob = await createUserDirect({ name: 'Bob Staying', email: 'bob.staying@campus.test.edu' });
    const aliceToken = generateToken(alice);
    const bobToken = generateToken(bob);

    const bobPost = await Post.create({
      user: bob._id,
      caption: 'Bob post',
      likes: [alice._id],
      comments: [{ user: alice._id, text: 'Nice one' }],
    });
    const alicePost = await Post.create({ user: alice._id, caption: 'Alice post' });
    await User.updateOne({ _id: bob._id }, { $addToSet: { following: alice._id } });
    await User.updateOne({ _id: alice._id }, { $addToSet: { followers: bob._id } });

    // Both actions need the right password; delete also needs the typed word
    const wrongPw = await api('/api/auth/deactivate', { method: 'POST', token: aliceToken, body: { password: 'Nope12345' } });
    assert.equal(wrongPw.status, 401);
    const noWord = await api('/api/auth/delete-account', { method: 'POST', token: aliceToken, body: { password: 'Password123' } });
    assert.equal(noWord.status, 400);
    const anon = await api('/api/auth/deactivate', { method: 'POST', body: { password: 'Password123' } });
    assert.equal(anon.status, 401);

    // Deactivate: signed out everywhere, hidden from others
    const deact = await api('/api/auth/deactivate', { method: 'POST', token: aliceToken, body: { password: 'Password123' } });
    assert.equal(deact.status, 200);
    assert.equal((await api('/api/auth/me', { token: aliceToken })).status, 401);
    assert.equal((await api(`/api/users/${alice._id}/followers`, { token: bobToken })).status, 404);
    assert.ok(await Post.findById(alicePost._id), 'deactivation must not delete data');

    // Signing in reactivates
    const back = await api('/api/auth/login', { method: 'POST', body: { email: 'alice.leaving@campus.test.edu', password: 'Password123' } });
    assert.equal(back.status, 200);
    assert.equal(back.body.data.reactivated, true);
    assert.equal((await api(`/api/users/${alice._id}/followers`, { token: bobToken })).status, 200);

    // Delete: everything of theirs goes, other people's data stays consistent
    const del = await api('/api/auth/delete-account', {
      method: 'POST',
      token: back.body.data.token,
      body: { password: 'Password123', confirmation: 'DELETE' },
    });
    assert.equal(del.status, 200);
    assert.equal(await User.findById(alice._id), null);
    assert.equal(await Post.findById(alicePost._id), null);
    const bobPostAfter = await Post.findById(bobPost._id);
    assert.equal(bobPostAfter.likes.length, 0);
    assert.equal(bobPostAfter.comments.length, 0);
    const bobAfter = await User.findById(bob._id);
    assert.equal(bobAfter.following.length, 0);
    const gone = await api('/api/auth/login', { method: 'POST', body: { email: 'alice.leaving@campus.test.edu', password: 'Password123' } });
    assert.equal(gone.status, 401);

    // The only active admin cannot leave
    const admin = await createUserDirect({ name: 'Solo Admin', email: 'solo.admin@campus.test.edu', role: 'admin' });
    const lastAdmin = await api('/api/auth/deactivate', { method: 'POST', token: generateToken(admin), body: { password: 'Password123' } });
    assert.equal(lastAdmin.status, 409);
    assert.equal(lastAdmin.body.code, 'LAST_ADMIN');
  });

  it('enforces RBAC for student, faculty, and admin roles and secures admin provisioning', async () => {
    const student = await createUserDirect({ name: 'Stu', email: 'stu@campus.test.edu', role: 'student' });
    const faculty = await createUserDirect({ name: 'Fac', email: 'fac@campus.test.edu', role: 'faculty' });
    const admin = await createUserDirect({ name: 'Adm', email: 'adm@campus.test.edu', role: 'admin' });

    const studentToken = generateToken(student);
    const facultyToken = generateToken(faculty);
    const adminToken = generateToken(admin);

    // Student & faculty cannot access admin endpoints
    for (const token of [studentToken, facultyToken]) {
      const listRes = await api('/api/admin/users', { token });
      assert.equal(listRes.status, 403);
      assert.equal(listRes.body.code, 'FORBIDDEN');

      const provRes = await api('/api/admin/users/admin', {
        method: 'POST',
        token,
        body: { name: 'Rogue Admin', email: 'rogue@campus.test.edu', password: 'Password123' },
      });
      assert.equal(provRes.status, 403);
    }

    // Verified admin can list users, provision new admin, and verify pending users
    const pendingUser = await createUserDirect({
      name: 'Pending Student',
      email: 'pending@campus.test.edu',
      role: 'student',
      isVerified: false,
    });

    const adminList = await api('/api/admin/users?status=pending', { token: adminToken });
    assert.equal(adminList.status, 200);
    assert.equal(adminList.body.data.users.length, 1);

    const approveRes = await api(`/api/admin/users/${pendingUser._id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { approved: true },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.user.isVerified, true);

    const newAdminRes = await api('/api/admin/users/admin', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Second Admin', email: 'admin2@campus.test.edu', password: 'Password123' },
    });
    assert.equal(newAdminRes.status, 201);
    assert.equal(newAdminRes.body.data.user.role, 'admin');
    assert.equal(newAdminRes.body.data.user.isVerified, true);

    // Direct authorize() unit verification for student & faculty middlewares
    const runAuthorize = (roles, user) =>
      new Promise((resolve) => {
        const req = { user };
        const res = {
          statusCode: 200,
          status(code) {
            this.statusCode = code;
            return this;
          },
          json(body) {
            resolve({ status: this.statusCode, body });
          },
        };
        authorize(...roles)(req, res, () => resolve({ status: 200, next: true }));
      });

    assert.equal((await runAuthorize(['student'], student)).next, true);
    assert.equal((await runAuthorize(['faculty'], student)).status, 403);
    assert.equal((await runAuthorize(['faculty'], faculty)).next, true);
    assert.equal((await runAuthorize(['admin'], faculty)).status, 403);
  });

  it('preserves existing posts, feed, likes, comments, search, and follow workflows (regression)', async () => {
    const alice = await createUserDirect({ name: 'Alice', email: 'alice2@campus.test.edu', role: 'student' });
    const bob = await createUserDirect({ name: 'Bob', email: 'bob2@campus.test.edu', role: 'faculty' });
    const aliceToken = generateToken(alice);
    const bobToken = generateToken(bob);

    // Follow
    const followRes = await api(`/api/users/${bob._id}/follow`, { method: 'POST', token: aliceToken });
    assert.equal(followRes.status, 200);
    assert.equal(followRes.body.data.isFollowing, true);

    // Search (including regex metacharacters safely)
    const searchRes = await api('/api/users/search?q=Bob', { token: aliceToken });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.data.users.length, 1);

    const safeRegexSearch = await api('/api/users/search?q=%5B%5C(', { token: aliceToken });
    assert.equal(safeRegexSearch.status, 200);

    // Create post
    const postRes = await api('/api/posts', {
      method: 'POST',
      token: bobToken,
      body: { caption: 'Hello SWISH campus!' },
    });
    assert.equal(postRes.status, 201);
    const postId = postRes.body.data.post.id;

    // Feed shows followed user's post
    const feedRes = await api('/api/posts/feed', { token: aliceToken });
    assert.equal(feedRes.status, 200);
    assert.equal(feedRes.body.data.posts.length, 1);

    // Like & comment
    const likeRes = await api(`/api/posts/${postId}/like`, { method: 'POST', token: aliceToken });
    assert.equal(likeRes.status, 200);
    assert.equal(likeRes.body.data.liked, true);

    const commentRes = await api(`/api/posts/${postId}/comments`, {
      method: 'POST',
      token: aliceToken,
      body: { text: 'Welcome!' },
    });
    assert.equal(commentRes.status, 201);
    assert.equal(commentRes.body.data.commentsCount, 1);

    // Non-owner cannot delete post
    const nonOwnerDelete = await api(`/api/posts/${postId}`, { method: 'DELETE', token: aliceToken });
    assert.equal(nonOwnerDelete.status, 404);

    // Owner can delete post
    const ownerDelete = await api(`/api/posts/${postId}`, { method: 'DELETE', token: bobToken });
    assert.equal(ownerDelete.status, 200);

    // Invalid ObjectId returns 400 instead of 500
    const badId = await api('/api/posts/not-an-id', { token: aliceToken });
    assert.equal(badId.status, 400);
  });

  it('applies Helmet security headers, strict CORS policy, and rate limiting', async () => {
    const allowedOriginRes = await api('/', {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(allowedOriginRes.status, 200);
    assert.equal(allowedOriginRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(allowedOriginRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const disallowedOriginRes = await api('/', {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(disallowedOriginRes.status, 403);

    // Rate limit enforcement test
    process.env.AUTH_RATE_LIMIT_MAX = '2';
    await api('/api/auth/login', { method: 'POST', body: { email: 'nobody@campus.test.edu', password: 'Password123' } });
    await api('/api/auth/login', { method: 'POST', body: { email: 'nobody@campus.test.edu', password: 'Password123' } });
    const limited = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'nobody@campus.test.edu', password: 'Password123' },
    });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, 'RATE_LIMITED');
  });
});
