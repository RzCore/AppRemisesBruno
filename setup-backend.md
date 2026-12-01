# Backend Setup Instructions

## Environment Configuration

To run the backend server, copy `backend/.env.example` to `backend/.env` and fill in your local or production values (never commit `backend/.env` to Git):

```bash
cp backend/.env.example backend/.env
```

The main variables documented in `backend/.env.example` include:

- **Database:** `DATABASE_URL`, `DIRECT_URL`
- **JWT Auth:** `JWT_SECRET`, `JWT_REFRESH_SECRET`, `JWT_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`
- **Server & CORS:** `PORT`, `NODE_ENV`, `FRONTEND_URL`, `FRONTEND_INTERNO_URL`, `ALLOWED_ORIGINS` (optional comma-separated extra origins)
- **Email (Resend):** `RESEND_API_KEY`, `FROM_EMAIL`, `FROM_NAME`
- **Web Push (VAPID ECDSA P-256):** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_EMAIL` (generate keys via `npx web-push generate-vapid-keys --json`)
- **WhatsApp Cloud API & Audio (Groq):** `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, `GROQ_API_KEY`
- **Maps & Billing / ART Integrations:** `GOOGLE_MAPS_API_KEY`, `ARCA_API_URL`, `ARCA_API_KEY`, `ARCA_ENVIRONMENT`, `ARCA_REPRESENTADA`, `FELEVAL_ENCRYPTION_KEY` (32-byte hex key via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)

## Database Setup

1. Ensure PostgreSQL (local or Supabase) is reachable via `DATABASE_URL` and `DIRECT_URL` in `backend/.env`.
2. Run the following commands in the `backend` directory:

```bash
cd backend
npm install
npx prisma generate
```

3. Apply Prisma migrations:
   - **Development (creating/applying local migrations):**
     ```bash
     npx prisma migrate dev
     ```
   - **Production / Existing migration history (applying tracked migrations from `backend/prisma/migrations/`):**
     ```bash
     npx prisma migrate deploy
     ```

## Running the Backend & Verification

```bash
cd backend
npm run dev       # Start development server with nodemon
npm test          # Run unit and regression tests
npm run build     # Generate Prisma client and compile TypeScript
```
