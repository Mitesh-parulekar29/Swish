import { useRef, useState } from "react";
import { useAuth } from "../features/auth/authContext";
import { deleteMyAvatar, updateMyProfile, uploadMyAvatar } from "../features/auth/usersApi";
import Avatar from "./Avatar";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

function buildFormState(user) {
  return {
    name: user?.name || "",
    bio: user?.bio || "",
    department: user?.department || "",
    course: user?.course || "",
    batch: user?.batch || "",
  };
}

export default function ProfileEditForm({ user, onUpdated, onCancel }) {
  const { token, setUser, logout } = useAuth();
  const fileInputRef = useRef(null);

  const [form, setForm] = useState(() => buildFormState(user));
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  function updateField(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  }

  function validateForm() {
    const trimmedName = form.name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      return "Full name must be between 2 and 80 characters.";
    }
    if (form.bio.trim().length > 300) {
      return "Biography must be 300 characters or fewer.";
    }
    if (form.department.trim().length > 80) {
      return "Department must be 80 characters or fewer.";
    }
    if (form.course.trim().length > 80) {
      return "Course must be 80 characters or fewer.";
    }
    if (form.batch.trim().length > 20) {
      return "Batch must be 20 characters or fewer.";
    }
    return null;
  }

  async function handleAvatarChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setError("Please select a JPEG, PNG, or WebP image.");
      setSuccess("");
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      setError("Profile photo must be 5 MB or smaller.");
      setSuccess("");
      return;
    }

    setError("");
    setSuccess("");
    setAvatarBusy(true);

    try {
      const result = await uploadMyAvatar(token, file);
      const updatedUser = result.data.user;
      setUser(updatedUser);
      onUpdated?.(updatedUser, result.message || "Profile photo updated.");
      setSuccess(result.message || "Profile photo updated.");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err.message || "Failed to upload profile photo.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleRemoveAvatar() {
    if (avatarBusy || saving || !user?.profileImage) return;
    setError("");
    setSuccess("");
    setAvatarBusy(true);

    try {
      const result = await deleteMyAvatar(token);
      const updatedUser = result.data.user;
      setUser(updatedUser);
      onUpdated?.(updatedUser, result.message || "Profile photo removed.");
      setSuccess(result.message || "Profile photo removed.");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err.message || "Failed to remove profile photo.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (saving || avatarBusy) return;

    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      setSuccess("");
      return;
    }

    setError("");
    setSuccess("");
    setSaving(true);

    try {
      const result = await updateMyProfile(token, {
        name: form.name.trim(),
        bio: form.bio.trim(),
        department: form.department.trim(),
        course: form.course.trim(),
        batch: form.batch.trim(),
      });
      const updatedUser = result.data.user;
      setUser(updatedUser);
      setForm(buildFormState(updatedUser));
      setSuccess(result.message || "Profile updated successfully.");
      onUpdated?.(updatedUser, result.message || "Profile updated successfully.", true);
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err.message || "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    setForm(buildFormState(user));
    setError("");
    setSuccess("");
    onCancel?.();
  }

  return (
    <div className="profile-edit-card">
      <div className="avatar-upload-row">
        <Avatar user={user} size={68} />
        <div className="avatar-upload-meta">
          <strong>{user?.username}</strong>
          <span>JPEG, PNG, or WebP up to 5 MB</span>
          <div className="button-row">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarChange}
              hidden
              aria-label="Upload profile photo"
            />
            <button
              type="button"
              className="secondary-button"
              disabled={avatarBusy || saving}
              onClick={() => fileInputRef.current?.click()}
            >
              {avatarBusy ? "Uploading…" : user?.profileImage ? "Change photo" : "Upload photo"}
            </button>
            {user?.profileImage && (
              <button
                type="button"
                className="secondary-button"
                disabled={avatarBusy || saving}
                onClick={handleRemoveAvatar}
              >
                Remove photo
              </button>
            )}
          </div>
        </div>
      </div>

      <form className="profile-edit-form" onSubmit={handleSubmit} noValidate>
        <label>
          Full name
          <input
            name="name"
            value={form.name}
            onChange={updateField}
            maxLength={80}
            placeholder="Your full name"
            required
          />
        </label>

        <label>
          <span className="label-row">
            <span>Biography</span>
            <span className="char-count">{form.bio.length}/300</span>
          </span>
          <textarea
            name="bio"
            value={form.bio}
            onChange={updateField}
            maxLength={300}
            rows={3}
            placeholder="Tell your campus community a bit about yourself"
          />
        </label>

        <div className="profile-edit-grid">
          <label>
            Department
            <input
              name="department"
              value={form.department}
              onChange={updateField}
              maxLength={80}
              placeholder="e.g. Computer Science"
            />
          </label>

          <label>
            Course
            <input
              name="course"
              value={form.course}
              onChange={updateField}
              maxLength={80}
              placeholder="e.g. B.Tech"
            />
          </label>

          <label>
            Batch
            <input
              name="batch"
              value={form.batch}
              onChange={updateField}
              maxLength={20}
              placeholder="e.g. 2026"
            />
          </label>
        </div>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {success && <p className="form-success">{success}</p>}

        <div className="button-row">
          <button type="submit" className="primary-button" disabled={saving || avatarBusy}>
            {saving ? "Saving…" : "Save changes"}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={saving || avatarBusy}
            onClick={handleCancel}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
