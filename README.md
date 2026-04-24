# StarQ Restaurant Ordering System

StarQ is a multi-restaurant QR ordering platform for dine-in service. Each restaurant gets its own admin, branding, menu, tables, orders, service requests, analytics, and QR links, while customers and kitchen screens stay fast and no-login.

## Features

- Multi-restaurant routing with restaurant-specific table QR links
- React customer ordering experience with cart and table-aware QR links
- Express REST API with Socket.io realtime updates
- MongoDB support with Mongoose models and production-required database enforcement
- Local JSON fallback only for development
- Restaurant-specific admin login for protected management actions
- No-login customer ordering and kitchen queue updates
- QR code generation for every table
- QR download and printable QR pack export
- Kitchen queue with order status updates
- Restaurant-scoped admin dashboard for branding, menu, tables, payments, requests, and metrics
- Analytics for revenue, top items, busiest tables, and average ETA
- Razorpay order creation, signature verification, and webhook endpoint support
- Security middleware with Helmet, API rate limiting, validation, and audit logs
- Deploy-ready config for Render

## Current Tech Stack

- Frontend: React, Vite, CSS
- Backend: Node.js, Express.js
- Realtime: Socket.io
- Database: MongoDB with Mongoose, plus local JSON fallback in development
- Auth: JWT and bcryptjs
- QR Codes: qrcode
- Validation: zod
- Security: Helmet, express-rate-limit
- Payment: Razorpay checkout and webhook support
- Deployment: Render-ready `render.yaml`

## Demo Admin Login

```text
StarQ Bistro: admin@starq.com / admin123
Coastal Spoon: admin@coastalspoon.com / admin123
```

## Run Locally

Install dependencies:

```bash
npm install
```

Run React and Express together:

```bash
npm run dev
```

Open:

```text
http://127.0.0.1:5173
```

Production-style local run:

```bash
npm run build
npm start
```

Open:

```text
http://127.0.0.1:3000
```

## Environment Variables

Copy `.env.example` to `.env` and update values when deploying:

```text
PORT=3000
HOST=127.0.0.1
APP_URL=http://127.0.0.1:3000
JWT_SECRET=change-this-before-deploy
MONGODB_URI=mongodb+srv://USER:PASSWORD@cluster.mongodb.net/starq
RAZORPAY_KEY_ID=rzp_test_xxxxx
RAZORPAY_KEY_SECRET=xxxxxxxx
RAZORPAY_WEBHOOK_SECRET=xxxxxxxx
ALLOW_DEMO_SEED=true
```

In production, `MONGODB_URI` and `JWT_SECRET` are required. Local development can still use `data/db.json`.

## Sample Restaurant Links

```text
http://127.0.0.1:3000/?restaurant=starq-bistro&table=t1
http://127.0.0.1:3000/?restaurant=coastal-spoon&table=t5
```

## Main API Routes

```text
POST /api/auth/login
GET /api/state?restaurant=starq-bistro
POST /api/orders
PATCH /api/orders/:id
GET /api/analytics/overview?restaurant=starq-bistro&days=30
POST /api/menu
PATCH /api/menu/:id
PATCH /api/tables/:id
PATCH /api/restaurants/profile
POST /api/service-requests
PATCH /api/service-requests/:id
POST /api/payments/razorpay/create
POST /api/payments/razorpay/verify
POST /api/payments/razorpay/webhook
```

## Deploy On Render

1. Push this project to GitHub.
2. Create a MongoDB Atlas database and copy the connection string.
3. On Render, create a new Blueprint or Web Service from the repo.
4. Use:

```text
Build Command: npm install && npm run build
Start Command: npm start
```

5. Add environment variables:

```text
NODE_ENV=production
APP_URL=https://your-render-url.onrender.com
JWT_SECRET=your-secure-secret
MONGODB_URI=your-mongodb-atlas-uri
RAZORPAY_KEY_ID=your-razorpay-key
RAZORPAY_KEY_SECRET=your-razorpay-secret
RAZORPAY_WEBHOOK_SECRET=your-razorpay-webhook-secret
ALLOW_DEMO_SEED=false
```

For real Razorpay checkout, create an order on the server and verify the returned payment signature. Razorpay’s official docs require passing the server-created `order_id` into checkout and verifying the signature using your key secret. Sources: [Razorpay Standard Checkout Integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/), [Razorpay Webhooks](https://razorpay.com/docs/webhooks).

## Resume Bullet

Built StarQ, a deploy-ready multi-restaurant QR ordering platform with React, Express.js, MongoDB, restaurant-specific admin JWT authentication, no-login customer ordering, no-login kitchen queue updates, Socket.io realtime updates, QR download/print flows, analytics dashboards, security middleware, and Razorpay checkout integration with webhook support.
