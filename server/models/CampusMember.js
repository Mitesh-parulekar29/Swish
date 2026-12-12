const mongoose = require('mongoose');

const ROSTER_ROLES = ['student', 'faculty'];

const campusMemberSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: {
      type: String,
      default: '',
      trim: true,
      maxlength: 80,
    },
    role: {
      type: String,
      enum: ROSTER_ROLES,
      default: 'student',
    },
    campusId: {
      type: String,
      default: '',
      trim: true,
      maxlength: 64,
    },
    department: {
      type: String,
      default: '',
      trim: true,
      maxlength: 80,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    claimedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    claimedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

campusMemberSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this._id,
    email: this.email,
    name: this.name,
    role: this.role,
    campusId: this.campusId,
    department: this.department,
    isActive: this.isActive,
    claimedBy: this.claimedBy,
    claimedAt: this.claimedAt,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('CampusMember', campusMemberSchema);
module.exports.ROSTER_ROLES = ROSTER_ROLES;
