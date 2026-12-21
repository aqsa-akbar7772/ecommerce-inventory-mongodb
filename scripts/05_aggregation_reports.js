// =====================================================================
//  05_aggregation_reports.js — 10 business reports for the shop owner
//  Stages: $match $group $project $unwind $lookup $facet $bucket $switch
//          $setWindowFields $dateTrunc $dateDiff $merge
// =====================================================================

db = db.getSiblingDB("shopDB");
const NOW = new Date("2026-12-20T00:00:00Z"), DAY = 86400000;

function table(rows, cols) {
  if (!rows.length) return print("   (no rows)");
  cols = cols || Object.keys(rows[0]);
  const get = (r, c) => { const v = r[c];
    return v == null ? "-" : v instanceof Date ? v.toISOString().slice(0, 10) : Array.isArray(v) ? v.join(", ")
      : typeof v === "number" ? (Number.isInteger(v) ? v.toLocaleString("en-US") : v.toFixed(1)) : String(v); };
  const w = cols.map(c => Math.min(40, Math.max(c.length, ...rows.map(r => get(r, c).length))));
  const fit = (x, n) => (x.length > n ? x.slice(0, n - 1) + "…" : x);
  print("   " + cols.map((c, i) => c.padEnd(w[i])).join(" | "));
  print("   " + w.map(n => "-".repeat(n)).join("-+-"));
  rows.forEach(r => print("   " + cols.map((c, i) => fit(get(r, c), w[i]).padEnd(w[i])).join(" | ")));
}
const R = (n, t) => print(`\n${"=".repeat(84)}\nREPORT ${n}: ${t}\n${"=".repeat(84)}`);
const pct = (a, b) => ({ $round: [{ $multiply: [{ $divide: [a, b] }, 100] }, 1] });

// ---------------------------------------------------------------------
R(1, "Monthly sales 2026 (delivered orders): revenue, orders, average order value, growth");
table(db.orders.aggregate([
  { $match: { status: "Delivered", placedAt: { $gte: new Date("2025-12-01"), $lt: new Date("2026-12-01") } } },
  { $group: { _id: { $dateTrunc: { date: "$placedAt", unit: "month" } }, revenue: { $sum: "$totals.grandTotal" }, orders: { $sum: 1 } } },
  { $setWindowFields: { sortBy: { _id: 1 }, output: { prevRevenue: { $shift: { output: "$revenue", by: -1 } } } } },
  { $match: { _id: { $gte: new Date("2026-01-01") } } },
  { $project: { _id: 0, month: { $dateToString: { date: "$_id", format: "%Y-%m" } }, orders: 1, revenue: 1,
      avgOrderValue: { $round: [{ $divide: ["$revenue", "$orders"] }, 0] },
      "growth%": pct({ $subtract: ["$revenue", "$prevRevenue"] }, "$prevRevenue") } }
]).toArray(), ["month", "orders", "revenue", "avgOrderValue", "growth%"]);

// ---------------------------------------------------------------------
R(2, "Top 10 products by revenue in 2026 ($unwind the embedded order lines)");
table(db.orders.aggregate([
  { $match: { status: "Delivered", placedAt: { $gte: new Date("2026-01-01") } } },
  { $unwind: "$items" },
  { $group: { _id: "$items.sku", name: { $first: "$items.name" }, unitsSold: { $sum: "$items.qty" }, revenue: { $sum: "$items.lineTotal" } } },
  { $sort: { revenue: -1 } }, { $limit: 10 },
  { $project: { _id: 0, sku: "$_id", name: 1, unitsSold: 1, revenue: 1 } }
]).toArray(), ["sku", "name", "unitsSold", "revenue"]);

// ---------------------------------------------------------------------
R(3, "Revenue by top-level category, 2025 vs 2026 ($lookup to the category tree)");
table(db.orders.aggregate([
  { $match: { status: "Delivered" } },
  { $unwind: "$items" },
  { $group: { _id: { cat: "$items.categoryId", y: { $year: "$placedAt" } }, revenue: { $sum: "$items.lineTotal" } } },
  { $lookup: { from: "categories", localField: "_id.cat", foreignField: "_id", as: "c" } },
  { $group: { _id: { $first: { $first: "$c.ancestors" } },
      r2025: { $sum: { $cond: [{ $eq: ["$_id.y", 2025] }, "$revenue", 0] } },
      r2026: { $sum: { $cond: [{ $eq: ["$_id.y", 2026] }, "$revenue", 0] } } } },
  { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "top" } },
  { $project: { _id: 0, category: { $first: "$top.name" }, revenue2025: "$r2025", revenue2026: "$r2026",
      "change%": pct({ $subtract: ["$r2026", "$r2025"] }, "$r2025"),
      "share2026%": "$r2026" } },
  { $sort: { revenue2026: -1 } }
]).toArray().map((r, _, all) => { const tot = all.reduce((a, x) => a + x.revenue2026, 0);
  r["share2026%"] = Math.round(r.revenue2026 / tot * 1000) / 10; return r; }),
  ["category", "revenue2025", "revenue2026", "change%", "share2026%"]);

// ---------------------------------------------------------------------
R(4, "Payment methods: share of orders, cancellation rate and average basket");
table(db.orders.aggregate([
  { $group: { _id: "$payment.method", orders: { $sum: 1 },
      cancelled: { $sum: { $cond: [{ $eq: ["$status", "Cancelled"] }, 1, 0] } },
      returned: { $sum: { $cond: [{ $eq: ["$status", "Returned"] }, 1, 0] } },
      avgBasket: { $avg: "$totals.grandTotal" } } },
  { $setWindowFields: { output: { all: { $sum: "$orders", window: { documents: ["unbounded", "unbounded"] } } } } },
  { $project: { _id: 0, method: "$_id", orders: 1, "share%": pct("$orders", "$all"), "cancelled%": pct("$cancelled", "$orders"),
      "returned%": pct("$returned", "$orders"), avgBasket: { $round: ["$avgBasket", 0] } } },
  { $sort: { orders: -1 } }
]).toArray(), ["method", "orders", "share%", "cancelled%", "returned%", "avgBasket"]);

// ---------------------------------------------------------------------
R(5, "Sales by city with average delivery time ($dateDiff)");
table(db.orders.aggregate([
  { $match: { status: "Delivered" } },
  { $group: { _id: "$shippingAddress.city", orders: { $sum: 1 }, revenue: { $sum: "$totals.grandTotal" },
      avgDeliveryDays: { $avg: { $dateDiff: { startDate: "$placedAt", endDate: "$deliveredAt", unit: "hour" } } } } },
  { $project: { _id: 0, city: "$_id", orders: 1, revenue: 1, avgDeliveryDays: { $round: [{ $divide: ["$avgDeliveryDays", 24] }, 1] } } },
  { $sort: { revenue: -1 } }
]).toArray(), ["city", "orders", "revenue", "avgDeliveryDays"]);

// ---------------------------------------------------------------------
R(6, "Customer segments (Recency, Frequency, Monetary) → saved with $merge into customer_segments");
db.orders.aggregate([
  { $match: { status: "Delivered" } },
  { $group: { _id: "$customerId", lastOrder: { $max: "$placedAt" }, orders: { $sum: 1 }, spent: { $sum: "$totals.grandTotal" } } },
  { $addFields: { daysSinceLast: { $dateDiff: { startDate: "$lastOrder", endDate: NOW, unit: "day" } } } },
  { $addFields: { segment: { $switch: { branches: [
      { case: { $and: [{ $lte: ["$daysSinceLast", 60] }, { $gte: ["$orders", 8] }] }, then: "Champion" },
      { case: { $and: [{ $lte: ["$daysSinceLast", 120] }, { $gte: ["$orders", 4] }] }, then: "Loyal" },
      { case: { $and: [{ $gt: ["$daysSinceLast", 120] }, { $gte: ["$orders", 4] }] }, then: "At risk" },
      { case: { $lte: ["$daysSinceLast", 90] }, then: "Recent" } ], default: "Inactive" } } } },
  { $merge: { into: "customer_segments", on: "_id", whenMatched: "replace", whenNotMatched: "insert" } }
]);
table(db.customer_segments.aggregate([
  { $group: { _id: "$segment", customers: { $sum: 1 }, avgOrders: { $avg: "$orders" }, avgSpent: { $avg: "$spent" }, totalSpent: { $sum: "$spent" } } },
  { $project: { _id: 0, segment: "$_id", customers: 1, avgOrders: { $round: ["$avgOrders", 1] }, avgSpent: { $round: ["$avgSpent", 0] }, totalSpent: 1 } },
  { $sort: { totalSpent: -1 } }
]).toArray(), ["segment", "customers", "avgOrders", "avgSpent", "totalSpent"]);
print(`   customer_segments holds ${db.customer_segments.countDocuments()} customers; marketing can query it directly.`);

// ---------------------------------------------------------------------
R(7, "Reorder report: stock left vs sales speed over the last 30 days");
table(db.orders.aggregate([
  { $match: { status: { $ne: "Cancelled" }, placedAt: { $gte: new Date(NOW - 30 * DAY) } } },
  { $unwind: "$items" },
  { $group: { _id: "$items.productId", sold30d: { $sum: "$items.qty" } } },
  { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "p",
      pipeline: [{ $project: { sku: 1, name: 1, "stock.onHand": 1, "stock.reorderLevel": 1 } }] } },
  { $unwind: "$p" },
  { $project: { _id: 0, sku: "$p.sku", name: "$p.name", onHand: "$p.stock.onHand", sold30d: 1,
      daysOfStockLeft: { $round: [{ $divide: ["$p.stock.onHand", { $divide: ["$sold30d", 30] }] }, 1] } } },
  { $match: { daysOfStockLeft: { $lt: 14 } } },
  { $facet: {
      outOfStock: [{ $match: { onHand: 0 } }, { $count: "n" }],
      runningLow: [{ $match: { onHand: { $gt: 0 } } }, { $sort: { daysOfStockLeft: 1, sold30d: -1 } }, { $limit: 10 }] } }
]).toArray().map(r => { print(`   ${r.outOfStock[0]?.n ?? 0} products sold in the last 30 days are already OUT of stock (order now).`);
  print("   Still in stock but will run out within 14 days:"); return r.runningLow; })[0], ["sku", "name", "onHand", "sold30d", "daysOfStockLeft"]);

// ---------------------------------------------------------------------
R(8, "Review quality by category: average stars and share of 1–2 star reviews");
table(db.reviews.aggregate([
  { $lookup: { from: "products", localField: "productId", foreignField: "_id", as: "p", pipeline: [{ $project: { categoryId: 1 } }] } },
  { $group: { _id: { $first: "$p.categoryId" }, reviews: { $sum: 1 }, avgStars: { $avg: "$rating" },
      negative: { $sum: { $cond: [{ $lte: ["$rating", 2] }, 1, 0] } } } },
  { $project: { _id: 0, category: "$_id", reviews: 1, avgStars: { $round: ["$avgStars", 2] }, "negative%": pct("$negative", "$reviews") } },
  { $sort: { avgStars: 1 } }, { $limit: 8 }
]).toArray(), ["category", "reviews", "avgStars", "negative%"]);

// ---------------------------------------------------------------------
R(9, "Price bands of the active catalogue — $bucket");
const bounds = [0, 1000, 5000, 20000, 50000, 150000];
table(db.products.aggregate([
  { $match: { isActive: true } },
  { $bucket: { groupBy: "$price", boundaries: bounds, default: "150k+", output: { products: { $sum: 1 }, avgDiscount: { $avg: "$discountPct" } } } }
]).toArray().map(b => { const i = bounds.indexOf(b._id);
  return { priceBand: i < 0 ? "150,000 +" : `${bounds[i].toLocaleString()} – ${bounds[i + 1].toLocaleString()}`, products: b.products,
           avgDiscountPct: Math.round(b.avgDiscount * 10) / 10 }; }));

// ---------------------------------------------------------------------
R(10, "Admin dashboard (last 30 days) in ONE query — $facet");
const d = db.orders.aggregate([
  { $match: { placedAt: { $gte: new Date(NOW - 30 * DAY) } } },
  { $facet: {
      kpis: [{ $group: { _id: null, orders: { $sum: 1 }, revenue: { $sum: { $cond: [{ $eq: ["$status", "Delivered"] }, "$totals.grandTotal", 0] } },
                         customers: { $addToSet: "$customerId" } } },
             { $project: { _id: 0, orders: 1, revenue: 1, customers: { $size: "$customers" } } }],
      byStatus: [{ $sortByCount: "$status" }],
      topCities: [{ $sortByCount: "$shippingAddress.city" }, { $limit: 3 }],
      couponUse: [{ $group: { _id: { $cond: [{ $ifNull: ["$coupon", false] }, "with coupon", "no coupon"] }, n: { $sum: 1 } } }]
  } }
]).toArray()[0];
const inv = db.products.aggregate([{ $match: { isActive: true } },
  { $group: { _id: null, units: { $sum: "$stock.onHand" }, value: { $sum: { $multiply: ["$stock.onHand", "$price"] } },
              outOfStock: { $sum: { $cond: [{ $eq: ["$stock.onHand", 0] }, 1, 0] } } } }]).toArray()[0];
print(`   Orders: ${d.kpis[0].orders.toLocaleString()} | delivered revenue: PKR ${d.kpis[0].revenue.toLocaleString()} | unique customers: ${d.kpis[0].customers.toLocaleString()}`);
print("   By status:  " + d.byStatus.map(x => `${x._id} ${x.count}`).join(" | "));
print("   Top cities: " + d.topCities.map(x => `${x._id} ${x.count}`).join(" | "));
print("   Coupons:    " + d.couponUse.map(x => `${x._id} ${x.n}`).join(" | "));
print(`   Inventory:  ${inv.units.toLocaleString()} units worth PKR ${inv.value.toLocaleString()} at list price; ${inv.outOfStock} products out of stock`);
