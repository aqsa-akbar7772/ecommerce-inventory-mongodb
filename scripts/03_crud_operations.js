// =====================================================================
//  03_crud_operations.js — Create / Read / Update / Delete
//  Real shop operations: register, add address, add product, place order
//  (with safe stock deduction), ship, cancel, review, price change, delete.
//  Uses demo records that are removed and re-created on every run.
//  On a replica set, multi-collection operations run in a transaction.
// =====================================================================

db = db.getSiblingDB("shopDB");
const NOW = new Date();
const title = t => print(`\n${"#".repeat(72)}\n# ${t}\n${"#".repeat(72)}`);
const step = (t, x) => { print(`\n>> ${t}`); if (x !== undefined) printjson(x); };

const replica = (() => { try { return !!db.hello().setName; } catch (e) { return false; } })();
print(replica ? "Replica set: transactions are used." : "Standalone server: multi-step operations run in order with manual rollback.");
function tx(fn) {
  if (!replica) return fn(db);
  const session = db.getMongo().startSession();
  try { session.startTransaction(); const r = fn(session.getDatabase("shopDB")); session.commitTransaction(); return r; }
  catch (e) { session.abortTransaction(); throw e; } finally { session.endSession(); }
}

// ---------- clean up the previous demo run ----------
const DEMO_EMAIL = "ayesha.siddiqui.demo@mail.pk", DEMO_SKU = "SKU-EL-99001", DEMO_SKU2 = "SKU-BS-99002";
const oldCust = db.customers.findOne({ email: DEMO_EMAIL });
if (oldCust) { db.orders.deleteMany({ customerId: oldCust._id }); db.reviews.deleteMany({ customerId: oldCust._id }); db.customers.deleteOne({ _id: oldCust._id }); }
const oldProd = db.products.find({ sku: { $in: [DEMO_SKU, DEMO_SKU2] } }).toArray().map(p => p._id);
db.stock_movements.deleteMany({ productId: { $in: oldProd } }); db.reviews.deleteMany({ productId: { $in: oldProd } });
db.products.deleteMany({ _id: { $in: oldProd } });
db.categories.deleteOne({ _id: "gaming" });

// =====================================================================
title("CREATE");
// =====================================================================
const custId = db.customers.insertOne({
  name: "Ayesha Siddiqui", email: DEMO_EMAIL, phone: "0321-5566778",
  addresses: [{ label: "Home", line1: "House 12, Street 4, Peoples Colony", city: "Faisalabad", province: "Punjab", postalCode: "38000", isDefault: true }],
  tier: "Bronze", isActive: true, createdAt: NOW
}).insertedId;
step("insertOne customer", custId);

// a new product always comes with its opening-stock movement
function addProduct(doc, openingQty) {
  return tx(t => {
    const id = t.products.insertOne(Object.assign({ stock: { onHand: openingQty, reserved: 0, reorderLevel: 10 },
      rating: { avg: 0, count: 0 }, recentReviews: [], isActive: true, createdAt: NOW }, doc)).insertedId;
    t.stock_movements.insertOne({ productId: id, sku: doc.sku, type: "IN", qty: openingQty, ref: "OPENING", note: "Opening stock", at: NOW });
    return id;
  });
}
const earbudsId = addProduct({ sku: DEMO_SKU, name: "Audionic Airbud 550 Wireless Earbuds", brand: "Audionic", categoryId: "audio",
  categoryPath: ["electronics", "audio"], price: 6500, discountPct: 10,
  specs: [{ k: "battery_hours", v: 30 }, { k: "color", v: "Black" }, { k: "wireless", v: "yes" }], tags: ["audio", "electronics", "audionic"] }, 5);
const notebookId = addProduct({ sku: DEMO_SKU2, name: "Dollar Notebook Pack of 5", brand: "Dollar", categoryId: "stationery",
  categoryPath: ["books-stationery", "stationery"], price: 900, discountPct: 0, specs: [{ k: "pack_of", v: 5 }], tags: ["stationery"] }, 50);
step("addProduct x2 (product + opening stock movement)", [earbudsId, notebookId]);

// PLACE ORDER — each stock deduction is a single atomic update that only
// succeeds if enough stock is left ({"stock.onHand": {$gte: qty}}), so two
// customers can never buy the last unit at the same time.
function placeOrder(customerId, lines, method, coupon) {
  return tx(t => {
    const cust = t.customers.findOne({ _id: customerId, isActive: true });
    if (!cust) throw new Error("Customer not found");
    const addr = cust.addresses.find(a => a.isDefault);
    const done = [];                       // for manual rollback on a standalone server
    try {
      const items = lines.map(({ sku, qty }) => {
        const p = t.products.findOneAndUpdate(
          { sku, isActive: true, "stock.onHand": { $gte: qty } },
          { $inc: { "stock.onHand": -qty } },
          { returnDocument: "after" });
        if (!p) throw new Error(`Not enough stock for ${sku}`);
        done.push({ id: p._id, qty });
        const unitPrice = Math.round(p.price * (100 - p.discountPct) / 100);
        return { productId: p._id, sku, name: p.name, categoryId: p.categoryId, unitPrice, qty, lineTotal: unitPrice * qty };
      });
      const subtotal = items.reduce((a, i) => a + i.lineTotal, 0);
      const discount = coupon ? Math.min(Math.round(subtotal * 0.1), 2000) : 0;
      const shippingFee = subtotal - discount >= 5000 ? 0 : 250;
      const seq = t.orders.countDocuments({ orderNo: /^ORD-2026-9/ }) + 1;
      const order = {
        orderNo: `ORD-2026-9${String(seq).padStart(5, "0")}`, customerId, customer: { name: cust.name, email: cust.email },
        items, totals: { subtotal, discount, shippingFee, grandTotal: subtotal - discount + shippingFee },
        shippingAddress: { line1: addr.line1, city: addr.city, province: addr.province, postalCode: addr.postalCode },
        payment: { method, status: method === "COD" ? "Pending" : "Paid" }, status: "Confirmed", placedAt: new Date(), updatedAt: new Date()
      };
      if (coupon) order.coupon = coupon;
      order._id = t.orders.insertOne(order).insertedId;
      t.stock_movements.insertMany(items.map(i => ({ productId: i.productId, sku: i.sku, type: "OUT", qty: -i.qty, ref: order.orderNo, note: "Sale", at: order.placedAt })));
      return order;
    } catch (e) {
      if (!replica) done.forEach(d => db.products.updateOne({ _id: d.id }, { $inc: { "stock.onHand": d.qty } }));   // undo
      throw e;
    }
  });
}
const order1 = placeOrder(custId, [{ sku: DEMO_SKU, qty: 2 }, { sku: DEMO_SKU2, qty: 3 }], "JazzCash", "WELCOME10");
step("placeOrder → totals", { orderNo: order1.orderNo, totals: order1.totals, items: order1.items.map(i => `${i.qty} x ${i.name} @ ${i.unitPrice}`) });
try { placeOrder(custId, [{ sku: DEMO_SKU2, qty: 1 }, { sku: DEMO_SKU, qty: 10 }], "COD"); }
catch (e) { step("placeOrder for 10 earbuds (only 3 left) is refused: " + e.message); }
step("notebook stock unchanged after the refused order (rollback worked)", db.products.findOne({ _id: notebookId }, { _id: 0, "stock.onHand": 1 }));

// =====================================================================
title("READ");
// =====================================================================
step("product page by SKU (unique index)", db.products.findOne({ sku: DEMO_SKU }, { _id: 0, name: 1, price: 1, discountPct: 1, "stock.onHand": 1, rating: 1 }));
step("customer's orders, newest first", db.orders.find({ customerId: custId }, { _id: 0, orderNo: 1, status: 1, "totals.grandTotal": 1 }).sort({ placedAt: -1 }).toArray());
step("all sub-categories of Electronics (ancestors array)", db.categories.find({ ancestors: "electronics" }, { name: 1 }).toArray().map(c => c.name));
step("count active products in Audio", db.products.countDocuments({ categoryId: "audio", isActive: true }));

// =====================================================================
title("UPDATE");
// =====================================================================
// add a new default address: one pipeline update clears the old default and appends the new one
step("pipeline update: add Office address as the new default",
  db.customers.updateOne({ _id: custId }, [{ $set: { addresses: { $concatArrays: [
    { $map: { input: "$addresses", in: { $mergeObjects: ["$$this", { isDefault: false }] } } },
    [{ label: "Office", line1: "Office 7, Kohinoor City, Jaranwala Road", city: "Faisalabad", province: "Punjab", postalCode: "38000", isDefault: true }]
  ] } } }]));

step("$addToSet tags (no duplicates) and $pull one tag",
  [db.products.updateOne({ _id: earbudsId }, { $addToSet: { tags: { $each: ["wireless", "audio"] } } }),
   db.products.updateOne({ _id: earbudsId }, { $pull: { tags: "electronics" } })]);

// restock from a supplier: stock goes up and the delivery is written to the ledger
function restock(sku, qty, poNo) {
  return tx(t => {
    const p = t.products.findOneAndUpdate({ sku }, { $inc: { "stock.onHand": qty } }, { returnDocument: "after", projection: { sku: 1, "stock.onHand": 1 } });
    if (!p) throw new Error("Unknown SKU " + sku);
    t.stock_movements.insertOne({ productId: p._id, sku, type: "IN", qty, ref: poNo, note: "Supplier delivery", at: new Date() });
    return p.stock.onHand;
  });
}
step("restock 20 earbuds (PO-DEMO-1) → new stock on hand", restock(DEMO_SKU, 20, "PO-DEMO-1"));

// order life-cycle
function setStatus(orderNo, status) {
  const set = { status, updatedAt: new Date() };
  if (status === "Delivered") { set.deliveredAt = new Date(); set["payment.status"] = "Paid"; }
  return db.orders.updateOne({ orderNo, status: { $nin: ["Delivered", "Cancelled", "Returned"] } }, { $set: set });
}
step("ship and deliver order", [setStatus(order1.orderNo, "Shipped"), setStatus(order1.orderNo, "Delivered")]);

// price rise of 5% for a whole category; a pipeline keeps price an int rounded to 10
// (limited to the demo products so the sample data stays the same on every run)
step("updateMany: +5% on the demo products (pipeline with $round, keeps int)",
  db.products.updateMany({ sku: { $in: [DEMO_SKU, DEMO_SKU2] } }, [{ $set: { price: { $toInt: { $round: [{ $multiply: ["$price", 1.05] }, -1] } } } }]));

// review: only buyers can review; the product's rating summary and the
// 3 newest reviews (subset pattern) are updated in the same step
function addReview(customerId, productId, rating, title, comment) {
  return tx(t => {
    const bought = t.orders.findOne({ customerId, status: "Delivered", "items.productId": productId }, { _id: 1 });
    if (!bought) throw new Error("Only customers who received the product can review it");
    const cust = t.customers.findOne({ _id: customerId }, { name: 1 });
    const r = { productId, customerId, orderId: bought._id, customerName: cust.name, rating, title, comment, verifiedPurchase: true, createdAt: new Date() };
    t.reviews.insertOne(r);
    t.products.updateOne({ _id: productId }, [{ $set: {
      "rating.avg": { $round: [{ $divide: [{ $add: [{ $multiply: ["$rating.avg", "$rating.count"] }, rating] }, { $add: ["$rating.count", 1] }] }, 2] },
      "rating.count": { $add: ["$rating.count", 1] },
      recentReviews: { $slice: [{ $concatArrays: [[{ customerName: cust.name, rating, title, at: r.createdAt }], "$recentReviews"] }, 3] }
    } }]);
    return r;
  });
}
addReview(custId, earbudsId, 5, "Excellent!", "Great bass and 30-hour battery.");
step("addReview → product rating summary", db.products.findOne({ _id: earbudsId }, { _id: 0, rating: 1, recentReviews: 1 }));
try { addReview(custId, db.products.findOne({ sku: { $nin: [DEMO_SKU, DEMO_SKU2] } })._id, 1, "x", "x"); }
catch (e) { step("review of a product she never bought is refused: " + e.message); }

step("upsert a new category (insert if missing)",
  db.categories.updateOne({ _id: "gaming" }, { $setOnInsert: { name: "Gaming", parent: "electronics", ancestors: ["electronics"], level: 2 } }, { upsert: true }));

// =====================================================================
title("DELETE");
// =====================================================================
// cancel = stock goes back + RETURN movement + payment refunded
function cancelOrder(orderNo, reason) {
  return tx(t => {
    const o = t.orders.findOneAndUpdate({ orderNo, status: { $in: ["Pending", "Confirmed"] } },
      { $set: { status: "Cancelled", updatedAt: new Date() } }, { returnDocument: "after" });
    if (!o) throw new Error("Only Pending or Confirmed orders can be cancelled");
    t.orders.updateOne({ _id: o._id }, { $set: { "payment.status": o.payment.method === "COD" ? "Cancelled" : "Refunded" } });
    o.items.forEach(i => t.products.updateOne({ _id: i.productId }, { $inc: { "stock.onHand": i.qty } }));
    t.stock_movements.insertMany(o.items.map(i => ({ productId: i.productId, sku: i.sku, type: "RETURN", qty: i.qty, ref: orderNo, note: reason, at: new Date() })));
    return o.orderNo;
  });
}
const order2 = placeOrder(custId, [{ sku: DEMO_SKU2, qty: 2 }], "COD");
step("place then cancel a second order", cancelOrder(order2.orderNo, "Customer changed mind"));
step("notebook stock after cancel (back to 47)", db.products.findOne({ _id: notebookId }, { _id: 0, "stock.onHand": 1 }));

// delete a review and recompute the product's summary from the reviews collection
function deleteReview(customerId, productId) {
  return tx(t => {
    const del = t.reviews.deleteOne({ customerId, productId });
    const agg = t.reviews.aggregate([{ $match: { productId } }, { $sort: { createdAt: -1 } },
      { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 }, recent: { $push: { customerName: "$customerName", rating: "$rating", title: "$title", at: "$createdAt" } } } }]).toArray()[0];
    t.products.updateOne({ _id: productId }, { $set: { "rating.avg": agg ? Math.round(agg.avg * 100) / 100 : 0, "rating.count": agg ? agg.count : 0,
      recentReviews: agg ? agg.recent.slice(0, 3) : [] } });
    return del.deletedCount;
  });
}
step("deleteReview + recompute rating", deleteReview(custId, earbudsId));
step("rating after delete", db.products.findOne({ _id: earbudsId }, { _id: 0, rating: 1, recentReviews: 1 }));

// customers who have orders are deactivated, not deleted (orders must keep their history)
step("soft delete: deactivate customer", db.customers.updateOne({ _id: custId }, { $set: { isActive: false } }));
// a product that was never sold can be deleted for real, together with its movements
function deleteUnsoldProduct(productId) {
  if (db.orders.findOne({ "items.productId": productId }, { _id: 1 })) throw new Error("Product has orders – deactivate it instead");
  return tx(t => ({ movements: t.stock_movements.deleteMany({ productId }).deletedCount, products: t.products.deleteOne({ _id: productId }).deletedCount }));
}
try { deleteUnsoldProduct(earbudsId); } catch (e) { step("hard delete of a sold product is refused: " + e.message); }
const tempId = addProduct({ sku: "SKU-BS-99003", name: "Temporary Test Item", brand: "Dollar", categoryId: "stationery",
  categoryPath: ["books-stationery", "stationery"], price: 100, discountPct: 0, specs: [] }, 1);
step("hard delete of an unsold product", deleteUnsoldProduct(tempId));
step("deleteOne the demo category", db.categories.deleteOne({ _id: "gaming" }));

print("\nDemo records kept for Compass: customer 'Ayesha Siddiqui', products SKU-EL-99001 and SKU-BS-99002 (removed on next run).");
