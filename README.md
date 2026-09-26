# Enterprise Backend Starter Pack 🚀

A battle-tested, high-performance backend boilerplate built with **TypeScript**, **Express**, **Prisma ORM**, **PostgreSQL**, **Redis**, **BullMQ**, and **Docker**. Engineered with senior-level system architecture principles, robust security layers, and enterprise observability.

---

## ⚡ Tech Stack & Architecture

- **Runtime & Language:** Node.js (v20+) & TypeScript
- **Framework:** Express.js with Modular Domain-Driven Architecture
- **Database & ORM:** PostgreSQL & Prisma ORM
- **In-Memory Cache & OTP:** Redis (ioredis)
- **Background Jobs & Worker:** BullMQ with Redis backing
- **Queue Dashboard:** Bull Board (`/admin/queues`)
- **Error Tracking & APM:** Sentry Node & Profiling
- **Validation:** Zod Schema Validation
- **Authentication & Security:** 
  - JWT (Access & Rotating Refresh Tokens)
  - Token Reuse & Replay Attack Detection
  - Database-backed Sessions & Audit Logging
  - Argon2/Bcrypt Password Hashing
  - Rate Limiting (Login, OTP, and Global API Limiter)
  - Helmet & CORS configuration
- **Payments:** On-Demand / Lazy Stripe Customer Lifecycle
- **Testing:** Vitest & Supertest (Unit & Integration)
- **Containerization:** Multi-stage Dockerfile & Docker Compose

---

## 📂 Project Structure

```text
starter-pack/
├── prisma/
│   ├── schema.prisma        # Database schema (PostgreSQL)
│   └── seed.ts              # Idempotent super-admin seeding script
├── src/
│   ├── app/
│   │   ├── middlewares/     # Auth, Global Error Handler, Rate Limiters, RequestId
│   │   ├── modules/
│   │   │   ├── Auth/        # Login, Register, OTP verify, Password reset, Refresh token
│   │   │   ├── User/        # Profile, Admin User Management, Status updates
│   │   │   └── Test/        # Sample CRUD resource reference
│   │   └── routes/          # Central API route index (/api/v1)
│   ├── config/              # Validated environment variables (Zod), Redis, Queue, Swagger
│   ├── helpers/             # Stripe on-demand resolver, S3, File uploader, Email sender
│   ├── workers/             # Background BullMQ email queue worker
│   ├── app.ts               # Express application initialization & middleware stack
│   └── server.ts            # HTTP server entrypoint with Graceful Shutdown
├── tests/                   # Vitest unit and integration test suites
├── docker-compose.yml       # Production-ready PostgreSQL + Redis + App composition
├── Dockerfile               # Security-hardened multi-stage build (dumb-init, non-root)
└── README.md
```

---

## 🛠️ Quick Start

### 1. Prerequisites
- Node.js (v20 or higher)
- PostgreSQL (local or Docker)
- Redis (local or Docker)

### 2. Installation
```bash
# Clone the repository
git clone https://github.com/Anthic/Project-start-pack.git
cd Project-start-pack

# Install dependencies
npm install
```

### 3. Environment Configuration
Create a `.env` file from the provided template:
```bash
cp .env.example .env
```
Ensure your database URL and JWT secrets (at least 32 characters) are set properly.

### 4. Database Setup & Seeding
```bash
# Generate Prisma Client
npx prisma generate

# Apply migrations
npx prisma migrate dev

# Seed default Super Admin and System Admin
npm run seed
```

### 5. Running the Application
```bash
# Start in development mode (hot-reload)
npm run dev

# Build for production
npm run build

# Start production server
npm start
```

---

## 🐳 Running with Docker

Run the complete multi-service stack (PostgreSQL + Redis + Backend App) with a single command:

```bash
# Start all containers in the background
docker compose up -d --build

# View container logs
docker compose logs -f app

# Stop containers
docker compose down
```

---

## 🧪 Testing

The repository includes a comprehensive test suite covering authentication, token parsing, error handling, Redis OTP, and Stripe lazy-creation:

```bash
# Run all Vitest suites
npm test

# Run a specific test suite
npx vitest run tests/fixes.verification.test.ts
```

---

## 🔌 API Reference Highlights

All primary API routes are mounted under `/api/v1`:

### Authentication & Account
| Endpoint | Method | Access | Description |
| :--- | :--- | :--- | :--- |
| `/api/v1/auth/register` | `POST` | Public | Register new user and send 6-digit OTP |
| `/api/v1/auth/login` | `POST` | Public | Authenticate user & issue token pair |
| `/api/v1/auth/verify-otp` | `POST` | Public | Verify email OTP from Redis cache |
| `/api/v1/auth/refresh-token` | `POST` | Public | Rotate refresh token & issue new access token |
| `/api/v1/auth/forgot-password` | `POST` | Public | Request password reset OTP |
| `/api/v1/auth/reset-password` | `POST` | Public | Complete password reset with OTP |
| `/api/v1/auth/me` | `GET` | Authenticated | Retrieve authenticated user profile |
| `/api/v1/auth/change-password` | `POST` | Authenticated | Change current password |
| `/api/v1/auth/logout` | `POST` | Authenticated | Clear cookie & revoke active session |

### System & Dashboards
| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/health` | `GET` | Live health probe (PostgreSQL & Redis status) |
| `/admin/queues` | `GET` | Visual BullMQ job monitoring dashboard |
| `/api-docs` | `GET` | Interactive Swagger OpenAPI documentation |

---

## 🛡️ License & Author

- **Author:** anthic
- **License:** ISC
