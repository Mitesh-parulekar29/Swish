const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const app = require('../server');
const User = require('../models/User');
const CampusMember = require('../models/CampusMember');
const generateToken = require('../utils/generateToken');

function buildTestMongoUri(baseUri) {
  const url = new URL(baseUri);
  url.pathname = '/swish_phase2_admin_test';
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
  verificationStatus = isVerified ? 'verified' : 'pending',
}) {
  const username = `${email.split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '')}${Math.floor(Math.random() * 10000)}`;
  return User.create({
    name,
    email,
    password: 'Password123',
    role,
    username,
    isVerified,
    verificationStatus,
    verificationMethod: 'admin_provisioned',
    verifiedAt: isVerified ? new Date() : null,
  });
}

describe('SWISH Phase 2 Stage 2 - Admin Management & Campus Verification APIs', () => {
  before(async () => {
    assert.ok(process.env.MONGO_URI, 'MONGO_URI must be set');
    assert.ok(process.env.JWT_SECRET, 'JWT_SECRET must be set');

    process.env.CORS_ORIGIN = 'http://localhost:5173';
    process.env.API_RATE_LIMIT_MAX = '1000';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';

    await mongoose.connect(buildTestMongoUri(process.env.MONGO_URI));
    await Promise.all([User.init(), CampusMember.init()]);
    await Promise.all([User.deleteMany({}), CampusMember.deleteMany({})]);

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
    await Promise.all([User.deleteMany({}), CampusMember.deleteMany({})]);
  });

  it('rejects unauthenticated, expired, unverified, student, and faculty access on all admin endpoints', async () => {
    const student = await createUser({ name: 'Stu', email: 'stu@campus.test.edu', role: 'student' });
    const faculty = await createUser({ name: 'Fac', email: 'fac@campus.test.edu', role: 'faculty' });
    const unverifiedAdmin = await createUser({
      name: 'Unver Admin',
      email: 'unveradmin@campus.test.edu',
      role: 'admin',
      isVerified: false,
    });

    const studentToken = generateToken(student);
    const facultyToken = generateToken(faculty);
    const unverifiedAdminToken = generateToken(unverifiedAdmin);
    const expiredAdminToken = jwt.sign(
      { id: String(student._id), role: 'admin', tv: 0 },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '-5s' }
    );

    const endpoints = [
      ['GET', '/api/admin/users'],
      ['POST', '/api/admin/users/admin', { name: 'X', email: 'x@campus.test.edu', password: 'Password123' }],
      ['PATCH', `/api/admin/users/${student._id}/verify`, { approved: true }],
      ['PATCH', `/api/admin/users/${student._id}/role`, { role: 'faculty' }],
      ['GET', '/api/admin/campus-members'],
      ['POST', '/api/admin/campus-members', { email: 'm@campus.test.edu', role: 'student' }],
      ['DELETE', `/api/admin/campus-members/${student._id}`],
    ];

    for (const [method, route, body] of endpoints) {
      const noTokenRes = await api(route, { method, body });
      assert.equal(noTokenRes.status, 401, `Expected 401 without token for ${method} ${route}`);

      const expiredRes = await api(route, { method, body, token: expiredAdminToken });
      assert.equal(expiredRes.status, 401, `Expected 401 for expired token on ${method} ${route}`);

      const unverifiedRes = await api(route, { method, body, token: unverifiedAdminToken });
      assert.equal(unverifiedRes.status, 403, `Expected 403 for unverified admin on ${method} ${route}`);

      const stuRes = await api(route, { method, body, token: studentToken });
      assert.equal(stuRes.status, 403, `Expected 403 for student on ${method} ${route}`);

      const facRes = await api(route, { method, body, token: facultyToken });
      assert.equal(facRes.status, 403, `Expected 403 for faculty on ${method} ${route}`);
    }
  });

  it('supports user listing with status/role filters, pagination, verification, and role changes with session revocation', async () => {
    const admin = await createUser({ name: 'Admin One', email: 'admin1@campus.test.edu', role: 'admin' });
    const stu1 = await createUser({ name: 'Stu Pending', email: 's1@campus.test.edu', role: 'student', isVerified: false });
    const stu2 = await createUser({ name: 'Stu Verified', email: 's2@campus.test.edu', role: 'student', isVerified: true });
    const fac1 = await createUser({ name: 'Fac Verified', email: 'f1@campus.test.edu', role: 'faculty', isVerified: true });

    const adminToken = generateToken(admin);
    const stu2Token = generateToken(stu2);

    // Filter by pending status
    const pendingRes = await api('/api/admin/users?status=pending&page=1&limit=10', { token: adminToken });
    assert.equal(pendingRes.status, 200);
    assert.equal(pendingRes.body.data.pagination.total, 1);
    assert.equal(pendingRes.body.data.users[0].id, String(stu1._id));

    // Filter by faculty role
    const facRes = await api('/api/admin/users?role=faculty', { token: adminToken });
    assert.equal(facRes.status, 200);
    assert.equal(facRes.body.data.pagination.total, 1);
    assert.equal(facRes.body.data.users[0].id, String(fac1._id));

    // Pagination check
    const pagedRes = await api('/api/admin/users?page=2&limit=2', { token: adminToken });
    assert.equal(pagedRes.status, 200);
    assert.equal(pagedRes.body.data.pagination.total, 4);
    assert.equal(pagedRes.body.data.users.length, 2);

    // Approve & reject verification
    const approveRes = await api(`/api/admin/users/${stu1._id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { approved: true },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.user.isVerified, true);

    const rejectRes = await api(`/api/admin/users/${stu1._id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { approved: false },
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.user.isVerified, false);
    assert.equal(rejectRes.body.data.user.verificationStatus, 'rejected');

    // Role change revokes target user's old JWT
    const roleRes = await api(`/api/admin/users/${stu2._id}/role`, {
      method: 'PATCH',
      token: adminToken,
      body: { role: 'faculty' },
    });
    assert.equal(roleRes.status, 200);
    assert.equal(roleRes.body.data.user.role, 'faculty');

    const staleTokenMe = await api('/api/auth/me', { token: stu2Token });
    assert.equal(staleTokenMe.status, 401);
    assert.equal(staleTokenMe.body.code, 'TOKEN_REVOKED');

    // Admin cannot demote self
    const selfDemote = await api(`/api/admin/users/${admin._id}/role`, {
      method: 'PATCH',
      token: adminToken,
      body: { role: 'student' },
    });
    assert.equal(selfDemote.status, 400);
  });

  it('supports campus-member roster listing, creation, validation, and deactivation', async () => {
    const admin = await createUser({ name: 'Roster Admin', email: 'rosteradmin@campus.test.edu', role: 'admin' });
    const adminToken = generateToken(admin);

    // Invalid email / role rejected
    const badEmail = await api('/api/admin/campus-members', {
      method: 'POST',
      token: adminToken,
      body: { email: 'not-an-email', role: 'student' },
    });
    assert.equal(badEmail.status, 400);

    const badRole = await api('/api/admin/campus-members', {
      method: 'POST',
      token: adminToken,
      body: { email: 'm@campus.test.edu', role: 'admin' },
    });
    assert.equal(badRole.status, 400);

    // Add member
    const addRes = await api('/api/admin/campus-members', {
      method: 'POST',
      token: adminToken,
      body: {
        email: 'member1@campus.test.edu',
        name: 'Member One',
        role: 'faculty',
        campusId: 'FAC-101',
        department: 'Physics',
      },
    });
    assert.equal(addRes.status, 201);
    const memberId = addRes.body.data.member.id;

    // List members
    const listRes = await api('/api/admin/campus-members', { token: adminToken });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.members.length, 1);
    assert.equal(listRes.body.data.members[0].campusId, 'FAC-101');

    // Deactivate member
    const delRes = await api(`/api/admin/campus-members/${memberId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delRes.status, 200);

    const listAfter = await api('/api/admin/campus-members', { token: adminToken });
    assert.equal(listAfter.body.data.members.length, 0);
  });

  it('provisions new admin accounts via /api/admin/users/admin and validates inputs', async () => {
    const admin = await createUser({ name: 'Primary Admin', email: 'primary@campus.test.edu', role: 'admin' });
    const adminToken = generateToken(admin);

    const weakPwd = await api('/api/admin/users/admin', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Bad Admin', email: 'bad@campus.test.edu', password: 'weak' },
    });
    assert.equal(weakPwd.status, 400);

    const createdRes = await api('/api/admin/users/admin', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Delegated Admin',
        email: 'delegated@campus.test.edu',
        password: 'StrongPassword1',
        department: 'IT Services',
      },
    });
    assert.equal(createdRes.status, 201);
    assert.equal(createdRes.body.data.user.role, 'admin');
    assert.equal(createdRes.body.data.user.isVerified, true);
    assert.equal(createdRes.body.data.user.department, 'IT Services');

    const duplicateRes = await api('/api/admin/users/admin', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Delegated Admin',
        email: 'delegated@campus.test.edu',
        password: 'StrongPassword1',
      },
    });
    assert.equal(duplicateRes.status, 409);
  });
});
