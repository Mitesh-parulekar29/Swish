const VALID_VERIFICATION_MODES = new Set([
  'domain',
  'roster',
  'domain_or_roster',
  'domain_and_roster',
  'admin_approval',
]);

/**
 * Parses comma-separated institutional email domains from ALLOWED_CAMPUS_DOMAINS.
 * Returns lowercase domain strings without leading '@'.
 */
const getAllowedDomains = () => {
  const raw = process.env.ALLOWED_CAMPUS_DOMAINS || '';
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase().replace(/^@+/, ''))
    .filter(Boolean);
};

const allowSubdomains = () => process.env.ALLOW_CAMPUS_SUBDOMAINS === 'true';

/**
 * Resolves the active campus verification policy from environment configuration.
 * Fails closed to 'roster' when no institutional domains are configured unless
 * CAMPUS_VERIFICATION_MODE is explicitly set.
 */
const getVerificationMode = () => {
  const configured = (process.env.CAMPUS_VERIFICATION_MODE || '').trim().toLowerCase();
  if (VALID_VERIFICATION_MODES.has(configured)) {
    return configured;
  }
  return getAllowedDomains().length > 0 ? 'domain_or_roster' : 'roster';
};

const isEmailDomainAllowed = (email) => {
  const domains = getAllowedDomains();
  if (domains.length === 0) return false;

  const atIndex = email.lastIndexOf('@');
  if (atIndex === -1) return false;
  const emailDomain = email.slice(atIndex + 1).toLowerCase().trim();
  if (!emailDomain) return false;

  const subdomainsEnabled = allowSubdomains();
  return domains.some((allowed) => {
    if (emailDomain === allowed) return true;
    return subdomainsEnabled && emailDomain.endsWith(`.${allowed}`);
  });
};

const getPublicCampusConfig = () => {
  const allowedDomains = getAllowedDomains();
  return {
    mode: getVerificationMode(),
    domainsConfigured: allowedDomains.length > 0,
    allowedDomains,
    allowSubdomains: allowSubdomains(),
  };
};

module.exports = {
  VALID_VERIFICATION_MODES,
  getAllowedDomains,
  allowSubdomains,
  getVerificationMode,
  isEmailDomainAllowed,
  getPublicCampusConfig,
};
