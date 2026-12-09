import { Link } from "react-router-dom";
import Avatar from "./Avatar";

export default function UserDirectoryList({ users }) {
  return (
    <div className="user-results">
      {users.map((u) => (
        <Link key={u.id} to={`/profile/${u.username}`} className="user-result">
          <Avatar user={u} size={48} />
          <div className="user-result-body">
            <strong>{u.username}</strong>
            <span>
              {u.name}
              {u.department ? ` · ${u.department}` : ""}
            </span>
          </div>
          {u.role && <span className="profile-role-badge user-result-role">{u.role}</span>}
        </Link>
      ))}
    </div>
  );
}
