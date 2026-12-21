// =====================================================================
//  07_testing.js — 40 automated tests
//   DUP  duplicate records          INV  invalid data
//   MIS  missing fields             INT  data integrity / consistency
//   PRF  query performance
//  A rejection test only passes with the EXACT expected error code:
//  11000 = duplicate key, 121 = document failed validation.
//  Run after 01–06. Results → console + results/test_results.json
// =====================================================================

db = db.getSiblingDB("shopDB");
const NOW = new Date("2026-12-20T00:00:00Z");
const out = [];
const code = e => e.code ?? e.writeErrors?.[0]?.code ?? e.errInfo?.code ?? null;
function rejects(id, group, what, expected, fn) {
  let got, ok = false;
  try { fn(); got = "accepted"; } catch (e) { got = `rejected ${code(e)}`; ok = code(e) === expected; }
  out.push({ id, group, what, expected: `rejected ${expected}`, got, ok });
}
function check(id, group, what, expected, fn) {
  let got, ok = false;
  try { const r = fn(); ok = r[0]; got = r[1]; } catch (e) { got = "error: " + e.message; }
  out.push({ id, group, what, expected, got, ok });
}

// ---------- valid templates (each test breaks ONE rule) ----------
const P = db.products.findOne({ sku: { $regex: /^SKU-[A-Z]{2}-1/ } });
const C = db.customers.findOne({ email: { $not: /^test/ } });
const O = db.orders.findOne({ status: "Delivered" });
const RV = db.reviews.findOne({});
const goodCustomer = (x = {}) => Object.assign({ name: "Test Buyer", email: "test.buyer@mail.pk", phone: "0300-1234567",
  addresses: [{ label: "Home", line1: "House 1, Street 1, Gulberg", city: "Lahore", province: "Punjab", postalCode: "54000", isDefault: true }],
  tier: "Bronze", isActive: true, createdAt: NOW }, x);
const goodProduct = (x = {}) => Object.assign({ sku: "SKU-TS-00001", name: "Test Product", brand: "Test", categoryId: "audio",
  categoryPath: ["electronics", "audio"], price: 1000, discountPct: 0, specs: [], tags: ["test"],
  stock: { onHand: 10, reserved: 0, reorderLevel: 2 }, rating: { avg: 0, count: 0 }, recentReviews: [], isActive: true, createdAt: NOW }, x);
const line = (unitPrice, qty, lineTotal) => ({ productId: P._id, sku: P.sku, name: P.name, categoryId: P.categoryId, unitPrice, qty,
  lineTotal: lineTotal ?? unitPrice * qty });
const goodOrder = (x = {}) => Object.assign({ orderNo: "ORD-2099-000001", customerId: C._id, customer: { name: C.name, email: C.email },
  items: [line(500, 2)], totals: { subtotal: 1000, discount: 0, shippingFee: 250, grandTotal: 1250 },
  shippingAddress: { line1: "House 1, Street 1, Gulberg", city: "Lahore", province: "Punjab" },
  payment: { method: "COD", status: "Pending" }, status: "Pending", placedAt: NOW, updatedAt: NOW }, x);
const clean = () => { db.customers.deleteMany({ email: /^test/ }); db.products.deleteMany({ sku: /^SKU-TS-/ });
  db.orders.deleteMany({ orderNo: /^ORD-2099-/ }); db.stock_movements.deleteMany({ sku: /^SKU-TS-/ }); };
clean();

// =====================================================================
const DUP = "Duplicate";
rejects("T01", DUP, "Customer registers with an email that exists", 11000, () => db.customers.insertOne(goodCustomer({ email: C.email })));
rejects("T02", DUP, "Second product with an existing SKU", 11000, () => db.products.insertOne(goodProduct({ sku: P.sku })));
rejects("T03", DUP, "Two orders with the same order number", 11000, () => db.orders.insertOne(goodOrder({ orderNo: O.orderNo })));
rejects("T04", DUP, "Customer reviews the same product twice", 11000, () => db.reviews.insertOne({ productId: RV.productId, customerId: RV.customerId,
  rating: 5, verifiedPurchase: true, createdAt: NOW }));
rejects("T05", DUP, "Same tag twice in a product's tags", 121, () => db.products.insertOne(goodProduct({ tags: ["sale", "sale"] })));
check("T06", DUP, "$addToSet with existing tags adds nothing", "tags unchanged", () => {
  const b = db.products.findOne({ _id: P._id }).tags.length;
  db.products.updateOne({ _id: P._id }, { $addToSet: { tags: { $each: P.tags } } });
  const a = db.products.findOne({ _id: P._id }).tags.length; return [a === b, `${b} -> ${a}`]; });

// =====================================================================
const INV = "Invalid data";
rejects("T07", INV, "Email 'ali@mail' (no domain ending)", 121, () => db.customers.insertOne(goodCustomer({ email: "ali@mail" })));
rejects("T08", INV, "Phone '+92 300 1234567' (wrong format)", 121, () => db.customers.insertOne(goodCustomer({ phone: "+92 300 1234567" })));
rejects("T09", INV, "Price 0", 121, () => db.products.insertOne(goodProduct({ price: 0 })));
rejects("T10", INV, "Discount 95% (max 70%)", 121, () => db.products.insertOne(goodProduct({ discountPct: 95 })));
rejects("T11", INV, "Price as text '1500'", 121, () => db.products.insertOne(goodProduct({ price: "1500" })));
rejects("T12", INV, "Reserved stock greater than stock on hand ($expr)", 121,
  () => db.products.insertOne(goodProduct({ stock: { onHand: 2, reserved: 5, reorderLevel: 1 } })));
rejects("T13", INV, "Overselling: update that makes stock negative", 121,
  () => db.products.updateOne({ _id: P._id }, { $inc: { "stock.onHand": -(P.stock.onHand + 1) } }));
rejects("T14", INV, "Order line where lineTotal ≠ unitPrice × qty ($expr + $map)", 121,
  () => db.orders.insertOne(goodOrder({ items: [line(500, 2, 900)], totals: { subtotal: 900, discount: 0, shippingFee: 250, grandTotal: 1150 } })));
rejects("T15", INV, "Subtotal ≠ sum of lines", 121,
  () => db.orders.insertOne(goodOrder({ totals: { subtotal: 1200, discount: 0, shippingFee: 250, grandTotal: 1450 } })));
rejects("T16", INV, "grandTotal ≠ subtotal − discount + shipping", 121,
  () => db.orders.insertOne(goodOrder({ totals: { subtotal: 1000, discount: 0, shippingFee: 250, grandTotal: 999 } })));
rejects("T17", INV, "Discount larger than the subtotal", 121,
  () => db.orders.insertOne(goodOrder({ totals: { subtotal: 1000, discount: 1500, shippingFee: 750, grandTotal: 250 } })));
rejects("T18", INV, "Quantity 0 in an order line", 121,
  () => db.orders.insertOne(goodOrder({ items: [line(500, 0)], totals: { subtotal: 0, discount: 0, shippingFee: 250, grandTotal: 250 } })));
rejects("T19", INV, "Payment method 'Bitcoin'", 121, () => db.orders.insertOne(goodOrder({ payment: { method: "Bitcoin", status: "Pending" } })));
rejects("T20", INV, "Order status 'Lost'", 121, () => db.orders.updateOne({ _id: O._id }, { $set: { status: "Lost" } }));
rejects("T21", INV, "Review with 6 stars", 121, () => db.reviews.insertOne({ productId: P._id, customerId: C._id, rating: 6, verifiedPurchase: true, createdAt: NOW }));
rejects("T22", INV, "Stock movement OUT with a positive quantity ($expr)", 121,
  () => db.stock_movements.insertOne({ productId: P._id, sku: P.sku, type: "OUT", qty: 5, at: NOW }));
rejects("T23", INV, "Sixth address for a customer (max 5)", 121, () => db.customers.insertOne(goodCustomer({
  addresses: Array(6).fill(goodCustomer().addresses[0]) })));

// =====================================================================
const MIS = "Missing fields";
rejects("T24", MIS, "Order with no items (empty array)", 121,
  () => db.orders.insertOne(goodOrder({ items: [], totals: { subtotal: 0, discount: 0, shippingFee: 250, grandTotal: 250 } })));
rejects("T25", MIS, "Product without a SKU", 121, () => { const p = goodProduct(); delete p.sku; db.products.insertOne(p); });
rejects("T26", MIS, "Customer without an email", 121, () => { const c = goodCustomer(); delete c.email; db.customers.insertOne(c); });
rejects("T27", MIS, "Order without a shipping address", 121, () => { const o = goodOrder(); delete o.shippingAddress; db.orders.insertOne(o); });
rejects("T28", MIS, "$unset the price of an existing product", 121, () => db.products.updateOne({ _id: P._id }, { $unset: { price: "" } }));
check("T29", MIS, "POSITIVE CONTROL: a fully valid order is accepted", "inserted", () => {
  const r = db.orders.insertOne(goodOrder()); return [!!r.insertedId, r.insertedId ? "inserted" : "not inserted"]; });

// =====================================================================
const INT = "Integrity";
const orphans = (coll, field, target, unwind) => db[coll].aggregate([...(unwind ? [{ $unwind: unwind }] : []),
  { $lookup: { from: target, localField: field, foreignField: "_id", as: "x", pipeline: [{ $project: { _id: 1 } }] } },
  { $match: { x: { $size: 0 } } }, { $count: "n" }]).toArray()[0]?.n ?? 0;
check("T30", INT, "Every order belongs to an existing customer", "0 orphans", () => { const k = orphans("orders", "customerId", "customers"); return [k === 0, `${k} orphans`]; });
check("T31", INT, "Every order line points to an existing product", "0 orphans", () => { const k = orphans("orders", "items.productId", "products", "$items"); return [k === 0, `${k} orphans`]; });
check("T32", INT, "Stock on hand = sum of the stock ledger, for every product", "0 mismatches", () => {
  const k = db.products.aggregate([{ $lookup: { from: "stock_movements", localField: "_id", foreignField: "productId", as: "m",
    pipeline: [{ $group: { _id: null, s: { $sum: "$qty" } } }] } },
    { $match: { $expr: { $ne: ["$stock.onHand", { $ifNull: [{ $first: "$m.s" }, 0] }] } } }, { $count: "n" }]).toArray()[0]?.n ?? 0;
  return [k === 0, `${k} mismatches`]; });
check("T33", INT, "rating.count and rating.avg match the reviews collection", "0 mismatches", () => {
  const k = db.products.aggregate([{ $lookup: { from: "reviews", localField: "_id", foreignField: "productId", as: "r",
    pipeline: [{ $group: { _id: null, n: { $sum: 1 }, avg: { $avg: "$rating" } } }] } },
    { $match: { $expr: { $or: [{ $ne: ["$rating.count", { $ifNull: [{ $first: "$r.n" }, 0] }] },
      { $gt: [{ $abs: { $subtract: ["$rating.avg", { $ifNull: [{ $first: "$r.avg" }, 0] }] } }, 0.01] }] } } }, { $count: "n" }]).toArray()[0]?.n ?? 0;
  return [k === 0, `${k} mismatches`]; });
check("T34", INT, "Delivered orders have deliveredAt after placedAt", "0 bad orders", () => {
  const k = db.orders.countDocuments({ status: "Delivered", $or: [{ deliveredAt: { $exists: false } }, { $expr: { $lt: ["$deliveredAt", "$placedAt"] } }] });
  return [k === 0, `${k} bad orders`]; });

// =====================================================================
const PRF = "Performance";
const perf = db.perf_results.find({ _id: /^P/ }).toArray();
check("T35", PRF, "No workload query uses COLLSCAN after indexing", "0 of 10", () => {
  const bad = perf.filter(p => p.after.collscan).map(p => p._id); return [perf.length === 10 && !bad.length, `${bad.length} of ${perf.length}`]; });
check("T36", PRF, "Covered query P9 reads 0 documents", "0 docs", () => { const p = perf.find(x => x._id === "P9"); return [p.after.docsExamined === 0, `${p.after.docsExamined} docs`]; });
check("T37", PRF, "Documents examined by the workload fall by > 80%", "> 80% less", () => {
  const b = perf.reduce((a, p) => a + p.before.docsExamined, 0), a = perf.reduce((x, p) => x + p.after.docsExamined, 0);
  return [(1 - a / b) > 0.8, `${b.toLocaleString()} -> ${a.toLocaleString()} (-${((1 - a / b) * 100).toFixed(1)}%)`]; });
check("T38", PRF, "Daily summary answers the yearly report faster with the same totals", "faster & equal", () => {
  const d = db.perf_results.findOne({ _id: "design" });
  return [d.tSummary.ms < d.tScan.ms && d.summarySame === true, `${d.tScan.ms} -> ${d.tSummary.ms} ms, equal=${d.summarySame}`]; });
check("T39", PRF, "LIVE explain: 'my orders' uses ix_orders_customer_date", "IXSCAN", () => {
  const w = JSON.stringify(db.orders.find({ customerId: C._id }).sort({ placedAt: -1 }).explain().queryPlanner.winningPlan);
  return [w.includes("ix_orders_customer_date"), w.includes("IXSCAN") ? "IXSCAN" : "COLLSCAN"]; });
check("T40", PRF, "LIVE: stock ledger with index vs forced COLLSCAN", "index faster", () => {
  const t = h => { const ts = []; for (let i = 0; i < 5; i++) { const s = Date.now(); db.stock_movements.find({ productId: P._id }).sort({ at: -1 }).limit(20).hint(h).toArray(); ts.push(Date.now() - s); } return ts.sort((a, b) => a - b)[2]; };
  const scan = t({ $natural: 1 }), ix = t("ix_movements_product_date"); return [ix < scan, `${scan} ms vs ${ix} ms`]; });

clean();

// =====================================================================
const cols = [["id", 4], ["group", 14], ["what", 60], ["expected", 18], ["got", 28]];
print(cols.map(([c, w]) => c.toUpperCase().padEnd(w)).join(" ") + " RESULT");
print(cols.map(([, w]) => "-".repeat(w)).join(" ") + " ------");
out.forEach(r => print(cols.map(([c, w]) => { const v = String(r[c]); return (v.length > w ? v.slice(0, w - 1) + "…" : v).padEnd(w); }).join(" ") + " " + (r.ok ? "PASS" : "FAIL")));
const pass = out.filter(r => r.ok).length;
print(`\n${pass} / ${out.length} passed`);
const g = {}; out.forEach(r => { g[r.group] = g[r.group] || [0, 0]; g[r.group][1]++; if (r.ok) g[r.group][0]++; });
Object.entries(g).forEach(([k, [a, b]]) => print(`  ${k.padEnd(15)} ${a}/${b}`));
try { const fs = require("fs"); if (fs.existsSync("results")) fs.writeFileSync("results/test_results.json", JSON.stringify(out, null, 2)); } catch (e) {}
