const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  getAllowedDomains,
  getVerificationMode,
  isEmailDomainAllowed,
  getPublicCampusConfig,
} = require('../config/campusConfig');

describe('Campus verification configuration', () => {
  const savedEnv = {};

  beforeEach(() => {
    for (const key of [
      'ALLOWED_CAMPUS_DOMAINS',
      'ALLOW_CAMPUS_SUBDOMAINS',
      'CAMPUS_VERIFICATION_MODE',
    ]) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [key, val] of Object.entries(savedEnv)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  });

  it('fails closed to roster mode when no campus domains are configured', () => {
    assert.deepEqual(getAllowedDomains(), []);
    assert.equal(getVerificationMode(), 'roster');
    assert.equal(isEmailDomainAllowed('student@gmail.com'), false);
    assert.equal(getPublicCampusConfig().domainsConfigured, false);
  });

  it('defaults to domain_or_roster when ALLOWED_CAMPUS_DOMAINS is configured', () => {
    process.env.ALLOWED_CAMPUS_DOMAINS = ' @Campus.EDU , faculty.campus.edu ';
    assert.deepEqual(getAllowedDomains(), ['campus.edu', 'faculty.campus.edu']);
    assert.equal(getVerificationMode(), 'domain_or_roster');
    assert.equal(isEmailDomainAllowed('a@campus.edu'), true);
    assert.equal(isEmailDomainAllowed('b@sub.campus.edu'), false);
    assert.equal(isEmailDomainAllowed('c@gmail.com'), false);
  });

  it('supports optional subdomain matching when ALLOW_CAMPUS_SUBDOMAINS=true', () => {
    process.env.ALLOWED_CAMPUS_DOMAINS = 'campus.edu';
    process.env.ALLOW_CAMPUS_SUBDOMAINS = 'true';
    assert.equal(isEmailDomainAllowed('b@cs.campus.edu'), true);
    assert.equal(isEmailDomainAllowed('b@evilcampus.edu'), false);
  });
});
