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
const generateToken = require('../utils/generateToken');

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase6_explore_test';
  return url.toString();
}

let server;
let baseUrl;

async function api(route, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  let payload;
  if (body !== undefined) {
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
  return { status: response.status, body: json };
}

async function createUser({ name, email, role = 'student', isVerified = true, isSuspended = false }) {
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
    isSuspended,
  });
}

describe('SWISH Phase 6 - Explore & Trending (FR-08)', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set');
    assert.ok(process.env.JWT_SECRET, 'JWT_SECRET must be set');

    process.env.CORS_ORIGIN = 'http://localhost:5173';
    process.env.API_RATE_LIMIT_MAX = '1000';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';

    await mongoose.connect(buildTestMongoUri(process.env.MONGO_URI));
    await Promise.all([User.init(), Post.init()]);
    await Promise.all([User.deleteMany({}), Post.deleteMany({})]);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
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
    await Promise.all([User.deleteMany({}), Post.deleteMany({})]);
  });

  it('requires verified auth for /api/posts/explore and /api/users/search and handles empty/invalid params', async () => {
    const unverified = await createUser({ name: 'Unver', email: 'e_unver@campus.test.edu', isVerified: false });
    const viewer = await createUser({ name: 'Viewer', email: 'e_viewer@campus.test.edu' });

    const expiredToken = jwt.sign(
      { id: String(viewer._id), role: viewer.role, tv: 0 },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '-10s' }
    );

    assert.equal((await api('/api/posts/explore')).status, 401);
    assert.equal((await api('/api/posts/explore', { token: expiredToken })).status, 401);
    assert.equal((await api('/api/posts/explore', { token: generateToken(unverified) })).status, 403);
    assert.equal((await api('/api/users/search?q=Viewer')).status, 401);
    assert.equal((await api('/api/users/search?q=Viewer', { token: generateToken(unverified) })).status, 403);

    const viewerToken = generateToken(viewer);
    assert.equal((await api('/api/posts/explore?page=0', { token: viewerToken })).status, 400);
    assert.equal((await api('/api/posts/explore?days=0', { token: viewerToken })).status, 400);
    assert.equal((await api('/api/posts/explore?days=abc', { token: viewerToken })).status, 400);

    const emptyExplore = await api('/api/posts/explore', { token: viewerToken });
    assert.equal(emptyExplore.status, 200);
    assert.deepEqual(emptyExplore.body.data.posts, []);
    assert.equal(emptyExplore.body.data.pagination.total, 0);
    assert.equal(emptyExplore.body.data.pagination.hasMore, false);
  });

  it('ranks trending posts by engagement, filters recent window, and discovers unfollowed users posts', async () => {
    const viewer = await createUser({ name: 'Viewer', email: 'rank_viewer@campus.test.edu' });
    const creator1 = await createUser({ name: 'Creator One', email: 'rank_c1@campus.test.edu' });
    const creator2 = await createUser({ name: 'Creator Two', email: 'rank_c2@campus.test.edu' });
    const viewerToken = generateToken(viewer);

    const now = Date.now();
    // Low engagement (score = 2)
    const lowPost = await Post.create({
      user: creator1._id,
      caption: 'Low engagement',
      likes: [viewer._id],
      createdAt: new Date(now - 60_000),
    });

    // Highest engagement (1 like * 2 + 2 comments * 3 = 8)
    const topPost = await Post.create({
      user: creator2._id,
      caption: 'Top trending post',
      likes: [viewer._id],
      comments: [
        { user: viewer._id, text: 'First!' },
        { user: creator1._id, text: 'Second!' },
      ],
      createdAt: new Date(now - 120_000),
    });

    // Medium engagement (2 likes * 2 = 4)
    const midPost = await Post.create({
      user: creator1._id,
      caption: 'Medium post',
      likes: [viewer._id, creator2._id],
      createdAt: new Date(now - 90_000),
    });

    // Old post outside 30-day window (high engagement, should be excluded by default 30d window)
    await Post.create({
      user: creator2._id,
      caption: 'Ancient post',
      likes: [viewer._id, creator1._id, creator2._id],
      comments: [{ user: viewer._id, text: 'Old comment' }],
      createdAt: new Date(now - 45 * 24 * 60 * 60 * 1000),
    });

    // Paginate limit=2 -> page 1 returns [topPost, midPost], page 2 returns [lowPost]
    const page1 = await api('/api/posts/explore?page=1&limit=2', { token: viewerToken });
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.posts.length, 2);
    assert.equal(page1.body.data.posts[0].id, String(topPost._id));
    assert.equal(page1.body.data.posts[0].trendingScore, 8);
    assert.equal(page1.body.data.posts[1].id, String(midPost._id));
    assert.equal(page1.body.data.posts[1].trendingScore, 4);
    assert.equal(page1.body.data.pagination.hasMore, true);
    assert.equal(page1.body.data.pagination.total, 3);

    const page2 = await api('/api/posts/explore?page=2&limit=2', { token: viewerToken });
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.posts.length, 1);
    assert.equal(page2.body.data.posts[0].id, String(lowPost._id));
    assert.equal(page2.body.data.pagination.hasMore, false);

    // Expanding days=60 includes the 45-day-old post
    const expanded = await api('/api/posts/explore?days=60', { token: viewerToken });
    assert.equal(expanded.status, 200);
    assert.equal(expanded.body.data.posts.length, 4);
  });

  it('excludes deleted posts, suspended/unverified authors, and mutually blocked users from explore and search', async () => {
    const viewer = await createUser({ name: 'Viewer', email: 'sec_viewer@campus.test.edu' });
    const eligible = await createUser({ name: 'Eligible Student', email: 'sec_ok@campus.test.edu' });
    const suspended = await createUser({
      name: 'Suspended User',
      email: 'sec_susp@campus.test.edu',
      isSuspended: true,
    });
    const unverified = await createUser({
      name: 'Unverified User',
      email: 'sec_unver@campus.test.edu',
      isVerified: false,
    });
    const blockedByViewer = await createUser({ name: 'Blocked By Viewer', email: 'sec_b1@campus.test.edu' });
    const blockedViewer = await createUser({ name: 'Blocked Viewer', email: 'sec_b2@campus.test.edu' });

    await User.findByIdAndUpdate(viewer._id, { $addToSet: { blockedUsers: blockedByViewer._id } });
    await User.findByIdAndUpdate(blockedViewer._id, { $addToSet: { blockedUsers: viewer._id } });

    const okPost = await Post.create({ user: eligible._id, caption: 'Visible post' });
    const toDelete = await Post.create({ user: eligible._id, caption: 'Deleted post' });
    await Post.create({ user: suspended._id, caption: 'Suspended post' });
    await Post.create({ user: unverified._id, caption: 'Unverified post' });
    await Post.create({ user: blockedByViewer._id, caption: 'Blocked1 post' });
    await Post.create({ user: blockedViewer._id, caption: 'Blocked2 post' });
    await toDelete.deleteOne();

    const viewerToken = generateToken(viewer);

    const exploreRes = await api('/api/posts/explore', { token: viewerToken });
    assert.equal(exploreRes.status, 200);
    assert.equal(exploreRes.body.data.posts.length, 1);
    assert.equal(exploreRes.body.data.posts[0].id, String(okPost._id));

    // Profile discovery search excludes suspended, unverified, and mutually blocked users
    const searchRes = await api('/api/users/search?q=sec_', { token: viewerToken });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.data.users.length, 1);
    assert.equal(searchRes.body.data.users[0].id, String(eligible._id));
    assert.equal(searchRes.body.data.users[0].password, undefined);
    assert.equal(searchRes.body.data.users[0].tokenVersion, undefined);

    // Suggestions also exclude mutually blocked users
    const sugRes = await api('/api/users/suggestions', { token: viewerToken });
    assert.equal(sugRes.status, 200);
    assert.equal(sugRes.body.data.users.length, 1);
    assert.equal(sugRes.body.data.users[0].id, String(eligible._id));

    // Empty search results return clean empty array
    const noMatchRes = await api('/api/users/search?q=nonexistent_xyz_999', { token: viewerToken });
    assert.equal(noMatchRes.status, 200);
    assert.deepEqual(noMatchRes.body.data.users, []);
  });
});
