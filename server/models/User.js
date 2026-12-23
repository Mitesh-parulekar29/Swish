const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');


const ROLES = ['student', 'faculty', 'admin'];
const PUBLIC_REGISTRATION_ROLES = ['student', 'faculty'];
const VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'];
const VERIFICATION_METHODS = [
  'domain_email',
  'campus_roster',
  'admin_approval',
  'admin_provisioned',
  'legacy',
];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 30,
      match: [/^[a-z0-9._]+$/, 'Username may only contain letters, numbers, dots and underscores'],
    },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    bio: { type: String, default: '', maxlength: 300 },
    profileImage: { type: String, default: '' },
    profileImageId: { type: String, default: '' },
    department: { type: String, default: '', maxlength: 80 },
    course: { type: String, default: '', maxlength: 80 },
    batch: { type: String, default: '', maxlength: 20 },
    role: { type: String, enum: ROLES, default: 'student', index: true },
    isVerified: { type: Boolean, default: false, index: true },
    verificationStatus: { type: String, enum: VERIFICATION_STATUSES, default: 'pending', index: true },
    verificationMethod: { type: String, enum: VERIFICATION_METHODS, default: 'domain_email' },
    verifiedAt: { type: Date, default: null },
    // Email-link verification (separate from admin approval above). Defaults to true so existing,
    // admin-provisioned and seeded accounts are unaffected; register() sets it to false.
    emailVerified: { type: Boolean, default: true },
    // sha256 of the emailed token; the raw token is never stored.
    emailVerificationToken: { type: String, select: false },
    emailVerificationExpires: { type: Date, select: false },
    tokenVersion: { type: Number, default: 0 },
    isPrivate: { type: Boolean, default: false },
    followers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    following: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    blockedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    profileImageMeta: {
      width: { type: Number, default: 0 },
      height: { type: Number, default: 0 },
      bytes: { type: Number, default: 0 },
      format: { type: String, default: '' },
    },
    postsCount: { type: Number, default: 0, min: 0 },
    isSuspended: { type: Boolean, default: false },
    // Self-service deactivation: hidden everywhere like a suspension, but the owner can undo it by signing in.
    isDeactivated: { type: Boolean, default: false },
    deactivatedAt: { type: Date, default: null },
    suspendedReason: { type: String, default: '' },
    lastActiveAt: { type: Date, default: Date.now },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

userSchema.virtual('followersCount').get(function followersCount() {
  return this.followers?.length || 0;
});

userSchema.virtual('followingCount').get(function followingCount() {
  return this.following?.length || 0;
});

userSchema.index({ name: 'text', username: 'text', department: 'text' });
userSchema.index({ isVerified: 1, isSuspended: 1, createdAt: -1 });
userSchema.index({ createdAt: -1 });
userSchema.index({ isPrivate: 1 });

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
  
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.toPublicJSON = function toPublicJSON({ includeEmail = false } = {}) {
  const payload = {
    id: this._id,
    name: this.name,
    username: this.username,
    bio: this.bio,
    profileImage: this.profileImage,
    department: this.department,
    course: this.course,
    batch: this.batch,
    role: this.role,
    isVerified: Boolean(this.isVerified),
    emailVerified: this.emailVerified !== false,
    verificationStatus: this.isVerified ? 'verified' : (this.verificationStatus || 'pending'),
    isPrivate: this.isPrivate,
    followersCount: this.followers?.length || 0,
    followingCount: this.following?.length || 0,
    postsCount: this.postsCount,
    isSuspended: this.isSuspended,
    createdAt: this.createdAt,
  };
  if (includeEmail) {
    payload.email = this.email;
  }
  return payload;
};

module.exports = mongoose.model('User', userSchema);
module.exports.ROLES = ROLES;
module.exports.PUBLIC_REGISTRATION_ROLES = PUBLIC_REGISTRATION_ROLES;
module.exports.VERIFICATION_STATUSES = VERIFICATION_STATUSES;
module.exports.VERIFICATION_METHODS = VERIFICATION_METHODS;