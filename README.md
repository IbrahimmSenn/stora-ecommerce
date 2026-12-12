# Stora

[![pipeline](https://github.com/IbrahimmSenn/stora-ecommerce/actions/workflows/pipeline.yml/badge.svg?branch=main)](https://github.com/IbrahimmSenn/stora-ecommerce/actions/workflows/pipeline.yml?query=branch%3Amain)

A complete online shop: a Go API with PostgreSQL, RabbitMQ and Stripe payments, and a React + TypeScript storefront with an admin area. It all runs locally with one command.

### 🟢 Live demo: **[stora.vps.webdock.cloud](https://stora.vps.webdock.cloud)**

Sign in as `customer@shop.com` / `customer123` or create an account, then check out with the test card `4242 4242 4242 4242` (any future date, any CVC). Stripe runs in test mode, so no real money moves, and order emails stay on the server instead of being sent. The admin area is private on the live site; the video and screenshots below show it. It runs on a small VPS (1 vCPU, 2 GB RAM) with Docker Compose, and Caddy provides automatic HTTPS.

[![Stora walkthrough: a product added to the cart slides in the cart panel](docs/media/stora-demo-poster.webp)](docs/media/stora-demo.webm)

▶ **[Watch the 52-second walkthrough](docs/media/stora-demo.webm)**: search, product page, cart, guest checkout with a Stripe test card, dark mode, and the admin area behind 2FA.

| Storefront | Admin |
|---|---|
| ![Home page: promotional carousel, free-shipping tiles, and a shop-by-category grid](docs/screenshots/home-light.webp) | ![Admin orders filtered to shipped, with status filters and order totals](docs/screenshots/admin-orders.webp) |
| ![Cart with editable quantities, live stock, a running subtotal, and free-shipping status](docs/screenshots/cart.webp) | ![Review moderation list with status filters and hide and delete actions](docs/screenshots/admin-reviews.webp) |

<details>
<summary><b>More screenshots</b>: product page, checkout, admin products, users, audit log</summary>

**Product page**: image sizes, ratings, delivery and returns info, related products, reviews with helpful votes
![Product detail page](docs/screenshots/product-detail.webp)

**Checkout**: contact, address, shipping method, card payment and order summary on one page
![Checkout page](docs/screenshots/checkout.webp)

**Admin products**: price, stock (low stock in red), category, brand and product images
![Admin product catalogue table](docs/screenshots/admin-products.webp)

**Admin users**: every account, with its role changed in place
![Admin user list with a role selector per account](docs/screenshots/admin-users.webp)

**Audit log**: every staff action, who did it and the result
![Admin audit log listing review moderation actions](docs/screenshots/admin-audit.webp)

</details>

## Highlights

- **Real payment flow.** Stripe in test mode, orders confirmed by webhook, refunds, and stock locking so two buyers can't both get the last item.
- **Security.** Staff accounts need 2FA, admin access is role-based, customer data is encrypted in the database, the API is rate limited (more strictly on sign-in), and HTTPS works locally.
- **Background email.** Order emails go through RabbitMQ, with retries and a dead-letter queue.
- **Storefront.** Search suggestions, filters, reviews with helpful votes, a quick-cart preview, guest checkout, free shipping from $50, and light and dark themes. Fully usable with a keyboard, with AA colour contrast.
- **Admin.** Products (with CSV and JSON bulk upload), categories, orders and refunds, users and roles (admin, support, sales), review moderation, and an audit log.
- **Tested and measured.** Go and frontend unit tests, browser tests against the real stack, load tests, a CI pipeline with security scans, and Prometheus/Grafana monitoring.

## Run it locally

To run your own copy, you need **Docker** and the **Stripe CLI**. It takes a few minutes.

1. Clone the repo and create your settings file:
   ```bash
   git clone https://github.com/IbrahimmSenn/stora-ecommerce.git
   cd stora-ecommerce
   cp .env.example .env
   ```
   Add your Stripe **test** keys to `.env` (`STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`). Everything else already works for local use.
2. Start everything (database, sample data, RabbitMQ, Mailhog, API and storefront):
   ```bash
   make up
   ```
3. In a second terminal, forward Stripe's webhooks so payments get confirmed:
   ```bash
   stripe listen --forward-to http://localhost:8080/api/v1/webhooks/stripe
   ```
   The first time, copy the `whsec_...` it prints into `.env` as `STRIPE_WEBHOOK_SECRET` and run `make up` again.
4. Open **http://localhost:8080**.

| Service | Address |
|---|---|
| Shop and API | http://localhost:8080, or https://localhost:8443 (self-signed certificate) |
| Emails sent by the shop (Mailhog) | http://localhost:8025 |
| RabbitMQ dashboard | http://localhost:15672 (`guest` / `guest`) |

**Demo accounts and test cards** (no real money moves):

| | |
|---|---|
| Customer | `customer@shop.com` / `customer123` |
| Admin | `admin@shop.com` / `admin123`; set up 2FA when asked, then the admin area opens |
| Card that pays | `4242 4242 4242 4242`, any future date, any CVC |
| Card that is declined | `4000 0000 0000 9995` |

**Things to try:**

1. Search for "chair" in the header, open a product and add it to the cart.
2. Check out as a guest with the card that pays. The confirmation email shows up in Mailhog.
3. Check out again with the declined card. You get a retry page, and a payment-failed email once Stripe reports it.
4. Sign in as the customer, buy something, then cancel that order under **Orders**. Stripe refunds it and the stock comes back.
5. Sign in as the admin and manage products, orders, users and reviews at `/admin`.

Stop with `make down`. Start over with a fresh database with `make reset`.

## How it's built

| Part | Technology |
|---|---|
| Storefront | React 19, TypeScript, Vite, Tailwind |
| API | Go (Chi router, pgx, raw SQL, no ORM) |
| Data and messaging | PostgreSQL, RabbitMQ |
| Payments and email | Stripe (test mode), SMTP via Mailhog |

```
Browser → Go API: handler → service → repository → PostgreSQL
                                    ↘ RabbitMQ → email worker → SMTP
```

Each layer only talks to the next one through an interface, so business logic is tested without a database. Stripe's webhook marks an order as paid, and the confirmation email is sent in the background through RabbitMQ.

<details>
<summary><b>Database diagram (ERD)</b>: carts, orders, addresses, payments</summary>

Columns ending in `_encrypted` or `_enc` are stored encrypted (AES-256-GCM); plain text never reaches the database. The full schema, with users, products and reviews, is in [docs/erd.mmd](docs/erd.mmd).

```mermaid
erDiagram
    users {
        UUID id PK
    }
    products {
        UUID id PK
    }

    carts {
        UUID id PK
        UUID user_id FK "nullable, unique"
        UUID guest_session_id "nullable, unique"
    }
    cart_items {
        UUID id PK
        UUID cart_id FK
        UUID product_id FK
        INT quantity
    }
    orders {
        UUID id PK
        VARCHAR order_number UK
        UUID user_id FK "nullable"
        UUID guest_session_id "nullable"
        VARCHAR status "pending_payment..refunded"
        BYTEA email_encrypted
        BYTEA phone_encrypted
        INT subtotal_cents
        INT shipping_cents
        INT total_cents
        VARCHAR shipping_method
    }
    order_items {
        UUID id PK
        UUID order_id FK
        UUID product_id FK "nullable"
        VARCHAR product_name "snapshot"
        INT unit_price_cents
        INT quantity
    }
    shipping_addresses {
        UUID id PK
        UUID order_id FK,UK
        BYTEA recipient_name_encrypted
        BYTEA line1_encrypted
        BYTEA line2_encrypted
        BYTEA city_encrypted
        BYTEA region_encrypted
        BYTEA postal_code_encrypted
        BYTEA country_encrypted
    }
    payments {
        UUID id PK
        UUID order_id FK
        BYTEA stripe_payment_intent_id_enc
        BYTEA stripe_payment_intent_id_hmac UK
        BYTEA stripe_refund_id_enc
        VARCHAR status "pending..refunded"
        INT amount_cents
        VARCHAR currency
        BYTEA error_code_enc
        BYTEA error_message_enc
        TIMESTAMPTZ refunded_at
    }

    users ||--o| carts : "owns"
    users ||--o{ orders : "places"
    carts ||--o{ cart_items : "contains"
    products ||--o{ cart_items : "appears in"
    orders ||--o{ order_items : "lists"
    products ||--o{ order_items : "snapshotted by"
    orders ||--|| shipping_addresses : "ships to"
    orders ||--o{ payments : "settled by"
```

</details>

## Tests

| Command | What it runs |
|---|---|
| `make test` | Go unit tests: services, handlers, security cases |
| `cd web && npm test` | 74 frontend unit tests (Vitest) |
| `cd web && npm run e2e` | Browser tests on the running stack: a guest checkout and admin review moderation (needs `stripe listen`) |

Running tests on your machine needs Go 1.26, Node 22, and the test browser once: `cd web && npx playwright install chromium`. Integration tests against a real PostgreSQL run in CI; to run them locally:

```bash
TEST_DATABASE_URL=postgres://admin:secret@localhost:5433/mystore?sslmode=disable \
  go test -tags=integration -run Integration ./...
```

## Performance

Load tested with k6: browsing, search and add to cart, guest checkout, and a stress test up to 1000 users. The full report is in [loadtest/REPORT.md](loadtest/REPORT.md).

| | 83 users, mixed shopping | 1000 users, stress test |
|---|---|---|
| 90% of requests answered within | 2.9 ms | 176 ms |
| Requests per second | ~160 | 6,257 |
| Errors | 4.2%* | 0% |

\* Connection resets while test users were shutting down; every functional check passed.

Responses stayed far below 5 seconds even at 1000 users, and memory never came near 90%. CPU runs out first, in the database, so that is the first thing to scale.

## More documentation

| Document | What's in it |
|---|---|
| [docs/api.md](docs/api.md) | Every API route, sign-in model, roles and rate limits |
| [docs/security.md](docs/security.md) | What is encrypted, where, and why |
| [docs/cicd.md](docs/cicd.md) | CI/CD pipeline stages and rollback |
| [docs/observability.md](docs/observability.md) | Monitoring, alerts and tracing (`make monitoring-up`) |
| [docs/scaling.md](docs/scaling.md) | How the app would be split up and scaled |
| [docs/deploy-checklist.md](docs/deploy-checklist.md) | Setting it up on a server |
| [docs/ai-workflow.md](docs/ai-workflow.md) | How it was built with AI assistance, and where that failed |
| [loadtest/REPORT.md](loadtest/REPORT.md) | Full load test results |

## License

© 2026 IbrahimmSenn. All rights reserved. No license is granted: the source is public so it can be read and evaluated, and copying, modifying, or redistributing it needs written permission.
