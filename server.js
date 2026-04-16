require("dotenv").config();

const path = require("path");
const fs = require("fs/promises");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const QRCode = require("qrcode");
const { createServer } = require("http");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const JWT_SECRET = process.env.JWT_SECRET || "starq-dev-secret";
const APP_URL = process.env.APP_URL || `http://127.0.0.1:${PORT}`;
const DB_PATH = path.join(__dirname, "data", "db.json");
const DIST_DIR = path.join(__dirname, "dist");

const seedData = {
  restaurant: { name: "StarQ Bistro", tagline: "Scan, order, track, and pay from the table" },
  users: [
    { id: "u1", name: "Admin", email: "admin@starq.com", password: "admin123", role: "admin" }
  ],
  tables: [
    { id: "t1", number: 1, status: "available", capacity: 2 },
    { id: "t2", number: 2, status: "occupied", capacity: 4 },
    { id: "t3", number: 3, status: "available", capacity: 4 },
    { id: "t4", number: 4, status: "reserved", capacity: 6 },
    { id: "t5", number: 5, status: "available", capacity: 2 },
    { id: "t6", number: 6, status: "occupied", capacity: 8 }
  ],
  menu: [
    { id: "m1", name: "Paneer Tikka Bowl", category: "Mains", price: 249, available: true, description: "Smoky paneer, jeera rice, mint chutney, and crisp salad." },
    { id: "m2", name: "Butter Chicken Plate", category: "Mains", price: 299, available: true, description: "Creamy butter chicken served with naan and pickled onions." },
    { id: "m3", name: "Masala Fries", category: "Starters", price: 129, available: true, description: "Crispy fries tossed with house masala and garlic dip." },
    { id: "m4", name: "Cold Coffee", category: "Drinks", price: 119, available: true, description: "Chilled coffee with chocolate drizzle." },
    { id: "m5", name: "Gulab Jamun Sundae", category: "Desserts", price: 149, available: true, description: "Warm gulab jamun, vanilla ice cream, and pistachio dust." }
  ],
  orders: [
    {
      id: "ORD-1001",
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
      notes: "Less spicy",
      createdAt: new Date(Date.now() - 1000 * 60 * 18).toISOString()
    },
    {
      id: "ORD-1002",
      tableId: "t6",
      tableNumber: 6,
      customerName: "Priya",
      items: [
        { id: "m2", name: "Butter Chicken Plate", price: 299, quantity: 3 },
        { id: "m3", name: "Masala Fries", price: 129, quantity: 1 }
      ],
      total: 1026,
      queueNumber: 2,
      etaMinutes: 18,
      status: "ready",
      paymentStatus: "paid",
      paymentMethod: "card",
      razorpayPaymentId: "pay_demo_1002",
      notes: "",
      createdAt: new Date(Date.now() - 1000 * 60 * 34).toISOString()
    }
  ],
  serviceRequests: [
    { id: "REQ-501", tableId: "t4", tableNumber: 4, type: "water", note: "Need water at the table", status: "open", createdAt: new Date(Date.now() - 1000 * 60 * 8).toISOString() }
  ]
};

let useMongo = false;

const userSchema = new mongoose.Schema({
  id: String,
  name: String,
  email: { type: String, unique: true },
  passwordHash: String,
  role: String
});
const tableSchema = new mongoose.Schema({ id: String, number: Number, status: String, capacity: Number });
const menuSchema = new mongoose.Schema({ id: String, name: String, category: String, price: Number, available: Boolean, description: String });
const orderSchema = new mongoose.Schema({
  id: String,
  tableId: String,
  tableNumber: Number,
  customerName: String,
  items: Array,
  total: Number,
  queueNumber: Number,
  etaMinutes: Number,
  status: String,
  paymentStatus: String,
  paymentMethod: String,
  razorpayPaymentId: String,
  notes: String,
  createdAt: String
});
const requestSchema = new mongoose.Schema({ id: String, tableId: String, tableNumber: Number, type: String, note: String, status: String, createdAt: String });

const User = mongoose.model("User", userSchema);
const Table = mongoose.model("Table", tableSchema);
const MenuItem = mongoose.model("MenuItem", menuSchema);
const Order = mongoose.model("Order", orderSchema);
const ServiceRequest = mongoose.model("ServiceRequest", requestSchema);

async function connectDatabase() {
  if (!process.env.MONGODB_URI) {
    await ensureJsonDb();
    console.log("Using local JSON database. Set MONGODB_URI to use MongoDB.");
    return;
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    useMongo = true;
    await seedMongo();
    console.log("Connected to MongoDB.");
  } catch (error) {
    console.warn(`MongoDB unavailable, falling back to JSON: ${error.message}`);
    await ensureJsonDb();
  }
}

async function ensureJsonDb() {
  await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
  try {
    await fs.access(DB_PATH);
    const existing = JSON.parse(await fs.readFile(DB_PATH, "utf8"));
    const merged = await withHashedUsers({
      restaurant: { ...seedData.restaurant, ...(existing.restaurant || {}) },
      users: seedData.users,
      tables: existing.tables || seedData.tables,
      menu: existing.menu || seedData.menu,
      orders: existing.orders || seedData.orders,
      serviceRequests: existing.serviceRequests || seedData.serviceRequests
    });
    if (!existing.users || !existing.serviceRequests) {
      await writeJsonDb(merged);
    }
  } catch {
    const jsonSeed = await withHashedUsers(seedData);
    await writeJsonDb(jsonSeed);
  }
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

async function readJsonDb() {
  await ensureJsonDb();
  const raw = await fs.readFile(DB_PATH, "utf8");
  return JSON.parse(raw);
}

async function writeJsonDb(data) {
  await fs.writeFile(DB_PATH, JSON.stringify(data, null, 2));
}

async function seedMongo() {
  if ((await User.countDocuments()) === 0) {
    const users = await withHashedUsers(seedData);
    await User.insertMany(users.users);
  }
  if ((await Table.countDocuments()) === 0) await Table.insertMany(seedData.tables);
  if ((await MenuItem.countDocuments()) === 0) await MenuItem.insertMany(seedData.menu);
  if ((await Order.countDocuments()) === 0) await Order.insertMany(seedData.orders);
  if ((await ServiceRequest.countDocuments()) === 0) await ServiceRequest.insertMany(seedData.serviceRequests);
}

async function getState() {
  const base = useMongo
    ? {
        restaurant: seedData.restaurant,
        users: await User.find({}).lean(),
        tables: await Table.find({}).lean(),
        menu: await MenuItem.find({}).lean(),
        orders: await Order.find({}).lean(),
        serviceRequests: await ServiceRequest.find({}).lean()
      }
    : await readJsonDb();

  const tables = await Promise.all(
    base.tables.map(async (table) => ({
      ...cleanDoc(table),
      qrUrl: `${APP_URL}/?table=${table.id}`,
      qrCode: await QRCode.toDataURL(`${APP_URL}/?table=${table.id}`)
    }))
  );

  return {
    restaurant: base.restaurant,
    tables,
    menu: base.menu.map(cleanDoc),
    orders: base.orders.map(cleanDoc).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    serviceRequests: base.serviceRequests.map(cleanDoc).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  };
}

function cleanDoc(doc) {
  const copy = { ...doc };
  delete copy._id;
  delete copy.__v;
  delete copy.passwordHash;
  return copy;
}

function auth(requiredRoles = []) {
  return (req, res, next) => {
    const token = (req.headers.authorization || "").replace("Bearer ", "");
    if (!token) return res.status(401).json({ error: "Login required." });

    try {
      req.user = jwt.verify(token, JWT_SECRET);
      if (requiredRoles.length && !requiredRoles.includes(req.user.role)) {
        return res.status(403).json({ error: "You do not have access to this action." });
      }
      next();
    } catch {
      res.status(401).json({ error: "Invalid login token." });
    }
  };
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

async function mutateJson(mutator) {
  const db = await readJsonDb();
  const result = await mutator(db);
  await writeJsonDb(db);
  return result;
}

async function emitState(io) {
  io.emit("state:changed", await getState());
}

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: "*" } });

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  const user = useMongo
    ? await User.findOne({ email: String(email).toLowerCase() }).lean()
    : (await readJsonDb()).users.find((entry) => entry.email === String(email).toLowerCase());

  if (!user || !(await bcrypt.compare(String(password), user.passwordHash))) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  const safeUser = { id: user.id, name: user.name, email: user.email, role: user.role };
  const token = jwt.sign(safeUser, JWT_SECRET, { expiresIn: "8h" });
  res.json({ user: safeUser, token });
});

app.get("/api/state", async (req, res) => {
  res.json(await getState());
});

app.post("/api/orders", async (req, res) => {
  const createOrder = async (db) => {
    const table = db.tables.find((entry) => entry.id === req.body.tableId);
    if (!table) throw new Error("Select a valid table.");
    const mappedItems = (Array.isArray(req.body.items) ? req.body.items : [])
      .map((cartItem) => {
        const menuItem = db.menu.find((entry) => entry.id === cartItem.id && entry.available);
        if (!menuItem) return null;
        return { id: menuItem.id, name: menuItem.name, price: Number(menuItem.price), quantity: Math.max(1, Number(cartItem.quantity) || 1) };
      })
      .filter(Boolean);
    if (!mappedItems.length) throw new Error("Add at least one available item.");

    const activeOrders = db.orders.filter((entry) => !["served", "cancelled"].includes(entry.status));
    const order = {
      id: nextId(db.orders, "ORD", 1000),
      tableId: table.id,
      tableNumber: table.number,
      customerName: String(req.body.customerName || "Guest").trim().slice(0, 40),
      items: mappedItems,
      total: totalFor(mappedItems),
      queueNumber: activeOrders.length + 1,
      etaMinutes: Math.max(8, mappedItems.reduce((sum, item) => sum + item.quantity * 4, 0)),
      status: "received",
      paymentStatus: "pending",
      paymentMethod: String(req.body.paymentMethod || "razorpay"),
      razorpayPaymentId: "",
      notes: String(req.body.notes || "").trim().slice(0, 160),
      createdAt: new Date().toISOString()
    };
    db.orders.unshift(order);
    table.status = "occupied";
    return order;
  };

  try {
    const order = useMongo
      ? await (async () => {
          const state = await getState();
          const order = await createOrder({ tables: state.tables, menu: state.menu, orders: state.orders });
          await Order.create(order);
          await Table.updateOne({ id: order.tableId }, { status: "occupied" });
          return order;
        })()
      : await mutateJson(createOrder);
    await emitState(io);
    res.status(201).json(order);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch("/api/orders/:id", async (req, res) => {
  const allowedStatuses = ["received", "preparing", "ready", "served", "cancelled"];
  const allowedPayments = ["pending", "paid", "refunded"];
  const patch = {};
  if (allowedStatuses.includes(req.body.status)) patch.status = req.body.status;
  if (allowedPayments.includes(req.body.paymentStatus)) {
    const user = readTokenUser(req);
    if (user?.role !== "admin") {
      return res.status(403).json({ error: "Admin login required for payment updates." });
    }
    patch.paymentStatus = req.body.paymentStatus;
  }

  const order = useMongo
    ? await Order.findOneAndUpdate({ id: req.params.id }, patch, { new: true }).lean()
    : await mutateJson((db) => {
        const entry = db.orders.find((item) => item.id === req.params.id);
        if (!entry) return null;
        Object.assign(entry, patch);
        return entry;
      });
  if (!order) return res.status(404).json({ error: "Order not found." });
  await emitState(io);
  res.json(cleanDoc(order));
});

app.post("/api/menu", auth(["admin"]), async (req, res) => {
  const item = {
    id: `m${Date.now()}`,
    name: String(req.body.name || "").trim().slice(0, 60),
    category: String(req.body.category || "").trim().slice(0, 30),
    price: Math.max(1, Number(req.body.price)),
    available: true,
    description: String(req.body.description || "").trim().slice(0, 140)
  };
  if (!item.name || !item.category || !item.price) return res.status(400).json({ error: "Name, category, and price are required." });

  const created = useMongo ? await MenuItem.create(item) : await mutateJson((db) => db.menu.unshift(item) && item);
  await emitState(io);
  res.status(201).json(cleanDoc(created.toObject ? created.toObject() : created));
});

app.patch("/api/menu/:id", auth(["admin"]), async (req, res) => {
  const patch = {};
  ["name", "category", "description"].forEach((key) => {
    if (req.body[key] !== undefined) patch[key] = String(req.body[key]).trim();
  });
  if (req.body.price !== undefined) patch.price = Math.max(1, Number(req.body.price));
  if (req.body.available !== undefined) patch.available = Boolean(req.body.available);

  const item = useMongo
    ? await MenuItem.findOneAndUpdate({ id: req.params.id }, patch, { new: true }).lean()
    : await mutateJson((db) => {
        const entry = db.menu.find((menuItem) => menuItem.id === req.params.id);
        if (!entry) return null;
        Object.assign(entry, patch);
        return entry;
      });
  if (!item) return res.status(404).json({ error: "Menu item not found." });
  await emitState(io);
  res.json(cleanDoc(item));
});

app.patch("/api/tables/:id", auth(["admin"]), async (req, res) => {
  const statuses = ["available", "occupied", "reserved", "cleaning"];
  const patch = {};
  if (statuses.includes(req.body.status)) patch.status = req.body.status;
  if (req.body.capacity !== undefined) patch.capacity = Math.max(1, Number(req.body.capacity));

  const table = useMongo
    ? await Table.findOneAndUpdate({ id: req.params.id }, patch, { new: true }).lean()
    : await mutateJson((db) => {
        const entry = db.tables.find((item) => item.id === req.params.id);
        if (!entry) return null;
        Object.assign(entry, patch);
        return entry;
      });
  if (!table) return res.status(404).json({ error: "Table not found." });
  await emitState(io);
  res.json(cleanDoc(table));
});

app.post("/api/service-requests", async (req, res) => {
  const createRequest = (db) => {
    const table = db.tables.find((entry) => entry.id === req.body.tableId);
    if (!table) throw new Error("Select a valid table.");
    const request = {
      id: nextId(db.serviceRequests, "REQ", 500),
      tableId: table.id,
      tableNumber: table.number,
      type: String(req.body.type || "waiter").slice(0, 30),
      note: String(req.body.note || "").trim().slice(0, 140),
      status: "open",
      createdAt: new Date().toISOString()
    };
    db.serviceRequests.unshift(request);
    return request;
  };

  try {
    const request = useMongo
      ? await (async () => {
          const state = await getState();
          const request = createRequest({ tables: state.tables, serviceRequests: state.serviceRequests });
          await ServiceRequest.create(request);
          return request;
        })()
      : await mutateJson(createRequest);
    await emitState(io);
    res.status(201).json(request);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch("/api/service-requests/:id", async (req, res) => {
  const statuses = ["open", "done", "cancelled"];
  const patch = statuses.includes(req.body.status) ? { status: req.body.status } : {};
  const request = useMongo
    ? await ServiceRequest.findOneAndUpdate({ id: req.params.id }, patch, { new: true }).lean()
    : await mutateJson((db) => {
        const entry = db.serviceRequests.find((item) => item.id === req.params.id);
        if (!entry) return null;
        Object.assign(entry, patch);
        return entry;
      });
  if (!request) return res.status(404).json({ error: "Service request not found." });
  await emitState(io);
  res.json(cleanDoc(request));
});

app.post("/api/payments/razorpay/create", async (req, res) => {
  const state = await getState();
  const order = state.orders.find((entry) => entry.id === req.body.orderId);
  if (!order) return res.status(404).json({ error: "Order not found." });
  res.json({
    razorpayOrderId: `order_demo_${order.id}`,
    amount: order.total * 100,
    currency: "INR",
    key: process.env.RAZORPAY_KEY_ID || "rzp_test_starq_demo"
  });
});

app.post("/api/payments/razorpay/verify", async (req, res) => {
  const paymentId = req.body.razorpayPaymentId || `pay_demo_${Date.now()}`;
  const patch = { paymentStatus: "paid", razorpayPaymentId: paymentId };
  const order = useMongo
    ? await Order.findOneAndUpdate({ id: req.body.orderId }, patch, { new: true }).lean()
    : await mutateJson((db) => {
        const entry = db.orders.find((item) => item.id === req.body.orderId);
        if (!entry) return null;
        Object.assign(entry, patch);
        return entry;
      });
  if (!order) return res.status(404).json({ error: "Order not found." });
  await emitState(io);
  res.json({ success: true, order: cleanDoc(order) });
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

connectDatabase().then(() => {
  httpServer.listen(PORT, HOST, () => {
    console.log(`StarQ API running at http://${HOST}:${PORT}`);
  });
});
