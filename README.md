# StarQ Restaurant Ordering System

StarQ is a full-stack QR restaurant ordering system for dine-in service. Customers scan a table QR, place orders, track kitchen progress, request staff help, and pay through a Razorpay-style demo flow. Kitchen staff can update the live queue without logging in, while admin tools stay protected.

## Features

- React customer ordering experience with cart and table-aware QR links
- Express REST API with Socket.io realtime updates
- MongoDB support with Mongoose models
- Local JSON fallback so the app runs without MongoDB during development
- Admin login for protected management actions
- No-login customer ordering and kitchen queue updates
- QR code generation for every table
- Kitchen queue with order status updates
- Admin dashboard for menu, tables, payments, requests, and metrics
- Razorpay payment simulation with create and verify endpoints
- Deploy-ready config for Render

## Current Tech Stack

- Frontend: React, Vite, CSS
- Backend: Node.js, Express.js
- Realtime: Socket.io
- Database: MongoDB with Mongoose, plus local JSON fallback
- Auth: JWT and bcryptjs
- QR Codes: qrcode
- Payment: Razorpay-style simulation endpoints
- Deployment: Render-ready `render.yaml`

## Demo Admin Login

```text
Admin: admin@starq.com / admin123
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
RAZORPAY_KEY_ID=rzp_test_demo_key
RAZORPAY_KEY_SECRET=rzp_test_demo_secret
```

If `MONGODB_URI` is missing or unavailable, StarQ automatically uses `data/db.json` for local development.

## Main API Routes

```text
POST /api/auth/login
GET /api/state
POST /api/orders
PATCH /api/orders/:id
POST /api/menu
PATCH /api/menu/:id
PATCH /api/tables/:id
POST /api/service-requests
PATCH /api/service-requests/:id
POST /api/payments/razorpay/create
POST /api/payments/razorpay/verify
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
RAZORPAY_KEY_ID=your-test-key
RAZORPAY_KEY_SECRET=your-test-secret
```

## Resume Bullet

Built StarQ, a deploy-ready full-stack QR restaurant ordering system with React, Express.js, MongoDB, admin JWT authentication, no-login customer ordering, no-login kitchen queue updates, Socket.io realtime updates, generated table QR codes, Razorpay-style payment simulation, admin dashboards, and customer order tracking.
