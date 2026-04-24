import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./styles.css";

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0
});

const params = new URLSearchParams(window.location.search);

let razorpayScriptPromise = null;

function loadRazorpayScript() {
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayScriptPromise) return razorpayScriptPromise;
  razorpayScriptPromise = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
  return razorpayScriptPromise;
}

function downloadDataUrl(filename, dataUrl) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
}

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
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem("starq-session") || "null"));
  const [view, setView] = useState("customer");
  const [message, setMessage] = useState("");
  const [signupMessage, setSignupMessage] = useState("");
  const [state, setState] = useState({
    restaurants: [],
    activeRestaurant: null,
    tables: [],
    menu: [],
    orders: [],
    serviceRequests: []
  });
  const [analytics, setAnalytics] = useState({
    totalOrders: 0,
    paidRevenue: 0,
    pendingPayments: 0,
    activeOrders: 0,
    averageEtaMinutes: 0,
    topItems: [],
    busiestTables: []
  });
  const [cart, setCart] = useState(new Map());
  const [form, setForm] = useState({ customerName: "Guest", paymentMethod: "razorpay", notes: "" });
  const [profileForm, setProfileForm] = useState({ name: "", tagline: "", accent: "#2f9e7e", logoUrl: "", cuisine: "", city: "" });
  const [restaurantSlug, setRestaurantSlug] = useState(params.get("restaurant") || session?.user?.restaurantSlug || "starq-bistro");
  const [tableId, setTableId] = useState(params.get("table") || "");
  const [showSignup, setShowSignup] = useState(false);

  const token = session?.token || "";
  const activeRestaurant = state.activeRestaurant;
  const activeTable = state.tables.find((table) => table.id === tableId) || state.tables[0];
  const availableMenu = state.menu.filter((item) => item.available);
  const cartItems = Array.from(cart.values());
  const cartTotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const latestOrder = activeTable ? state.orders.find((order) => order.tableId === activeTable.id) : null;

  const metrics = useMemo(() => {
    const activeOrders = state.orders.filter((order) => !["served", "cancelled"].includes(order.status));
    return {
      activeOrders: activeOrders.length,
      revenue: state.orders.filter((order) => order.paymentStatus === "paid").reduce((sum, order) => sum + order.total, 0),
      openRequests: state.serviceRequests.filter((request) => request.status === "open").length,
      occupiedTables: state.tables.filter((table) => table.status === "occupied").length
    };
  }, [state]);

  useEffect(() => {
    loadState(restaurantSlug);
    const socket = io();
    socket.on("state:changed", (incoming) => {
      if (incoming.activeRestaurant?.slug === restaurantSlug) {
        setState(incoming);
      }
    });
    return () => socket.disconnect();
  }, [restaurantSlug]);

  useEffect(() => {
    if (!tableId && state.tables[0]) {
      setTableId(state.tables[0].id);
    }
  }, [state.tables, tableId]);

  useEffect(() => {
    if (state.activeRestaurant) {
      setProfileForm({
        name: state.activeRestaurant.name || "",
        tagline: state.activeRestaurant.tagline || "",
        accent: state.activeRestaurant.accent || "#2f9e7e",
        logoUrl: state.activeRestaurant.logoUrl || "",
        cuisine: state.activeRestaurant.cuisine || "",
        city: state.activeRestaurant.city || ""
      });
    }
  }, [state.activeRestaurant]);

  useEffect(() => {
    if (session) localStorage.setItem("starq-session", JSON.stringify(session));
    else localStorage.removeItem("starq-session");
  }, [session]);

  useEffect(() => {
    const next = new URLSearchParams(window.location.search);
    if (restaurantSlug) next.set("restaurant", restaurantSlug);
    if (tableId) next.set("table", tableId);
    window.history.replaceState({}, "", `${window.location.pathname}?${next.toString()}`);
  }, [restaurantSlug, tableId]);

  async function loadState(nextRestaurantSlug = restaurantSlug) {
    setState(await api(`/api/state?restaurant=${encodeURIComponent(nextRestaurantSlug)}`, {}, token));
  }

  useEffect(() => {
    if (session?.user?.restaurantSlug === restaurantSlug) {
      api(`/api/analytics/overview?restaurant=${encodeURIComponent(restaurantSlug)}&days=30`, {}, token)
        .then(setAnalytics)
        .catch(() => {});
    } else {
      setAnalytics({
        totalOrders: 0,
        paidRevenue: 0,
        pendingPayments: 0,
        activeOrders: 0,
        averageEtaMinutes: 0,
        topItems: [],
        busiestTables: []
      });
    }
  }, [session, restaurantSlug, token, state.orders.length, state.serviceRequests.length]);

  async function login(event) {
    event.preventDefault();
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries()))
    });
    setSession(data);
    setRestaurantSlug(data.user.restaurantSlug);
    setView("admin");
    setShowSignup(false);
    setSignupMessage("");
    await loadState(data.user.restaurantSlug);
  }

  async function signup(event) {
    event.preventDefault();
    setSignupMessage("");
    try {
      const data = await api("/api/onboarding/signup", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries()))
      });
      setSession({ user: data.user, token: data.token });
      setRestaurantSlug(data.user.restaurantSlug);
      setView("admin");
      setShowSignup(false);
      setSignupMessage(
        `${data.onboarding.restaurant.name} created with ${data.onboarding.tableCount} starter tables and ${data.onboarding.starterMenuCount} sample menu items.`
      );
      await loadState(data.user.restaurantSlug);
      event.currentTarget.reset();
    } catch (error) {
      setSignupMessage(error.message);
    }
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
          restaurantSlug,
          tableId,
          ...form,
          items: cartItems.map((item) => ({ id: item.id, quantity: item.quantity }))
        })
      });
      setCart(new Map());
      setForm((current) => ({ ...current, notes: "" }));
      setMessage(`${order.id} sent to kitchen. Queue #${order.queueNumber}.`);
      await loadState(restaurantSlug);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function createServiceRequest(type) {
    const notes = { waiter: "Please send a waiter", water: "Need water at the table", bill: "Ready for the bill" };
    const request = await api("/api/service-requests", {
      method: "POST",
      body: JSON.stringify({ restaurantSlug, tableId, type, note: notes[type] })
    });
    setMessage(`${request.id} sent to staff.`);
    await loadState(restaurantSlug);
  }

  async function updateOrder(orderId, patch) {
    await api(`/api/orders/${orderId}`, { method: "PATCH", body: JSON.stringify(patch) }, token);
    await loadState(restaurantSlug);
  }

  async function addMenuItem(event) {
    event.preventDefault();
    await api("/api/menu", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries())) }, token);
    event.currentTarget.reset();
    await loadState(restaurantSlug);
  }

  async function updateRestaurantProfile(event) {
    event.preventDefault();
    await api("/api/restaurants/profile", { method: "PATCH", body: JSON.stringify(profileForm) }, token);
    setSignupMessage("Restaurant branding updated.");
    await loadState(restaurantSlug);
  }

  async function patchMenu(itemId, patch) {
    await api(`/api/menu/${itemId}`, { method: "PATCH", body: JSON.stringify(patch) }, token);
    await loadState(restaurantSlug);
  }

  async function patchTable(tableIdValue, patch) {
    await api(`/api/tables/${tableIdValue}`, { method: "PATCH", body: JSON.stringify(patch) }, token);
    await loadState(restaurantSlug);
  }

  async function patchRequest(requestId, status) {
    await api(`/api/service-requests/${requestId}`, { method: "PATCH", body: JSON.stringify({ status }) }, token);
    await loadState(restaurantSlug);
  }

  async function payLatestOrder() {
    if (!latestOrder) return;
    const checkout = await api("/api/payments/razorpay/create", {
      method: "POST",
      body: JSON.stringify({ orderId: latestOrder.id })
    });
    if (checkout.demo) {
      const paid = window.confirm(`Razorpay demo checkout\nAmount: ${money.format(checkout.amount / 100)}\nMark payment as successful?`);
      if (!paid) return;
      await api("/api/payments/razorpay/verify", {
        method: "POST",
        body: JSON.stringify({ orderId: latestOrder.id, razorpayPaymentId: `pay_demo_${Date.now()}` })
      });
      setMessage(`${latestOrder.id} paid successfully.`);
      await loadState(restaurantSlug);
      return;
    }

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      setMessage("Could not load Razorpay checkout.");
      return;
    }

    const rzp = new window.Razorpay({
      key: checkout.key,
      amount: checkout.amount,
      currency: checkout.currency,
      name: activeRestaurant?.name || checkout.name,
      description: checkout.description,
      order_id: checkout.razorpayOrderId,
      image: activeRestaurant?.logoUrl || undefined,
      handler: async (response) => {
        await api("/api/payments/razorpay/verify", {
          method: "POST",
          body: JSON.stringify({
            orderId: latestOrder.id,
            razorpayOrderId: response.razorpay_order_id,
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature
          })
        });
        setMessage(`${latestOrder.id} paid successfully.`);
        await loadState(restaurantSlug);
      },
      prefill: {
        name: form.customerName,
        email: "",
        contact: ""
      },
      theme: {
        color: activeRestaurant?.accent || "#2f9e7e"
      }
    });
    rzp.open();
  }

  function downloadQr(table) {
    if (!table?.qrCode) return;
    downloadDataUrl(`${activeRestaurant?.slug || "restaurant"}-table-${table.number}.png`, table.qrCode);
  }

  function printQrPack() {
    const content = state.tables
      .map(
        (table) => `
          <div style="page-break-inside:avoid;border:1px solid #ddd;border-radius:8px;padding:24px;margin:16px;display:inline-block;text-align:center;">
            <h2 style="margin:0 0 8px;">${activeRestaurant?.name || "Restaurant"}</h2>
            <p style="margin:0 0 12px;">Table ${table.number}</p>
            <img src="${table.qrCode}" style="width:220px;height:220px;" />
            <p style="font-size:12px;word-break:break-all;">${table.qrUrl}</p>
          </div>
        `
      )
      .join("");
    const printWindow = window.open("", "_blank");
    printWindow.document.write(`<html><head><title>${activeRestaurant?.name || "StarQ"} QR Pack</title></head><body>${content}<script>window.onload=()=>window.print()<\/script></body></html>`);
    printWindow.document.close();
  }

  const adminForCurrentRestaurant = session?.user?.restaurantSlug === restaurantSlug ? session : null;

  return (
    <>
      <header className="topbar">
        <div>
          <p className="eyebrow">StarQ Multi-Restaurant OS</p>
          <h1>{activeRestaurant ? `${activeRestaurant.name} runs on StarQ.` : "Multi-restaurant ordering, kitchen flow, and admin control."}</h1>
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
        <section className="login-strip">
          <div>
            <strong>{activeRestaurant ? activeRestaurant.name : "Restaurant loading"}</strong>
            <p>Each restaurant has its own admin, tables, menu, orders, and service requests.</p>
          </div>
          <div className="login-form">
            <select value={restaurantSlug} onChange={(event) => { setRestaurantSlug(event.target.value); setCart(new Map()); }}>
              {state.restaurants.map((restaurant) => (
                <option key={restaurant.id} value={restaurant.slug}>{restaurant.name}</option>
              ))}
            </select>
          </div>
        </section>

        {view === "admin" && (
          <section className="login-strip">
            <div>
              <strong>{adminForCurrentRestaurant ? `${adminForCurrentRestaurant.user.name} manages ${activeRestaurant?.name}` : "Restaurant admin login"}</strong>
              <p>Use the admin account for the currently selected restaurant, or create a brand-new restaurant and get starter tables instantly.</p>
            </div>
            {adminForCurrentRestaurant ? (
              <button className="secondary-action" onClick={() => setSession(null)}>Logout</button>
            ) : (
              <div className="auth-stack">
                <div className="auth-toggle">
                  <button className={!showSignup ? "tab active" : "tab"} onClick={() => setShowSignup(false)}>Login</button>
                  <button className={showSignup ? "tab active" : "tab"} onClick={() => setShowSignup(true)}>Create Restaurant</button>
                </div>
                {!showSignup ? (
                  <form className="login-form" onSubmit={login}>
                    <input name="email" type="email" defaultValue={restaurantSlug === "coastal-spoon" ? "admin@coastalspoon.com" : "admin@starq.com"} />
                    <input name="password" type="password" defaultValue="admin123" />
                    <button className="primary-action">Login</button>
                  </form>
                ) : (
                  <form className="signup-form" onSubmit={signup}>
                    <input name="ownerName" placeholder="Owner name" required />
                    <input name="restaurantName" placeholder="Restaurant name" required />
                    <input name="email" type="email" placeholder="Admin email" required />
                    <input name="password" type="password" placeholder="Password" minLength="6" required />
                    <input name="city" placeholder="City" />
                    <input name="cuisine" placeholder="Cuisine type" />
                    <input name="tableCount" type="number" min="4" max="40" defaultValue="8" placeholder="Tables" />
                    <button className="primary-action">Create Restaurant</button>
                  </form>
                )}
                {signupMessage && <p className="message">{signupMessage}</p>}
              </div>
            )}
          </section>
        )}

        {view === "customer" && (
          <CustomerView
            restaurant={activeRestaurant}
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
          <KitchenView restaurant={activeRestaurant} orders={state.orders} requests={state.serviceRequests} updateOrder={updateOrder} patchRequest={patchRequest} />
        )}

        {view === "admin" && (
          <AdminView
            restaurant={activeRestaurant}
            state={state}
            metrics={metrics}
            session={adminForCurrentRestaurant}
            addMenuItem={addMenuItem}
            updateRestaurantProfile={updateRestaurantProfile}
            profileForm={profileForm}
            setProfileForm={setProfileForm}
            patchMenu={patchMenu}
            patchTable={patchTable}
            updateOrder={updateOrder}
            patchRequest={patchRequest}
            analytics={analytics}
            printQrPack={printQrPack}
            downloadQr={downloadQr}
          />
        )}
      </main>
    </>
  );
}

function CustomerView(props) {
  const {
    restaurant,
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
          <h2>{restaurant ? restaurant.name : "Restaurant ordering"}</h2>
          <p>{restaurant?.tagline || "Scan the QR code, order from the live menu, request service, and pay from the table."}</p>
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

function KitchenView({ restaurant, orders, requests, updateOrder, patchRequest }) {
  const activeOrders = orders.filter((order) => !["served", "cancelled"].includes(order.status));
  return (
    <section>
      <div className="section-heading"><div><p className="eyebrow">Realtime</p><h2>{restaurant ? `${restaurant.name} Kitchen Queue` : "Kitchen Queue"}</h2></div></div>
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
      <div className="status-actions">{statuses.map((status) => <button key={status} className={order.status === status ? "active" : ""} onClick={() => updateOrder(order.id, { status })}>{title(status)}</button>)}</div>
    </article>
  );
}

function AdminView({ restaurant, state, metrics, session, addMenuItem, updateRestaurantProfile, profileForm, setProfileForm, patchMenu, patchTable, updateOrder, patchRequest, analytics, printQrPack, downloadQr }) {
  const allowed = Boolean(session);
  return (
    <section>
      <div className="section-heading"><div><p className="eyebrow">Back Office</p><h2>{restaurant ? `${restaurant.name} Admin Dashboard` : "Admin Dashboard"}</h2></div></div>
      {!allowed && <div className="empty-state">Login with the selected restaurant's admin account to manage its data.</div>}
      {allowed && (
        <div className="empty-state">
          Onboarding checklist: confirm restaurant details, review starter tables, replace sample menu items, and print the QR codes for each table.
        </div>
      )}
      <div className="metrics-grid">
        <Metric label="Active orders" value={metrics.activeOrders} />
        <Metric label="Paid revenue" value={money.format(metrics.revenue)} />
        <Metric label="Open requests" value={metrics.openRequests} />
        <Metric label="Occupied tables" value={`${metrics.occupiedTables}/${state.tables.length || 0}`} />
      </div>
      <div className="admin-grid">
        <section className="admin-section">
          <h3>Branding</h3>
          <form className="stack-form" onSubmit={updateRestaurantProfile}>
            <input value={profileForm.name} onChange={(event) => setProfileForm({ ...profileForm, name: event.target.value })} placeholder="Restaurant name" disabled={!allowed} />
            <input value={profileForm.tagline} onChange={(event) => setProfileForm({ ...profileForm, tagline: event.target.value })} placeholder="Tagline" disabled={!allowed} />
            <input value={profileForm.logoUrl} onChange={(event) => setProfileForm({ ...profileForm, logoUrl: event.target.value })} placeholder="Logo URL" disabled={!allowed} />
            <div className="color-row">
              <input value={profileForm.cuisine} onChange={(event) => setProfileForm({ ...profileForm, cuisine: event.target.value })} placeholder="Cuisine" disabled={!allowed} />
              <input value={profileForm.city} onChange={(event) => setProfileForm({ ...profileForm, city: event.target.value })} placeholder="City" disabled={!allowed} />
            </div>
            <label>Brand accent<input type="color" value={profileForm.accent} onChange={(event) => setProfileForm({ ...profileForm, accent: event.target.value })} disabled={!allowed} /></label>
            <button className="primary-action" disabled={!allowed}>Save Branding</button>
          </form>
        </section>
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
        <section className="admin-section"><h3>QR Tables</h3><button className="secondary-action" onClick={printQrPack}>Print QR Pack</button><div className="admin-list">{state.tables.map((table) => <TableRow key={table.id} table={table} allowed={allowed} patchTable={patchTable} downloadQr={downloadQr} />)}</div></section>
        <section className="admin-section"><h3>Menu Availability</h3><div className="admin-list">{state.menu.map((item) => <div className="admin-row" key={item.id}><div><strong>{item.name}</strong><span>{item.category} · {money.format(item.price)}</span></div><button className="small-action" disabled={!allowed} onClick={() => patchMenu(item.id, { available: !item.available })}>{item.available ? "Hide" : "Show"}</button></div>)}</div></section>
        <section className="admin-section"><h3>Payments</h3><div className="admin-list">{state.orders.slice(0, 8).map((order) => <div className="admin-row" key={order.id}><div><strong>{order.id} · Table {order.tableNumber}</strong><span>{money.format(order.total)} · {order.paymentMethod}</span></div><div className="row-actions"><span className={`pill ${order.paymentStatus}`}>{order.paymentStatus}</span><button className="small-action" disabled={!allowed} onClick={() => updateOrder(order.id, { paymentStatus: "paid" })}>Paid</button><button className="small-action" disabled={!allowed} onClick={() => updateOrder(order.id, { paymentStatus: "refunded" })}>Refund</button></div></div>)}</div></section>
        <section className="admin-section"><h3>Service Requests</h3><div className="admin-list">{state.serviceRequests.map((request) => <div className="admin-row" key={request.id}><div><strong>{request.id} · Table {request.tableNumber}</strong><span>{title(request.type)} · {request.note}</span></div><button className="small-action" disabled={!allowed} onClick={() => patchRequest(request.id, "done")}>Done</button></div>)}</div></section>
        <section className="admin-section">
          <h3>Analytics</h3>
          <div className="admin-list">
            <div className="admin-row"><div><strong>Total Orders</strong><span>{analytics.totalOrders} in the last 30 days</span></div></div>
            <div className="admin-row"><div><strong>Average ETA</strong><span>{analytics.averageEtaMinutes} minutes</span></div></div>
            <div className="admin-row"><div><strong>Pending Payments</strong><span>{analytics.pendingPayments}</span></div></div>
            <div className="admin-row"><div><strong>Top Items</strong><span>{analytics.topItems.length ? analytics.topItems.map((item) => `${item.name} (${item.quantity})`).join(", ") : "No paid order data yet."}</span></div></div>
            <div className="admin-row"><div><strong>Busiest Tables</strong><span>{analytics.busiestTables.length ? analytics.busiestTables.map((table) => `T${table.tableNumber} (${table.orders})`).join(", ") : "No table trend yet."}</span></div></div>
          </div>
        </section>
      </div>
    </section>
  );
}

function TableRow({ table, allowed, patchTable, downloadQr }) {
  return (
    <div className="table-row">
      <div><strong>Table {table.number}</strong><span>Capacity {table.capacity}</span></div>
      {table.qrCode && <img className="tiny-qr" src={table.qrCode} alt={`QR for table ${table.number}`} />}
      <a className="copy-link" href={table.qrUrl}>{table.qrUrl}</a>
      <button className="small-action" onClick={() => downloadQr(table)}>Download QR</button>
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
