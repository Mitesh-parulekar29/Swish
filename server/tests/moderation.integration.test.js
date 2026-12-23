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
const Report = require('../models/Report');
const generateToken = require('../utils/generateToken');
const { POSTS_UPLOAD_DIR } = require('../middleware/uploadMiddleware');

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase7_moderation_test';
  return url.toString();
}

const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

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

describe('SWISH Phase 7 - Admin Content Moderation & Reporting (FR-09)', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set');
    assert.ok(process.env.JWT_SECRET, 'JWT_SECRET must be set');

    process.env.CORS_ORIGIN = 'http://localhost:5173';
    process.env.API_RATE_LIMIT_MAX = '1000';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';

    await mongoose.connect(buildTestMongoUri(process.env.MONGO_URI));
    await Promise.all([User.init(), Post.init(), Report.init()]);
    await Promise.all([User.deleteMany({}), Post.deleteMany({}), Report.deleteMany({})]);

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
    await Promise.all([User.deleteMany({}), Post.deleteMany({}), Report.deleteMany({})]);
  });

  it('validates post reporting, prevents self/duplicate/deleted reports, and hides report data from public APIs', async () => {
    const author = await createUser({ name: 'Author', email: 'rep_author@campus.test.edu' });
    const reporter = await createUser({ name: 'Reporter', email: 'rep_user@campus.test.edu' });
    const authorToken = generateToken(author);
    const reporterToken = generateToken(reporter);

    const post = await Post.create({ user: author._id, caption: 'Questionable post' });

    // Unauthenticated report rejected
    assert.equal(
      (await api(`/api/posts/${post._id}/report`, { method: 'POST', body: { reason: 'spam' } })).status,
      401
    );

    // Invalid reason / description rejected
    assert.equal(
      (await api(`/api/posts/${post._id}/report`, {
        method: 'POST',
        token: reporterToken,
        body: { reason: 'not_a_reason' },
      })).status,
      400
    );
    assert.equal(
      (await api(`/api/posts/${post._id}/report`, {
        method: 'POST',
        token: reporterToken,
        body: { reason: 'spam', description: 'x'.repeat(501) },
      })).status,
      400
    );

    // Self-report rejected
    const selfReport = await api(`/api/posts/${post._id}/report`, {
      method: 'POST',
      token: authorToken,
      body: { reason: 'spam' },
    });
    assert.equal(selfReport.status, 400);
    assert.equal(selfReport.body.code, 'SELF_REPORT_FORBIDDEN');

    // Valid report succeeds
    const okReport = await api(`/api/posts/${post._id}/report`, {
      method: 'POST',
      token: reporterToken,
      body: { reason: 'harassment', description: 'Targeted insult' },
    });
    assert.equal(okReport.status, 201);
    assert.equal(okReport.body.data.report.status, 'pending');

    // Duplicate active report rejected
    const dupReport = await api(`/api/posts/${post._id}/report`, {
      method: 'POST',
      token: reporterToken,
      body: { reason: 'spam' },
    });
    assert.equal(dupReport.status, 409);
    assert.equal(dupReport.body.code, 'DUPLICATE_ACTIVE_REPORT');

    // Public post APIs do not leak report or reporter data
    const publicDetail = await api(`/api/posts/${post._id}`, { token: authorToken });
    assert.equal(publicDetail.status, 200);
    assert.equal(publicDetail.body.data.post.reports, undefined);
    assert.equal(publicDetail.body.data.post.reporters, undefined);

    // Deleted post cannot be reported
    const deletedPost = await Post.create({ user: author._id, caption: 'To delete' });
    await deletedPost.deleteOne();
    assert.equal(
      (await api(`/api/posts/${deletedPost._id}/report`, {
        method: 'POST',
        token: reporterToken,
        body: { reason: 'spam' },
      })).status,
      404
    );
  });

  it('enforces admin-only moderation access, handles multiple reports safely, cleans up removed post images, and preserves history', async () => {
    const admin = await createUser({ name: 'Mod Admin', email: 'mod_admin@campus.test.edu', role: 'admin' });
    const author = await createUser({ name: 'Author', email: 'mod_author@campus.test.edu' });
    const r1User = await createUser({ name: 'Reporter 1', email: 'mod_r1@campus.test.edu', role: 'student' });
    const r2User = await createUser({ name: 'Reporter 2', email: 'mod_r2@campus.test.edu', role: 'faculty' });

    const adminToken = generateToken(admin);
    const authorToken = generateToken(author);
    const r1Token = generateToken(r1User);
    const r2Token = generateToken(r2User);

    // Author uploads an image post
    const form = new FormData();
    form.append('image', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'violating.png');
    form.append('caption', 'Violating post caption');
    const createdPostRes = await api('/api/posts', { method: 'POST', token: authorToken, body: form });
    assert.equal(createdPostRes.status, 201);
    const post = createdPostRes.body.data.post;
    const filename = path.basename(post.image);
    createdPostFiles.add(filename);
    const imageFilePath = path.join(POSTS_UPLOAD_DIR, filename);
    assert.equal(fs.existsSync(imageFilePath), true);

    // Two different users report the same post
    const rep1Res = await api(`/api/posts/${post.id}/report`, {
      method: 'POST',
      token: r1Token,
      body: { reason: 'spam', description: 'First report' },
    });
    const rep2Res = await api(`/api/posts/${post.id}/report`, {
      method: 'POST',
      token: r2Token,
      body: { reason: 'inappropriate_content', description: 'Second report' },
    });
    assert.equal(rep1Res.status, 201);
    assert.equal(rep2Res.status, 201);
    const rep1Id = rep1Res.body.data.report.id;
    const rep2Id = rep2Res.body.data.report.id;

    // Non-admins denied moderation endpoints
    for (const nonAdminToken of [r1Token, r2Token]) {
      assert.equal((await api('/api/admin/reports', { token: nonAdminToken })).status, 403);
      assert.equal(
        (await api(`/api/admin/reports/${rep1Id}`, {
          method: 'PATCH',
          token: nonAdminToken,
          body: { action: 'dismiss' },
        })).status,
        403
      );
      assert.equal(
        (await api(`/api/admin/users/${author._id}/suspend`, {
          method: 'PATCH',
          token: nonAdminToken,
          body: { suspended: true },
        })).status,
        403
      );
    }

    // Admin lists pending reports and sees pendingReportsForPost = 2
    const listPending = await api('/api/admin/reports?status=pending', { token: adminToken });
    assert.equal(listPending.status, 200);
    assert.equal(listPending.body.data.reports.length, 2);
    assert.equal(listPending.body.data.reports[0].pendingReportsForPost, 2);

    // Admin dismisses Report 1 -> Report 2 MUST remain pending!
    // Also pass fake reviewedBy in body to ensure backend derives acting admin from req.user._id
    const dismissRes = await api(`/api/admin/reports/${rep1Id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { action: 'dismiss', notes: 'Not spam', reviewedBy: String(r1User._id) },
    });
    assert.equal(dismissRes.status, 200);
    assert.equal(dismissRes.body.data.report.status, 'dismissed');
    assert.equal(dismissRes.body.data.report.reviewedBy.id, String(admin._id));

    const rep2StillPending = await Report.findById(rep2Id);
    assert.equal(rep2StillPending.status, 'pending');

    // Re-reviewing dismissed report fails with 409
    assert.equal(
      (await api(`/api/admin/reports/${rep1Id}`, {
        method: 'PATCH',
        token: adminToken,
        body: { action: 'remove_post' },
      })).status,
      409
    );

    // Admin removes post via Report 2 -> post & image deleted, postsCount decremented, Report 2 resolved, Report 1 history preserved!
    const removeRes = await api(`/api/admin/reports/${rep2Id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { action: 'remove_post', notes: 'Removed for policy violation' },
    });
    assert.equal(removeRes.status, 200);
    assert.equal(removeRes.body.data.report.status, 'resolved');
    assert.equal(removeRes.body.data.report.moderationAction, 'post_removed');
    assert.equal(fs.existsSync(imageFilePath), false);
    assert.equal(await Post.findById(post.id), null);

    const freshAuthor = await User.findById(author._id);
    assert.equal(freshAuthor.postsCount, 0);

    // History remains inspectable via snapshot even after post deletion
    const historyRes = await api('/api/admin/reports?status=resolved', { token: adminToken });
    assert.equal(historyRes.status, 200);
    assert.equal(historyRes.body.data.reports.length, 1);
    assert.equal(historyRes.body.data.reports[0].postExists, false);
    assert.equal(historyRes.body.data.reports[0].post.caption, 'Violating post caption');
    assert.equal((await Report.findById(rep1Id)).status, 'dismissed');
  });

  it('resolves pending reports when post is deleted by its owner', async () => {
    const author = await createUser({ name: 'Owner', email: 'own_del@campus.test.edu' });
    const reporter = await createUser({ name: 'Reporter', email: 'own_rep@campus.test.edu' });
    const authorToken = generateToken(author);
    const reporterToken = generateToken(reporter);

    const created = await api('/api/posts', {
      method: 'POST',
      token: authorToken,
      body: { caption: 'Owner will delete this' },
    });
    const postId = created.body.data.post.id;

    const repRes = await api(`/api/posts/${postId}/report`, {
      method: 'POST',
      token: reporterToken,
      body: { reason: 'other' },
    });
    assert.equal(repRes.status, 201);

    const delRes = await api(`/api/posts/${postId}`, { method: 'DELETE', token: authorToken });
    assert.equal(delRes.status, 200);

    const updatedReport = await Report.findById(repRes.body.data.report.id);
    assert.equal(updatedReport.status, 'resolved');
    assert.equal(updatedReport.moderationAction, 'post_removed');
  });

  it('manages user suspension, blocks suspended users immediately, and protects the last administrator', async () => {
    const admin = await createUser({ name: 'Sole Admin', email: 'sole_admin@campus.test.edu', role: 'admin' });
    const member = await createUser({ name: 'Member', email: 'susp_member@campus.test.edu', role: 'student' });

    const adminToken = generateToken(admin);
    const memberToken = generateToken(member);

    // Cannot suspend or demote self / last active administrator
    assert.equal(
      (await api(`/api/admin/users/${admin._id}/suspend`, {
        method: 'PATCH',
        token: adminToken,
        body: { suspended: true },
      })).status,
      400
    );
    assert.equal(
      (await api(`/api/admin/users/${admin._id}/role`, {
        method: 'PATCH',
        token: adminToken,
        body: { role: 'student' },
      })).status,
      400
    );

    // Provision second admin -> test cannot demote/suspend if only 1 left, or with 2 admins can demote second
    const secondAdmin = await createUser({ name: 'Admin Two', email: 'admin_two@campus.test.edu', role: 'admin' });
    const demoteSecond = await api(`/api/admin/users/${secondAdmin._id}/role`, {
      method: 'PATCH',
      token: adminToken,
      body: { role: 'faculty' },
    });
    assert.equal(demoteSecond.status, 200);

    // Suspend member -> existing JWT revoked & login blocked
    const suspendRes = await api(`/api/admin/users/${member._id}/suspend`, {
      method: 'PATCH',
      token: adminToken,
      body: { suspended: true, reason: 'Repeated policy violations' },
    });
    assert.equal(suspendRes.status, 200);
    assert.equal(suspendRes.body.data.user.isSuspended, true);
    assert.equal(suspendRes.body.data.user.suspendedReason, 'Repeated policy violations');

    const blockedMe = await api('/api/auth/me', { token: memberToken });
    assert.equal(blockedMe.status, 401); // tokenVersion incremented on suspension

    const blockedPost = await api('/api/posts', {
      method: 'POST',
      token: memberToken,
      body: { caption: 'Blocked' },
    });
    assert.equal(blockedPost.status, 401);

    const blockedLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'susp_member@campus.test.edu', password: 'Password123' },
    });
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.body.code, 'ACCOUNT_SUSPENDED');

    // Suspended filter on GET /api/admin/users
    const listSuspended = await api('/api/admin/users?status=suspended', { token: adminToken });
    assert.equal(listSuspended.status, 200);
    assert.equal(listSuspended.body.data.users.length, 1);
    assert.equal(listSuspended.body.data.users[0].id, String(member._id));

    // Reinstate member -> login works again
    const reinstateRes = await api(`/api/admin/users/${member._id}/suspend`, {
      method: 'PATCH',
      token: adminToken,
      body: { suspended: false },
    });
    assert.equal(reinstateRes.status, 200);
    assert.equal(reinstateRes.body.data.user.isSuspended, false);

    const okLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'susp_member@campus.test.edu', password: 'Password123' },
    });
    assert.equal(okLogin.status, 200);
  });
});
