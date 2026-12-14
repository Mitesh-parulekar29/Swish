const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.API_RATE_LIMIT_MAX = '1000';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

const app = require('../server');
const User = require('../models/User');
const Post = require('../models/Post');
const Notification = require('../models/Notification');
const generateToken = require('../utils/generateToken');

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase8_notifications_test';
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

async function createUser({
  name,
  email,
  role = 'student',
  isVerified = true,
  isSuspended = false,
}) {
  const username = `${email.split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '')}${Math.floor(Math.random() * 10000)}`;
  return User.create({
    name,
    email,
    password: 'Password123',
    role,
    username,
    isVerified,
    isSuspended,
    verificationStatus: isVerified ? 'verified' : 'pending',
    verificationMethod: 'admin_provisioned',
    verifiedAt: isVerified ? new Date() : null,
  });
}

describe('SWISH Phase 8 - Notifications System (FR-10)', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set');
    assert.ok(process.env.JWT_SECRET, 'JWT_SECRET must be set');

    await mongoose.connect(buildTestMongoUri(process.env.MONGO_URI));
    await Promise.all([User.init(), Post.init(), Notification.init()]);
    await Promise.all([
      User.deleteMany({}),
      Post.deleteMany({}),
      Notification.deleteMany({}),
    ]);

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
    await Promise.all([
      User.deleteMany({}),
      Post.deleteMany({}),
      Notification.deleteMany({}),
    ]);
  });

  it('creates like, comment, and follow notifications, prevents self-notifications, and exposes safe fields', async () => {
    const alice = await createUser({ name: 'Alice', email: 'alice1@campus.edu' });
    const bob = await createUser({ name: 'Bob', email: 'bob1@campus.edu' });
    const aliceToken = generateToken(alice._id, alice.tokenVersion);
    const bobToken = generateToken(bob._id, bob.tokenVersion);

    const post = await Post.create({
      user: alice._id,
      caption: 'Campus hackathon tonight',
      image: '/uploads/posts/sample-test.png',
    });

    // Self-actions must NOT notify Alice
    const selfLike = await api(`/api/posts/${post._id}/like`, { method: 'POST', token: aliceToken });
    assert.equal(selfLike.status, 200);
    const selfComment = await api(`/api/posts/${post._id}/comments`, {
      method: 'POST',
      token: aliceToken,
      body: { text: 'Self comment note' },
    });
    assert.equal(selfComment.status, 201);

    // Bob likes, comments, and follows Alice
    const bobLike = await api(`/api/posts/${post._id}/like`, { method: 'POST', token: bobToken });
    assert.equal(bobLike.status, 200);
    assert.equal(bobLike.body.data.liked, true);

    const bobComment = await api(`/api/posts/${post._id}/comments`, {
      method: 'POST',
      token: bobToken,
      body: { text: 'Looking forward to this event!' },
    });
    assert.equal(bobComment.status, 201);

    const bobFollow = await api(`/api/users/${alice._id}/follow`, {
      method: 'POST',
      token: bobToken,
    });
    assert.equal(bobFollow.status, 200);

    const unreadRes = await api('/api/notifications/unread-count', { token: aliceToken });
    assert.equal(unreadRes.status, 200);
    assert.equal(unreadRes.body.data.unreadCount, 3);

    const listRes = await api('/api/notifications', { token: aliceToken });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.unreadCount, 3);
    assert.equal(listRes.body.data.notifications.length, 3);

    const types = listRes.body.data.notifications.map((n) => n.type);
    assert.deepEqual(types, ['follow', 'comment', 'like']);

    const commentNotif = listRes.body.data.notifications.find((n) => n.type === 'comment');
    assert.equal(commentNotif.commentExcerpt, 'Looking forward to this event!');
    assert.ok(commentNotif.commentId);
    assert.equal(commentNotif.post._id, String(post._id));
    assert.equal(commentNotif.actor._id, String(bob._id));
    assert.equal(commentNotif.actor.username, bob.username);
    assert.equal(commentNotif.actor.email, undefined);
    assert.equal(commentNotif.actor.password, undefined);
    assert.equal(commentNotif.actor.tokenVersion, undefined);
    assert.equal(commentNotif.actor.blockedUsers, undefined);
  });

  it('prevents duplicate like/follow notifications across unlike, unfollow, and repeated actions', async () => {
    const alice = await createUser({ name: 'Alice', email: 'alice2@campus.edu' });
    const bob = await createUser({ name: 'Bob', email: 'bob2@campus.edu' });
    const aliceToken = generateToken(alice._id, alice.tokenVersion);
    const bobToken = generateToken(bob._id, bob.tokenVersion);

    const post = await Post.create({ user: alice._id, caption: 'No duplicate spam' });

    // Like -> unlike -> like again
    await api(`/api/posts/${post._id}/like`, { method: 'POST', token: bobToken });
    await api(`/api/posts/${post._id}/like`, { method: 'POST', token: bobToken });
    await api(`/api/posts/${post._id}/like`, { method: 'POST', token: bobToken });

    // Follow -> unfollow -> follow again -> follow again
    await api(`/api/users/${alice._id}/follow`, { method: 'POST', token: bobToken });
    await api(`/api/users/${alice._id}/follow`, { method: 'DELETE', token: bobToken });
    await api(`/api/users/${alice._id}/follow`, { method: 'POST', token: bobToken });
    await api(`/api/users/${alice._id}/follow`, { method: 'POST', token: bobToken });

    const listRes = await api('/api/notifications', { token: aliceToken });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.notifications.length, 2);
    const countsByType = listRes.body.data.notifications.reduce((acc, n) => {
      acc[n.type] = (acc[n.type] || 0) + 1;
      return acc;
    }, {});
    assert.equal(countsByType.like, 1);
    assert.equal(countsByType.follow, 1);
  });

  it('supports pagination, unreadOnly filtering, and rejects invalid query params', async () => {
    const alice = await createUser({ name: 'Alice', email: 'alice3@campus.edu' });
    const bob = await createUser({ name: 'Bob', email: 'bob3@campus.edu' });
    const aliceToken = generateToken(alice._id, alice.tokenVersion);
    const bobToken = generateToken(bob._id, bob.tokenVersion);

    const post = await Post.create({ user: alice._id, caption: 'Paginated post' });
    for (let i = 1; i <= 5; i += 1) {
      const commentRes = await api(`/api/posts/${post._id}/comments`, {
        method: 'POST',
        token: bobToken,
        body: { text: `Comment ${i}` },
      });
      assert.equal(commentRes.status, 201);
    }

    const page1 = await api('/api/notifications?page=1&limit=2', { token: aliceToken });
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.notifications.length, 2);
    assert.equal(page1.body.data.pagination.total, 5);
    assert.equal(page1.body.data.pagination.hasMore, true);

    const page2 = await api('/api/notifications?page=2&limit=2', { token: aliceToken });
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.notifications.length, 2);
    const ids1 = new Set(page1.body.data.notifications.map((n) => n._id));
    for (const item of page2.body.data.notifications) {
      assert.equal(ids1.has(item._id), false);
    }

    // Mark first item read and test unreadOnly=true
    const firstId = page1.body.data.notifications[0]._id;
    await api(`/api/notifications/${firstId}/read`, { method: 'PATCH', token: aliceToken });

    const unreadOnlyRes = await api('/api/notifications?unreadOnly=true&limit=10', {
      token: aliceToken,
    });
    assert.equal(unreadOnlyRes.status, 200);
    assert.equal(unreadOnlyRes.body.data.notifications.length, 4);
    assert.equal(unreadOnlyRes.body.data.unreadCount, 4);

    // Invalid pagination & filter values
    for (const badQuery of ['?page=0', '?page=abc', '?limit=51', '?unreadOnly=maybe']) {
      const badRes = await api(`/api/notifications${badQuery}`, { token: aliceToken });
      assert.equal(badRes.status, 400);
    }
  });

  it('enforces mark-one-read, mark-all-read, ownership protection (403), and invalid IDs (400/404)', async () => {
    const alice = await createUser({ name: 'Alice', email: 'alice4@campus.edu' });
    const bob = await createUser({ name: 'Bob', email: 'bob4@campus.edu' });
    const aliceToken = generateToken(alice._id, alice.tokenVersion);
    const bobToken = generateToken(bob._id, bob.tokenVersion);

    const post = await Post.create({ user: alice._id, caption: 'Ownership test' });
    await api(`/api/posts/${post._id}/like`, { method: 'POST', token: bobToken });
    await api(`/api/users/${alice._id}/follow`, { method: 'POST', token: bobToken });

    const listRes = await api('/api/notifications', { token: aliceToken });
    const targetId = listRes.body.data.notifications[0]._id;

    // Bob cannot mark Alice's notification read
    const forbidden = await api(`/api/notifications/${targetId}/read`, {
      method: 'PATCH',
      token: bobToken,
    });
    assert.equal(forbidden.status, 403);

    // Invalid and missing IDs
    const invalidId = await api('/api/notifications/not-a-valid-id/read', {
      method: 'PATCH',
      token: aliceToken,
    });
    assert.equal(invalidId.status, 400);

    const missingId = await api(`/api/notifications/${new mongoose.Types.ObjectId()}/read`, {
      method: 'PATCH',
      token: aliceToken,
    });
    assert.equal(missingId.status, 404);

    // Owner marks one read
    const markOne = await api(`/api/notifications/${targetId}/read`, {
      method: 'PATCH',
      token: aliceToken,
    });
    assert.equal(markOne.status, 200);
    assert.equal(markOne.body.data.notification.isRead, true);
    assert.ok(markOne.body.data.notification.readAt);
    assert.equal(markOne.body.data.unreadCount, 1);

    // Owner marks all read
    const markAll = await api('/api/notifications/read-all', {
      method: 'PATCH',
      token: aliceToken,
    });
    assert.equal(markAll.status, 200);
    assert.equal(markAll.body.data.modifiedCount, 1);
    assert.equal(markAll.body.data.unreadCount, 0);

    const unreadCheck = await api('/api/notifications/unread-count', { token: aliceToken });
    assert.equal(unreadCheck.body.data.unreadCount, 0);
  });

  it('rejects unauthenticated/unverified/suspended users and hides blocked/suspended actors & deleted posts', async () => {
    const alice = await createUser({ name: 'Alice', email: 'alice5@campus.edu' });
    const bob = await createUser({ name: 'Bob', email: 'bob5@campus.edu' });
    const unverified = await createUser({
      name: 'Pending',
      email: 'pending5@campus.edu',
      isVerified: false,
    });
    const suspended = await createUser({
      name: 'Suspended',
      email: 'susp5@campus.edu',
      isSuspended: true,
    });

    const aliceToken = generateToken(alice._id, alice.tokenVersion);
    const bobToken = generateToken(bob._id, bob.tokenVersion);
    const unverifiedToken = generateToken(unverified._id, unverified.tokenVersion);
    const suspendedToken = generateToken(suspended._id, suspended.tokenVersion);

    // Unauthenticated & unauthorized API calls rejected
    assert.equal((await api('/api/notifications')).status, 401);
    assert.equal((await api('/api/notifications/unread-count')).status, 401);
    assert.equal((await api('/api/notifications', { token: unverifiedToken })).status, 403);
    assert.equal((await api('/api/notifications', { token: suspendedToken })).status, 403);

    const post = await Post.create({ user: alice._id, caption: 'Cleanup post' });
    await api(`/api/posts/${post._id}/like`, { method: 'POST', token: bobToken });
    await api(`/api/users/${alice._id}/follow`, { method: 'POST', token: bobToken });

    // Deleting the post cleans up post-related notifications while retaining follow notification
    const delRes = await api(`/api/posts/${post._id}`, {
      method: 'DELETE',
      token: aliceToken,
    });
    assert.equal(delRes.status, 200);

    const afterDeleteList = await api('/api/notifications', { token: aliceToken });
    assert.equal(afterDeleteList.status, 200);
    assert.equal(afterDeleteList.body.data.notifications.length, 1);
    assert.equal(afterDeleteList.body.data.notifications[0].type, 'follow');

    // Blocking Bob immediately hides Bob's notifications from Alice's inbox & unread count
    await User.findByIdAndUpdate(alice._id, { $addToSet: { blockedUsers: bob._id } });
    const blockedList = await api('/api/notifications', { token: aliceToken });
    assert.equal(blockedList.status, 200);
    assert.equal(blockedList.body.data.notifications.length, 0);
    assert.equal(blockedList.body.data.unreadCount, 0);
  });

  it('isolates notification persistence failures so like, comment, and follow still succeed', async () => {
    const alice = await createUser({ name: 'Alice', email: 'alice6@campus.edu' });
    const bob = await createUser({ name: 'Bob', email: 'bob6@campus.edu' });
    const bobToken = generateToken(bob._id, bob.tokenVersion);

    const post = await Post.create({ user: alice._id, caption: 'Fault isolation test' });

    const originalFindOneAndUpdate = Notification.findOneAndUpdate;
    Notification.findOneAndUpdate = async () => {
      throw new Error('Simulated notification failure');
    };

    try {
      const likeRes = await api(`/api/posts/${post._id}/like`, {
        method: 'POST',
        token: bobToken,
      });
      assert.equal(likeRes.status, 200);
      assert.equal(likeRes.body.data.liked, true);

      const commentRes = await api(`/api/posts/${post._id}/comments`, {
        method: 'POST',
        token: bobToken,
        body: { text: 'Comment succeeds even if notification fails' },
      });
      assert.equal(commentRes.status, 201);

      const followRes = await api(`/api/users/${alice._id}/follow`, {
        method: 'POST',
        token: bobToken,
      });
      assert.equal(followRes.status, 200);
      assert.equal(followRes.body.data.isFollowing, true);
    } finally {
      Notification.findOneAndUpdate = originalFindOneAndUpdate;
    }

    const storedNotifications = await Notification.countDocuments({});
    assert.equal(storedNotifications, 0);
  });
});
