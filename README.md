# Orders Management REST API

A multi-tenant Orders Management REST API built with **Node.js**, **Express**, **PostgreSQL (`pg`)**, **JWT authentication**, and **Docker Compose**.

The service supports strict organisation-level data isolation, role-based access control (`ADMIN` and `VIEWER`), customer management, transactional multi-item order creation with server-side monetary calculations, and a validated order status workflow.

---

## Key Features

- **Multi-Tenant Organisation Isolation**: Tenant identity is derived exclusively from the verified JWT (`organisationId`) and enforced at both the SQL query level and PostgreSQL composite foreign key level.
- **JWT Authentication & RBAC**: Stateless Bearer token authentication using `jsonwebtoken` and `bcryptjs` password hashing, with `ADMIN` (read/write) and `VIEWER` (read-only) roles.
- **Customer Management APIs**: Create, list (paginated), retrieve by ID, and update customers within the authenticated organisation.
- **Order Management APIs**: Create orders with multiple line items, list orders with pagination and `status` filtering, retrieve full order details (customer + items), update `DRAFT` orders, and transition order statuses.
- **Server-Side Monetary Calculations**: Line totals and order totals are calculated on the server using integer-cent arithmetic (`NUMERIC(12, 2)` in PostgreSQL) to avoid floating-point precision errors. Client-supplied totals are ignored.
- **Transactional Integrity**: Order creation and updates execute inside PostgreSQL `BEGIN` / `COMMIT` / `ROLLBACK` transactions.
- **Database Migrations & Seeding**: Lightweight SQL migration runner (`schema_migrations` tracking) and an idempotent seed script for two sample organisations.
- **Automated Integration Tests**: 36 integration tests using Node.js's built-in `node:test` runner and `supertest`.
- **Docker Compose Support**: Containerised `api` and `postgres` services with health checks and persistent database storage.

---

## Technology Stack

- **Runtime**: Node.js (v22 LTS in Docker; uses `node --watch` and `node:test`)
- **Framework**: Express (`express` ^4.21.2, `cors` ^2.8.5)
- **Database**: PostgreSQL 16 (`pg` ^8.13.1)
- **Authentication & Security**: `jsonwebtoken` ^9.0.2, `bcryptjs` ^2.4.3
- **Configuration**: `dotenv` ^16.4.7
- **Testing**: `node:test` + `supertest` ^7.0.0
- **Containerisation**: Docker & Docker Compose

---

## Project Structure

```text
.
├── api-test/                   # Manual REST Client (.http) request files
├── src/
│   ├── config/
│   │   └── env.js              # Environment loading & production JWT_SECRET guard
│   ├── controllers/            # HTTP request/response handlers (auth, customers, orders)
│   ├── db/
│   │   ├── migrations/         # Ordered SQL schema migrations (001_init_schema.sql)
│   │   ├── index.js            # Pool query, getClient, testConnection, closePool helpers
│   │   ├── migrate.js          # SQL migration runner
│   │   ├── pool.js             # pg Pool configuration
│   │   └── seed.js             # Idempotent development seed script
│   ├── middleware/
│   │   ├── authenticate.js     # Bearer JWT verification -> req.user
│   │   ├── errorHandler.js     # AppError, 404 handler, centralized JSON error handler
│   │   └── requireRole.js      # Role-based access control (403 on insufficient role)
│   ├── routes/                 # Express routers (health, auth, customers, orders)
│   ├── services/               # Business logic, validation, and SQL transactions
│   ├── app.js                  # Express app configuration & route mounting
│   └── server.js               # HTTP server startup & graceful shutdown
├── tests/                      # Integration tests (auth, customers, orders)
├── .dockerignore
├── .env.example
├── .gitignore
├── docker-compose.yml          # api + postgres services
├── Dockerfile                  # Production Node.js image
└── package.json
```

---

## Prerequisites

- **Node.js** (v18.11+ / v22+ recommended for `node --watch` and `node:test`)
- **npm**
- **Docker Desktop** / **Docker Compose**
- **Git**

---

## Environment Configuration

Copy `.env.example` to `.env` before running locally or with Docker Compose:

| Variable | Description | Default (`.env.example`) | Required in Production / Docker |
| --- | --- | --- | --- |
| `NODE_ENV` | Runtime environment (`development`, `production`) | `development` | Optional (`docker-compose.yml` defaults to `production`) |
| `PORT` | HTTP port exposed by the API | `3000` | Optional |
| `CORS_ORIGIN` | Allowed CORS origin | `*` | Optional |
| `POSTGRES_HOST` | PostgreSQL hostname (`localhost` locally; `postgres` in Docker) | `localhost` | Set to `postgres` automatically in `docker-compose.yml` |
| `POSTGRES_PORT` | PostgreSQL port | `5432` | Optional |
| `POSTGRES_DB` | PostgreSQL database name | `orders_db` | Optional |
| `POSTGRES_USER` | PostgreSQL user | `postgres` | Optional |
| `POSTGRES_PASSWORD` | PostgreSQL password | `postgres` | Use a strong password in production |
| `DATABASE_URL` | Optional connection string (overrides `POSTGRES_*` if set) | *(commented out)* | Optional |
| `JWT_SECRET` | Secret key used to sign/verify JWTs | `dev-secret-change-in-production` | **Required** (startup fails if unset in `production`) |
| `JWT_EXPIRES_IN` | JWT expiration duration | `1d` | Optional |

> **Security Note**: Never commit `.env` or real secrets. Always set a strong, random `JWT_SECRET` in production environments.

---

## Running Locally

1. **Clone the repository and install dependencies**:
   ```bash
   git clone <your-repo-url>
   cd River_Learning_Assign
   npm install
   ```

2. **Create `.env` from `.env.example`**:
   ```powershell
   Copy-Item .env.example .env
   ```

3. **Start PostgreSQL** (via Docker Compose or a local PostgreSQL 16 instance):
   ```bash
   docker compose up -d postgres
   ```

4. **Run database migrations and seed data**:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```

5. **Start the development server** (auto-reloads on file changes):
   ```bash
   npm run dev
   ```
   Or start without watch mode:
   ```bash
   npm start
   ```

---

## Running with Docker

`docker-compose.yml` runs two services:
- **`postgres`** (`postgres:16-alpine`, container `orders_postgres`): Exposed on port `5432`, persisted via the named volume `pgdata`, with a `pg_isready` health check.
- **`api`** (built from `Dockerfile`, container `orders_api`): Exposed on port `3000`, connects to `postgres` over the Compose network (`POSTGRES_HOST=postgres`), and waits for `postgres` to report `service_healthy`.

1. **Ensure `.env` exists** (with `JWT_SECRET` set):
   ```powershell
   Copy-Item .env.example .env
   ```

2. **Build and start both services**:
   ```bash
   docker compose up -d --build
   ```

3. **Check service status and logs**:
   ```bash
   docker compose ps
   docker compose logs -f api
   ```

4. **Run migrations and seed data inside the `api` container**:
   ```bash
   docker compose exec api npm run db:migrate
   docker compose exec api npm run db:seed
   ```

5. **Verify the API**:
   ```powershell
   Invoke-RestMethod -Uri http://localhost:3000/health
   ```

6. **Stop services** (preserves the `pgdata` volume):
   ```bash
   docker compose down
   ```

---

## Database Design

Defined in [src/db/migrations/001_init_schema.sql](src/db/migrations/001_init_schema.sql):

- **`organisations`**: Tenant root (`id` UUID PK, `name` UNIQUE, timestamps).
- **`users`**: Belongs to an organisation (`organisation_id` FK), stores `email`, `password_hash`, and `role` (`CHECK (role IN ('ADMIN', 'VIEWER'))`). Enforces `UNIQUE (organisation_id, email)` and `UNIQUE (organisation_id, id)`.
- **`customers`**: Tenant-owned customers (`organisation_id` FK, `name`, `email`, `phone`). Enforces `UNIQUE (organisation_id, email)` and `UNIQUE (organisation_id, id)`.
- **`orders`**: Tenant-owned orders (`organisation_id` FK, `customer_id`, `created_by`, `status` CHECK constraint, `total_amount` `NUMERIC(12, 2)` >= 0). Uses composite foreign keys `(organisation_id, customer_id)` and `(organisation_id, created_by)` to prevent cross-organisation references at the database level.
- **`order_items`**: Line items (`organisation_id` FK, `order_id`, `product_name`, `quantity` > 0, `unit_price` `NUMERIC(12, 2)` >= 0, `line_total` `NUMERIC(12, 2)` >= 0). Uses composite foreign key `(organisation_id, order_id)` with `ON DELETE CASCADE`.
- **`schema_migrations`**: Tracks applied migration filenames to prevent re-running completed migrations.

---

## Authentication and Authorisation

- **Login (`POST /api/auth/login`)**: Accepts `email`, `password`, and either `organisationId` (UUID) or `organisationName` (case-insensitive). Password verification uses `bcryptjs`.
- **JWT Payload**: Signed tokens contain `{ userId, organisationId, role }` and standard `iat` / `exp` claims.
- **Bearer Header**: Protected routes require `Authorization: Bearer <token>`.
- **Organisation Derivation**: `authenticate` verifies the JWT and attaches `req.user = { userId, organisationId, role }`. All tenant-scoped queries use `req.user.organisationId` exclusively.
- **Role Permissions**:
  - **`ADMIN`**: Full read and write access (create/update customers, create/update orders, transition order statuses).
  - **`VIEWER`**: Read-only access (`GET /api/auth/me`, `GET /api/customers`, `GET /api/customers/:id`, `GET /api/orders`, `GET /api/orders/:id`). Write requests return `403 Forbidden`.

---

## API Documentation

All error responses follow a consistent format:

```json
{
  "error": {
    "message": "Description of the error"
  }
}
```

### Endpoint Reference

| Method | Endpoint | Auth | Allowed Roles | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/health` | Public | — | Liveness check (`status`, `environment`, `uptimeSeconds`, `timestamp`) |
| `POST` | `/api/auth/login` | Public | — | Authenticate user and issue JWT |
| `GET` | `/api/auth/me` | Bearer JWT | `ADMIN`, `VIEWER` | Get authenticated user and organisation profile |
| `POST` | `/api/customers` | Bearer JWT | `ADMIN` | Create a customer in the user's organisation |
| `GET` | `/api/customers` | Bearer JWT | `ADMIN`, `VIEWER` | List organisation customers (`page`, `limit`) |
| `GET` | `/api/customers/:id` | Bearer JWT | `ADMIN`, `VIEWER` | Get customer by ID (scoped to organisation) |
| `PATCH` / `PUT` | `/api/customers/:id` | Bearer JWT | `ADMIN` | Update customer `name`, `email`, or `phone` |
| `POST` | `/api/orders` | Bearer JWT | `ADMIN` | Atomically create a `DRAFT` order with line items |
| `GET` | `/api/orders` | Bearer JWT | `ADMIN`, `VIEWER` | List organisation orders (`page`, `limit`, `status`) |
| `GET` | `/api/orders/:id` | Bearer JWT | `ADMIN`, `VIEWER` | Get order details with customer and line items |
| `PATCH` / `PUT` | `/api/orders/:id` | Bearer JWT | `ADMIN` | Update `customerId` and/or `items` on a `DRAFT` order |
| `PATCH` | `/api/orders/:id/status` | Bearer JWT | `ADMIN` | Transition order status along allowed workflow |

### Request & Response Examples

#### 1. Login (`POST /api/auth/login`)
```json
// Request
{
  "email": "admin@acme.test",
  "password": "Password123!",
  "organisationName": "Acme Corp"
}
```
*(You may pass `organisationId` instead of `organisationName`.)*

```json
// Response (200 OK)
{
  "token": "<jwt-token>",
  "user": {
    "id": "11111111-1111-4111-8111-111111111201",
    "email": "admin@acme.test",
    "role": "ADMIN",
    "organisation": {
      "id": "11111111-1111-4111-8111-111111111101",
      "name": "Acme Corp"
    }
  }
}
```

#### 2. Create Customer (`POST /api/customers`)
```json
// Request
{
  "name": "Jane Doe",
  "email": "jane.doe@acme-client.test",
  "phone": "+1-555-0199"
}
```
- **201 Created**: Returns `{ "customer": { ... } }`.
- **409 Conflict**: Returned if `email` already exists in the same organisation.

#### 3. List Customers (`GET /api/customers?page=1&limit=10`)
```json
// Response (200 OK)
{
  "customers": [
    {
      "id": "11111111-1111-4111-8111-111111111301",
      "organisation_id": "11111111-1111-4111-8111-111111111101",
      "name": "Alice Johnson",
      "email": "alice@client-acme.test",
      "phone": "+1-555-0101",
      "created_at": "2026-12-20T09:14:30.000Z",
      "updated_at": "2026-12-20T09:14:30.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 2,
    "totalPages": 1
  }
}
```

#### 4. Create Order with Multiple Items (`POST /api/orders`)
```json
// Request
{
  "customerId": "11111111-1111-4111-8111-111111111301",
  "items": [
    { "productName": "Widget A", "quantity": 3, "unitPrice": 10.15 },
    { "productName": "Widget B", "quantity": 2, "unitPrice": 25.50 }
  ]
}
```
- **201 Created**: Returns `{ "order": { ..., "status": "DRAFT", "total_amount": "81.45", "items": [ ... ] } }`.

#### 5. Get Order Details (`GET /api/orders/:id`)
- **200 OK**: Returns `{ "order": { ..., "customer": { "id", "name", "email", "phone" }, "items": [ ... ] } }`.
- **404 Not Found**: Returned if the order does not exist or belongs to another organisation.

#### 6. Update Order (`PATCH /api/orders/:id`)
```json
// Request (only allowed while order is in DRAFT status)
{
  "items": [
    { "productName": "Widget A", "quantity": 4, "unitPrice": 10.15 }
  ]
}
```
- **200 OK**: Recalculates line totals and `total_amount` server-side.
- **400 Bad Request**: Returned if the order is no longer in `DRAFT` status or if validation fails.

#### 7. Update Order Status (`PATCH /api/orders/:id/status`)
```json
// Request
{
  "status": "CONFIRMED"
}
```
- **200 OK**: Returns `{ "order": { ... } }` with the updated status.
- **400 Bad Request**: Returned for invalid status values or disallowed transitions.

#### 8. List Orders with Pagination and Status Filtering (`GET /api/orders?page=1&limit=10&status=CONFIRMED`)
- **200 OK**: Returns `{ "orders": [ ... ], "pagination": { "page", "limit", "total", "totalPages" } }`.

### Common HTTP Error Status Codes

- **`400 Bad Request`**: Invalid input, malformed UUID, invalid pagination params, or invalid order status transition.
- **`401 Unauthorized`**: Missing, malformed, invalid, or expired Bearer JWT, or invalid login credentials.
- **`403 Forbidden`**: Authenticated user lacks the required role (e.g., `VIEWER` attempting a write operation).
- **`404 Not Found`**: Resource does not exist or belongs to another organisation.
- **`409 Conflict`**: Duplicate customer email within the same organisation.

---

## Order Status Workflow

Orders start in `DRAFT` and follow a strict state machine enforced in [src/services/orders.service.js](src/services/orders.service.js). Only **`ADMIN`** users may transition statuses; **`VIEWER`** requests receive `403 Forbidden`.

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> CONFIRMED
    DRAFT --> CANCELLED
    CONFIRMED --> SHIPPED
    CONFIRMED --> CANCELLED
    SHIPPED --> DELIVERED
    DELIVERED --> [*]
    CANCELLED --> [*]
```

| Current Status | Allowed Next Statuses | Terminal? |
| --- | --- | --- |
| `DRAFT` | `CONFIRMED`, `CANCELLED` | No |
| `CONFIRMED` | `SHIPPED`, `CANCELLED` | No |
| `SHIPPED` | `DELIVERED` | No |
| `DELIVERED` | *(none)* | **Yes** |
| `CANCELLED` | *(none)* | **Yes** |

Any transition outside this table (such as `DRAFT → DELIVERED`, `SHIPPED → CANCELLED`, or modifying a `DELIVERED` / `CANCELLED` order) is rejected with **`400 Bad Request`**.

---

## Multi-Tenancy and Data Isolation

- **JWT-Derived Tenant Context**: `req.user.organisationId` is populated solely from the verified JWT signature. Any `organisationId` or `organisation_id` supplied in request bodies, query parameters, or headers is ignored.
- **Query Scoping**: Every customer and order SQL query filters explicitly with `organisation_id = $...`.
- **Non-Leaking `404`s**: Accessing or updating a customer or order belonging to another organisation returns `404 Not Found` rather than `403`, avoiding cross-tenant resource enumeration.
- **Database-Level Guardrails**: Composite foreign keys in PostgreSQL (`(organisation_id, customer_id)`, `(organisation_id, created_by)`, `(organisation_id, order_id)`) prevent cross-organisation links even at the storage layer.

---

## Testing

The automated integration test suite uses Node.js's built-in **`node:test`** runner and **`supertest`** against the live PostgreSQL container.

Run the complete test suite:

```bash
npm test
```

### Verified Test Coverage (36 Tests Passing)

- **Authentication, Organisations & RBAC (`tests/auth.test.js` — 10 tests)**:
  Login success, wrong password (`401`), missing credentials (`400`), missing/invalid/expired tokens (`401`), `ADMIN` vs `VIEWER` role enforcement (`200` / `403`), `/api/auth/me`, and cross-organisation identity isolation.
- **Customer Management (`tests/customers.test.js` — 12 tests)**:
  `ADMIN` create (`201`) + duplicate email (`409`), `VIEWER` write restriction (`403`), org-scoped listing and pagination, cross-org `GET`/`PATCH` isolation (`404`), validation (`400`), unauthenticated access (`401`), and ignoring client-supplied `organisationId`.
- **Order Management (`tests/orders.test.js` — 14 tests)**:
  `ADMIN` create (`201`), `VIEWER` write restriction (`403`), multi-item server-side calculation and ignoring client-supplied totals/org IDs, invalid item rejection (`400`), cross-org customer rejection (`404`), transaction rollback on item insert failure, org-scoped listing, pagination, `status` filtering, cross-org `GET`/`PATCH`/`status` isolation (`404`), valid & invalid status transitions (`200` / `400`), and unauthenticated access (`401`).

---

## Seed Credentials

Running `npm run db:seed` creates two sample organisations with one `ADMIN` and one `VIEWER` each:

| Organisation | Role | Email | Password |
| --- | --- | --- | --- |
| Acme Corp | `ADMIN` | `admin@acme.test` | `Password123!` |
| Acme Corp | `VIEWER` | `viewer@acme.test` | `Password123!` |
| Globex Ltd | `ADMIN` | `admin@globex.test` | `Password123!` |
| Globex Ltd | `VIEWER` | `viewer@globex.test` | `Password123!` |

> **Warning**: These credentials are for **local development and testing only**. Do not seed or use them in production.

---

## Assumptions and Design Decisions

1. **Organisation Identification at Login**: Because `users` enforces `UNIQUE (organisation_id, email)` rather than globally unique emails, `POST /api/auth/login` requires `organisationId` or `organisationName` alongside `email` and `password` to prevent ambiguous logins.
2. **Server-Side Integer-Cent Math**: Monetary values (`unitPrice`, `line_total`, `total_amount`) are converted to integer cents in `orders.service.js` before multiplication/summation and formatted to 2 decimal places for PostgreSQL `NUMERIC(12, 2)` columns.
3. **Atomic Order Writes**: Order creation and `DRAFT` order updates execute inside PostgreSQL transactions so partial orders or orphaned line items are never persisted on failure.
4. **Editable Order Window**: `PATCH`/`PUT /api/orders/:id` only allows modifying `customerId` or `items` while an order is in `DRAFT` status; once confirmed, changes must go through `PATCH /api/orders/:id/status`.
5. **Customer Schema Fields**: Based on the implemented schema, customers store `name`, `email`, and optional `phone`.

---

## AI Usage Disclosure

AI coding assistants were used during this assignment to assist with implementation scaffolding, architectural structuring, debugging, and documentation drafting. All generated code, database migrations, Docker configurations, and tests were reviewed, verified, and executed by the developer.

---

## Future Improvements

- Add a `/health` database readiness check (`SELECT 1`) alongside process liveness.
- Add rate limiting and structured request logging (e.g., `pino` or `morgan`) for production observability.
- Add user management / registration endpoints and refresh token support if multi-session rotation is needed.
- Support search/date-range filters on customer and order listing endpoints.
