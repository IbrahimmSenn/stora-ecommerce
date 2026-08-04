# API reference

Every route is under `/api/v1` unless noted. Responses are JSON; errors use
`{"error": "message"}`, with a stable `code` field added where the frontend
needs to branch on the reason rather than the text.

Auth is a bearer access token (`Authorization: Bearer <token>`). Cart and
checkout also accept a `guest_session` cookie, issued automatically on first
cart interaction, so a shopper can fill a cart and check out without an account.

## Auth

| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/register` | Email + password + captcha token |
| POST | `/auth/login` | Returns access + refresh tokens; may require `totp_code` |
| POST | `/auth/refresh` | Single-use refresh token rotation |
| POST | `/auth/logout` | Bearer — revoke all sessions |
| POST | `/auth/forgot-password` | Request reset email |
| POST | `/auth/reset-password` | Redeem reset token |
| GET | `/auth/oauth/{provider}` | Redirect to Google/Facebook consent |
| GET | `/auth/oauth/{provider}/callback` | OAuth completion |
| POST | `/auth/2fa/setup` · `/2fa/enable` · `/2fa/disable` | Bearer — TOTP lifecycle |

Access tokens are held in memory by the frontend only. Refresh tokens rotate on
every use; presenting a already-used token revokes the whole family (replay
detection).

## Catalog (public)

| Method | Endpoint | Description |
|---|---|---|
| GET | `/products` | Faceted search: `q`, `category_id`, `brand_id`, `min_price`, `max_price`, `min_rating`, `sort`, `page`, `page_size` |
| GET | `/products/suggest?q=` | Typeahead suggestions |
| GET | `/products/{id}` | Detail with images and rating summary |
| GET | `/categories` · `/categories/{slug}` | Category tree / lookup by slug |
| GET | `/brands` · `/brands/{id}` | Brands |
| GET | `/delivery-options` | Shipping methods and prices |
| GET | `/recommendations` | Personalised picks from recent activity + current cart |

## Reviews

| Method | Endpoint | Description |
|---|---|---|
| GET | `/products/{id}/reviews` | Public. `sort` = `helpful` (default), `newest`, `highest`, `lowest`. Returns the rating distribution alongside the page of reviews. Works signed-out |
| POST | `/products/{id}/reviews` | Bearer — one review per user per product. `403 not_purchased` unless the user has bought it; `409 already_reviewed` on a second attempt |
| GET | `/products/{id}/reviews/eligibility` | Bearer — whether this user may review, and their existing review if any |
| POST | `/reviews/{id}/helpful` | Bearer — cast a helpful vote |
| DELETE | `/reviews/{id}/helpful` | Bearer — withdraw the vote |

Only `approved` reviews are public. `voted_by_me` and `mine_to_edit` are
computed per viewer and are `false` for signed-out visitors.

## Cart

Accepts a bearer token **or** a `guest_session` cookie.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/cart` | Current cart with line totals |
| POST | `/cart/items` | Add a line — `409` when stock is insufficient |
| PUT | `/cart/items/{productId}` | Change quantity |
| DELETE | `/cart/items/{productId}` | Remove a line |
| DELETE | `/cart` | Clear the cart |
| GET | `/cart/merge-status` | Signed-in only — describes what a merge would do |
| POST | `/cart/merge` | Signed-in only — `{strategy: "merge" \| "keep_user" \| "keep_guest"}` |

## Checkout and orders

| Method | Endpoint | Description |
|---|---|---|
| POST | `/checkout` | Creates the order in `pending_payment` and reserves stock |
| GET | `/checkout/prefill` | Bearer — contact and address defaults for a signed-in shopper |
| GET | `/orders` | Owner-scoped; filter by `status`, `from`, `to` (RFC3339) |
| GET | `/orders/{id}` | Detail with decrypted address |
| POST | `/orders/{id}/cancel` | Unpaid → `cancelled` (restocks). Paid → idempotent Stripe refund → `refunded` (restocks) |

Status flow: `pending_payment` → `paid` → `processing` → `shipped` →
`delivered`, plus terminal `payment_failed` (retryable), `cancelled`, and
`refunded`.

## Payments

| Method | Endpoint | Description |
|---|---|---|
| POST | `/orders/{id}/payment-intent` | Owner-checked. Lazily creates a Stripe PaymentIntent, persists a `payments` row, returns `client_secret` + `publishable_key`. Safe to call again after `payment_failed` |
| POST | `/webhooks/stripe` | Signature-verified. Handles `payment_intent.succeeded` and `payment_intent.payment_failed` — updates the order, persists payment metadata, publishes to RabbitMQ. Idempotent on redelivery |

No card data ever reaches this API: the browser talks to Stripe directly via
Elements, and the server only sees the resulting intent.

## Account

| Method | Endpoint | Description |
|---|---|---|
| GET · PATCH | `/me` | Profile |
| POST | `/me/password` | Change password |
| GET · POST | `/addresses` | Saved addresses |
| PUT · DELETE | `/addresses/{id}` | Update / remove |
| POST | `/addresses/{id}/default` | Mark as default |

## Admin

Role-gated, and every admin account must have 2FA enabled before any of these
resolve. Mutations are recorded in the audit log; reads are not.

| Method | Endpoint | Role |
|---|---|---|
| GET | `/admin/me` | any staff role |
| POST · PUT · DELETE | `/admin/products`, `/admin/products/{id}` | admin, sales |
| POST | `/admin/products/bulk` | admin, sales — JSON or CSV bulk import |
| POST · DELETE | `/admin/products/{id}/images`, `/images/upload`, `/images/{imageId}` | admin, sales |
| POST · PUT · DELETE | `/admin/categories`, `/admin/categories/{id}` | admin, sales |
| POST | `/admin/brands` | admin, sales |
| GET · POST · PUT · DELETE | `/admin/delivery-options` | admin, sales |
| GET | `/admin/orders`, `/admin/orders/{id}` | admin, support |
| PATCH | `/admin/orders/{id}/status` | admin, support |
| POST | `/admin/orders/{id}/refund` | admin, support |
| GET | `/admin/reviews` | admin, support — moderation queue |
| PATCH · DELETE | `/admin/reviews/{id}` | admin, support |
| GET | `/admin/users` | admin |
| PATCH | `/admin/users/{id}/role` | admin |
| GET | `/admin/audit-log` | admin |

With `DEMO_MODE=true` every admin mutation returns `403` while the read paths
stay browsable.

## Misc

| Method | Endpoint | Description |
|---|---|---|
| GET | `/config/stripe` · `/config/recaptcha` · `/config/demo` | Publishable keys and the demo flag |
| POST | `/contact` | Contact form |
| POST | `/vitals` | Browser Core Web Vitals beacon |
| GET | `/health` · `/ready` | Liveness / readiness (unversioned) |
| GET | `/sitemap.xml` · `/robots.txt` | SEO (unversioned) |

## Rate limiting

A per-IP token bucket covers every route, with tighter buckets on auth
endpoints. The client IP is resolved through a trusted-proxy list so
`X-Forwarded-For` cannot be spoofed to escape the limit. Exhausting a bucket
returns `429`.
