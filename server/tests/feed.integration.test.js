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
  url.pathname = '/swish_phase4_feed_test';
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

async function createUser({ name, email, isVerified = true }) {
  const username = `${email.split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '')}${Math.floor(Math.random() * 10000)}`;
  return User.create({
    name,
    email,
    password: 'Password123',
    role: 'student',
    username,
    isVerified,
    verificationStatus: isVerified ? 'verified' : 'pending',
    verificationMethod: 'admin_provisioned',
    verifiedAt: isVerified ? new Date() : null,
  });
}

describe('SWISH Phase 4 - Feed Management & Integration (FR-04)', () => {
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

  it('requires authentication and verified status on GET /api/posts/feed and handles empty feeds', async () => {
    const unverified = await createUser({ name: 'Unver', email: 'unverfeed@campus.test.edu', isVerified: false });
    const verified = await createUser({ name: 'Ver', email: 'verfeed@campus.test.edu', isVerified: true });

    const expiredToken = jwt.sign(
      { id: String(verified._id), role: verified.role, tv: 0 },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '-10s' }
    );

    assert.equal((await api('/api/posts/feed')).status, 401);
    assert.equal((await api('/api/posts/feed', { token: expiredToken })).status, 401);
    assert.equal((await api('/api/posts/feed', { token: generateToken(unverified) })).status, 403);

    const emptyFeed = await api('/api/posts/feed?page=1&limit=10', { token: generateToken(verified) });
    assert.equal(emptyFeed.status, 200);
    assert.deepEqual(emptyFeed.body.data.posts, []);
    assert.deepEqual(emptyFeed.body.data.pagination, {
      page: 1,
      limit: 10,
      total: 0,
      hasMore: false,
    });
  });

  it('rejects invalid pagination parameters with 400 Bad Request', async () => {
    const user = await createUser({ name: 'Pag User', email: 'pag@campus.test.edu' });
    const token = generateToken(user);

    for (const badQuery of [
      '?page=0',
      '?page=-1',
      '?page=abc',
      '?limit=0',
      '?limit=-5',
      '?limit=xyz',
      '?page=1.5',
    ]) {
      const res = await api(`/api/posts/feed${badQuery}`, { token });
      assert.equal(res.status, 400, `Expected 400 for query ${badQuery}`);
    }
  });

  it('orders newest posts first, paginates without duplicates, and respects following/blocked filters', async () => {
    const viewer = await createUser({ name: 'Viewer', email: 'viewer@campus.test.edu' });
    const followed = await createUser({ name: 'Followed', email: 'followed@campus.test.edu' });
    const unfollowed = await createUser({ name: 'Unfollowed', email: 'unfollowed@campus.test.edu' });
    const blocked = await createUser({ name: 'Blocked', email: 'blocked@campus.test.edu' });

    await User.findByIdAndUpdate(viewer._id, {
      $addToSet: { following: { $each: [followed._id, blocked._id] }, blockedUsers: blocked._id },
    });

    const viewerToken = generateToken(viewer);

    // Create 5 visible posts (mix of self and followed) with explicit timestamps + 2 hidden posts
    const baseTime = Date.now() - 60_000;
    const expectedIdsNewestFirst = [];
    for (let i = 0; i < 5; i += 1) {
      const author = i % 2 === 0 ? viewer._id : followed._id;
      const doc = await Post.create({
        user: author,
        caption: `Post #${i}`,
        createdAt: new Date(baseTime + i * 1000),
      });
      expectedIdsNewestFirst.unshift(String(doc._id));
    }

    await Post.create({ user: unfollowed._id, caption: 'Should not appear (unfollowed)' });
    await Post.create({ user: blocked._id, caption: 'Should not appear (blocked)' });

    // Walk pages with limit=2: page 1 (2 items), page 2 (2 items), page 3 (1 item)
    const page1 = await api('/api/posts/feed?page=1&limit=2', { token: viewerToken });
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.posts.length, 2);
    assert.deepEqual(page1.body.data.pagination, { page: 1, limit: 2, total: 5, hasMore: true });

    const page2 = await api('/api/posts/feed?page=2&limit=2', { token: viewerToken });
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.posts.length, 2);
    assert.deepEqual(page2.body.data.pagination, { page: 2, limit: 2, total: 5, hasMore: true });

    const page3 = await api('/api/posts/feed?page=3&limit=2', { token: viewerToken });
    assert.equal(page3.status, 200);
    assert.equal(page3.body.data.posts.length, 1);
    assert.deepEqual(page3.body.data.pagination, { page: 3, limit: 2, total: 5, hasMore: false });

    const beyondPage = await api('/api/posts/feed?page=4&limit=2', { token: viewerToken });
    assert.equal(beyondPage.status, 200);
    assert.equal(beyondPage.body.data.posts.length, 0);
    assert.equal(beyondPage.body.data.pagination.hasMore, false);

    // Combine pages and confirm exact newest-first order and zero duplicates
    const combinedIds = [
      ...page1.body.data.posts,
      ...page2.body.data.posts,
      ...page3.body.data.posts,
    ].map((p) => p.id);

    assert.equal(new Set(combinedIds).size, 5, 'Paginated feed must contain zero duplicate posts');
    assert.deepEqual(combinedIds, expectedIdsNewestFirst);
  });

  it('reflects deleted posts and preserves likes/comments regression on feed', async () => {
    const alice = await createUser({ name: 'Alice', email: 'alicefeed@campus.test.edu' });
    const bob = await createUser({ name: 'Bob', email: 'bobfeed@campus.test.edu' });
    await User.findByIdAndUpdate(alice._id, { $addToSet: { following: bob._id } });

    const aliceToken = generateToken(alice);
    const bobToken = generateToken(bob);

    const created = await api('/api/posts', {
      method: 'POST',
      token: bobToken,
      body: { caption: 'Bob feed post' },
    });
    assert.equal(created.status, 201);
    const postId = created.body.data.post.id;

    // Alice likes and comments on Bob's post
    const likeRes = await api(`/api/posts/${postId}/like`, { method: 'POST', token: aliceToken });
    assert.equal(likeRes.status, 200);
    assert.equal(likeRes.body.data.liked, true);

    const commentRes = await api(`/api/posts/${postId}/comments`, {
      method: 'POST',
      token: aliceToken,
      body: { text: 'Nice post!' },
    });
    assert.equal(commentRes.status, 201);

    // Refresh feed -> shows updated isLiked, likesCount, commentsCount
    const feedBeforeDelete = await api('/api/posts/feed', { token: aliceToken });
    assert.equal(feedBeforeDelete.status, 200);
    assert.equal(feedBeforeDelete.body.data.posts.length, 1);
    assert.equal(feedBeforeDelete.body.data.posts[0].isLiked, true);
    assert.equal(feedBeforeDelete.body.data.posts[0].likesCount, 1);
    assert.equal(feedBeforeDelete.body.data.posts[0].commentsCount, 1);

    // Bob deletes post -> removed from Alice's feed on refresh
    const delRes = await api(`/api/posts/${postId}`, { method: 'DELETE', token: bobToken });
    assert.equal(delRes.status, 200);

    const feedAfterDelete = await api('/api/posts/feed', { token: aliceToken });
    assert.equal(feedAfterDelete.status, 200);
    assert.equal(feedAfterDelete.body.data.posts.length, 0);
    assert.equal(feedAfterDelete.body.data.pagination.total, 0);
  });
});
