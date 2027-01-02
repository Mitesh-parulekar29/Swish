import { Suspense, lazy } from "react";
import { Routes, Route, Navigate, Link, useLocation } from "react-router-dom";
import { useAuth } from "./features/auth/authContext";
import Login from "./pages/Login";
import Home from "./pages/Home";
import Layout from "./components/Layout";
import SwishLogo from "./components/SwishLogo";

const Register = lazy(() => import("./pages/Register"));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail"));
const Profile = lazy(() => import("./pages/Profile"));
const Explore = lazy(() => import("./pages/Explore"));
const Search = lazy(() => import("./pages/Search"));
const Messages = lazy(() => import("./pages/Messages"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Create = lazy(() => import("./pages/Create"));
const Settings = lazy(() => import("./pages/Settings"));
const PostDetail = lazy(() => import("./pages/PostDetail"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const AdminUsers = lazy(() => import("./pages/admin/AdminUsers"));
const AdminReports = lazy(() => import("./pages/admin/AdminReports"));
const AdminCampusMembers = lazy(() => import("./pages/admin/AdminCampusMembers"));
const AdminProvisioning = lazy(() => import("./pages/admin/AdminProvisioning"));
const Landing = lazy(() => import("./pages/Landing"));

function ProtectedRoute({ user, children }) {
  return user ? children : <Navigate to="/login" replace />;
}

function AdminRoute({ user, children }) {
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== "admin") {
    return (
      <section className="page narrow-page">
        <div className="admin-card">
          <h1>Access denied</h1>
          <p className="admin-empty-text">
            Administrator privileges are required to view this page.
          </p>
          <div className="button-row">
            <Link to="/home" className="primary-button">
              Back to Home
            </Link>
          </div>
        </div>
      </section>
    );
  }
  return children;
}

export default function App() {
  const { user, token, loading, sessionError, retrySession, logout } = useAuth();
  const location = useLocation();
  const backgroundLocation = location.state?.backgroundLocation;

  if (loading) return <div className="app-loading" role="status">Loading Swish…</div>;

  if (token && !user && sessionError) {
    return (
      <div className="auth-page">
        <div className="auth-box">
          <div className="auth-brand"><SwishLogo height={24} /></div>
          <h1>Connection issue.</h1>
          <p className="auth-subtitle">{sessionError}</p>
          <div style={{ display: "flex", gap: "12px" }}>
            <button type="button" className="primary-button" onClick={retrySession}>
              Retry
            </button>
            <button type="button" className="secondary-button" onClick={logout}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="app-loading" role="status">Loading…</div>}>
      <Routes location={backgroundLocation || location}>
      <Route path="/" element={user ? <Navigate to="/home" replace /> : <Landing />} />
      <Route path="/landing" element={<Landing />} />
      <Route path="/login" element={user ? <Navigate to="/home" replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to="/home" replace /> : <Register />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route
        element={
          <ProtectedRoute user={user}>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route path="/home" element={<Home />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/search" element={<Search />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/messages/:conversationId" element={<Messages />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/create" element={<Create />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/profile/:username" element={<Profile />} />
        <Route path="/post/:id" element={<PostDetail />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/admin" element={<AdminRoute user={user}><AdminDashboard /></AdminRoute>} />
        <Route path="/admin/users" element={<AdminRoute user={user}><AdminUsers /></AdminRoute>} />
        <Route path="/admin/reports" element={<AdminRoute user={user}><AdminReports /></AdminRoute>} />
        <Route path="/admin/campus-members" element={<AdminRoute user={user}><AdminCampusMembers /></AdminRoute>} />
        <Route path="/admin/roles" element={<AdminRoute user={user}><AdminProvisioning /></AdminRoute>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {backgroundLocation && (
        <Routes>
          <Route
            path="/post/:id"
            element={<ProtectedRoute user={user}><PostDetail /></ProtectedRoute>}
          />
        </Routes>
      )}
    </Suspense>
  );
}
