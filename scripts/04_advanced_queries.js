// =====================================================================
//  04_advanced_queries.js — 13 advanced queries for shoppers, warehouse
//  staff and the admin panel.
// =====================================================================

db = db.getSiblingDB("shopDB");
const NOW = new Date("2026-12-20T00:00:00Z"), DAY = 86400000;

function table(rows, cols) {
  if (!rows.length) return print("   (no rows)");
  cols = cols || Object.keys(rows[0]);
  const get = (r, c) => { const v = c.split(".").reduce((o, k) => (o == null ? o : o[k]), r);
    return v == null ? "-" : v instanceof Date ? v.toISOString().slice(0, 10) : Array.isArray(v) ? v.join(", ")
      : typeof v === "number" ? v.toLocaleString("en-US") : String(v); };
  const w = cols.map(c => Math.min(44, Math.max(c.length, ...rows.map(r => get(r, c).length))));
  const fit = (x, n) => (x.length > n ? x.slice(0, n - 1) + "…" : x);
  print("   " + cols.map((c, i) => c.padEnd(w[i])).join(" | "));
  print("   " + w.map(n => "-".repeat(n)).join("-+-"));
  rows.forEach(r => print("   " + cols.map((c, i) => fit(get(r, c), w[i]).padEnd(w[i])).join(" | ")));
}
const Q = (n, t) => print(`\n${"-".repeat(80)}\nQ${n}. ${t}\n${"-".repeat(80)}`);

// ---------------------------------------------------------------------
Q(1, "Electronics (any sub-category) priced 20,000–80,000, rated 4+, best rated first");
table(db.products.find({ categoryPath: "electronics", price: { $gte: 20000, $lte: 80000 }, "rating.avg": { $gte: 4 }, isActive: true },
  { _id: 0, name: 1, categoryId: 1, price: 1, "rating.avg": 1, "rating.count": 1 })
  .sort({ "rating.avg": -1, "rating.count": -1 }).limit(8).toArray(), ["name", "categoryId", "price", "rating.avg", "rating.count"]);

// ---------------------------------------------------------------------
Q(2, "Mobiles with at least 8 GB RAM AND 256 GB storage from Samsung or Xiaomi (attribute pattern + $elemMatch)");
const q2 = { categoryId: "mobiles", brand: { $in: ["Samsung", "Xiaomi"] }, $and: [
  { specs: { $elemMatch: { k: "ram_gb", v: { $gte: 8 } } } },
  { specs: { $elemMatch: { k: "storage_gb", v: { $gte: 256 } } } }] };
table(db.products.find(q2, { _id: 0, name: 1, price: 1, specs: 1 }).limit(6).toArray()
  .map(p => ({ name: p.name, price: p.price, specs: p.specs.map(s => `${s.k}=${s.v}`) })), ["name", "price", "specs"]);
print("   total:", db.products.countDocuments(q2));

// ---------------------------------------------------------------------
Q(3, "Products at or below their reorder level ($expr compares two fields)");
const q3 = { isActive: true, $expr: { $lte: [{ $subtract: ["$stock.onHand", "$stock.reserved"] }, "$stock.reorderLevel"] } };
print("   total:", db.products.countDocuments(q3));
table(db.products.find(q3, { _id: 0, sku: 1, name: 1, "stock.onHand": 1, "stock.reorderLevel": 1 }).sort({ "stock.onHand": 1 }).limit(6).toArray(),
  ["sku", "name", "stock.onHand", "stock.reorderLevel"]);

// ---------------------------------------------------------------------
Q(4, "Products whose price AFTER discount is under PKR 1,000 and discount is at least 20% ($expr arithmetic)");
const q4 = { discountPct: { $gte: 20 }, $expr: { $lt: [{ $multiply: ["$price", { $divide: [{ $subtract: [100, "$discountPct"] }, 100] }] }, 1000] } };
table(db.products.find(q4, { _id: 0, name: 1, price: 1, discountPct: 1 }).limit(6).toArray()
  .map(p => ({ ...p, salePrice: Math.round(p.price * (100 - p.discountPct) / 100) })), ["name", "price", "discountPct", "salePrice"]);
print("   total:", db.products.countDocuments(q4));

// ---------------------------------------------------------------------
Q(5, "Bulk orders: orders with ONE line of 6 or more units ($elemMatch on embedded items)");
const q5 = { items: { $elemMatch: { qty: { $gte: 6 } } } };
print("   total:", db.orders.countDocuments(q5));
table(db.orders.find(q5, { _id: 0, orderNo: 1, "shippingAddress.city": 1, items: { $elemMatch: { qty: { $gte: 6 } } } }).limit(5).toArray()
  .map(o => ({ orderNo: o.orderNo, city: o.shippingAddress.city, line: `${o.items[0].qty} x ${o.items[0].name}` })));

// ---------------------------------------------------------------------
const topSku = db.orders.aggregate([{ $unwind: "$items" }, { $sortByCount: "$items.sku" }, { $limit: 1 }]).toArray()[0]._id;
Q(6, `Delivered orders to Lahore or Karachi in Oct–Nov 2026 that contain the best-selling SKU ${topSku}`);
const q6 = { "items.sku": topSku, status: "Delivered", "shippingAddress.city": { $in: ["Lahore", "Karachi"] },
  placedAt: { $gte: new Date("2026-10-01"), $lt: new Date("2026-12-01") } };
print("   total:", db.orders.countDocuments(q6));
table(db.orders.find(q6, { _id: 0, orderNo: 1, placedAt: 1, "shippingAddress.city": 1, "totals.grandTotal": 1, "customer.name": 1 }).sort({ placedAt: 1 }).limit(5).toArray(),
  ["orderNo", "placedAt", "shippingAddress.city", "customer.name", "totals.grandTotal"]);

// ---------------------------------------------------------------------
Q(7, "Active customers whose DEFAULT address is in Karachi ($elemMatch keeps city and isDefault on the same address)");
const q7 = { isActive: true, addresses: { $elemMatch: { city: "Karachi", isDefault: true } } };
print("   total:", db.customers.countDocuments(q7));
print("   without $elemMatch (wrong — matches a Karachi office + any default):",
  db.customers.countDocuments({ isActive: true, "addresses.city": "Karachi", "addresses.isDefault": true }));

// ---------------------------------------------------------------------
Q(8, "Best-loved products: rating ≥ 4.5 with at least 20 reviews");
table(db.products.find({ "rating.avg": { $gte: 4.5 }, "rating.count": { $gte: 20 } }, { _id: 0, name: 1, brand: 1, rating: 1 })
  .sort({ "rating.count": -1 }).limit(6).toArray(), ["name", "brand", "rating.avg", "rating.count"]);

// ---------------------------------------------------------------------
Q(9, "Active products that have never been reviewed ($size on an embedded array)");
print("   total:", db.products.countDocuments({ isActive: true, recentReviews: { $size: 0 } }));

// ---------------------------------------------------------------------
Q(10, "Pagination: page 2 of laptops (8 per page), cheapest first");
table(db.products.find({ categoryId: "laptops", isActive: true }, { _id: 0, name: 1, price: 1 })
  .sort({ price: 1, _id: 1 }).skip(8).limit(8).toArray());

// ---------------------------------------------------------------------
Q(11, "Stuck orders: still Pending more than 3 days after they were placed");
const q11 = { status: "Pending", placedAt: { $lt: new Date(NOW - 3 * DAY) } };
print("   total:", db.orders.countDocuments(q11));
table(db.orders.find(q11, { _id: 0, orderNo: 1, placedAt: 1, "payment.method": 1, "shippingAddress.city": 1 }).sort({ placedAt: 1 }).limit(5).toArray(),
  ["orderNo", "placedAt", "payment.method", "shippingAddress.city"]);

// ---------------------------------------------------------------------
Q(12, "Search: names containing 'wireless' (case-insensitive $regex)");
table(db.products.find({ name: /wireless/i }, { _id: 0, name: 1, price: 1 }).limit(6).toArray());
print("   total:", db.products.countDocuments({ name: /wireless/i }));

// ---------------------------------------------------------------------
Q(13, "distinct: brands sold in Fashion, and cities that received orders");
print("   fashion brands:", db.products.distinct("brand", { categoryPath: "fashion" }).sort().join(", "));
print("   cities:", db.orders.distinct("shippingAddress.city").sort().join(", "));
