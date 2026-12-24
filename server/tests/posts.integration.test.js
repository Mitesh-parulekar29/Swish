const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const app = require('../server');
const User = require('../models/User');
const Post = require('../models/Post');
const generateToken = require('../utils/generateToken');
const { POSTS_UPLOAD_DIR } = require('../middleware/uploadMiddleware');

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase3_posts_test';
  return url.toString();
}

const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
const VALID_JPEG_BYTES = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const VALID_WEBP_BYTES = Buffer.from('524946461800000057454250565038200c0000003001009d012a010001000000', 'hex');

let server;
let baseUrl;
const createdPostFiles = new Set();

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
  return { status: response.status, body: json };
}

async function createUser({ name, email, role = 'student', isVerified = true }) {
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

describe('SWISH Phase 3 - Posts Management & Secure Image Upload (FR-03 & FR-11)', () => {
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
    await Promise.all([User.deleteMany({}), Post.deleteMany({})]);
  });

  it('requires authentication and verified status for all post creation, feed, and deletion endpoints', async () => {
    const unverified = await createUser({
      name: 'Unverified',
      email: 'unverpost@campus.test.edu',
      isVerified: false,
    });
    const unverifiedToken = generateToken(unverified);

    assert.equal((await api('/api/posts/feed')).status, 401);
    assert.equal((await api('/api/posts', { method: 'POST', body: { caption: 'hi' } })).status, 401);
    assert.equal((await api('/api/posts/feed', { token: unverifiedToken })).status, 403);
    assert.equal(
      (await api('/api/posts', { method: 'POST', token: unverifiedToken, body: { caption: 'hi' } })).status,
      403
    );
  });

  it('creates image posts (PNG/JPEG/WebP), allows empty caption with image, serves files, and persists in feed & profile', async () => {
    const author = await createUser({ name: 'Author', email: 'author@campus.test.edu' });
    const follower = await createUser({ name: 'Follower', email: 'follower@campus.test.edu' });
    await User.findByIdAndUpdate(follower._id, { $addToSet: { following: author._id } });

    const authorToken = generateToken(author);
    const followerToken = generateToken(follower);

    // PNG with caption
    const pngForm = new FormData();
    pngForm.append('image', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), '../../evil-path-attempt.png');
    pngForm.append('caption', 'Campus sunrise');
    const pngRes = await api('/api/posts', { method: 'POST', token: authorToken, body: pngForm });
    assert.equal(pngRes.status, 201);
    const firstPost = pngRes.body.data.post;
    assert.ok(/^https:\/\//.test(firstPost.image), 'post image must be a Cloudinary https URL');
    assert.equal(firstPost.image.includes('..'), false);
    assert.equal(firstPost.caption, 'Campus sunrise');
    createdPostFiles.add(path.basename(firstPost.image));

    // Verify uploaded file is accessible over HTTP
    const imgResponse = await fetch(`${baseUrl}${firstPost.image}`);
    assert.equal(imgResponse.status, 200);

    // JPEG & WebP with empty caption allowed when image is provided
    for (const [bytes, mime, fname] of [
      [VALID_JPEG_BYTES, 'image/jpeg', 'pic.jpg'],
      [VALID_WEBP_BYTES, 'image/webp', 'pic.webp'],
    ]) {
      const form = new FormData();
      form.append('image', new Blob([bytes], { type: mime }), fname);
      form.append('caption', '   ');
      const res = await api('/api/posts', { method: 'POST', token: authorToken, body: form });
      assert.equal(res.status, 201);
      assert.equal(res.body.data.post.caption, '');
      createdPostFiles.add(path.basename(res.body.data.post.image));
    }

    // Persistence & feed order check (newest first) + pagination
    const feedRes = await api('/api/posts/feed', { token: followerToken });
    assert.equal(feedRes.status, 200);
    assert.equal(feedRes.body.data.posts.length, 3);
    assert.equal(feedRes.body.data.posts[2].id, firstPost.id);

    const pagedFeed = await api('/api/posts/feed?page=2&limit=2', { token: followerToken });
    assert.equal(pagedFeed.status, 200);
    assert.equal(pagedFeed.body.data.posts.length, 1);
    assert.equal(pagedFeed.body.data.posts[0].id, firstPost.id);

    // Post detail & profile posts persistence check
    const detailRes = await api(`/api/posts/${firstPost.id}`, { token: followerToken });
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.post.image, firstPost.image);

    const userPostsRes = await api(`/api/posts/user/${author.username}`, { token: followerToken });
    assert.equal(userPostsRes.status, 200);
    assert.equal(userPostsRes.body.data.posts.length, 3);
  });

  it('rejects missing image+caption, invalid URLs, bad extensions/MIME, spoofed signatures, oversized files, and cleans up failed uploads', async () => {
    const user = await createUser({ name: 'Val Post', email: 'valpost@campus.test.edu' });
    const token = generateToken(user);

    // Missing image & empty caption rejected
    const emptyRes = await api('/api/posts', {
      method: 'POST',
      token,
      body: { image: '   ', caption: '   ' },
    });
    assert.equal(emptyRes.status, 400);

    // Unsafe external image URL rejected
    const badUrlRes = await api('/api/posts', {
      method: 'POST',
      token,
      body: { image: 'javascript:alert(1)', caption: 'bad' },
    });
    assert.equal(badUrlRes.status, 400);

    const beforeFiles = new Set(fs.readdirSync(POSTS_UPLOAD_DIR));

    // Invalid file type (.txt)
    const textForm = new FormData();
    textForm.append('image', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
    assert.equal((await api('/api/posts', { method: 'POST', token, body: textForm })).status, 400);

    // Mismatched extension (.exe with image/png MIME)
    const extSpoofForm = new FormData();
    extSpoofForm.append('image', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'payload.exe');
    assert.equal((await api('/api/posts', { method: 'POST', token, body: extSpoofForm })).status, 400);

    // Spoofed MIME & extension with invalid binary signature
    const sigSpoofForm = new FormData();
    sigSpoofForm.append('image', new Blob(['not-an-image'], { type: 'image/png' }), 'fake.png');
    assert.equal((await api('/api/posts', { method: 'POST', token, body: sigSpoofForm })).status, 400);

    // Oversized (> 5 MB) file
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 512, 0);
    VALID_PNG_BYTES.copy(oversized, 0);
    const bigForm = new FormData();
    bigForm.append('image', new Blob([oversized], { type: 'image/png' }), 'big.png');
    assert.equal((await api('/api/posts', { method: 'POST', token, body: bigForm })).status, 400);

    // Valid image WITH oversized caption (> 2200 chars) fails validation AND cleans up uploaded file
    const badCaptionForm = new FormData();
    badCaptionForm.append('image', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'valid.png');
    badCaptionForm.append('caption', 'a'.repeat(2201));
    const badCapRes = await api('/api/posts', { method: 'POST', token, body: badCaptionForm });
    assert.equal(badCapRes.status, 400);

    const afterFiles = new Set(fs.readdirSync(POSTS_UPLOAD_DIR));
    assert.deepEqual([...afterFiles], [...beforeFiles], 'No orphaned files should remain after failed uploads');
  });

  it('enforces deletion ownership and removes local post image file when deleted by owner', async () => {
    const owner = await createUser({ name: 'Owner', email: 'postowner@campus.test.edu' });
    const other = await createUser({ name: 'Other', email: 'postother@campus.test.edu' });
    const ownerToken = generateToken(owner);
    const otherToken = generateToken(other);

    const form = new FormData();
    form.append('image', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'owned.png');
    form.append('caption', 'My campus post');
    const createRes = await api('/api/posts', { method: 'POST', token: ownerToken, body: form });
    assert.equal(createRes.status, 201);
    const post = createRes.body.data.post;
    const filename = path.basename(post.image);
    createdPostFiles.add(filename);

    const localPath = path.join(POSTS_UPLOAD_DIR, filename);
    assert.equal(fs.existsSync(localPath), true);

    // Other user cannot delete owner's post
    const nonOwnerDelete = await api(`/api/posts/${post.id}`, { method: 'DELETE', token: otherToken });
    assert.equal(nonOwnerDelete.status, 404);
    assert.equal(fs.existsSync(localPath), true);

    // Owner deletes post -> succeeds, decrements postsCount, removes file
    const ownerDelete = await api(`/api/posts/${post.id}`, { method: 'DELETE', token: ownerToken });
    assert.equal(ownerDelete.status, 200);
    assert.equal(fs.existsSync(localPath), false);

    const freshOwner = await User.findById(owner._id);
    assert.equal(freshOwner.postsCount, 0);
  });
});
