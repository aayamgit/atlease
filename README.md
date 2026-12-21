# Atlease

Multi-hostel management platform. One owner runs any number of hostels; staff (manager, warden,
accountant, mess, security) see only the hostels they are given; students use the same mobile app
with their own screens. A super admin panel runs the platform.

## Folders

| Folder      | What                                                         | Runs on                              |
| ----------- | ------------------------------------------------------------ | ------------------------------------ |
| `backend/`  | REST API: Node.js, Express 5, MongoDB (Mongoose)             | DigitalOcean                         |
| `frontend/` | Owner / staff website: Next.js 16                            | Vercel                               |
| `admin/`    | Super admin panel: Next.js 16                                | Vercel                               |
| `mobile/`   | Android + iOS app: React Native (Expo SDK 58)                | Play Store / App Store via EAS Build |
| `shared/`   | Roles, permissions, enums, validation and API types used by all four | (library)                    |

Each app has its own `package.json`, scripts and `.env.example`, and deploys on its own.
The root `package.json` only links them (npm workspaces) so `shared/` is used everywhere.

## Run locally

Needs Node.js 22.12+ (24 recommended).

```bash
npm install                                  # once, from the repo root

# Backend: copy backend/.env.example to backend/.env and fill JWT_SECRET,
# DATA_ENCRYPTION_KEY, SUPER_ADMIN_PHONES and BFF_SHARED_SECRET (commands to generate them are inside).
cd backend
npm run db        # terminal 1: local MongoDB replica set on port 27018 (data kept in backend/.data)
npm run dev       # terminal 2: API on http://localhost:4000

cd frontend && npm run dev    # website on http://localhost:3000  (copy .env.example to .env.local first)
cd admin && npm run dev       # admin panel on http://localhost:3001  (same)
cd mobile && npm start        # Expo dev server; press "a" for the Android emulator
```

With `OTP_DEV_CODE=123456` in `backend/.env`, every OTP is `123456` locally, so no SMS is needed.

> **MongoDB:** the API uses transactions, which need a replica set. `npm run db`, MongoDB Atlas and
> DigitalOcean Managed MongoDB all work. A plain standalone `mongod` (like a default Windows
> MongoDB service on port 27017) does not.

## Tests and checks

```bash
npm test             # backend tests against an in-memory MongoDB replica set
npm run typecheck    # every folder
```

The tests cover OTP login, token refresh and reuse detection, hostel/room/bed setup, admission,
transfer and checkout, tenant isolation, staff permissions and the super admin routes.

## How it works

- **Tenancy:** every record carries `organizationId` and `hostelId`. Staff only reach hostels they
  were given; another business's data answers 404.
- **Roles:** defaults per role live in `shared/src/permissions.ts`. The owner can add or remove
  permissions per staff member, except owner-only ones (refunds, discounts, voiding payments, staff).
- **Login:** mobile number + OTP. 15-minute access token and a 30-day rotating refresh token, one
  session per device. Reusing an old refresh token ends that session.
- **Websites:** the browser never sees tokens. Next.js route handlers keep them in httpOnly cookies
  and forward `/api/v1/*` to the backend, refreshing when needed.
- **Money** is stored as integer paise. **Calendar dates** are `YYYY-MM-DD` (India time).
- **ID numbers** (Aadhaar etc.) are encrypted with AES-256-GCM; the API returns only the last 4 digits.
- **Super admins** are the phone numbers in `SUPER_ADMIN_PHONES`. They see usage and can suspend or
  reactivate a business, but not its money or students' personal records.

## Deploy

**Backend → DigitalOcean App Platform.**

1. Create App → GitHub → this repo, branch `main`. **Source directory `/`** (the repo root, not `backend`) and
   **Dockerfile path `backend/Dockerfile`**. The build needs the root because the backend uses `shared/`.
2. HTTP port **8080**, health check path **`/health`**.
3. Environment variables (mark secrets as encrypted): `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`,
   `DATA_ENCRYPTION_KEY`, `BFF_SHARED_SECRET`, `SUPER_ADMIN_PHONES`, and `PUBLIC_API_URL` (the app's https
   address, used for Cashfree webhooks). Never set `OTP_DEV_CODE` there. If production shares a database with
   local development, use the same `DATA_ENCRYPTION_KEY` in both, or stored ID numbers cannot be read.
4. MongoDB Atlas → Network Access: allow DigitalOcean to connect (App Platform has no fixed IP unless you buy a
   dedicated egress IP, so this usually means 0.0.0.0/0 with a strong database password).

**Website and admin → Vercel.** Two Vercel projects from the same repo, with Root Directory
`frontend` and `admin`. Set `ATLEASE_API_URL` (the backend URL) and `BFF_SHARED_SECRET`.

**Mobile → EAS.** `npx eas-cli@latest build -p android` / `-p ios` builds in the cloud, so iOS needs
no Mac. Set `EXPO_PUBLIC_API_URL` to the backend URL.

## Status

Built: multi-hostel setup (hostels, floors, rooms, beds), admissions with bed allotment, transfers,
checkout with full stay history, staff with role/hostel access, owner dashboard, student home,
super admin panel. The backend can already send push notifications through Firebase Cloud
Messaging and register device tokens; the mobile side is connected once the Firebase project exists.

Next (Phase 1): fees and invoices, cash/UPI collection with receipts, Cashfree online payments with
webhooks, caution money ledger, Hostel Call with acknowledgements, notices, complaints, reports.

Before launch: an SMS provider for OTPs, the Firebase project (Android + iOS apps, APNs key),
final app name / bundle ID `com.atlease.app`, and app icons.
