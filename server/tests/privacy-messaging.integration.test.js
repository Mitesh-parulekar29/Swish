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
async function createUser({ name, isPrivate = false }) {
  counter += 1;
  const slug = name.toLowerCase().replace(/\W/g, '');
  return User.create({
    name,
    email: `${slug}${counter}@campus.test.edu`,
    password: 'Password123',
    role: 'student',
    username: `${slug}${counter}`,
    isVerified: true,
    verificationStatus: 'verified',
    verificationMethod: 'admin_provisioned',
    verifiedAt: new Date(),
    isPrivate,
  });
}

const tokenOf = (user) => generateToken(user);

async function openThread(a, b) {
  const res = await api('/api/messages/conversations', {
    method: 'POST',
    token: tokenOf(a),
    body: { recipientId: String(b._id) },
  });
  assert.equal(res.status, 200);
  return res.body.data.conversationId;
}

async function send(a, convId, text) {
  const res = await api(`/api/messages/conversations/${convId}/messages`, {
    method: 'POST',
    token: tokenOf(a),
    body: { text },
  });
  assert.equal(res.status, 201, `send failed: ${JSON.stringify(res.body)}`);
  return res.body.data.message.id;
}

async function threadTexts(user, convId) {
  const res = await api(`/api/messages/conversations/${convId}/messages`, { token: tokenOf(user) });
  assert.equal(res.status, 200);
  return res.body.data.messages.map((m) => m.text);
}

async function inboxIds(user) {
  const res = await api('/api/messages/conversations', { token: tokenOf(user) });
  assert.equal(res.status, 200);
  return res.body.data.conversations.map((c) => String(c.id));
}

describe('SWISH privacy, messaging and follow-request features', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set');
    await mongoose.connect(process.env.MONGO_URI.replace(/\/[^/?]*(\?|$)/, '/swish_privacy_test$1'));
    await Promise.all([
      User.init(),
      Post.init(),
      Message.init(),
      Conversation.init(),
      FollowRequest.init(),
      Notification.init(),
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

  describe('chat header', () => {
    it('returns the other participant for members only', async () => {
      const alice = await createUser({ name: 'Alice' });
      const bob = await createUser({ name: 'Bob' });
      const eve = await createUser({ name: 'Eve' });
      const convId = await openThread(alice, bob);

      const mine = await api(`/api/messages/conversations/${convId}`, { token: tokenOf(alice) });
      assert.equal(mine.status, 200);
      assert.equal(mine.body.data.otherUser.username, bob.username);
      assert.equal(mine.body.data.otherUser.name, 'Bob');
      assert.ok('profileImage' in mine.body.data.otherUser);
      assert.ok(!('email' in mine.body.data.otherUser));

      const theirs = await api(`/api/messages/conversations/${convId}`, { token: tokenOf(bob) });
      assert.equal(theirs.body.data.otherUser.username, alice.username);

      const outsider = await api(`/api/messages/conversations/${convId}`, { token: tokenOf(eve) });
      assert.equal(outsider.status, 404);
    });
  });

  describe('opening a conversation', () => {
    it('two simultaneous opens of a new pair both succeed and share one conversation', async () => {
      const alice = await createUser({ name: 'Race' });
      const bob = await createUser({ name: 'Track' });
      const open = () =>
        api('/api/messages/conversations', {
          method: 'POST',
          token: tokenOf(alice),
          body: { recipientId: String(bob._id) },
        });
      const results = await Promise.all([open(), open(), open()]);
      for (const r of results) assert.equal(r.status, 200, JSON.stringify(r.body));
      const ids = new Set(results.map((r) => String(r.body.data.conversationId)));
      assert.equal(ids.size, 1);
      assert.equal(await Conversation.countDocuments({ participants: alice._id }), 1);
    });
  });

  describe('thread header data', () => {
    it('the messages response includes the other participant display fields', async () => {
      const alice = await createUser({ name: 'Header' });
      const bob = await createUser({ name: 'Partner' });
      const convId = await openThread(alice, bob);
      const res = await api(`/api/messages/conversations/${convId}/messages`, { token: tokenOf(alice) });
      assert.equal(res.body.data.otherUser.name, 'Partner');
      assert.equal(res.body.data.otherUser.username, bob.username);
      assert.ok('profileImage' in res.body.data.otherUser);
    });
  });

  describe('conversation deletion is per user and permanent', () => {
    it('removes the chat for the deleter only, keeps it for the other side, and hides old messages after a new one arrives', async () => {
      const alice = await createUser({ name: 'Alice' });
      const bob = await createUser({ name: 'Bob' });
      const convId = await openThread(alice, bob);
      await send(alice, convId, 'old one');
      await send(bob, convId, 'old two');

      const del = await api(`/api/messages/conversations/${convId}`, {
        method: 'DELETE',
        token: tokenOf(alice),
      });
      assert.equal(del.status, 200);

      assert.ok(!(await inboxIds(alice)).includes(String(convId)), 'gone from deleter inbox');
      assert.ok((await inboxIds(bob)).includes(String(convId)), 'still in the other inbox');
      assert.deepEqual(await threadTexts(alice, convId), [], 'deleter sees no old history');
      assert.deepEqual(await threadTexts(bob, convId), ['old one', 'old two'], 'other side keeps history');

      // A new message brings the thread back for the deleter, with only the new message.
      await send(bob, convId, 'fresh');
      assert.ok((await inboxIds(alice)).includes(String(convId)), 'reappears on new message');
      assert.deepEqual(await threadTexts(alice, convId), ['fresh']);
    });

    it('purges history from MongoDB once both participants have deleted it', async () => {
      const alice = await createUser({ name: 'Carl' });
      const bob = await createUser({ name: 'Dora' });
      const convId = await openThread(alice, bob);
      await send(alice, convId, 'a');
      await send(bob, convId, 'b');

      await api(`/api/messages/conversations/${convId}`, { method: 'DELETE', token: tokenOf(alice) });
      assert.equal(await Message.countDocuments({ conversation: convId }), 2, 'kept while only one side deleted');
      await api(`/api/messages/conversations/${convId}`, { method: 'DELETE', token: tokenOf(bob) });

      assert.equal(await Message.countDocuments({ conversation: convId }), 0, 'messages removed from DB');
      assert.equal(await Conversation.findById(convId), null, 'empty conversation removed');
    });

    it('does not expose deleted content as the inbox preview', async () => {
      const alice = await createUser({ name: 'Eli' });
      const bob = await createUser({ name: 'Fay' });
      const convId = await openThread(alice, bob);
      await send(alice, convId, 'visible earlier');
      const lastId = await send(alice, convId, 'secret latest');

      await api(`/api/messages/messages/${lastId}?scope=me`, { method: 'DELETE', token: tokenOf(bob) });
      const inbox = await api('/api/messages/conversations', { token: tokenOf(bob) });
      const row = inbox.body.data.conversations.find((c) => String(c.id) === String(convId));
      assert.equal(row.lastMessagePreview, 'visible earlier');
    });
  });

  describe('message deletion', () => {
    it('"delete for me" hides a message for the viewer only', async () => {
      const alice = await createUser({ name: 'Gia' });
      const bob = await createUser({ name: 'Hal' });
      const convId = await openThread(alice, bob);
      const msgId = await send(alice, convId, 'hide me');

      const res = await api(`/api/messages/messages/${msgId}?scope=me`, { method: 'DELETE', token: tokenOf(bob) });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.scope, 'me');
      assert.deepEqual(await threadTexts(bob, convId), []);
      assert.deepEqual(await threadTexts(alice, convId), ['hide me'], 'sender still sees it');

      const again = await api(`/api/messages/messages/${msgId}?scope=me`, { method: 'DELETE', token: tokenOf(bob) });
      assert.equal(again.status, 404, 'cannot delete twice');
    });

    it('"delete for everyone" is sender-only and removes the message for both', async () => {
      const alice = await createUser({ name: 'Ivy' });
      const bob = await createUser({ name: 'Jon' });
      const convId = await openThread(alice, bob);
      const aliceMsg = await send(alice, convId, 'gone soon');
      const bobMsg = await send(bob, convId, 'bob msg');

      const notSender = await api(`/api/messages/messages/${aliceMsg}?scope=everyone`, {
        method: 'DELETE',
        token: tokenOf(bob),
      });
      assert.equal(notSender.status, 403);

      const bobForEveryone = await api(`/api/messages/messages/${bobMsg}?scope=everyone`, {
        method: 'DELETE',
        token: tokenOf(alice),
      });
      assert.equal(bobForEveryone.status, 403);

      const ok = await api(`/api/messages/messages/${aliceMsg}?scope=everyone`, {
        method: 'DELETE',
        token: tokenOf(alice),
      });
      assert.equal(ok.status, 200);
      assert.equal(await Message.findById(aliceMsg), null, 'removed from MongoDB');
      assert.deepEqual(await threadTexts(bob, convId), ['bob msg']);
    });

    it('a message hidden by both participants is purged', async () => {
      const alice = await createUser({ name: 'Kai' });
      const bob = await createUser({ name: 'Lea' });
      const convId = await openThread(alice, bob);
      const msgId = await send(alice, convId, 'both hide');

      await api(`/api/messages/messages/${msgId}?scope=me`, { method: 'DELETE', token: tokenOf(alice) });
      assert.ok(await Message.findById(msgId), 'kept while the other side still sees it');
      await api(`/api/messages/messages/${msgId}?scope=me`, { method: 'DELETE', token: tokenOf(bob) });
      assert.equal(await Message.findById(msgId), null);
    });

    it('rejects an invalid scope', async () => {
      const alice = await createUser({ name: 'Max' });
      const bob = await createUser({ name: 'Nia' });
      const convId = await openThread(alice, bob);
      const msgId = await send(alice, convId, 'x');
      const res = await api(`/api/messages/messages/${msgId}?scope=nope`, { method: 'DELETE', token: tokenOf(alice) });
      assert.equal(res.status, 400);
    });
  });

  describe('follow requests in notifications', () => {
    it('shows a pending request with an actionable id, and accepting it updates everything once', async () => {
      const target = await createUser({ name: 'Target', isPrivate: true });
      const requester = await createUser({ name: 'Requester' });

      const sent = await api(`/api/users/${target._id}/follow`, { method: 'POST', token: tokenOf(requester) });
      assert.equal(sent.status, 201);

      const feed = await api('/api/notifications', { token: tokenOf(target) });
      const row = feed.body.data.notifications.find((n) => n.type === 'follow_request');
      assert.ok(row, 'request appears in the Notifications feed');
      assert.equal(row.actor.username, requester.username);
      assert.ok(row.followRequestId, 'carries the request id');
      assert.ok(row.createdAt);
      assert.equal(feed.body.data.unreadCount, 1);

      const accepted = await api(`/api/users/requests/${row.followRequestId}/accept`, {
        method: 'POST',
        token: tokenOf(target),
      });
      assert.equal(accepted.status, 200);

      const feedAfter = await api('/api/notifications', { token: tokenOf(target) });
      assert.equal(feedAfter.body.data.notifications.some((n) => n.type === 'follow_request'), false);
      assert.equal(feedAfter.body.data.unreadCount, 0);

      const requesterUser = await User.findById(requester._id);
      assert.equal(requesterUser.following.length, 1, 'requester now follows the target');
      const targetUser = await User.findById(target._id);
      assert.equal(targetUser.followers.length, 1, 'follower count refreshed');

      const requesterFeed = await api('/api/notifications', { token: tokenOf(requester) });
      assert.ok(requesterFeed.body.data.notifications.some((n) => n.type === 'follow_request_accepted'));
    });

    it('a processed request cannot be accepted or rejected again', async () => {
      const target = await createUser({ name: 'Once', isPrivate: true });
      const requester = await createUser({ name: 'Twice' });
      await api(`/api/users/${target._id}/follow`, { method: 'POST', token: tokenOf(requester) });
      const request = await FollowRequest.findOne({ requester: requester._id, target: target._id });

      assert.equal(
        (await api(`/api/users/requests/${request._id}/reject`, { method: 'POST', token: tokenOf(target) })).status,
        200
      );
      assert.equal(
        (await api(`/api/users/requests/${request._id}/accept`, { method: 'POST', token: tokenOf(target) })).status,
        404,
        'rejected request cannot be accepted'
      );
      assert.equal(
        (await api(`/api/users/requests/${request._id}/reject`, { method: 'POST', token: tokenOf(target) })).status,
        404
      );
      assert.equal((await User.findById(requester._id)).following.length, 0);
    });

    it('a duplicate request while one is pending creates one request and one notification', async () => {
      const target = await createUser({ name: 'Dup', isPrivate: true });
      const requester = await createUser({ name: 'Spam' });
      await api(`/api/users/${target._id}/follow`, { method: 'POST', token: tokenOf(requester) });
      const again = await api(`/api/users/${target._id}/follow`, { method: 'POST', token: tokenOf(requester) });
      assert.equal(again.status, 200);
      assert.equal(await FollowRequest.countDocuments({ requester: requester._id, target: target._id }), 1);
      assert.equal(
        await Notification.countDocuments({ recipient: target._id, type: 'follow_request' }),
        1
      );
    });

    it('a request cancelled by the requester disappears from the feed', async () => {
      const target = await createUser({ name: 'Gone', isPrivate: true });
      const requester = await createUser({ name: 'Quitter' });
      await api(`/api/users/${target._id}/follow`, { method: 'POST', token: tokenOf(requester) });
      await api(`/api/users/${target._id}/follow`, { method: 'DELETE', token: tokenOf(requester) });

      const feed = await api('/api/notifications', { token: tokenOf(target) });
      assert.equal(feed.body.data.notifications.some((n) => n.type === 'follow_request'), false);
      assert.equal(feed.body.data.unreadCount, 0);
    });
  });

  describe('following list of private accounts', () => {
    it('shows the count to everyone but the list only to owner and accepted followers', async () => {
      const owner = await createUser({ name: 'Owner', isPrivate: true });
      const accepted = await createUser({ name: 'Accepted' });
      const pending = await createUser({ name: 'Pending' });
      const stranger = await createUser({ name: 'Stranger' });
      const blocked = await createUser({ name: 'Blocked' });
      const followedAccount = await createUser({ name: 'Somebody' });

      // Owner follows somebody (public account, so the follow is immediate).
      await api(`/api/users/${followedAccount._id}/follow`, { method: 'POST', token: tokenOf(owner) });

      // Accepted follower of the private owner.
      await api(`/api/users/${owner._id}/follow`, { method: 'POST', token: tokenOf(accepted) });
      const req = await FollowRequest.findOne({ requester: accepted._id, target: owner._id });
      await api(`/api/users/requests/${req._id}/accept`, { method: 'POST', token: tokenOf(owner) });

      // Pending requester: treated as a non-follower.
      await api(`/api/users/${owner._id}/follow`, { method: 'POST', token: tokenOf(pending) });

      // Owner blocks someone.
      await api(`/api/users/${blocked._id}/block`, { method: 'POST', token: tokenOf(owner) });

      // Count is visible to a stranger; the rest of the profile is not.
      const profile = await api(`/api/users/${owner.username}`, { token: tokenOf(stranger) });
      assert.equal(profile.status, 200);
      assert.equal(profile.body.data.user.followingCount, 1);
      assert.equal(profile.body.data.user.followersCount, null);
      assert.equal(profile.body.data.user.isRestricted, true);

      // Stranger and pending requester: no list, and no usernames leak.
      for (const viewer of [stranger, pending]) {
        const denied = await api(`/api/users/${owner._id}/following`, { token: tokenOf(viewer) });
        assert.equal(denied.status, 403);
        assert.equal(denied.body.code, 'FOLLOWING_LIST_PRIVATE');
        assert.ok(!JSON.stringify(denied.body).includes(followedAccount.username));
      }

      // Accepted follower and owner: full list.
      const acceptedList = await api(`/api/users/${owner._id}/following`, { token: tokenOf(accepted) });
      assert.equal(acceptedList.status, 200);
      assert.deepEqual(
        acceptedList.body.data.users.map((u) => u.username),
        [followedAccount.username]
      );
      const ownerList = await api(`/api/users/${owner._id}/following`, { token: tokenOf(owner) });
      assert.equal(ownerList.status, 200);

      // Blocked viewer: not found, as with other blocked relationships.
      const blockedView = await api(`/api/users/${owner._id}/following`, { token: tokenOf(blocked) });
      assert.equal(blockedView.status, 404);

      // Followers list of a private account stays closed to non-followers.
      const followersDenied = await api(`/api/users/${owner._id}/followers`, { token: tokenOf(stranger) });
      assert.equal(followersDenied.status, 403);
    });

    it('keeps public accounts open to everyone', async () => {
      const publicUser = await createUser({ name: 'Open' });
      const other = await createUser({ name: 'Target' });
      const viewer = await createUser({ name: 'Visitor' });
      await api(`/api/users/${other._id}/follow`, { method: 'POST', token: tokenOf(publicUser) });

      const list = await api(`/api/users/${publicUser._id}/following`, { token: tokenOf(viewer) });
      assert.equal(list.status, 200);
      assert.equal(list.body.data.users.length, 1);
      const profile = await api(`/api/users/${publicUser.username}`, { token: tokenOf(viewer) });
      assert.equal(profile.body.data.user.isRestricted, false);
      assert.equal(profile.body.data.user.followingCount, 1);
    });
  });
});
