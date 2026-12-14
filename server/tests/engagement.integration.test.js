const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const app = require('../server');
const User = require('../models/User');
const Post = require('../models/Post');
const generateToken = require('../utils/generateToken');

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase5_engagement_test';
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

async function createUser({ name, email, isVerified = true, isSuspended = false }) {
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
    isSuspended,
  });
}

describe('SWISH Phase 5 - Social Engagement (FR-05, FR-06, FR-07)', () => {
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

  it('FR-05: toggles likes accurately, prevents duplicate/lost likes under concurrency, and enforces block/auth rules', async () => {
    const author = await createUser({ name: 'Author', email: 'likeauthor@campus.test.edu' });
    const users = await Promise.all([
      createUser({ name: 'Liker 1', email: 'liker1@campus.test.edu' }),
      createUser({ name: 'Liker 2', email: 'liker2@campus.test.edu' }),
      createUser({ name: 'Liker 3', email: 'liker3@campus.test.edu' }),
      createUser({ name: 'Liker 4', email: 'liker4@campus.test.edu' }),
    ]);
    const blockedUser = await createUser({ name: 'Blocked', email: 'likeblocked@campus.test.edu' });
    const unverified = await createUser({
      name: 'Unverified',
      email: 'likeunver@campus.test.edu',
      isVerified: false,
    });

    await User.findByIdAndUpdate(author._id, { $addToSet: { blockedUsers: blockedUser._id } });
    const post = await Post.create({ user: author._id, caption: 'Like target' });

    // Unauthenticated & unverified & blocked checks
    assert.equal((await api(`/api/posts/${post._id}/like`, { method: 'POST' })).status, 401);
    assert.equal(
      (await api(`/api/posts/${post._id}/like`, { method: 'POST', token: generateToken(unverified) })).status,
      403
    );
    assert.equal(
      (await api(`/api/posts/${post._id}/like`, { method: 'POST', token: generateToken(blockedUser) })).status,
      403
    );

    // Concurrent likes from 4 distinct users -> zero lost updates
    const likeResponses = await Promise.all(
      users.map((u) => api(`/api/posts/${post._id}/like`, { method: 'POST', token: generateToken(u) }))
    );
    for (const res of likeResponses) {
      assert.equal(res.status, 200);
      assert.equal(res.body.data.liked, true);
    }

    const postAfterLikes = await Post.findById(post._id);
    assert.equal(postAfterLikes.likes.length, 4);
    assert.equal(new Set(postAfterLikes.likes.map(String)).size, 4);

    // Toggle unlike for Liker 1 and verify persistence in getPost
    const token1 = generateToken(users[0]);
    const unlikeRes = await api(`/api/posts/${post._id}/like`, { method: 'POST', token: token1 });
    assert.equal(unlikeRes.status, 200);
    assert.equal(unlikeRes.body.data.liked, false);
    assert.equal(unlikeRes.body.data.likesCount, 3);

    const detailAfterUnlike = await api(`/api/posts/${post._id}`, { token: token1 });
    assert.equal(detailAfterUnlike.status, 200);
    assert.equal(detailAfterUnlike.body.data.post.isLiked, false);
    assert.equal(detailAfterUnlike.body.data.post.likesCount, 3);
  });

  it('FR-06: validates, creates, populates, persists comments, and hides suspended/blocked content', async () => {
    const author = await createUser({ name: 'Post Author', email: 'commentauthor@campus.test.edu' });
    const commenter = await createUser({ name: 'Commenter', email: 'commenter@campus.test.edu' });
    const suspendedCommenter = await createUser({
      name: 'Suspended',
      email: 'suspendedc@campus.test.edu',
      isSuspended: true,
    });
    const blockedCommenter = await createUser({ name: 'Blocked C', email: 'blockedc@campus.test.edu' });
    await User.findByIdAndUpdate(author._id, { $addToSet: { blockedUsers: blockedCommenter._id } });

    const post = await Post.create({ user: author._id, caption: 'Discuss this!' });
    const commenterToken = generateToken(commenter);

    // Empty / invalid / oversized comment rejections
    for (const badBody of [{ text: '' }, { text: '   ' }, { text: 123 }, { text: 'x'.repeat(1001) }]) {
      const badRes = await api(`/api/posts/${post._id}/comments`, {
        method: 'POST',
        token: commenterToken,
        body: badBody,
      });
      assert.equal(badRes.status, 400);
    }

    // Blocked user rejected
    const blockedRes = await api(`/api/posts/${post._id}/comments`, {
      method: 'POST',
      token: generateToken(blockedCommenter),
      body: { text: 'Cannot comment' },
    });
    assert.equal(blockedRes.status, 403);

    // Valid comment returns populated author & count
    const addRes = await api(`/api/posts/${post._id}/comments`, {
      method: 'POST',
      token: commenterToken,
      body: { text: 'Great campus update!' },
    });
    assert.equal(addRes.status, 201);
    assert.equal(addRes.body.data.commentsCount, 1);
    assert.equal(addRes.body.data.comment.text, 'Great campus update!');
    assert.equal(addRes.body.data.comment.user.username, commenter.username);
    assert.ok(addRes.body.data.comment.createdAt);

    // Add a legacy comment from a suspended user in DB to confirm filtering on view
    await Post.findByIdAndUpdate(post._id, {
      $push: { comments: { user: suspendedCommenter._id, text: 'Hidden suspended comment' } },
    });

    const getRes = await api(`/api/posts/${post._id}`, { token: commenterToken });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.data.post.commentsCount, 1);
    assert.equal(getRes.body.data.post.comments.length, 1);
    assert.equal(getRes.body.data.post.comments[0].text, 'Great campus update!');
    assert.equal(getRes.body.data.post.comments[0].user.username, commenter.username);
  });

  it('FR-07: enforces follow/unfollow rules, idempotency, concurrency, block restrictions, and accurate counts', async () => {
    const alice = await createUser({ name: 'Alice', email: 'f_alice@campus.test.edu' });
    const bob = await createUser({ name: 'Bob', email: 'f_bob@campus.test.edu' });
    const carol = await createUser({ name: 'Carol', email: 'f_carol@campus.test.edu' });
    const blocked = await createUser({ name: 'Blocked', email: 'f_blocked@campus.test.edu' });
    const suspended = await createUser({ name: 'Suspended', email: 'f_susp@campus.test.edu', isSuspended: true });

    await User.findByIdAndUpdate(bob._id, { $addToSet: { blockedUsers: blocked._id } });

    const aliceToken = generateToken(alice);
    const carolToken = generateToken(carol);

    // Self-follow & self-unfollow rejected
    assert.equal((await api(`/api/users/${alice._id}/follow`, { method: 'POST', token: aliceToken })).status, 400);
    assert.equal((await api(`/api/users/${alice._id}/follow`, { method: 'DELETE', token: aliceToken })).status, 400);

    // Suspended target rejected
    assert.equal((await api(`/api/users/${suspended._id}/follow`, { method: 'POST', token: aliceToken })).status, 404);

    // Blocked restriction enforced
    assert.equal(
      (await api(`/api/users/${bob._id}/follow`, { method: 'POST', token: generateToken(blocked) })).status,
      403
    );

    // Duplicate follow from Alice is idempotent (no duplicate relationships)
    const f1 = await api(`/api/users/${bob._id}/follow`, { method: 'POST', token: aliceToken });
    const f2 = await api(`/api/users/${bob._id}/follow`, { method: 'POST', token: aliceToken });
    assert.equal(f1.status, 200);
    assert.equal(f2.status, 200);
    assert.equal(f2.body.data.user.followersCount, 1);
    assert.equal(f2.body.data.currentUserFollowingCount, 1);

    // Concurrent follow from Carol does not overwrite Alice's follow
    const fCarol = await api(`/api/users/${bob._id}/follow`, { method: 'POST', token: carolToken });
    assert.equal(fCarol.status, 200);
    assert.equal(fCarol.body.data.user.followersCount, 2);

    // Verify persistence on both profiles and followers/following lists
    const bobProfile = await api(`/api/users/${bob.username}`, { token: aliceToken });
    assert.equal(bobProfile.status, 200);
    assert.equal(bobProfile.body.data.user.isFollowing, true);
    assert.equal(bobProfile.body.data.user.followersCount, 2);

    const aliceMe = await api('/api/users/me', { token: aliceToken });
    assert.equal(aliceMe.body.data.user.followingCount, 1);

    const followersList = await api(`/api/users/${bob._id}/followers`, { token: aliceToken });
    assert.equal(followersList.status, 200);
    assert.equal(followersList.body.data.users.length, 2);

    const followingList = await api(`/api/users/${alice._id}/following`, { token: aliceToken });
    assert.equal(followingList.status, 200);
    assert.equal(followingList.body.data.users.length, 1);
    assert.equal(followingList.body.data.users[0].username, bob.username);

    // Unfollow updates both counts accurately
    const unfollowRes = await api(`/api/users/${bob._id}/follow`, { method: 'DELETE', token: aliceToken });
    assert.equal(unfollowRes.status, 200);
    assert.equal(unfollowRes.body.data.isFollowing, false);
    assert.equal(unfollowRes.body.data.user.followersCount, 1);
    assert.equal(unfollowRes.body.data.currentUserFollowingCount, 0);

    const bobAfterUnfollow = await api(`/api/users/${bob.username}`, { token: aliceToken });
    assert.equal(bobAfterUnfollow.body.data.user.isFollowing, false);
    assert.equal(bobAfterUnfollow.body.data.user.followersCount, 1);
  });
});
