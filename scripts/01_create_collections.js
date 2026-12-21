// =====================================================================
//  E-commerce & Inventory Management System — MongoDB (PBL)
//  01_create_collections.js
//  Creates database `shopDB`, 6 collections with schema validation and
//  the unique indexes that stop duplicate records.
//
//  Run:  mongosh --quiet scripts/01_create_collections.js
//  NOTE: drops and recreates shopDB every time it runs.
// =====================================================================

db = db.getSiblingDB("shopDB");
db.dropDatabase();
print("shopDB recreated");

const EMAIL = "^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$";
const PAYMENT_METHODS = ["COD", "Card", "JazzCash", "EasyPaisa"];
const ORDER_STATUS = ["Pending", "Confirmed", "Shipped", "Delivered", "Cancelled", "Returned"];
const PAYMENT_STATUS = ["Pending", "Paid", "Refunded", "Cancelled"];
const PROVINCES = ["Punjab", "Sindh", "Khyber Pakhtunkhwa", "Balochistan", "Islamabad Capital Territory"];
const money = { bsonType: "int", minimum: 0 };          // whole Pakistani rupees

const address = {
  bsonType: "object",
  required: ["label", "line1", "city", "province", "isDefault"],
  properties: {
    label: { enum: ["Home", "Office", "Other"] },
    line1: { bsonType: "string", minLength: 5 },
    city: { bsonType: "string", minLength: 2 },
    province: { enum: PROVINCES },
    postalCode: { bsonType: "string", pattern: "^[0-9]{5}$" },
    isDefault: { bsonType: "bool" }
  }
};

// ---------------------------------------------------------------------
// categories — a small tree. _id is a readable slug; `ancestors` stores
// the path so "everything under Electronics" is one indexed query.
// ---------------------------------------------------------------------
db.createCollection("categories", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["_id", "name", "parent", "ancestors", "level"],
    properties: {
      _id: { bsonType: "string", pattern: "^[a-z-]+$" },
      name: { bsonType: "string" },
      parent: { bsonType: ["string", "null"] },
      ancestors: { bsonType: "array", items: { bsonType: "string" } },
      level: { bsonType: "int", minimum: 1, maximum: 3 }
    } } },
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------------
// customers — addresses EMBEDDED (max 5, always loaded with the account)
// ---------------------------------------------------------------------
db.createCollection("customers", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["name", "email", "phone", "addresses", "tier", "isActive", "createdAt"],
    properties: {
      name: { bsonType: "string", minLength: 3, maxLength: 80 },
      email: { bsonType: "string", pattern: EMAIL },
      phone: { bsonType: "string", pattern: "^03[0-9]{2}-[0-9]{7}$" },
      addresses: { bsonType: "array", minItems: 1, maxItems: 5, items: address },
      tier: { enum: ["Bronze", "Silver", "Gold", "Platinum"] },
      isActive: { bsonType: "bool" },
      createdAt: { bsonType: "date" }
    } } },
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------------
// products — stock, rating summary, specs and the 3 newest reviews are
// EMBEDDED; full reviews and stock history live in their own collections.
// ---------------------------------------------------------------------
db.createCollection("products", {
  validator: { $and: [
    { $jsonSchema: {
      bsonType: "object",
      required: ["sku", "name", "brand", "categoryId", "categoryPath", "price", "discountPct", "specs",
                 "stock", "rating", "recentReviews", "isActive", "createdAt"],
      properties: {
        sku: { bsonType: "string", pattern: "^SKU-[A-Z]{2}-[0-9]{5}$" },
        name: { bsonType: "string", minLength: 3, maxLength: 150 },
        brand: { bsonType: "string" },
        categoryId: { bsonType: "string" },
        categoryPath: { bsonType: "array", minItems: 2, items: { bsonType: "string" } },
        price: { bsonType: "int", minimum: 1, maximum: 2000000 },
        discountPct: { bsonType: "int", minimum: 0, maximum: 70 },
        // attribute pattern: any product type, one index for all specs
        specs: { bsonType: "array", maxItems: 15, items: {
          bsonType: "object", required: ["k", "v"],
          properties: { k: { bsonType: "string" }, v: { bsonType: ["string", "int", "double"] } } } },
        tags: { bsonType: "array", uniqueItems: true, items: { bsonType: "string" } },
        stock: { bsonType: "object", required: ["onHand", "reserved", "reorderLevel"],
          properties: {
            onHand: { bsonType: "int", minimum: 0 },          // can never go below zero → no overselling
            reserved: { bsonType: "int", minimum: 0 },
            reorderLevel: { bsonType: "int", minimum: 0 } } },
        rating: { bsonType: "object", required: ["avg", "count"],
          properties: { avg: { bsonType: ["double", "int"], minimum: 0, maximum: 5 }, count: { bsonType: "int", minimum: 0 } } },
        recentReviews: { bsonType: "array", maxItems: 3, items: {      // subset pattern
          bsonType: "object", required: ["customerName", "rating", "at"],
          properties: { customerName: { bsonType: "string" }, rating: { bsonType: "int", minimum: 1, maximum: 5 },
                        title: { bsonType: "string" }, at: { bsonType: "date" } } } },
        isActive: { bsonType: "bool" },
        createdAt: { bsonType: "date" }
      } } },
    { $expr: { $lte: ["$stock.reserved", "$stock.onHand"] } }
  ] },
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------------
// orders — line items, customer and address are EMBEDDED as snapshots
// (price and address at the moment of purchase must never change).
// $expr rules check the arithmetic of every order.
// ---------------------------------------------------------------------
db.createCollection("orders", {
  validator: { $and: [
    { $jsonSchema: {
      bsonType: "object",
      required: ["orderNo", "customerId", "customer", "items", "totals", "shippingAddress", "payment", "status", "placedAt", "updatedAt"],
      properties: {
        orderNo: { bsonType: "string", pattern: "^ORD-[0-9]{4}-[0-9]{6}$" },
        customerId: { bsonType: "objectId" },
        customer: { bsonType: "object", required: ["name", "email"],
          properties: { name: { bsonType: "string" }, email: { bsonType: "string" } } },
        items: { bsonType: "array", minItems: 1, maxItems: 50, items: {
          bsonType: "object", required: ["productId", "sku", "name", "categoryId", "unitPrice", "qty", "lineTotal"],
          properties: {
            productId: { bsonType: "objectId" }, sku: { bsonType: "string" }, name: { bsonType: "string" },
            categoryId: { bsonType: "string" }, unitPrice: { bsonType: "int", minimum: 1 },
            qty: { bsonType: "int", minimum: 1, maximum: 100 }, lineTotal: money } } },
        totals: { bsonType: "object", required: ["subtotal", "discount", "shippingFee", "grandTotal"],
          properties: { subtotal: money, discount: money, shippingFee: money, grandTotal: money } },
        coupon: { bsonType: "string" },
        shippingAddress: { bsonType: "object", required: ["line1", "city", "province"],
          properties: { line1: { bsonType: "string" }, city: { bsonType: "string" }, province: { enum: PROVINCES },
                        postalCode: { bsonType: "string" } } },
        payment: { bsonType: "object", required: ["method", "status"],
          properties: { method: { enum: PAYMENT_METHODS }, status: { enum: PAYMENT_STATUS } } },
        status: { enum: ORDER_STATUS },
        placedAt: { bsonType: "date" },
        deliveredAt: { bsonType: "date" },
        updatedAt: { bsonType: "date" }
      } } },
    // every line: lineTotal = unitPrice × qty
    { $expr: { $allElementsTrue: [{ $map: { input: "$items",
        in: { $eq: ["$$this.lineTotal", { $multiply: ["$$this.unitPrice", "$$this.qty"] }] } } }] } },
    // subtotal = sum of lines; grandTotal = subtotal − discount + shipping; discount ≤ subtotal
    { $expr: { $eq: ["$totals.subtotal", { $sum: "$items.lineTotal" }] } },
    { $expr: { $eq: ["$totals.grandTotal", { $add: [{ $subtract: ["$totals.subtotal", "$totals.discount"] }, "$totals.shippingFee"] }] } },
    { $expr: { $lte: ["$totals.discount", "$totals.subtotal"] } }
  ] },
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------------
// reviews — separate (unbounded per product); one review per customer per product
// ---------------------------------------------------------------------
db.createCollection("reviews", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["productId", "customerId", "rating", "verifiedPurchase", "createdAt"],
    properties: {
      productId: { bsonType: "objectId" }, customerId: { bsonType: "objectId" }, orderId: { bsonType: "objectId" },
      customerName: { bsonType: "string" },
      rating: { bsonType: "int", minimum: 1, maximum: 5 },
      title: { bsonType: "string", maxLength: 100 },
      comment: { bsonType: "string", maxLength: 2000 },
      verifiedPurchase: { bsonType: "bool" },
      createdAt: { bsonType: "date" }
    } } },
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------------
// stock_movements — inventory ledger (append-only). Sum of qty per product
// must equal products.stock.onHand. OUT is negative, IN / RETURN positive.
// ---------------------------------------------------------------------
db.createCollection("stock_movements", {
  validator: { $and: [
    { $jsonSchema: {
      bsonType: "object",
      required: ["productId", "sku", "type", "qty", "at"],
      properties: {
        productId: { bsonType: "objectId" }, sku: { bsonType: "string" },
        type: { enum: ["IN", "OUT", "RETURN", "ADJUST"] },
        qty: { bsonType: "int", not: { enum: [0] } },
        ref: { bsonType: "string" }, note: { bsonType: "string" }, at: { bsonType: "date" }
      } } },
    { $expr: { $or: [
        { $and: [{ $eq: ["$type", "OUT"] }, { $lt: ["$qty", 0] }] },
        { $and: [{ $in: ["$type", ["IN", "RETURN"]] }, { $gt: ["$qty", 0] }] },
        { $eq: ["$type", "ADJUST"] } ] } }
  ] },
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------------
// unique indexes = no duplicate records
// ---------------------------------------------------------------------
db.customers.createIndex({ email: 1 }, { unique: true, name: "uq_customer_email" });
db.products.createIndex({ sku: 1 }, { unique: true, name: "uq_product_sku" });
db.orders.createIndex({ orderNo: 1 }, { unique: true, name: "uq_order_no" });
db.reviews.createIndex({ productId: 1, customerId: 1 }, { unique: true, name: "uq_review_product_customer" });

print("\nCollections:");
db.getCollectionInfos().forEach(c => print(`  ${c.name.padEnd(16)} validator: ${Object.keys(c.options.validator || {}).join(", ")}  (${c.options.validationLevel})`));
print("\nUnique indexes:");
["customers", "products", "orders", "reviews"].forEach(c =>
  db[c].getIndexes().filter(i => i.unique).forEach(i => print(`  ${c}.${i.name}  ${JSON.stringify(i.key)}`)));
