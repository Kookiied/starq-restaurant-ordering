import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./styles.css";

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0
});

const api = async (path, options = {}, token = "") => {
  const response = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
};

function App() {
  const [state, setState] = useState({ restaurant: {}, tables: [], menu: [], orders: [], serviceRequests: [] });
  const [cart, setCart] = useState(new Map());
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem("starq-session") || "null"));
  const [view, setView] = useState("customer");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ customerName: "Guest", paymentMethod: "razorpay", notes: "" });
  const tableFromUrl = new URLSearchParams(window.location.search).get("table");
  const [tableId, setTableId] = useState(tableFromUrl || "t1");

  const token = session?.token || "";

  useEffect(() => {
    loadState();
    const socket = io();
    socket.on("state:changed", setState);
    return () => socket.disconnect();
  }, []);

  useEffect(() => {
    if (session) localStorage.setItem("starq-session", JSON.stringify(session));
    else localStorage.removeItem("starq-session");
  }, [session]);

  const activeTable = state.tables.find((table) => table.id === tableId) || state.tables[0];
  const availableMenu = state.menu.filter((item) => item.available);
  const cartItems = Array.from(cart.values());
  const cartTotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const latestOrder = state.orders.find((order) => order.tableId === activeTable?.id);
  const metrics = useMemo(() => {
    const activeOrders = state.orders.filter((order) => !["served", "cancelled"].includes(order.status));
    return {
      activeOrders: activeOrders.length,
      revenue: state.orders.filter((order) => order.paymentStatus === "paid").reduce((sum, order) => sum + order.total, 0),
      openRequests: state.serviceRequests.filter((request) => request.status === "open").length,
      occupiedTables: state.tables.filter((table) => table.status === "occupied").length
    };
  }, [state]);

  async function loadState() {
    setState(await api("/api/state"));
  }

  async function login(event) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(formData.entries()))
    });
    setSession(data);
    setView("admin");
  }

  function addToCart(item) {
    setCart((current) => {
      const next = new Map(current);
      const existing = next.get(item.id);
      next.set(item.id, { id: item.id, name: item.name, price: item.price, quantity: existing ? existing.quantity + 1 : 1 });
      return next;
    });
  }

  function changeQuantity(itemId, delta) {
    setCart((current) => {
      const next = new Map(current);
      const existing = next.get(itemId);
      if (!existing) return next;
      existing.quantity += delta;
      if (existing.quantity <= 0) next.delete(itemId);
      return next;
    });
  }

  async function placeOrder() {
    setMessage("");
    try {
      const order = await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          tableId,
          ...form,
          items: cartItems.map((item) => ({ id: item.id, quantity: item.quantity }))
        })
      });
      setCart(new Map());
      setForm((current) => ({ ...current, notes: "" }));
      setMessage(`${order.id} sent to kitchen. Queue #${order.queueNumber}.`);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function createServiceRequest(type) {
    const notes = { waiter: "Please send a waiter", water: "Need water at the table", bill: "Ready for the bill" };
    const request = await api("/api/service-requests", {
      method: "POST",
      body: JSON.stringify({ tableId, type, note: notes[type] })
    });
    setMessage(`${request.id} sent to staff.`);
  }

  async function updateOrder(orderId, patch) {
    await api(`/api/orders/${orderId}`, { method: "PATCH", body: JSON.stringify(patch) }, token);
  }

  async function addMenuItem(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    await api("/api/menu", { method: "POST", body: JSON.stringify(data) }, token);
    event.currentTarget.reset();
  }

  async function patchMenu(itemId, patch) {
    await api(`/api/menu/${itemId}`, { method: "PATCH", body: JSON.stringify(patch) }, token);
  }

  async function patchTable(tableIdValue, patch) {
    await api(`/api/tables/${tableIdValue}`, { method: "PATCH", body: JSON.stringify(patch) }, token);
  }

  async function patchRequest(requestId, status) {
    await api(`/api/service-requests/${requestId}`, { method: "PATCH", body: JSON.stringify({ status }) }, token);
  }

  async function payLatestOrder() {
    if (!latestOrder) return;
    const checkout = await api("/api/payments/razorpay/create", {
      method: "POST",
      body: JSON.stringify({ orderId: latestOrder.id })
    });
    const paid = window.confirm(`Razorpay demo checkout\nAmount: ${money.format(checkout.amount / 100)}\nMark payment as successful?`);
    if (!paid) return;
    await api("/api/payments/razorpay/verify", {
      method: "POST",
      body: JSON.stringify({ orderId: latestOrder.id, razorpayPaymentId: `pay_demo_${Date.now()}` })
    });
    setMessage(`${latestOrder.id} paid successfully.`);
  }

  return (
    <>
      <header className="topbar">
        <div>
          <p className="eyebrow">StarQ Restaurant OS</p>
          <h1>Scan, order, pay, and watch the kitchen queue move live.</h1>
        </div>
        <nav className="tabs">
          {["customer", "kitchen", "admin"].map((tab) => (
            <button key={tab} className={`tab ${view === tab ? "active" : ""}`} onClick={() => setView(tab)}>
              {title(tab)}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {view === "admin" && (
          <section className="login-strip">
            <div>
              <strong>{session ? `${session.user.name} logged in as admin` : "Admin login"}</strong>
              <p>Customer ordering and kitchen updates do not need login. Admin tools are protected.</p>
            </div>
            {session ? (
              <button className="secondary-action" onClick={() => setSession(null)}>Logout</button>
            ) : (
              <form className="login-form" onSubmit={login}>
                <input name="email" type="email" defaultValue="admin@starq.com" />
                <input name="password" type="password" defaultValue="admin123" />
                <button className="primary-action">Login</button>
              </form>
            )}
          </section>
        )}

        {view === "customer" && (
          <CustomerView
            activeTable={activeTable}
            tables={state.tables}
            tableId={tableId}
            setTableId={setTableId}
            form={form}
            setForm={setForm}
            menu={availableMenu}
            cartItems={cartItems}
            cartTotal={cartTotal}
            latestOrder={latestOrder}
            message={message}
            addToCart={addToCart}
            changeQuantity={changeQuantity}
            placeOrder={placeOrder}
            createServiceRequest={createServiceRequest}
            payLatestOrder={payLatestOrder}
          />
        )}

        {view === "kitchen" && (
          <KitchenView orders={state.orders} requests={state.serviceRequests} updateOrder={updateOrder} patchRequest={patchRequest} />
        )}

        {view === "admin" && (
          <AdminView
            state={state}
            metrics={metrics}
            session={session}
            addMenuItem={addMenuItem}
            patchMenu={patchMenu}
            patchTable={patchTable}
            updateOrder={updateOrder}
            patchRequest={patchRequest}
          />
        )}
      </main>
    </>
  );
}

function CustomerView(props) {
  const {
    activeTable,
    tables,
    tableId,
    setTableId,
    form,
    setForm,
    menu,
    cartItems,
    cartTotal,
    latestOrder,
    message,
    addToCart,
    changeQuantity,
    placeOrder,
    createServiceRequest,
    payLatestOrder
  } = props;

  return (
    <section>
      <div className="scan-hero">
        <div>
          <p className="eyebrow">No app needed</p>
          <h2>{activeTable ? `Table ${activeTable.number}` : "Table ordering"}</h2>
          <p>Scan the QR code, order from the live menu, request service, and pay from the table.</p>
        </div>
        {activeTable?.qrCode && <img className="qr-image" src={activeTable.qrCode} alt={`QR code for table ${activeTable.number}`} />}
      </div>

      <div className="section-heading">
        <div>
          <p className="eyebrow">Customer</p>
          <h2>Menu and checkout</h2>
        </div>
        <div className="guest-form">
          <label>Table<select value={tableId} onChange={(event) => setTableId(event.target.value)}>{tables.map((table) => <option key={table.id} value={table.id}>Table {table.number} · {table.status}</option>)}</select></label>
          <label>Name<input value={form.customerName} onChange={(event) => setForm({ ...form, customerName: event.target.value })} /></label>
        </div>
      </div>

      <div className="customer-grid">
        <div className="menu-grid">
          {menu.map((item) => (
            <article className="menu-card" key={item.id}>
              <div>
                <div className="item-meta"><span className="pill">{item.category}</span><strong>{money.format(item.price)}</strong></div>
                <h3>{item.name}</h3>
                <p>{item.description}</p>
              </div>
              <button className="primary-action" onClick={() => addToCart(item)}>Add to cart</button>
            </article>
          ))}
        </div>

        <aside className="cart-panel">
          <h2>Your Cart</h2>
          {cartItems.length ? cartItems.map((item) => (
            <div className="cart-row" key={item.id}>
              <div><strong>{item.name}</strong><p>{money.format(item.price)} each</p></div>
              <div className="qty-controls">
                <button onClick={() => changeQuantity(item.id, -1)}>-</button>
                <strong>{item.quantity}</strong>
                <button onClick={() => changeQuantity(item.id, 1)}>+</button>
              </div>
            </div>
          )) : <div className="empty-state">Your cart is empty.</div>}
          <label>Payment<select value={form.paymentMethod} onChange={(event) => setForm({ ...form, paymentMethod: event.target.value })}><option value="razorpay">Razorpay Demo</option><option value="upi">UPI</option><option value="cash">Cash</option></select></label>
          <label>Notes<textarea rows="3" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
          <div className="cart-total"><span>Total</span><strong>{money.format(cartTotal)}</strong></div>
          <button className="primary-action" onClick={placeOrder}>Place Order</button>
          {message && <p className="message">{message}</p>}
          <div className="service-box">
            <h3>Table Service</h3>
            <div className="service-actions">
              <button className="secondary-action" onClick={() => createServiceRequest("waiter")}>Call Waiter</button>
              <button className="secondary-action" onClick={() => createServiceRequest("water")}>Water</button>
              <button className="secondary-action" onClick={() => createServiceRequest("bill")}>Bill</button>
            </div>
          </div>
          <Tracking order={latestOrder} onPay={payLatestOrder} />
        </aside>
      </div>
    </section>
  );
}

function Tracking({ order, onPay }) {
  if (!order) return <div className="service-box"><h3>Latest Order</h3><div className="empty-state">Place an order to track progress.</div></div>;
  const steps = ["received", "preparing", "ready", "served"];
  const activeIndex = Math.max(0, steps.indexOf(order.status));
  return (
    <div className="service-box">
      <h3>Latest Order</h3>
      <strong>{order.id}</strong>
      <p>Queue #{order.queueNumber} · ETA {order.etaMinutes} min · {money.format(order.total)}</p>
      <div className="timeline">{steps.map((step, index) => <span key={step} className={index <= activeIndex ? "done" : ""} />)}</div>
      <div className="item-meta"><span className={`pill ${order.status}`}>{order.status}</span><span className={`pill ${order.paymentStatus}`}>{order.paymentStatus}</span></div>
      {order.paymentStatus !== "paid" && <button className="primary-action" onClick={onPay}>Pay with Razorpay Demo</button>}
    </div>
  );
}

function KitchenView({ orders, requests, updateOrder, patchRequest }) {
  const activeOrders = orders.filter((order) => !["served", "cancelled"].includes(order.status));
  return (
    <section>
      <div className="section-heading"><div><p className="eyebrow">Realtime</p><h2>Kitchen Queue</h2></div></div>
      <div className="order-board">
        {activeOrders.map((order) => <OrderCard key={order.id} order={order} updateOrder={updateOrder} />)}
      </div>
      <div className="section-heading lower"><div><p className="eyebrow">Service</p><h2>Open Requests</h2></div></div>
      <div className="order-board">
        {requests.filter((request) => request.status === "open").map((request) => (
          <article className="order-card" key={request.id}>
            <div className="order-head"><h3>{request.id}</h3><span className="pill pending">{request.status}</span></div>
            <p>Table {request.tableNumber} · {title(request.type)}</p>
            <p>{request.note}</p>
            <button className="primary-action" onClick={() => patchRequest(request.id, "done")}>Mark Done</button>
          </article>
        ))}
      </div>
    </section>
  );
}

function OrderCard({ order, updateOrder }) {
  const statuses = ["received", "preparing", "ready", "served", "cancelled"];
  return (
    <article className="order-card">
      <div className="order-head">
        <div><h3>{order.id}</h3><p>Table {order.tableNumber} · {order.customerName}</p></div>
        <span className={`pill ${order.status}`}>{order.status}</span>
      </div>
      <ul className="order-items">{order.items.map((item) => <li key={`${order.id}-${item.id}`}>{item.quantity}x {item.name}</li>)}</ul>
      <p>{order.notes || "No special notes."}</p>
      <div className="item-meta"><span className={`pill ${order.paymentStatus}`}>{order.paymentStatus}</span><strong>{money.format(order.total)}</strong></div>
      {updateOrder && <div className="status-actions">{statuses.map((status) => <button key={status} className={order.status === status ? "active" : ""} onClick={() => updateOrder(order.id, { status })}>{title(status)}</button>)}</div>}
    </article>
  );
}

function AdminView({ state, metrics, session, addMenuItem, patchMenu, patchTable, updateOrder, patchRequest }) {
  const allowed = session?.user.role === "admin";
  return (
    <section>
      <div className="section-heading"><div><p className="eyebrow">Back Office</p><h2>Admin Dashboard</h2></div></div>
      {!allowed && <div className="empty-state">Login as admin to manage StarQ.</div>}
      <div className="metrics-grid">
        <Metric label="Active orders" value={metrics.activeOrders} />
        <Metric label="Paid revenue" value={money.format(metrics.revenue)} />
        <Metric label="Open requests" value={metrics.openRequests} />
        <Metric label="Occupied tables" value={`${metrics.occupiedTables}/${state.tables.length}`} />
      </div>
      <div className="admin-grid">
        <section className="admin-section">
          <h3>Add Menu Item</h3>
          <form className="stack-form" onSubmit={addMenuItem}>
            <input name="name" placeholder="Item name" required disabled={!allowed} />
            <input name="category" placeholder="Category" required disabled={!allowed} />
            <input name="price" type="number" placeholder="Price" min="1" required disabled={!allowed} />
            <textarea name="description" rows="3" placeholder="Description" disabled={!allowed} />
            <button className="primary-action" disabled={!allowed}>Add Item</button>
          </form>
        </section>
        <section className="admin-section"><h3>QR Tables</h3><div className="admin-list">{state.tables.map((table) => <TableRow key={table.id} table={table} allowed={allowed} patchTable={patchTable} />)}</div></section>
        <section className="admin-section"><h3>Menu Availability</h3><div className="admin-list">{state.menu.map((item) => <div className="admin-row" key={item.id}><div><strong>{item.name}</strong><span>{item.category} · {money.format(item.price)}</span></div><button className="small-action" disabled={!allowed} onClick={() => patchMenu(item.id, { available: !item.available })}>{item.available ? "Hide" : "Show"}</button></div>)}</div></section>
        <section className="admin-section"><h3>Payments</h3><div className="admin-list">{state.orders.slice(0, 8).map((order) => <div className="admin-row" key={order.id}><div><strong>{order.id} · Table {order.tableNumber}</strong><span>{money.format(order.total)} · {order.paymentMethod}</span></div><div className="row-actions"><span className={`pill ${order.paymentStatus}`}>{order.paymentStatus}</span><button className="small-action" disabled={!allowed} onClick={() => updateOrder(order.id, { paymentStatus: "paid" })}>Paid</button><button className="small-action" disabled={!allowed} onClick={() => updateOrder(order.id, { paymentStatus: "refunded" })}>Refund</button></div></div>)}</div></section>
        <section className="admin-section"><h3>Service Requests</h3><div className="admin-list">{state.serviceRequests.map((request) => <div className="admin-row" key={request.id}><div><strong>{request.id} · Table {request.tableNumber}</strong><span>{title(request.type)} · {request.note}</span></div><button className="small-action" disabled={!allowed} onClick={() => patchRequest(request.id, "done")}>Done</button></div>)}</div></section>
      </div>
    </section>
  );
}

function TableRow({ table, allowed, patchTable }) {
  return (
    <div className="table-row">
      <div><strong>Table {table.number}</strong><span>Capacity {table.capacity}</span></div>
      {table.qrCode && <img className="tiny-qr" src={table.qrCode} alt={`QR for table ${table.number}`} />}
      <a className="copy-link" href={table.qrUrl}>{table.qrUrl}</a>
      <select value={table.status} disabled={!allowed} onChange={(event) => patchTable(table.id, { status: event.target.value })}>
        {["available", "occupied", "reserved", "cleaning"].map((status) => <option key={status}>{status}</option>)}
      </select>
    </div>
  );
}

function Metric({ label, value }) {
  return <div className="metric"><span>{label}</span><strong>{value}</strong></div>;
}

function title(value) {
  return String(value).charAt(0).toUpperCase() + String(value).slice(1);
}

createRoot(document.getElementById("root")).render(<App />);
