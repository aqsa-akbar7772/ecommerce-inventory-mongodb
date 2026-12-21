// =====================================================================
//  06_indexes_and_explain.js — create indexes and compare query
//  performance with explain("executionStats") BEFORE and AFTER.
//  Also measures two embedding decisions against the alternative.
//  Results → console, collection `perf_results`, results/performance.json
// =====================================================================

db = db.getSiblingDB("shopDB");
const NOW = new Date("2026-12-20T00:00:00Z"), DAY = 86400000;
const RUNS = 9;   // each query is timed 9 times; median reported

const INDEXES = [
  ["orders", { customerId: 1, placedAt: -1 }, "ix_orders_customer_date", "My Orders page (newest first)"],
  ["orders", { status: 1, placedAt: 1, "totals.grandTotal": 1 }, "ix_orders_status_date_total", "Admin order queue + COVERED monthly sales report"],
  ["orders", { "items.productId": 1, placedAt: -1 }, "ix_orders_item_product_date", "Sales history of one product (multikey on embedded items)"],
  ["products", { categoryPath: 1, price: 1 }, "ix_products_category_price", "Category pages sorted by price (multikey on path)"],
  ["products", { "specs.k": 1, "specs.v": 1 }, "ix_products_specs", "Filter by any specification (attribute pattern)"],
  ["products", { name: "text", brand: "text", tags: "text" }, "ix_products_text", "Search box", { weights: { name: 10, brand: 5, tags: 2 } }],
  ["reviews", { productId: 1, createdAt: -1 }, "ix_reviews_product_date", "Reviews tab of a product page"],
  ["stock_movements", { productId: 1, at: -1 }, "ix_movements_product_date", "Stock ledger of one product"]
];
// remove every index except _id and the unique (integrity) ones, so "before" is always a clean baseline
const dropAll = () => ["orders", "products", "reviews", "stock_movements", "customers", "categories"].forEach(c =>
  db[c].getIndexes().filter(i => i.name !== "_id_" && !i.unique).forEach(i => db[c].dropIndex(i.name)));
const createAll = () => INDEXES.forEach(([c, k, n, , o]) => db[c].createIndex(k, Object.assign({ name: n }, o || {})));

// values used by the workload (deterministic: the busiest customer / best-selling product)
const busyCustomer = db.orders.aggregate([{ $sortByCount: "$customerId" }, { $limit: 1 }]).toArray()[0]._id;
const bestProduct = db.orders.aggregate([{ $unwind: "$items" }, { $sortByCount: "$items.productId" }, { $limit: 1 }]).toArray()[0]._id;
const reviewedProduct = db.reviews.aggregate([{ $sortByCount: "$productId" }, { $limit: 1 }]).toArray()[0]._id;

const W = [
  { id: "P1", title: "My orders: busiest customer, newest first", coll: "orders", filter: { customerId: busyCustomer }, sort: { placedAt: -1 } },
  { id: "P2", title: "Admin queue: Pending orders, oldest first", coll: "orders", filter: { status: "Pending" }, sort: { placedAt: 1 } },
  { id: "P3", title: "Orders with best-seller in last 90 days", coll: "orders",
    filter: { "items.productId": bestProduct, placedAt: { $gte: new Date(NOW - 90 * DAY) } }, sort: { placedAt: -1 } },
  { id: "P4", title: "Monthly delivered revenue 2026 (aggregate)", coll: "orders", agg: [
      { $match: { status: "Delivered", placedAt: { $gte: new Date("2026-01-01"), $lt: new Date("2027-01-01") } } },
      { $group: { _id: { $month: "$placedAt" }, revenue: { $sum: "$totals.grandTotal" } } }] },
  { id: "P5", title: "Electronics 20k–80k, cheapest 20", coll: "products",
    filter: { categoryPath: "electronics", price: { $gte: 20000, $lte: 80000 } }, sort: { price: 1 }, limit: 20 },
  { id: "P6", title: "Spec filter: RAM ≥ 8 GB AND storage ≥ 256 GB", coll: "products",
    filter: { $and: [{ specs: { $elemMatch: { k: "ram_gb", v: { $gte: 8 } } } }, { specs: { $elemMatch: { k: "storage_gb", v: { $gte: 256 } } } }] } },
  { id: "P7", title: "Product page: 10 newest reviews", coll: "reviews", filter: { productId: reviewedProduct }, sort: { createdAt: -1 }, limit: 10 },
  { id: "P8", title: "Stock ledger: 20 latest movements of best-seller", coll: "stock_movements",
    filter: { productId: bestProduct }, sort: { at: -1 }, limit: 20 },
  { id: "P9", title: "COVERED: order dates of busiest customer", coll: "orders",
    filter: { customerId: busyCustomer }, proj: { _id: 0, customerId: 1, placedAt: 1 }, sort: { placedAt: -1 } },
  { id: "P10", title: "Search 'wireless earbuds' ($regex → $text)", coll: "products",
    filter: { $and: [{ name: /wireless/i }, { name: /earbuds/i }] }, after: { $text: { $search: "\"wireless earbuds\"" } } }
];

function planOf(p, out = []) {
  if (!p) return out;
  if (p.queryPlan) return planOf(p.queryPlan, out);
  if (p.stage) out.push(p.stage + (p.indexName ? `(${p.indexName})` : ""));
  if (p.inputStage) planOf(p.inputStage, out);
  (p.inputStages || []).forEach(x => planOf(x, out));
  return out;
}
const cursor = (q, phase) => { let c = db[q.coll].find(phase === "after" && q.after ? q.after : q.filter, q.proj || {});
  if (q.sort) c = c.sort(q.sort); if (q.limit) c = c.limit(q.limit); return c; };
function run(q, phase) {
  let plan, st;
  if (q.agg) { const ex = db[q.coll].explain("executionStats").aggregate(q.agg); const c = ex.stages ? ex.stages[0].$cursor : ex;
    plan = c.queryPlanner.winningPlan; st = c.executionStats; }
  else { const ex = cursor(q, phase).explain("executionStats"); plan = ex.queryPlanner.winningPlan; st = ex.executionStats; }
  const ts = [];
  for (let i = 0; i < RUNS; i++) { const t = Date.now(); q.agg ? db[q.coll].aggregate(q.agg).toArray() : cursor(q, phase).toArray(); ts.push(Date.now() - t); }
  ts.sort((a, b) => a - b);
  const stages = planOf(plan);
  return { plan: stages.join(" <- "), collscan: stages.some(s => s.startsWith("COLLSCAN")), nReturned: st.nReturned,
           keysExamined: st.totalKeysExamined, docsExamined: st.totalDocsExamined, ms: ts[Math.floor(RUNS / 2)] };
}

// ---------------------------------------------------------------------
print("1) Removing performance indexes (unique indexes stay) and warming the cache");
dropAll(); ["orders", "products", "reviews", "stock_movements"].forEach(c => db[c].find().itcount());
print("2) Measuring WITHOUT indexes");
const B = {}; W.forEach(q => (B[q.id] = run(q, "before")));
print("3) Creating indexes");
const t0 = Date.now(); createAll(); const buildMs = Date.now() - t0;
INDEXES.forEach(([c, k, n, why]) => print(`   ${(c + "." + n).padEnd(44)} ${JSON.stringify(k).padEnd(44)} ${why}`));
print(`   built in ${buildMs} ms`);
print("4) Measuring WITH indexes");
const A = {}; W.forEach(q => (A[q.id] = run(q, "after")));

// ---------------------------------------------------------------------
print(`\n${"=".repeat(116)}\nRESULTS  (docs/keys from explain("executionStats"); time = median of ${RUNS} runs)\n${"=".repeat(116)}`);
const n = x => x.toLocaleString("en-US");
const rows = W.map(q => [q.id, q.title, n(A[q.id].nReturned), `${n(B[q.id].docsExamined)} -> ${n(A[q.id].docsExamined)}`,
  `${n(B[q.id].keysExamined)} -> ${n(A[q.id].keysExamined)}`, `${B[q.id].ms} -> ${A[q.id].ms} ms`,
  A[q.id].ms ? `${(B[q.id].ms / A[q.id].ms).toFixed(1)}x` : `>${B[q.id].ms}x`]);
const head = ["ID", "Query", "Returned", "Docs examined", "Keys examined", "Time", "Faster"];
const w = head.map((h, i) => Math.max(h.length, ...rows.map(r => r[i].length)));
print(head.map((h, i) => h.padEnd(w[i])).join(" | ")); print(w.map(x => "-".repeat(x)).join("-+-"));
rows.forEach(r => print(r.map((c, i) => c.padEnd(w[i])).join(" | ")));
print("\nPlans (before  =>  after):");
W.forEach(q => print(`  ${q.id.padEnd(4)} ${B[q.id].plan}\n       => ${A[q.id].plan}`));

// ---------------------------------------------------------------------
print(`\n${"=".repeat(70)}\nINDEX SIZE (the storage cost of indexing)\n${"=".repeat(70)}`);
["orders", "products", "reviews", "stock_movements", "customers"].forEach(c => {
  const s = db.runCommand({ collStats: c, scale: 1024 });
  print(`  ${c.padEnd(16)} data ${String(Math.round(s.size)).padStart(6)} KB   indexes ${String(Math.round(s.totalIndexSize)).padStart(6)} KB`);
});

// ---------------------------------------------------------------------
const median = f => { const ts = []; for (let i = 0; i < RUNS; i++) { const t = Date.now(); f(); ts.push(Date.now() - t); } ts.sort((a, b) => a - b); return ts[Math.floor(RUNS / 2)]; };
print(`\n${"=".repeat(70)}\nINDEX TUNING — making the yearly sales report (P4) fast\n${"=".repeat(70)}`);
// P4 reads about half of all orders. With an index on {status, placedAt} only, MongoDB must still
// FETCH ~29,000 documents one by one, which is slower than one sequential collection scan.
// Adding totals.grandTotal to the index lets the report be answered from the index alone.
db.orders.createIndex({ status: 1, placedAt: 1 }, { name: "tmp_status_date_only" });
const p4 = W.find(q => q.id === "P4");
const tune = hint => { const ex = db.orders.explain("executionStats").aggregate(p4.agg, { hint }); const c = ex.stages ? ex.stages[0].$cursor : ex;
  return { plan: planOf(c.queryPlanner.winningPlan).join(" <- "), docs: c.executionStats.totalDocsExamined,
           ms: median(() => db.orders.aggregate(p4.agg, { hint }).toArray()) }; };
const tScan = tune({ $natural: 1 }), tPlain = tune("tmp_status_date_only"), tCover = tune("ix_orders_status_date_total");
db.orders.dropIndex("tmp_status_date_only");
print(`  no index (COLLSCAN)                 : docs ${n(tScan.docs).padStart(6)}  ${String(tScan.ms).padStart(4)} ms`);
print(`  {status, placedAt}                  : docs ${n(tPlain.docs).padStart(6)}  ${String(tPlain.ms).padStart(4)} ms   ${tPlain.plan}`);
print(`  {status, placedAt, grandTotal} used : docs ${n(tCover.docs).padStart(6)}  ${String(tCover.ms).padStart(4)} ms   ${tCover.plan}`);
// The covering index removes all document reads, but the time is spent in $group over 28,706 entries.
// For a report that covers a whole year, the real fix is a pre-computed summary (materialised view):
db.daily_sales.drop();
const tBuild = Date.now();
db.orders.aggregate([{ $match: { status: "Delivered" } },
  { $group: { _id: { $dateTrunc: { date: "$placedAt", unit: "day" } }, revenue: { $sum: "$totals.grandTotal" }, orders: { $sum: 1 } } },
  { $merge: { into: "daily_sales", on: "_id", whenMatched: "replace", whenNotMatched: "insert" } }]);
const summaryBuildMs = Date.now() - tBuild;
const summaryAgg = [{ $match: { _id: { $gte: new Date("2026-01-01"), $lt: new Date("2027-01-01") } } },
  { $group: { _id: { $month: "$_id" }, revenue: { $sum: "$revenue" } } }];
const tSummary = { docs: db.daily_sales.countDocuments({ _id: { $gte: new Date("2026-01-01") } }), ms: median(() => db.daily_sales.aggregate(summaryAgg).toArray()) };
const same = JSON.stringify(db.daily_sales.aggregate(summaryAgg.concat([{ $sort: { _id: 1 } }])).toArray()) ===
             JSON.stringify(db.orders.aggregate(p4.agg.concat([{ $sort: { _id: 1 } }])).toArray());
print(`  daily_sales summary ($merge)        : docs ${n(tSummary.docs).padStart(6)}  ${String(tSummary.ms).padStart(4)} ms   same totals as P4: ${same}`);
print(`  (daily_sales is rebuilt nightly in ${summaryBuildMs} ms; ${db.daily_sales.countDocuments()} days stored)`);

print(`\n${"=".repeat(70)}\nDESIGN TEST 1 — order lines EMBEDDED vs a separate order_items collection\n${"=".repeat(70)}`);
db.exp_order_items.drop();
db.orders.aggregate([{ $unwind: "$items" }, { $project: { _id: 0, orderId: "$_id", productId: "$items.productId", sku: "$items.sku",
  name: "$items.name", unitPrice: "$items.unitPrice", qty: "$items.qty", lineTotal: "$items.lineTotal" } }, { $out: "exp_order_items" }]);
db.exp_order_items.createIndex({ orderId: 1 });
const embMs = median(() => db.orders.find({ status: "Delivered" }).sort({ status: 1, placedAt: -1 }).limit(1000).toArray());
const refMs = median(() => db.orders.aggregate([{ $match: { status: "Delivered" } }, { $sort: { status: 1, placedAt: -1 } }, { $limit: 1000 },
  { $project: { items: 0 } }, { $lookup: { from: "exp_order_items", localField: "_id", foreignField: "orderId", as: "items" } }]).toArray());
const nLines = db.exp_order_items.countDocuments();
print(`  Task: load the 1,000 latest delivered orders with every line item (warehouse dispatch screen).`);
print(`  Embedded items (chosen)          : ${embMs} ms — 1 query`);
print(`  order_items + $lookup            : ${refMs} ms — 1 extra index lookup per order, and ${n(nLines)} extra documents to store`);
db.exp_order_items.drop();

print(`\n${"=".repeat(70)}\nDESIGN TEST 2 — 3 newest reviews EMBEDDED in product (subset pattern) vs $lookup\n${"=".repeat(70)}`);
const pages = db.products.find({ "rating.count": { $gt: 0 } }, { _id: 1 }).sort({ "rating.count": -1 }).limit(300).toArray().map(p => p._id);
const sub = median(() => pages.forEach(id => db.products.findOne({ _id: id })));
const look = median(() => pages.forEach(id => db.products.aggregate([{ $match: { _id: id } }, { $project: { recentReviews: 0 } },
  { $lookup: { from: "reviews", localField: "_id", foreignField: "productId", as: "recentReviews",
      pipeline: [{ $sort: { createdAt: -1 } }, { $limit: 3 }] } }]).toArray()));
const maxRev = db.products.find({}, { "rating.count": 1 }).sort({ "rating.count": -1 }).limit(1).toArray()[0].rating.count;
print(`  Task: open the 300 most-reviewed product pages one after another (up to ${maxRev} reviews each):`);
print(`  recentReviews embedded (chosen)  : ${sub} ms for 300 pages — 1 read per page`);
print(`  $lookup into reviews             : ${look} ms for 300 pages — a second collection read on every page view`);
print("  All reviews stay in `reviews` (unbounded); only 3 are copied, so the product document stays small.");

// ---------------------------------------------------------------------
db.perf_results.drop();
db.perf_results.insertMany(W.map(q => ({ _id: q.id, title: q.title, before: B[q.id], after: A[q.id] })));
db.perf_results.insertOne({ _id: "design", embMs, refMs, nLines, sub, look, maxRev, buildMs, tScan, tPlain, tCover, tSummary, summaryBuildMs, summarySame: same });
try { const fs = require("fs"); if (fs.existsSync("results"))
  fs.writeFileSync("results/performance.json", JSON.stringify({ workload: W.map(q => ({ id: q.id, title: q.title })), before: B, after: A,
    design: { embMs, refMs, nLines, sub, look, maxRev }, tuning: { tScan, tPlain, tCover, tSummary, summaryBuildMs }, buildMs, indexes: INDEXES.map(([c, k, n, why]) => ({ c, k, n, why })) }, null, 2)); } catch (e) {}
print("\nSaved to perf_results (and results/performance.json when run from the project folder).");
