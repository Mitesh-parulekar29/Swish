const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const app = require('../server');
const User = require('../models/User');
const Post = require('../models/Post');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const Notification = require('../models/Notification');
const FollowRequest = require('../models/FollowRequest');
const generateToken = require('../utils/generateToken');

let server;
let baseUrl;

async function api(route, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${baseUrl}${route}`, { method, headers, body: payload });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, body: json };
}

let counter = 0;
async function createUser({ name, role = 'student', isPrivate = false }) {
  counter += 1;
  return User.create({
    name,
    email: `${name.toLowerCase().replace(/\W/g, '')}${counter}@campus.test.edu`,
    password: 'Password123',
    role,
    username: `${name.toLowerCase().replace(/\W/g, '')}${counter}`,
    isVerified: true,
    verificationStatus: 'verified',
    verificationMethod: 'admin_provisioned',
    verifiedAt: new Date(),
    isPrivate,
  });
}

describe('SWISH Features - messages, comments, captions, likes, followers', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set');
    process.env.CORS_ORIGIN = 'http://localhost:5173';
    await mongoose.connect(process.env.MONGO_URI.replace(/\/[^/?]*(\?|$)/, '/swish_features_test$1'));
    await Promise.all([User.init(), Post.init(), Message.init(), Conversation.init(), FollowRequest.init()]);
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Post.deleteMany({}),
      Message.deleteMany({}),
      Conversation.deleteMany({}),
      Notification.deleteMany({}),
      FollowRequest.deleteMany({}),
    ]);
  });

  async function openThread(a, b) {
    const res = await api('/api/messages/conversations', {
      method: 'POST',
      token: generateToken(a),
      body: { recipientId: String(b._id) },
    });
    assert.equal(res.status, 200);
    return res.body.data.conversationId;
  }

  it('DM: sender can edit (edited flag + preview) and delete; recipient cannot change others\' messages', async () => {
    const alice = await createUser({ name: 'Alice' });
    const bob = await createUser({ name: 'Bob' });
    const convId = await openThread(alice, bob);

    const sent = await api(`/api/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: generateToken(alice),
      body: { text: 'first draft' },
    });
    assert.equal(sent.status, 201);
    const messageId = sent.body.data.message.id;
    assert.equal(sent.body.data.message.editedAt, null);

    // Recipient cannot edit Alice's message, nor delete it for everyone.
    const bobEdit = await api(`/api/messages/messages/${messageId}`, {
      method: 'PATCH',
      token: generateToken(bob),
      body: { text: 'hijack' },
    });
    assert.equal(bobEdit.status, 403);
    const bobDeleteEveryone = await api(`/api/messages/messages/${messageId}?scope=everyone`, {
      method: 'DELETE',
      token: generateToken(bob),
    });
    assert.equal(bobDeleteEveryone.status, 403);

    // Recipient's default delete is "for me": hidden for Bob only, still stored for Alice.
    const bobDeleteForMe = await api(`/api/messages/messages/${messageId}`, {
      method: 'DELETE',
      token: generateToken(bob),
    });
    assert.equal(bobDeleteForMe.status, 200);
    assert.ok(await Message.findById(messageId), 'message still exists for the sender');

    // Sender edits: text changes, editedAt is set, conversation preview follows.
    const edited = await api(`/api/messages/messages/${messageId}`, {
      method: 'PATCH',
      token: generateToken(alice),
      body: { text: 'final version' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.data.message.text, 'final version');
    assert.ok(edited.body.data.message.editedAt);
    const conv = await Conversation.findById(convId);
    assert.equal(conv.lastMessagePreview, 'final version');

    // Empty edit is rejected.
    const empty = await api(`/api/messages/messages/${messageId}`, {
      method: 'PATCH',
      token: generateToken(alice),
      body: { text: '   ' },
    });
    assert.equal(empty.status, 400);

    // Sender deletes for everyone: message gone from the database, preview cleared.
    const deleted = await api(`/api/messages/messages/${messageId}?scope=everyone`, {
      method: 'DELETE',
      token: generateToken(alice),
    });
    assert.equal(deleted.status, 200);
    assert.equal(await Message.countDocuments({ _id: messageId }), 0);
    const convAfter = await Conversation.findById(convId);
    assert.equal(convAfter.lastMessagePreview, '');
  });

  it('DM: deleting an unread message decrements the recipient unread counter', async () => {
    const alice = await createUser({ name: 'Carol' });
    const bob = await createUser({ name: 'Dan' });
    const convId = await openThread(alice, bob);
    const sent = await api(`/api/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: generateToken(alice),
      body: { text: 'ping' },
    });
    const before = await Conversation.findById(convId);
    assert.equal(before.unread.get(String(bob._id)), 1);

    await api(`/api/messages/messages/${sent.body.data.message.id}`, {
      method: 'DELETE',
      token: generateToken(alice),
    });
    const after = await Conversation.findById(convId);
    assert.equal(after.unread.get(String(bob._id)) || 0, 0);
  });

  it('comments: author, post owner and admin may delete; other users are refused; notification removed', async () => {
    const owner = await createUser({ name: 'Owner' });
    const commenter = await createUser({ name: 'Commenter' });
    const stranger = await createUser({ name: 'Stranger' });
    const admin = await createUser({ name: 'Admin', role: 'admin' });
    const post = await Post.create({ user: owner._id, caption: 'hello' });

    await api(`/api/users/${owner._id}/follow`, { method: 'POST', token: generateToken(commenter) });
    const c1 = await api(`/api/posts/${post._id}/comments`, {
      method: 'POST',
      token: generateToken(commenter),
      body: { text: 'nice one' },
    });
    assert.equal(c1.status, 201);
    const commentId = c1.body.data.comment.id;
    assert.equal(await Notification.countDocuments({ type: 'comment', commentId }), 1);

    const refused = await api(`/api/posts/${post._id}/comments/${commentId}`, {
      method: 'DELETE',
      token: generateToken(stranger),
    });
    assert.equal(refused.status, 403);

    const byAuthor = await api(`/api/posts/${post._id}/comments/${commentId}`, {
      method: 'DELETE',
      token: generateToken(commenter),
    });
    assert.equal(byAuthor.status, 200);
    assert.equal(byAuthor.body.data.commentsCount, 0);
    assert.equal(await Notification.countDocuments({ type: 'comment', commentId }), 0);

    // Post owner may remove someone else's comment.
    const c2 = await api(`/api/posts/${post._id}/comments`, {
      method: 'POST',
      token: generateToken(commenter),
      body: { text: 'second' },
    });
    const ownerDel = await api(`/api/posts/${post._id}/comments/${c2.body.data.comment.id}`, {
      method: 'DELETE',
      token: generateToken(owner),
    });
    assert.equal(ownerDel.status, 200);

    // Administrator may remove any comment.
    const c3 = await api(`/api/posts/${post._id}/comments`, {
      method: 'POST',
      token: generateToken(commenter),
      body: { text: 'third' },
    });
    const adminDel = await api(`/api/posts/${post._id}/comments/${c3.body.data.comment.id}`, {
      method: 'DELETE',
      token: generateToken(admin),
    });
    assert.equal(adminDel.status, 200);
    const stored = await Post.findById(post._id);
    assert.equal(stored.comments.length, 0);
  });

  it('captions: only the owner can edit; empty caption without an image is rejected', async () => {
    const owner = await createUser({ name: 'Writer' });
    const other = await createUser({ name: 'Reader' });
    const post = await Post.create({ user: owner._id, caption: 'old' });

    const denied = await api(`/api/posts/${post._id}`, {
      method: 'PATCH',
      token: generateToken(other),
      body: { caption: 'vandal' },
    });
    assert.equal(denied.status, 404);

    const ok = await api(`/api/posts/${post._id}`, {
      method: 'PATCH',
      token: generateToken(owner),
      body: { caption: 'new caption' },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.post.caption, 'new caption');
    assert.equal((await Post.findById(post._id)).caption, 'new caption');

    const emptyNoImage = await api(`/api/posts/${post._id}`, {
      method: 'PATCH',
      token: generateToken(owner),
      body: { caption: '' },
    });
    assert.equal(emptyNoImage.status, 400);
  });

  it('likes list: returns real likers with follow state, excludes blocked accounts, respects private posts', async () => {
    const author = await createUser({ name: 'Maker' });
    const fan = await createUser({ name: 'Fan' });
    const blocker = await createUser({ name: 'Blocker' });
    const outsider = await createUser({ name: 'Outsider' });
    const viewer = await createUser({ name: 'Viewer' });
    const post = await Post.create({ user: author._id, caption: 'likes' });

    await api(`/api/users/${author._id}/follow`, { method: 'POST', token: generateToken(viewer) });
    await api(`/api/posts/${post._id}/like`, { method: 'POST', token: generateToken(fan) });
    await api(`/api/posts/${post._id}/like`, { method: 'POST', token: generateToken(blocker) });
    await User.findByIdAndUpdate(viewer._id, { $addToSet: { blockedUsers: blocker._id } });

    const list = await api(`/api/posts/${post._id}/likes`, { token: generateToken(viewer) });
    assert.equal(list.status, 200);
    const names = list.body.data.users.map((u) => u.username);
    assert.ok(names.includes(fan.username));
    assert.ok(!names.includes(blocker.username), 'blocked liker must be hidden');
    assert.equal(list.body.data.count, 2);

    // Viewer does not follow the fan.
    const fanRow = list.body.data.users.find((u) => u.username === fan.username);
    assert.equal(fanRow.isFollowing, false);

    // Private post: a non-follower gets no likes list.
    await User.findByIdAndUpdate(author._id, { isPrivate: true });
    const hidden = await api(`/api/posts/${post._id}/likes`, { token: generateToken(outsider) });
    assert.equal(hidden.status, 403);
  });

  it('followers list: decorates each row with follow state and drops blocked accounts', async () => {
    const star = await createUser({ name: 'Star' });
    const followerA = await createUser({ name: 'FollowerA' });
    const followerB = await createUser({ name: 'FollowerB' });
    const viewer = await createUser({ name: 'Me' });

    await api(`/api/users/${star._id}/follow`, { method: 'POST', token: generateToken(followerA) });
    await api(`/api/users/${star._id}/follow`, { method: 'POST', token: generateToken(followerB) });
    await api(`/api/users/${star._id}/follow`, { method: 'POST', token: generateToken(viewer) });
    await api(`/api/users/${followerA._id}/follow`, { method: 'POST', token: generateToken(viewer) });
    await User.findByIdAndUpdate(viewer._id, { $addToSet: { blockedUsers: followerB._id } });

    const res = await api(`/api/users/${star._id}/followers`, { token: generateToken(viewer) });
    assert.equal(res.status, 200);
    const rows = res.body.data.users;
    assert.ok(!rows.some((u) => u.username === followerB.username), 'blocked follower hidden');
    const a = rows.find((u) => u.username === followerA.username);
    assert.equal(a.isFollowing, true);
    assert.equal(a.followRequestStatus, 'accepted');
    const me = rows.find((u) => u.username === viewer.username);
    assert.equal(me.isMe, true);
    assert.ok(!('email' in a) && !('password' in a) && !('blockedUsers' in a));
  });

  it('privacy: switching to private is saved, and private accounts refuse follower lists to strangers', async () => {
    const owner = await createUser({ name: 'Secret' });
    const stranger = await createUser({ name: 'Nosy' });
    const on = await api('/api/users/me', { method: 'PATCH', token: generateToken(owner), body: { isPrivate: true } });
    assert.equal(on.status, 200);
    assert.equal((await User.findById(owner._id)).isPrivate, true);

    const list = await api(`/api/users/${owner._id}/followers`, { token: generateToken(stranger) });
    assert.equal(list.status, 403);
  });
});
