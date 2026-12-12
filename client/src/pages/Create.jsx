import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/authContext";
import { createPost } from "../features/posts/postsApi";
import Avatar from "../components/Avatar";
import SocialIcon from "../components/SocialIcon";
import { useToast } from "../features/toast/ToastContext";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const MAX_BYTES = 5 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const MAX_POST_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_CAPTION_LENGTH = 2200;

function hasAllowedExtension(filename) {
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx === -1) return false;
  return ALLOWED_EXTENSIONS.has(filename.slice(dotIdx).toLowerCase());
}

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export default function Create() {
  const { token, user, logout } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!previewUrl) return undefined;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type) || !hasAllowedExtension(file.name)) {
      setError("Only JPEG, PNG, and WebP images are allowed.");
      return;
    }

    if (file.size === 0) {
      setError("Selected image file is empty.");
      return;
    }

    if (file.size > MAX_POST_IMAGE_BYTES) {
      setError("Image must be 5 MB or smaller.");
      return;
    }

    setError("");
    setImageUrl("");
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  function clearSelectedFile() {
    setSelectedFile(null);
    setPreviewUrl("");
    setUploadProgress(0);
  }

  async function submit(e) {
    e.preventDefault();
    if (loading) return;

    const trimmedCaption = caption.trim();
    const trimmedUrl = imageUrl.trim();

    if (!selectedFile && !trimmedUrl && !trimmedCaption) {
      setError("Upload an image, paste an image URL, or write a caption.");
      return;
    }

    if (trimmedCaption.length > MAX_CAPTION_LENGTH) {
      setError(`Caption must be ${MAX_CAPTION_LENGTH} characters or fewer.`);
      return;
    }

    if (!selectedFile && trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      setError("Image URL must be a valid HTTP or HTTPS URL.");
      return;
    }

    setError("");
    setUploadProgress(0);
    setLoading(true);

    try {
      if (selectedFile) {
        const formData = new FormData();
        formData.append("image", selectedFile);
        if (trimmedCaption) {
          formData.append("caption", trimmedCaption);
        }
        await createPost(token, formData, { onProgress: setUploadProgress });
      } else {
        await createPost(token, { image: trimmedUrl, caption: trimmedCaption });
      }
      navigate("/home");
    } catch (err) {
      if (err?.status === 401) {
        logout();
        return;
      }
      setError(err.message || "Failed to create post.");
      setUploadProgress(0);
    } finally {
      setLoading(false);
    }
  }

  const activePreview = previewUrl || (isValidHttpUrl(imageUrl.trim()) ? imageUrl.trim() : "");

  return (
    <section className="page narrow-page">
      <h1>Create</h1>
      <form className="create-page-card" onSubmit={submit} noValidate>
        <div className="user-inline">
          <Avatar user={user} size={45} />
          <div>
            <strong>{user?.username}</strong>
            <span>{user?.name}</span>
          </div>
        </div>

        <div className="create-upload-box">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            hidden
            aria-label="Upload post image"
          />
          <div className="button-row">
            <button
              type="button"
              className="secondary-button"
              disabled={loading}
              onClick={() => fileInputRef.current?.click()}
            >
              <SocialIcon name="image" size={18} />
              {selectedFile ? "Change image" : "Upload image"}
            </button>
            {selectedFile && (
              <button
                type="button"
                className="secondary-button"
                disabled={loading}
                onClick={clearSelectedFile}
              >
                Remove image
              </button>
            )}
          </div>
          <span className="upload-hint">
            {selectedFile
              ? `${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB)`
              : "JPEG, PNG, or WebP up to 5 MB"}
          </span>
        </div>

        {!selectedFile && (
          <label>
            Or paste an image URL
            <input
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://example.com/photo.jpg"
              disabled={loading}
            />
          </label>
        )}

        {activePreview && (
          <img
            className="create-preview"
            src={activePreview}
            alt="Post preview"
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        )}

        <label>
          <span className="label-row">
            <span>Caption</span>
            <span className="char-count">
              {caption.length}/{MAX_CAPTION_LENGTH}
            </span>
          </span>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Write a caption…"
            maxLength={MAX_CAPTION_LENGTH}
            rows={5}
            disabled={loading}
          />
        </label>

        {loading && selectedFile && uploadProgress > 0 && (
          <div className="upload-progress" role="progressbar" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}>
            <div className="upload-progress-bar" style={{ width: `${uploadProgress}%` }} />
            <span>Uploading {uploadProgress}%</span>
          </div>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button className="primary-button full" disabled={loading}>
          {loading ? (
            "Sharing…"
          ) : (
            <>
              <SocialIcon name="plus" size={18} /> Share post
            </>
          )}
        </button>
      </form>
    </section>
  );
}
