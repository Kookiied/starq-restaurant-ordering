require("dotenv").config();

const path = require("path");
const fs = require("fs/promises");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const QRCode = require("qrcode");
const Razorpay = require("razorpay");
const { z } = require("zod");
const { createServer } = require("http");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const NODE_ENV = process.env.NODE_ENV || "development";
const IS_PRODUCTION = NODE_ENV === "production";
const JWT_SECRET = process.env.JWT_SECRET || "starq-dev-secret";
const APP_URL = process.env.APP_URL || `http://127.0.0.1:${PORT}`;
const DB_PATH = path.join(__dirname, "data", "db.json");
const DIST_DIR = path.join(__dirname, "dist");
const ALLOW_DEMO_SEED = process.env.ALLOW_DEMO_SEED !== "false";
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "";

if (IS_PRODUCTION && (!process.env.MONGODB_URI || !process.env.JWT_SECRET)) {
  throw new Error("Production requires MONGODB_URI and JWT_SECRET.");
}

const seedData = {
  restaurants: [
    { id: "r1", slug: "starq-bistro", name: "StarQ Bistro", tagline: "Scan, order, track, and pay from the table", accent: "#2f9e7e", cuisine: "Modern Indian", city: "Bengaluru", logoUrl: "", createdAt: new Date().toISOString() },
    { id: "r2", slug: "coastal-spoon", name: "Coastal Spoon", tagline: "Seafood tableside ordering with live kitchen flow", accent: "#326fd1", cuisine: "Coastal Seafood", city: "Goa", logoUrl: "", createdAt: new Date().toISOString() }
  ],
  users: [
    { id: "u1", restaurantId: "r1", restaurantSlug: "starq-bistro", name: "StarQ Admin", email: "admin@starq.com", password: "admin123", role: "admin" },
    { id: "u2", restaurantId: "r2", restaurantSlug: "coastal-spoon", name: "Coastal Admin", email: "admin@coastalspoon.com", password: "admin123", role: "admin" }
  ],
  tables: [
    { id: "t1", restaurantId: "r1", number: 1, status: "available", capacity: 2 },
    { id: "t2", restaurantId: "r1", number: 2, status: "occupied", capacity: 4 },
    { id: "t3", restaurantId: "r1", number: 3, status: "available", capacity: 4 },
    { id: "t4", restaurantId: "r1", number: 4, status: "reserved", capacity: 6 },
    { id: "t5", restaurantId: "r2", number: 1, status: "occupied", capacity: 2 },
    { id: "t6", restaurantId: "r2", number: 2, status: "available", capacity: 4 },
    { id: "t7", restaurantId: "r2", number: 3, status: "reserved", capacity: 4 },
    { id: "t8", restaurantId: "r2", number: 4, status: "available", capacity: 6 }
  ],
  menu: [
    { id: "m1", restaurantId: "r1", name: "Paneer Tikka Bowl", category: "Mains", price: 249, available: true, description: "Smoky paneer, jeera rice, mint chutney, and crisp salad." },
    { id: "m2", restaurantId: "r1", name: "Butter Chicken Plate", category: "Mains", price: 299, available: true, description: "Creamy butter chicken served with naan and pickled onions." },
    { id: "m3", restaurantId: "r1", name: "Masala Fries", category: "Starters", price: 129, available: true, description: "Crispy fries tossed with house masala and garlic dip." },
    { id: "m4", restaurantId: "r1", name: "Cold Coffee", category: "Drinks", price: 119, available: true, description: "Chilled coffee with chocolate drizzle." },
    { id: "m5", restaurantId: "r2", name: "Grilled Pomfret Platter", category: "Mains", price: 499, available: true, description: "Coastal grilled fish with lemon rice and herb butter." },
    { id: "m6", restaurantId: "r2", name: "Prawn Ghee Roast", category: "Starters", price: 379, available: true, description: "Spicy Mangalorean prawns finished in ghee roast masala." },
    { id: "m7", restaurantId: "r2", name: "Solkadhi Cooler", category: "Drinks", price: 149, available: true, description: "Chilled kokum and coconut digestive with curry leaf." },
    { id: "m8", restaurantId: "r2", name: "Tender Coconut Payasam", category: "Desserts", price: 179, available: true, description: "Tender coconut pudding with jaggery caramel." }
  ],
  orders: [
    {
      id: "ORD-1001",
      restaurantId: "r1",
      tableId: "t2",
      tableNumber: 2,
      customerName: "Aarav",
      items: [
        { id: "m1", name: "Paneer Tikka Bowl", price: 249, quantity: 2 },
        { id: "m4", name: "Cold Coffee", price: 119, quantity: 2 }
      ],
      total: 736,
      queueNumber: 1,
      etaMinutes: 16,
      status: "preparing",
      paymentStatus: "pending",
      paymentMethod: "upi",
      razorpayPaymentId: "",
      gatewayOrderId: "",
      notes: "Less spicy",
      createdAt: new Date(Date.now() - 1000 * 60 * 18).toISOString()
    },
    {
      id: "ORD-1002",
      restaurantId: "r2",
      tableId: "t5",
      tableNumber: 1,
      customerName: "Maya",
      items: [
        { id: "m5", name: "Grilled Pomfret Platter", price: 499, quantity: 1 },
        { id: "m7", name: "Solkadhi Cooler", price: 149, quantity: 2 }
      ],
      total: 797,
      queueNumber: 1,
      etaMinutes: 14,
      status: "ready",
      paymentStatus: "paid",
      paymentMethod: "card",
      razorpayPaymentId: "pay_demo_1002",
      gatewayOrderId: "",
      notes: "",
      createdAt: new Date(Date.now() - 1000 * 60 * 34).toISOString()
    }
  ],
  serviceRequests: [
    { id: "REQ-501", restaurantId: "r1", tableId: "t4", tableNumber: 4, type: "water", note: "Need water at the table", status: "open", createdAt: new Date(Date.now() - 1000 * 60 * 8).toISOString() },
    { id: "REQ-502", restaurantId: "r2", tableId: "t7", tableNumber: 3, type: "bill", note: "Ready for the bill", status: "open", createdAt: new Date(Date.now() - 1000 * 60 * 12).toISOString() }
  ],
  auditLogs: []
};

let useMongo = false;

const restaurantSchema = new mongoose.Schema({
  id: { type: String, unique: true },
  slug: { type: String, unique: true, index: true },
  name: String,
  tagline: String,
  accent: String,
  cuisine: String,
  city: String,
  logoUrl: String,
  createdAt: String
});
const userSchema = new mongoose.Schema({
  id: { type: String, unique: true },
  restaurantId: { type: String, index: true },
  restaurantSlug: String,
  name: String,
  email: { type: String, unique: true, index: true },
  passwordHash: String,
  role: String
});
const tableSchema = new mongoose.Schema({ id: { type: String, unique: true }, restaurantId: { type: String, index: true }, number: Number, status: String, capacity: Number });
const menuSchema = new mongoose.Schema({ id: { type: String, unique: true }, restaurantId: { type: String, index: true }, name: String, category: String, price: Number, available: Boolean, description: String });
const orderSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true },
  restaurantId: { type: String, index: true },
  tableId: String,
  tableNumber: Number,
  customerName: String,
  items: Array,
  total: Number,
  queueNumber: Number,
  etaMinutes: Number,
  status: { type: String, index: true },
  paymentStatus: { type: String, index: true },
  paymentMethod: String,
  razorpayPaymentId: String,
  gatewayOrderId: String,
  notes: String,
  createdAt: { type: String, index: true }
});
const requestSchema = new mongoose.Schema({
  id: { type: String, unique: true },
  restaurantId: { type: String, index: true },
  tableId: String,
  tableNumber: Number,
  type: String,
  note: String,
  status: String,
  createdAt: String
});
const auditLogSchema = new mongoose.Schema({
  id: { type: String, unique: true },
  restaurantId: String,
  actorId: String,
  actorEmail: String,
  action: String,
  targetType: String,
  targetId: String,
  details: Object,
  createdAt: String
});

const Restaurant = mongoose.model("Restaurant", restaurantSchema);
const User = mongoose.model("User", userSchema);
const Table = mongoose.model("Table", tableSchema);
const MenuItem = mongoose.model("MenuItem", menuSchema);
const Order = mongoose.model("Order", orderSchema);
const ServiceRequest = mongoose.model("ServiceRequest", requestSchema);
const AuditLog = mongoose.model("AuditLog", auditLogSchema);

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6)
});

const signupSchema = z.object({
  ownerName: z.string().min(2).max(50),
  restaurantName: z.string().min(2).max(60),
  email: z.string().email(),
  password: z.string().min(6).max(64),
  cuisine: z.string().max(40).optional().default("House Specials"),
  city: z.string().max(40).optional().default(""),
  tableCount: z.coerce.number().min(4).max(40).default(8)
});

const orderSchemaInput = z.object({
  restaurantSlug: z.string().min(1),
  tableId: z.string().min(1),
  customerName: z.string().min(1).max(40),
  paymentMethod: z.string().min(1).max(20).default("razorpay"),
  notes: z.string().max(160).optional().default(""),
  items: z.array(z.object({ id: z.string().min(1), quantity: z.coerce.number().min(1).max(20) })).min(1)
});

const requestSchemaInput = z.object({
  restaurantSlug: z.string().min(1),
  tableId: z.string().min(1),
  type: z.enum(["waiter", "water", "bill", "support"]).default("waiter"),
  note: z.string().max(140).optional().default("")
});

const menuSchemaInput = z.object({
  name: z.string().min(2).max(60),
  category: z.string().min(2).max(30),
  price: z.coerce.number().min(1).max(100000),
  description: z.string().max(140).optional().default("")
});

const analyticsRangeSchema = z.object({
  restaurant: z.string().min(1),
  days: z.coerce.number().min(1).max(90).default(30)
});

const restaurantProfileSchema = z.object({
  name: z.string().min(2).max(60).optional(),
  tagline: z.string().min(2).max(120).optional(),
  accent: z.string().regex(/^#([0-9a-fA-F]{6})$/).optional(),
  logoUrl: z.string().url().or(z.literal("")).optional(),
  cuisine: z.string().max(40).optional(),
  city: z.string().max(40).optional()
});

function parseBody(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) {
    const message = result.error.issues.map((issue) => issue.message).join(", ");
    const error = new Error(message || "Invalid request body.");
    error.statusCode = 400;
    throw error;
  }
  return result.data;
}

function cleanDoc(doc) {
  const copy = { ...doc };
  delete copy._id;
  delete copy.__v;
  delete copy.passwordHash;
  delete copy.password;
  return copy;
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "restaurant";
}

function nextId(items, prefix, start) {
  const max = items
    .map((item) => Number(String(item.id).replace(`${prefix}-`, "")))
    .filter(Number.isFinite)
    .reduce((highest, value) => Math.max(highest, value), start);
  return `${prefix}-${max + 1}`;
}

function totalFor(items) {
  return items.reduce((sum, item) => sum + Number(item.price) * Number(item.quantity), 0);
}

function readTokenUser(req) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

function auth(requiredRoles = []) {
  return (req, res, next) => {
    const user = readTokenUser(req);
    if (!user) return res.status(401).json({ error: "Login required." });
    if (requiredRoles.length && !requiredRoles.includes(user.role)) {
      return res.status(403).json({ error: "You do not have access to this action." });
    }
    req.user = user;
    next();
  };
}

function qrUrlFor(restaurantSlug, tableId) {
  return `${APP_URL}/?restaurant=${encodeURIComponent(restaurantSlug)}&table=${encodeURIComponent(tableId)}`;
}

async function withHashedUsers(data) {
  const users = await Promise.all(
    data.users.map(async (user) => ({
      ...user,
      passwordHash: user.passwordHash || (await bcrypt.hash(user.password, 10)),
      password: undefined
    }))
  );
  return { ...data, users };
}

async function ensureJsonDb() {
  await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
  try {
    await fs.access(DB_PATH);
  } catch {
    await writeJsonDb(await withHashedUsers(seedData));
  }
}

async function readJsonDb() {
  await ensureJsonDb();
  return JSON.parse(await fs.readFile(DB_PATH, "utf8"));
}

async function writeJsonDb(data) {
  await fs.writeFile(DB_PATH, JSON.stringify(data, null, 2));
}

async function seedMongoIfNeeded() {
  if (!ALLOW_DEMO_SEED) return;
  if ((await Restaurant.countDocuments()) > 0) return;
  const hashed = await withHashedUsers(seedData);
  await Promise.all([
    Restaurant.insertMany(seedData.restaurants),
    User.insertMany(hashed.users),
    Table.insertMany(seedData.tables),
    MenuItem.insertMany(seedData.menu),
    Order.insertMany(seedData.orders),
    ServiceRequest.insertMany(seedData.serviceRequests)
  ]);
}

async function connectDatabase() {
  if (!process.env.MONGODB_URI) {
    if (IS_PRODUCTION) throw new Error("Production requires MONGODB_URI.");
    await ensureJsonDb();
    console.log("Using local JSON database. Set MONGODB_URI to use MongoDB.");
    return;
  }

  await mongoose.connect(process.env.MONGODB_URI);
  useMongo = true;
  await seedMongoIfNeeded();
  console.log("Connected to MongoDB.");
}

async function readStore() {
  if (useMongo) {
    return {
      restaurants: (await Restaurant.find({}).lean()).map(cleanDoc),
      users: (await User.find({}).lean()),
      tables: (await Table.find({}).lean()).map(cleanDoc),
      menu: (await MenuItem.find({}).lean()).map(cleanDoc),
      orders: (await Order.find({}).lean()).map(cleanDoc),
      serviceRequests: (await ServiceRequest.find({}).lean()).map(cleanDoc),
      auditLogs: (await AuditLog.find({}).lean()).map(cleanDoc)
    };
  }
  const json = await readJsonDb();
  if (!json.auditLogs) json.auditLogs = [];
  return json;
}

async function writeAuditLog(entry) {
  const record = {
    id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    restaurantId: entry.restaurantId || "",
    actorId: entry.actorId || "",
    actorEmail: entry.actorEmail || "",
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId || "",
    details: entry.details || {},
    createdAt: new Date().toISOString()
  };
  if (useMongo) {
    await AuditLog.create(record);
  } else {
    const db = await readJsonDb();
    db.auditLogs = db.auditLogs || [];
    db.auditLogs.unshift(record);
    await writeJsonDb(db);
  }
}

function buildSafeUser(user) {
  return {
    id: user.id,
    restaurantId: user.restaurantId,
    restaurantSlug: user.restaurantSlug,
    name: user.name,
    email: user.email,
    role: user.role
  };
}

async function buildScopedState(restaurantSlug) {
  const store = await readStore();
  const restaurants = store.restaurants;
  const restaurant = restaurants.find((entry) => entry.slug === restaurantSlug) || restaurants[0];
  const tables = await Promise.all(
    store.tables
      .filter((table) => table.restaurantId === restaurant.id)
      .map(async (table) => ({
        ...table,
        qrUrl: qrUrlFor(restaurant.slug, table.id),
        qrCode: await QRCode.toDataURL(qrUrlFor(restaurant.slug, table.id))
      }))
  );
  return {
    restaurants,
    activeRestaurant: restaurant,
    tables,
    menu: store.menu.filter((item) => item.restaurantId === restaurant.id),
    orders: store.orders.filter((order) => order.restaurantId === restaurant.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    serviceRequests: store.serviceRequests.filter((entry) => entry.restaurantId === restaurant.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  };
}

async function emitState(io, restaurantSlug) {
  io.emit("state:changed", await buildScopedState(restaurantSlug));
}

function computeAnalytics(state) {
  const paidOrders = state.orders.filter((order) => order.paymentStatus === "paid");
  const revenue = paidOrders.reduce((sum, order) => sum + order.total, 0);
  const pendingPayments = state.orders.filter((order) => order.paymentStatus !== "paid").length;
  const topItemsMap = new Map();
  const tableCounts = new Map();
  let totalEta = 0;
  state.orders.forEach((order) => {
    totalEta += Number(order.etaMinutes || 0);
    tableCounts.set(order.tableNumber, (tableCounts.get(order.tableNumber) || 0) + 1);
    order.items.forEach((item) => {
      const existing = topItemsMap.get(item.name) || { name: item.name, quantity: 0, revenue: 0 };
      existing.quantity += Number(item.quantity);
      existing.revenue += Number(item.price) * Number(item.quantity);
      topItemsMap.set(item.name, existing);
    });
  });
  const topItems = Array.from(topItemsMap.values()).sort((a, b) => b.quantity - a.quantity).slice(0, 5);
  const busiestTables = Array.from(tableCounts.entries())
    .map(([tableNumber, orders]) => ({ tableNumber, orders }))
    .sort((a, b) => b.orders - a.orders)
    .slice(0, 5);
  return {
    totalOrders: state.orders.length,
    paidRevenue: revenue,
    pendingPayments,
    activeOrders: state.orders.filter((order) => !["served", "cancelled"].includes(order.status)).length,
    averageEtaMinutes: state.orders.length ? Math.round(totalEta / state.orders.length) : 0,
    topItems,
    busiestTables
  };
}

function getRazorpayClient() {
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) return null;
  return new Razorpay({ key_id: RAZORPAY_KEY_ID, key_secret: RAZORPAY_KEY_SECRET });
}

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: "*" } });

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.post("/api/payments/razorpay/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    if (!RAZORPAY_WEBHOOK_SECRET) return res.status(400).json({ error: "Webhook secret is not configured." });
    const signature = req.headers["x-razorpay-signature"];
    const expected = crypto.createHmac("sha256", RAZORPAY_WEBHOOK_SECRET).update(req.body).digest("hex");
    if (signature !== expected) return res.status(400).json({ error: "Invalid webhook signature." });

    const payload = JSON.parse(req.body.toString("utf8"));
    const orderId = payload.payload?.payment?.entity?.order_id;
    const paymentId = payload.payload?.payment?.entity?.id;
    if (orderId && paymentId) {
      if (useMongo) {
        const order = await Order.findOneAndUpdate({ gatewayOrderId: orderId }, { paymentStatus: "paid", razorpayPaymentId: paymentId }, { new: true }).lean();
        if (order) {
          const restaurant = cleanDoc(await Restaurant.findOne({ id: order.restaurantId }).lean());
          await emitState(io, restaurant.slug);
        }
      } else {
        const db = await readJsonDb();
        const order = db.orders.find((entry) => entry.gatewayOrderId === orderId);
        if (order) {
          order.paymentStatus = "paid";
          order.razorpayPaymentId = paymentId;
          await writeJsonDb(db);
          const restaurant = db.restaurants.find((entry) => entry.id === order.restaurantId);
          await emitState(io, restaurant.slug);
        }
      }
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});
app.use(express.json({ limit: "1mb" }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false
});

app.use("/api", apiLimiter);
app.use("/api/auth", authLimiter);
app.use("/api/onboarding", authLimiter);

app.post("/api/auth/login", async (req, res) => {
  try {
    const body = parseBody(loginSchema, req.body);
    const email = body.email.toLowerCase();
    const user = useMongo
      ? await User.findOne({ email }).lean()
      : (await readJsonDb()).users.find((entry) => entry.email === email);

    if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
      return res.status(401).json({ error: "Invalid email or password." });
    }
    const safeUser = buildSafeUser(user);
    const token = jwt.sign(safeUser, JWT_SECRET, { expiresIn: "8h" });
    res.json({ user: safeUser, token });
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.post("/api/onboarding/signup", async (req, res) => {
  try {
    const body = parseBody(signupSchema, req.body);
    const store = await readStore();
    if (store.users.some((entry) => entry.email === body.email.toLowerCase())) {
      return res.status(400).json({ error: "An admin account with this email already exists." });
    }

    let baseSlug = slugify(body.restaurantName);
    let slug = baseSlug;
    let suffix = 2;
    while (store.restaurants.some((entry) => entry.slug === slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const restaurantId = `r${Date.now()}`;
    const restaurant = {
      id: restaurantId,
      slug,
      name: body.restaurantName,
      tagline: body.city ? `${body.cuisine} ordering for ${body.city} tables` : `${body.cuisine} ordering with live kitchen updates`,
      accent: ["#2f9e7e", "#326fd1", "#e85f4c", "#c69214", "#0f766e"][store.restaurants.length % 5],
      cuisine: body.cuisine,
      city: body.city,
      logoUrl: "",
      createdAt: new Date().toISOString()
    };
    const adminUser = {
      id: `u${Date.now()}`,
      restaurantId,
      restaurantSlug: slug,
      name: body.ownerName,
      email: body.email.toLowerCase(),
      passwordHash: await bcrypt.hash(body.password, 10),
      role: "admin"
    };
    const starterTables = Array.from({ length: body.tableCount }, (_, index) => ({
      id: `t${Date.now()}${index + 1}`,
      restaurantId,
      number: index + 1,
      status: "available",
      capacity: index % 3 === 0 ? 2 : 4
    }));
    const starterMenu = [
      { id: `m${Date.now()}1`, restaurantId, name: `${body.cuisine} Signature Bowl`, category: "Mains", price: 299, available: true, description: "Starter signature dish for new onboarding." },
      { id: `m${Date.now()}2`, restaurantId, name: "Crispy Starter Plate", category: "Starters", price: 179, available: true, description: "Crunchy starter with house dip." },
      { id: `m${Date.now()}3`, restaurantId, name: "Fresh Lime Soda", category: "Drinks", price: 99, available: true, description: "Quick-serve welcome drink." }
    ];

    if (useMongo) {
      await Promise.all([
        Restaurant.create(restaurant),
        User.create(adminUser),
        Table.insertMany(starterTables),
        MenuItem.insertMany(starterMenu)
      ]);
    } else {
      const db = await readJsonDb();
      db.restaurants.push(restaurant);
      db.users.push(adminUser);
      db.tables.push(...starterTables);
      db.menu.unshift(...starterMenu);
      await writeJsonDb(db);
    }

    const safeUser = buildSafeUser(adminUser);
    const token = jwt.sign(safeUser, JWT_SECRET, { expiresIn: "8h" });
    await writeAuditLog({
      restaurantId,
      actorId: adminUser.id,
      actorEmail: adminUser.email,
      action: "restaurant.signup",
      targetType: "restaurant",
      targetId: restaurantId,
      details: { tableCount: starterTables.length, starterMenuCount: starterMenu.length }
    });
    await emitState(io, slug);
    res.status(201).json({
      user: safeUser,
      token,
      onboarding: {
        restaurant,
        tableCount: starterTables.length,
        starterMenuCount: starterMenu.length
      }
    });
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.get("/api/state", async (req, res) => {
  const restaurantSlug = req.query.restaurant || readTokenUser(req)?.restaurantSlug || seedData.restaurants[0].slug;
  res.json(await buildScopedState(String(restaurantSlug)));
});

app.get("/api/analytics/overview", auth(["admin"]), async (req, res) => {
  try {
    const query = analyticsRangeSchema.parse({
      restaurant: req.query.restaurant || req.user.restaurantSlug,
      days: req.query.days || 30
    });
    const state = await buildScopedState(query.restaurant);
    const cutoff = Date.now() - query.days * 24 * 60 * 60 * 1000;
    state.orders = state.orders.filter((order) => new Date(order.createdAt).getTime() >= cutoff);
    res.json(computeAnalytics(state));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch("/api/restaurants/profile", auth(["admin"]), async (req, res) => {
  try {
    const body = parseBody(restaurantProfileSchema, req.body);
    let restaurant;
    if (useMongo) {
      restaurant = cleanDoc(await Restaurant.findOneAndUpdate({ id: req.user.restaurantId }, body, { new: true }).lean());
    } else {
      const db = await readJsonDb();
      const entry = db.restaurants.find((item) => item.id === req.user.restaurantId);
      if (!entry) return res.status(404).json({ error: "Restaurant not found." });
      Object.assign(entry, body);
      restaurant = entry;
      await writeJsonDb(db);
    }
    await writeAuditLog({
      restaurantId: req.user.restaurantId,
      actorId: req.user.id,
      actorEmail: req.user.email,
      action: "restaurant.update",
      targetType: "restaurant",
      targetId: req.user.restaurantId,
      details: body
    });
    await emitState(io, req.user.restaurantSlug);
    res.json(restaurant);
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.post("/api/orders", async (req, res) => {
  try {
    const body = parseBody(orderSchemaInput, req.body);
    const store = await readStore();
    const restaurant = store.restaurants.find((entry) => entry.slug === body.restaurantSlug);
    const table = store.tables.find((entry) => entry.id === body.tableId);
    if (!restaurant || !table || table.restaurantId !== restaurant.id) throw new Error("Select a valid restaurant and table.");

    const mappedItems = body.items
      .map((cartItem) => {
        const menuItem = store.menu.find((entry) => entry.id === cartItem.id && entry.restaurantId === restaurant.id && entry.available);
        if (!menuItem) return null;
        return { id: menuItem.id, name: menuItem.name, price: Number(menuItem.price), quantity: Number(cartItem.quantity) };
      })
      .filter(Boolean);
    if (!mappedItems.length) throw new Error("Add at least one available item.");

    const activeOrders = store.orders.filter((entry) => entry.restaurantId === restaurant.id && !["served", "cancelled"].includes(entry.status));
    const newOrder = {
      id: nextId(store.orders, "ORD", 1000),
      restaurantId: restaurant.id,
      tableId: table.id,
      tableNumber: table.number,
      customerName: body.customerName,
      items: mappedItems,
      total: totalFor(mappedItems),
      queueNumber: activeOrders.length + 1,
      etaMinutes: Math.max(8, mappedItems.reduce((sum, item) => sum + item.quantity * 4, 0)),
      status: "received",
      paymentStatus: "pending",
      paymentMethod: body.paymentMethod,
      razorpayPaymentId: "",
      gatewayOrderId: "",
      notes: body.notes,
      createdAt: new Date().toISOString()
    };

    if (useMongo) {
      await Order.create(newOrder);
      await Table.updateOne({ id: table.id }, { status: "occupied" });
    } else {
      const db = await readJsonDb();
      db.orders.unshift(newOrder);
      const targetTable = db.tables.find((entry) => entry.id === table.id);
      if (targetTable) targetTable.status = "occupied";
      await writeJsonDb(db);
    }

    await emitState(io, restaurant.slug);
    res.status(201).json(newOrder);
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.patch("/api/orders/:id", async (req, res) => {
  const user = readTokenUser(req);
  const allowedStatuses = ["received", "preparing", "ready", "served", "cancelled"];
  const allowedPayments = ["pending", "paid", "refunded"];
  try {
    let order;
    if (useMongo) {
      order = cleanDoc(await Order.findOne({ id: req.params.id }).lean());
    } else {
      order = (await readJsonDb()).orders.find((entry) => entry.id === req.params.id);
    }
    if (!order) return res.status(404).json({ error: "Order not found." });

    const updates = {};
    if (req.body.status && allowedStatuses.includes(req.body.status)) updates.status = req.body.status;
    if (req.body.paymentStatus && allowedPayments.includes(req.body.paymentStatus)) {
      if (!user || user.role !== "admin" || user.restaurantId !== order.restaurantId) {
        return res.status(403).json({ error: "Admin login required for payment updates." });
      }
      updates.paymentStatus = req.body.paymentStatus;
    }

    if (useMongo) {
      order = cleanDoc(await Order.findOneAndUpdate({ id: req.params.id }, updates, { new: true }).lean());
    } else {
      const db = await readJsonDb();
      const entry = db.orders.find((item) => item.id === req.params.id);
      Object.assign(entry, updates);
      order = entry;
      await writeJsonDb(db);
    }

    const restaurant = useMongo ? cleanDoc(await Restaurant.findOne({ id: order.restaurantId }).lean()) : (await readJsonDb()).restaurants.find((entry) => entry.id === order.restaurantId);
    if (user?.role === "admin") {
      await writeAuditLog({
        restaurantId: order.restaurantId,
        actorId: user.id,
        actorEmail: user.email,
        action: "order.update",
        targetType: "order",
        targetId: order.id,
        details: updates
      });
    }
    await emitState(io, restaurant.slug);
    res.json(order);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/menu", auth(["admin"]), async (req, res) => {
  try {
    const body = parseBody(menuSchemaInput, req.body);
    const item = {
      id: `m${Date.now()}`,
      restaurantId: req.user.restaurantId,
      name: body.name,
      category: body.category,
      price: body.price,
      available: true,
      description: body.description
    };
    if (useMongo) await MenuItem.create(item);
    else {
      const db = await readJsonDb();
      db.menu.unshift(item);
      await writeJsonDb(db);
    }
    await writeAuditLog({
      restaurantId: req.user.restaurantId,
      actorId: req.user.id,
      actorEmail: req.user.email,
      action: "menu.create",
      targetType: "menu-item",
      targetId: item.id,
      details: { name: item.name }
    });
    await emitState(io, req.user.restaurantSlug);
    res.status(201).json(item);
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.patch("/api/menu/:id", auth(["admin"]), async (req, res) => {
  try {
    const patch = {};
    ["name", "category", "description"].forEach((key) => {
      if (req.body[key] !== undefined) patch[key] = String(req.body[key]).trim();
    });
    if (req.body.price !== undefined) patch.price = Math.max(1, Number(req.body.price));
    if (req.body.available !== undefined) patch.available = Boolean(req.body.available);

    let item;
    if (useMongo) {
      item = cleanDoc(await MenuItem.findOneAndUpdate({ id: req.params.id, restaurantId: req.user.restaurantId }, patch, { new: true }).lean());
    } else {
      const db = await readJsonDb();
      const entry = db.menu.find((menuItem) => menuItem.id === req.params.id && menuItem.restaurantId === req.user.restaurantId);
      if (!entry) return res.status(404).json({ error: "Menu item not found." });
      Object.assign(entry, patch);
      item = entry;
      await writeJsonDb(db);
    }
    if (!item) return res.status(404).json({ error: "Menu item not found." });
    await writeAuditLog({
      restaurantId: req.user.restaurantId,
      actorId: req.user.id,
      actorEmail: req.user.email,
      action: "menu.update",
      targetType: "menu-item",
      targetId: item.id,
      details: patch
    });
    await emitState(io, req.user.restaurantSlug);
    res.json(item);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch("/api/tables/:id", auth(["admin"]), async (req, res) => {
  try {
    const patch = {};
    if (["available", "occupied", "reserved", "cleaning"].includes(req.body.status)) patch.status = req.body.status;
    if (req.body.capacity !== undefined) patch.capacity = Math.max(1, Number(req.body.capacity));

    let table;
    if (useMongo) {
      table = cleanDoc(await Table.findOneAndUpdate({ id: req.params.id, restaurantId: req.user.restaurantId }, patch, { new: true }).lean());
    } else {
      const db = await readJsonDb();
      const entry = db.tables.find((item) => item.id === req.params.id && item.restaurantId === req.user.restaurantId);
      if (!entry) return res.status(404).json({ error: "Table not found." });
      Object.assign(entry, patch);
      table = entry;
      await writeJsonDb(db);
    }
    if (!table) return res.status(404).json({ error: "Table not found." });
    await writeAuditLog({
      restaurantId: req.user.restaurantId,
      actorId: req.user.id,
      actorEmail: req.user.email,
      action: "table.update",
      targetType: "table",
      targetId: table.id,
      details: patch
    });
    await emitState(io, req.user.restaurantSlug);
    res.json(table);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/service-requests", async (req, res) => {
  try {
    const body = parseBody(requestSchemaInput, req.body);
    const store = await readStore();
    const restaurant = store.restaurants.find((entry) => entry.slug === body.restaurantSlug);
    const table = store.tables.find((entry) => entry.id === body.tableId);
    if (!restaurant || !table || table.restaurantId !== restaurant.id) throw new Error("Select a valid restaurant and table.");
    const request = {
      id: nextId(store.serviceRequests, "REQ", 500),
      restaurantId: restaurant.id,
      tableId: table.id,
      tableNumber: table.number,
      type: body.type,
      note: body.note,
      status: "open",
      createdAt: new Date().toISOString()
    };
    if (useMongo) await ServiceRequest.create(request);
    else {
      const db = await readJsonDb();
      db.serviceRequests.unshift(request);
      await writeJsonDb(db);
    }
    await emitState(io, restaurant.slug);
    res.status(201).json(request);
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message });
  }
});

app.patch("/api/service-requests/:id", async (req, res) => {
  try {
    const patch = {};
    if (["open", "done", "cancelled"].includes(req.body.status)) patch.status = req.body.status;
    let request;
    if (useMongo) {
      request = cleanDoc(await ServiceRequest.findOneAndUpdate({ id: req.params.id }, patch, { new: true }).lean());
    } else {
      const db = await readJsonDb();
      const entry = db.serviceRequests.find((item) => item.id === req.params.id);
      if (!entry) return res.status(404).json({ error: "Service request not found." });
      Object.assign(entry, patch);
      request = entry;
      await writeJsonDb(db);
    }
    if (!request) return res.status(404).json({ error: "Service request not found." });
    const restaurant = useMongo ? cleanDoc(await Restaurant.findOne({ id: request.restaurantId }).lean()) : (await readJsonDb()).restaurants.find((entry) => entry.id === request.restaurantId);
    await emitState(io, restaurant.slug);
    res.json(request);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/payments/razorpay/create", async (req, res) => {
  try {
    const orderId = String(req.body.orderId || "");
    let order = useMongo ? cleanDoc(await Order.findOne({ id: orderId }).lean()) : (await readJsonDb()).orders.find((entry) => entry.id === orderId);
    if (!order) return res.status(404).json({ error: "Order not found." });

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return res.json({
        demo: true,
        razorpayOrderId: `order_demo_${order.id}`,
        amount: order.total * 100,
        currency: "INR",
        key: "rzp_test_starq_demo",
        name: "StarQ Demo Checkout",
        description: `Order ${order.id}`
      });
    }

    const receipt = `${order.id}-${Date.now()}`;
    const gatewayOrder = await razorpay.orders.create({
      amount: order.total * 100,
      currency: "INR",
      receipt,
      notes: { appOrderId: order.id, restaurantId: order.restaurantId }
    });

    if (useMongo) {
      await Order.updateOne({ id: order.id }, { gatewayOrderId: gatewayOrder.id, paymentMethod: "razorpay" });
    } else {
      const db = await readJsonDb();
      const entry = db.orders.find((item) => item.id === order.id);
      entry.gatewayOrderId = gatewayOrder.id;
      entry.paymentMethod = "razorpay";
      await writeJsonDb(db);
    }

    res.json({
      demo: false,
      razorpayOrderId: gatewayOrder.id,
      amount: gatewayOrder.amount,
      currency: gatewayOrder.currency,
      key: RAZORPAY_KEY_ID,
      name: "StarQ",
      description: `Order ${order.id}`
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/payments/razorpay/verify", async (req, res) => {
  try {
    const orderId = String(req.body.orderId || "");
    let order = useMongo ? cleanDoc(await Order.findOne({ id: orderId }).lean()) : (await readJsonDb()).orders.find((entry) => entry.id === orderId);
    if (!order) return res.status(404).json({ error: "Order not found." });

    const razorpay = getRazorpayClient();
    const paymentId = String(req.body.razorpayPaymentId || `pay_demo_${Date.now()}`);
    if (razorpay && req.body.razorpayOrderId && req.body.razorpaySignature) {
      const expected = crypto
        .createHmac("sha256", RAZORPAY_KEY_SECRET)
        .update(`${req.body.razorpayOrderId}|${paymentId}`)
        .digest("hex");
      if (expected !== req.body.razorpaySignature) {
        return res.status(400).json({ error: "Payment signature verification failed." });
      }
    }

    const updates = { paymentStatus: "paid", razorpayPaymentId: paymentId };
    if (useMongo) {
      order = cleanDoc(await Order.findOneAndUpdate({ id: orderId }, updates, { new: true }).lean());
    } else {
      const db = await readJsonDb();
      const entry = db.orders.find((item) => item.id === orderId);
      Object.assign(entry, updates);
      order = entry;
      await writeJsonDb(db);
    }
    const restaurant = useMongo ? cleanDoc(await Restaurant.findOne({ id: order.restaurantId }).lean()) : (await readJsonDb()).restaurants.find((entry) => entry.id === order.restaurantId);
    await emitState(io, restaurant.slug);
    res.json({ success: true, order });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.use(express.static(DIST_DIR));
app.get(/.*/, async (req, res) => {
  try {
    await fs.access(path.join(DIST_DIR, "index.html"));
    res.sendFile(path.join(DIST_DIR, "index.html"));
  } catch {
    res.status(404).send("Run npm run build first, or use npm run dev for the React dev server.");
  }
});

connectDatabase()
  .then(() => {
    httpServer.listen(PORT, HOST, () => {
      console.log(`StarQ API running at http://${HOST}:${PORT}`);
    });
  })
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
