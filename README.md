# SWISH — Campus-Exclusive Social Network

SWISH is a campus-exclusive social networking web application built on the **MERN** stack (MongoDB, Express.js, React.js, Node.js). Designed around **SWISH SRS v1.2**, it restricts access to verified students, faculty, and provisioned administrators while supporting profiles, secure image posts, chronological feeds, social engagement (likes, comments, follows), trending discovery, notifications, and content moderation.

---

## Key Features

- **Campus Verification & Security (FR-01, AC-01, NFR-03):** Public registration supports `student` and `faculty` roles only (never `admin`), validates institutional email domains and/or a pre-approved `CampusMember` roster, hashes verification tokens with SHA-256, and requires account verification before JWT issuance or protected API access.
- **Role-Based Access Control & Session Revocation:** Enforces DB-backed `student`, `faculty`, and `admin` roles with `HS256` JWTs, `tokenVersion` revocation (on logout, role update, suspension, or verification rejection), Helmet headers, configurable CORS, and rate limiting.
- **Profile Management (FR-02):** View and edit name, biography, department, course, and batch; upload/replace/remove profile avatars stored locally under `/uploads/avatars/`.
- **Image Posts & Secure Uploads (FR-03, FR-11, AC-02):** Create image posts with captions via `multipart/form-data` (Multer disk storage under `/uploads/posts/`) or validated HTTP(S) URLs, guarded by extension, MIME, file-header magic-byte verification, 5 MB file limit, path-traversal protection, and orphan-file cleanup on validation errors or post deletion.
- **Chronological Feed (FR-04):** Displays posts from followed users and self ordered newest-first (`createdAt: -1, _id: -1`), excluding suspended, unverified, or blocked accounts, with deduplicated Load More pagination.
- **Social Engagement (FR-05, FR-06, FR-07, AC-03, AC-04, AC-05):** Concurrency-safe atomic like toggles, validated comment creation, and bidirectional block-aware follow/unfollow tracking.
- **Explore & Search (FR-08):** Engagement-ranked trending posts (`likes * 2 + comments * 3`) within a configurable recent window alongside campus profile search and suggested users.
- **Content Moderation & User Management (FR-09, AC-06):** Post reporting (`spam`, `harassment`, `inappropriate_content`, `misinformation`, `hate_speech`, `other`) with duplicate pending report prevention, admin moderation queue (`dismiss` / `remove_post` with audit history), user verification, role management, account suspension (protecting against self-demotion/self-suspension and last-admin removal), campus roster management, and admin provisioning.
- **Notifications Inbox (FR-10):** Authenticated REST inbox for `like`, `comment`, and `follow` events (excluding self-actions and blocked/suspended actors) with deduplication, pagination, mark-read/mark-all-read, unread badge indicator, and isolated failure handling.
- **Responsive & Accessible UI (FR-12, NFR-05, NFR-07):** Route-level code splitting (`React.lazy`), lazy image loading, desktop sidebar / collapsed tablet rail / mobile bottom navigation, visible `:focus-visible` focus rings, skip link, and ARIA labels.

---

## Technology Stack

- **Frontend:** React 19, Vite 8, React Router DOM 6, custom responsive CSS (`client/src/components/Social.css`, `client/src/pages/Home.css`, `client/src/index.css`)
- **Backend:** Node.js, Express 5, Mongoose 9, MongoDB
- **Security & Utilities:** `jsonwebtoken`, `bcryptjs`, `helmet`, `cors`, `express-rate-limit`, `multer`, `nodemailer`, `dotenv`
- **Quality & Testing:** Node.js built-in test runner (`node --test`), ESLint 10, Vite production bundler

> **Note:** An informational `/messages` placeholder route exists in the client sidebar outside SRS v1.2 scope (real-time chat/messaging is not implemented).

---

## Prerequisites

- **Node.js** v20+ (verified on Node v24.14.0) and **npm**
- **MongoDB** (local instance or MongoDB Atlas URI)
- Optional **SMTP** credentials if automated outbound verification emails are enabled

---

## Installation & Setup

### 1. Install Dependencies

```bash
# Install backend dependencies
cd server
npm install

# Install frontend dependencies
cd ../client
npm install
```

### 2. Configure Environment Variables

Copy the example environment files and populate secrets locally (never commit `.env` files):

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

#### Backend (`server/.env`)

| Variable | Required | Default / Example | Purpose |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `5000` | Express HTTP port |
| `NODE_ENV` | No | `development` | Enables production CORS strictness when `production` |
| `TRUST_PROXY` | No | `false` | Set `true` behind reverse proxies for accurate IP rate limiting |
| `MONGO_URI` | **Yes** | `mongodb://127.0.0.1:27017/swish` | MongoDB connection string |
| `JWT_SECRET` | **Yes** | 32+ random characters | HMAC secret for signing/verifying `HS256` JWTs |
| `JWT_EXPIRES_IN` | No | `7d` | JWT token lifetime |
| `CORS_ORIGIN` | Rec. | `http://localhost:5173` | Comma-separated allowed frontend origins |
| `CLIENT_URL` | Rec. | `http://localhost:5173` | Base URL embedded in email verification links |
| `CAMPUS_VERIFICATION_MODE` | No | Auto (`domain_or_roster` / `roster`) | One of `domain`, `roster`, `domain_or_roster`, `domain_and_roster`, `admin_approval` |
| `ALLOWED_CAMPUS_DOMAINS` | No | *(empty)* | Comma-separated institutional domains (e.g. `university.edu`) |
| `ALLOW_CAMPUS_SUBDOMAINS` | No | `false` | Set `true` to match subdomains of allowed domains |
| `EMAIL_VERIFICATION_REQUIRED` | No | `true` | Set `false` to skip outbound email verification tokens |
| `VERIFICATION_TOKEN_EXPIRES_MINUTES` | No | `1440` | Verification token TTL in minutes |
| `SMTP_URL` / `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | No | *(empty)* | Outbound SMTP config; when unset, admins verify users via Admin Dashboard |
| `API_RATE_LIMIT_MAX` | No | `300` | Max `/api/*` requests per 15-minute window per IP |
| `AUTH_RATE_LIMIT_MAX` | No | `25` | Max `/api/auth` mutation attempts per 15-minute window per IP |

#### Frontend (`client/.env`)

| Variable | Required | Default / Example | Purpose |
| :--- | :--- | :--- | :--- |
| `VITE_API_URL` | No | `http://localhost:5000` | Backend API & `/uploads` origin |

---

## Initial Administrator Provisioning

Public registration never allows `admin` role assignment. Create your initial verified administrator using the trusted CLI script:

```bash
cd server
node scripts/createAdmin.js --name "Campus Admin" --email "admin@campus.edu" --password "StrongPassword1"
```

- Pass `--allow-additional` if an administrator already exists, or use **Admin Console → Admin Provisioning** (`POST /api/admin/users/admin`) while signed in as an admin.
- Alternatively set `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` environment variables before running the script.

---

## Running the Application

```bash
# Terminal 1 — Start backend API (http://localhost:5000)
cd server
npm run dev       # or: npm start

# Terminal 2 — Start frontend dev server (http://localhost:5173)
cd client
npm run dev
```

---

## Image Upload Behavior & Deployment Constraints

- **Driver:** Uploaded avatars and post images are written via Multer to local disk at `server/uploads/avatars/` and `server/uploads/posts/` and served statically via `/uploads`. Both `server/.env` and `server/uploads/` are excluded from Git via `.gitignore`.
- **Validation:** Enforces `.jpg`, `.jpeg`, `.png`, and `.webp` extensions matched against MIME types, magic-byte header signatures (`0xFFD8FF`, `0x89504E47`, `RIFF...WEBP`), and a 5 MB per-file cap. Failed requests or deleted posts automatically remove orphan local files.
- **Deployment Limitation:** Because files are stored on the API container's local disk, horizontal scaling across multiple backend instances requires migrating `server/middleware/uploadMiddleware.js` and `server/utils/postCleanup.js` to shared object storage (e.g., S3 or GCS).

---

## Testing & Verification Commands

```bash
# Backend integration & unit test suite (45+ tests across 11 suites)
cd server
npm test

# Backend JS syntax validation across all server source files
Get-ChildItem -Path server -Recurse -Filter *.js | Where-Object { $_.FullName -notmatch '\\node_modules\\' } | ForEach-Object { node --check $_.FullName }

# Frontend ESLint & production build
cd client
npm run lint
npm run build
```

---

## Project Documentation (`docs/`)

- [System Architecture](docs/ARCHITECTURE.md)
- [Database Schema & Indexes](docs/DATABASE.md)
- [REST API Reference](docs/API.md)
- [SRS v1.2 Traceability & Testing Report](docs/TESTING_AND_SRS_MATRIX.md)
- [Live Demonstration Script (8–12 min)](docs/DEMO_SCRIPT.md)

---

## Troubleshooting

- **`JWT_SECRET environment variable is not configured`:** Ensure `server/.env` exists and defines a random `JWT_SECRET` (32+ characters recommended).
- **`Registration requires campus eligibility` / SMTP not configured:** Either add the user's email in **Admin → Campus Roster** (`POST /api/admin/campus-members`) or set `ALLOWED_CAMPUS_DOMAINS` in `server/.env`. Without SMTP configured, an administrator can verify pending accounts under **Admin → Users**.
- **CORS error in browser:** Ensure `CORS_ORIGIN` in `server/.env` matches the exact browser origin (e.g., `http://localhost:5173`).
- **429 Too Many Requests during local testing:** Wait 15 minutes or adjust `AUTH_RATE_LIMIT_MAX` / `API_RATE_LIMIT_MAX` in `server/.env` for local development only.
