import { resolveMediaUrl } from "../utils/mediaUrl";

export default function Avatar({ user, size = 42 }) {
  const label = user?.name || user?.username || "S";
  const imageUrl = resolveMediaUrl(user?.profileImage);

  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: Math.max(12, size * 0.34) }}>
      {imageUrl ? (
        <img src={imageUrl} alt={`${label} avatar`} loading="lazy" decoding="async" />
      ) : (
        label.charAt(0).toUpperCase()
      )}
    </div>
  );
}
