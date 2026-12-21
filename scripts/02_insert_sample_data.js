// =====================================================================
//  02_insert_sample_data.js — realistic, repeatable sample data
//  The store is simulated day by day from 1 Jan 2025 to 20 Dec 2026 so
//  that stock, orders, returns and reviews always agree with each other:
//    - stock never goes below zero (a purchase order restocks first)
//    - every stock change is written to stock_movements
//    - product ratings are calculated from the reviews collection
//
//    categories ~31 · customers 12,000 · products 2,500 · orders 60,000
//    reviews ~25,000 · stock_movements ~122,000
//
//  Run:  mongosh --quiet scripts/02_insert_sample_data.js   (~20 s)
//  Slow laptop? set SCALE = 0.25
// =====================================================================

db = db.getSiblingDB("shopDB");
const SCALE = 1.0;
const N_CUSTOMERS = Math.round(12000 * SCALE), N_PRODUCTS = Math.round(2500 * SCALE), N_ORDERS = Math.round(60000 * SCALE);
const START = new Date("2025-01-01T00:00:00Z"), NOW = new Date("2026-12-20T00:00:00Z");
const DAY = 86400000;

// ---------- deterministic random numbers (same data every run) ----------
let s = 77123;
const rand = () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = a => a[Math.floor(rand() * a.length)];
const pickW = items => { let r = rand() * items.reduce((x, i) => x + i[1], 0); for (const [v, w] of items) if ((r -= w) < 0) return v; return items[0][0]; };
const round10 = x => Math.max(10, Math.round(x / 10) * 10);

// =====================================================================
// categories (tree: top level → leaf)
// =====================================================================
const TREE = {
  "electronics": ["Electronics", { "mobiles": "Mobile Phones", "laptops": "Laptops", "audio": "Audio & Headphones", "tv": "Televisions", "accessories": "Computer Accessories" }],
  "fashion": ["Fashion", { "men-clothing": "Men's Clothing", "women-clothing": "Women's Clothing", "footwear": "Footwear", "watches": "Watches" }],
  "home-kitchen": ["Home & Kitchen", { "kitchen-appliances": "Kitchen Appliances", "cookware": "Cookware", "furniture": "Furniture", "decor": "Home Decor" }],
  "grocery": ["Grocery", { "beverages": "Beverages", "snacks": "Snacks", "staples": "Rice, Flour & Pulses" }],
  "beauty": ["Beauty & Personal Care", { "skincare": "Skincare", "haircare": "Haircare", "fragrances": "Fragrances" }],
  "sports": ["Sports & Outdoors", { "fitness": "Fitness Equipment", "cricket": "Cricket", "cycling": "Cycling" }],
  "books-stationery": ["Books & Stationery", { "books": "Books", "stationery": "Stationery" }]
};
const categories = [];
for (const [top, [name, leaves]] of Object.entries(TREE)) {
  categories.push({ _id: top, name, parent: null, ancestors: [], level: 1 });
  for (const [leaf, lname] of Object.entries(leaves)) categories.push({ _id: leaf, name: lname, parent: top, ancestors: [top], level: 2 });
}
const LEAF = categories.filter(c => c.level === 2);

// per-leaf catalogue rules: brands, base price range (PKR), product nouns, spec generator, stock & popularity
const RULES = {
  "mobiles": [["Samsung", "Xiaomi", "Infinix", "Tecno", "Oppo", "Vivo", "Apple", "Realme"], [25000, 450000], ["Smartphone"],
    () => [{ k: "ram_gb", v: pick([4, 6, 8, 12, 16]) }, { k: "storage_gb", v: pick([64, 128, 256, 512]) }, { k: "color", v: pick(["Black", "Blue", "Green", "Silver"]) }, { k: "network", v: pick(["4G", "5G"]) }], 3],
  "laptops": [["HP", "Dell", "Lenovo", "Asus", "Acer", "Apple"], [90000, 650000], ["Laptop", "Notebook", "Ultrabook"],
    () => [{ k: "ram_gb", v: pick([8, 16, 32]) }, { k: "storage_gb", v: pick([256, 512, 1024]) }, { k: "processor", v: pick(["Core i5", "Core i7", "Ryzen 5", "Ryzen 7", "M2"]) }, { k: "screen_in", v: pick([13.3, 14, 15.6]) }], 1.5],
  "audio": [["Audionic", "JBL", "Sony", "Anker", "Xiaomi", "Ronin"], [1500, 60000], ["Wireless Earbuds", "Bluetooth Speaker", "Over-Ear Headphones", "Neckband"],
    () => [{ k: "battery_hours", v: pick([8, 12, 20, 30, 40]) }, { k: "color", v: pick(["Black", "White", "Blue"]) }, { k: "wireless", v: "yes" }], 4],
  "tv": [["Samsung", "TCL", "Haier", "Changhong Ruba", "Sony"], [45000, 400000], ["LED TV", "Smart TV", "4K UHD TV"],
    () => [{ k: "screen_in", v: pick([32, 43, 50, 55, 65]) }, { k: "resolution", v: pick(["HD", "Full HD", "4K"]) }], 1],
  "accessories": [["Logitech", "A4Tech", "Dany", "Ugreen", "Anker"], [800, 25000], ["Wireless Mouse", "Keyboard", "USB-C Hub", "Power Bank", "Webcam", "Fast Charger"],
    () => [{ k: "color", v: pick(["Black", "White", "Grey"]) }, { k: "wireless", v: pick(["yes", "no"]) }], 4],
  "men-clothing": [["Khaadi", "J.", "Outfitters", "Bonanza Satrangi", "Edenrobe", "Gul Ahmed"], [1500, 15000], ["Kurta", "Shalwar Kameez", "Polo Shirt", "Jeans", "Waistcoat"],
    () => [{ k: "size", v: pick(["S", "M", "L", "XL"]) }, { k: "color", v: pick(["White", "Black", "Navy", "Beige", "Maroon"]) }, { k: "fabric", v: pick(["Cotton", "Lawn", "Khaddar", "Denim"]) }], 3],
  "women-clothing": [["Khaadi", "Sapphire", "Gul Ahmed", "Limelight", "Alkaram", "Nishat Linen"], [2500, 25000], ["Lawn Suit", "Embroidered Suit", "Kurti", "Shawl"],
    () => [{ k: "size", v: pick(["XS", "S", "M", "L"]) }, { k: "color", v: pick(["Pink", "Green", "Blue", "Black", "Peach"]) }, { k: "fabric", v: pick(["Lawn", "Chiffon", "Cotton", "Linen"]) }], 4],
  "footwear": [["Servis", "Bata", "Borjan", "Stylo", "Ndure"], [1800, 18000], ["Sneakers", "Peshawari Chappal", "Sandals", "Formal Shoes", "Joggers"],
    () => [{ k: "size", v: pick([6, 7, 8, 9, 10, 11]) }, { k: "color", v: pick(["Black", "Brown", "White"]) }], 3],
  "watches": [["Casio", "Fossil", "Seiko", "Citizen"], [5000, 90000], ["Analog Watch", "Digital Watch", "Smartwatch"],
    () => [{ k: "strap", v: pick(["Leather", "Steel", "Silicone"]) }, { k: "water_resistant", v: pick(["yes", "no"]) }], 1.5],
  "kitchen-appliances": [["Anex", "Westpoint", "Dawlance", "Kenwood", "Philips", "Black+Decker"], [3000, 120000], ["Blender", "Air Fryer", "Microwave Oven", "Electric Kettle", "Juicer", "Toaster"],
    () => [{ k: "power_w", v: pick([600, 800, 1000, 1500, 2000]) }, { k: "warranty_months", v: pick([6, 12, 24]) }], 2.5],
  "cookware": [["Prestige", "Sonex", "Tefal", "Royal"], [1200, 30000], ["Non-stick Pan", "Pressure Cooker", "Cookware Set", "Karahi", "Dinner Set"],
    () => [{ k: "material", v: pick(["Aluminium", "Steel", "Ceramic", "Granite"]) }], 2],
  "furniture": [["Interwood", "Habitt", "Chen One", "Molty"], [8000, 250000], ["Study Table", "Office Chair", "Sofa", "Bed", "Bookshelf", "Mattress"],
    () => [{ k: "material", v: pick(["Wood", "Metal", "Foam", "Fabric"]) }, { k: "color", v: pick(["Brown", "Black", "Grey", "White"]) }], 0.8],
  "decor": [["Chen One", "Habitt", "Home Shoppe"], [800, 20000], ["Wall Clock", "Table Lamp", "Cushion Set", "Rug", "Curtains"],
    () => [{ k: "color", v: pick(["Gold", "White", "Grey", "Beige"]) }], 1.5],
  "beverages": [["Tapal", "Lipton", "Nestle", "Shan", "Coca-Cola"], [150, 2500], ["Tea 950g", "Green Tea", "Juice Pack", "Mineral Water 6x1.5L", "Coffee Jar"],
    () => [{ k: "weight_g", v: pick([250, 500, 950, 1500]) }], 5],
  "snacks": [["Lays", "Kurkure", "Peek Freans", "LU", "Hilal", "Candyland"], [60, 1500], ["Chips Family Pack", "Biscuits Box", "Chocolate Pack", "Nimko", "Cookies Tin"],
    () => [{ k: "weight_g", v: pick([100, 250, 500, 1000]) }], 5],
  "staples": [["Guard", "Falak", "Mehran", "Sunridge", "Dalda"], [300, 9000], ["Basmati Rice 5kg", "Chakki Atta 10kg", "Daal Mash 1kg", "Cooking Oil 5L", "Sugar 5kg"],
    () => [{ k: "weight_g", v: pick([1000, 5000, 10000]) }], 5],
  "skincare": [["Garnier", "Nivea", "The Ordinary", "Saeed Ghani", "Conatural"], [400, 9000], ["Face Wash", "Moisturiser", "Sunscreen SPF 50", "Serum", "Face Mask"],
    () => [{ k: "skin_type", v: pick(["Oily", "Dry", "All"]) }, { k: "volume_ml", v: pick([50, 100, 150, 200]) }], 3],
  "haircare": [["Sunsilk", "Head & Shoulders", "Pantene", "Dove", "Hemani"], [350, 5000], ["Shampoo", "Conditioner", "Hair Oil", "Hair Serum"],
    () => [{ k: "volume_ml", v: pick([180, 360, 400, 650]) }], 3],
  "fragrances": [["J.", "Bonanza Satrangi", "Rasasi", "Lattafa", "Ajmal"], [1500, 35000], ["Eau de Parfum", "Body Spray", "Attar"],
    () => [{ k: "volume_ml", v: pick([15, 50, 100]) }, { k: "for", v: pick(["Men", "Women", "Unisex"]) }], 2],
  "fitness": [["Nike", "Adidas", "Reebok", "Liveup"], [800, 120000], ["Yoga Mat", "Dumbbell Set", "Treadmill", "Resistance Bands", "Exercise Bike"],
    () => [{ k: "weight_kg", v: pick([1, 5, 10, 20, 60]) }], 1.5],
  "cricket": [["CA Sports", "MB Malik", "Gray-Nicolls", "BAS"], [600, 45000], ["English Willow Bat", "Tape Ball Bat", "Cricket Kit Bag", "Batting Gloves", "Hard Ball"],
    () => [{ k: "size", v: pick(["Junior", "Short Handle", "Long Handle"]) }], 2],
  "cycling": [["Sohrab", "Phoenix", "Giant"], [15000, 180000], ["Mountain Bike", "Kids Cycle", "Road Bike", "Cycling Helmet"],
    () => [{ k: "frame", v: pick(["Steel", "Aluminium", "Carbon"]) }, { k: "wheel_in", v: pick([16, 20, 26, 29]) }], 0.8],
  "books": [["Ferozsons", "Sang-e-Meel", "Penguin", "Oxford"], [400, 6000], ["Novel", "Urdu Poetry", "Programming Guide", "Islamic History", "Children's Story Book"],
    () => [{ k: "language", v: pick(["English", "Urdu"]) }, { k: "pages", v: ri(80, 900) }], 2.5],
  "stationery": [["Dollar", "Piano", "Deer", "Faber-Castell"], [80, 4000], ["Notebook Pack", "Ball Pen Box", "Geometry Box", "Colour Pencils", "School Bag"],
    () => [{ k: "pack_of", v: pick([1, 5, 10, 12]) }], 3]
};
const PREFIX = { "electronics": "EL", "fashion": "FA", "home-kitchen": "HK", "grocery": "GR", "beauty": "BE", "sports": "SP", "books-stationery": "BS" };
const MODELS = ["Pro", "Max", "Lite", "Plus", "Classic", "Ultra", "Neo", "Prime", "Air", "X", "S", "Edge", "Style", "Comfort", "Elite"];

// =====================================================================
// customers
// =====================================================================
const FIRST = ["Ali", "Ahmed", "Usman", "Bilal", "Hamza", "Zain", "Faisal", "Imran", "Saad", "Hassan", "Danish", "Talha", "Asad", "Fahad",
  "Ayesha", "Fatima", "Zainab", "Hira", "Maryam", "Sana", "Iqra", "Mahnoor", "Areeba", "Rabia", "Noor", "Amna", "Kiran", "Sidra", "Hafsa", "Esha"];
const LAST = ["Khan", "Ahmed", "Malik", "Butt", "Chaudhry", "Sheikh", "Qureshi", "Raza", "Hussain", "Iqbal", "Javed", "Aslam", "Farooq",
  "Siddiqui", "Mirza", "Abbasi", "Rana", "Akhtar", "Nawaz", "Tariq", "Saleem", "Anwar", "Bhatti", "Gill"];
const CITIES = [["Lahore", "Punjab", "54000", 22], ["Karachi", "Sindh", "74000", 24], ["Islamabad", "Islamabad Capital Territory", "44000", 10],
  ["Rawalpindi", "Punjab", "46000", 8], ["Faisalabad", "Punjab", "38000", 9], ["Multan", "Punjab", "60000", 6], ["Peshawar", "Khyber Pakhtunkhwa", "25000", 6],
  ["Gujranwala", "Punjab", "52250", 5], ["Sialkot", "Punjab", "51310", 4], ["Hyderabad", "Sindh", "71000", 4], ["Quetta", "Balochistan", "87300", 2]];
const AREAS = ["Gulberg", "DHA Phase 5", "Model Town", "Johar Town", "Bahria Town", "Satellite Town", "Clifton", "Gulshan-e-Iqbal", "F-10 Markaz",
  "Peoples Colony", "Madina Town", "Cantt", "University Road", "Saddar", "G-11", "Wapda Town"];
const cityRow = () => pickW(CITIES.map(c => [c, c[3]]));
const customers = [];
for (let i = 0; i < N_CUSTOMERS; i++) {
  const f = pick(FIRST), l = pick(LAST), c = cityRow();
  const addresses = [{ label: "Home", line1: `House ${ri(1, 900)}, Street ${ri(1, 40)}, ${pick(AREAS)}`, city: c[0], province: c[1],
    postalCode: c[2], isDefault: true }];
  if (rand() < 0.3) { const c2 = rand() < 0.7 ? c : cityRow();
    addresses.push({ label: "Office", line1: `Office ${ri(1, 50)}, ${pick(["Arfa Tower", "Blue Area", "I.I. Chundrigar Road", "Main Boulevard", "Kohinoor City"])}`,
      city: c2[0], province: c2[1], postalCode: c2[2], isDefault: false }); }
  customers.push({ _id: new ObjectId(), name: `${f} ${l}`, email: `${f}.${l}${i}@mail.pk`.toLowerCase(),
    phone: `03${ri(0, 4)}${ri(0, 9)}-${String(ri(0, 9999999)).padStart(7, "0")}`, addresses, tier: "Bronze", isActive: rand() < 0.97,
    createdAt: new Date(START.getTime() - ri(0, 400) * DAY + rand() * 700 * DAY) });
}
customers.forEach(c => { if (c.createdAt > NOW) c.createdAt = new Date(NOW.getTime() - ri(30, 200) * DAY); });

// =====================================================================
// products (+ opening stock)
// =====================================================================
const products = [];
const leafWeights = LEAF.map(l => [l, RULES[l._id][4]]);
const usedNames = new Set();
for (let i = 0; i < N_PRODUCTS; i++) {
  const leaf = pickW(leafWeights);
  const [brands, [pMin, pMax], nouns, specGen, pop] = RULES[leaf._id];
  const brand = pick(brands);
  let name; let tries = 0;
  do { name = `${brand} ${pick(nouns)} ${pick(MODELS)}${rand() < 0.5 ? " " + ri(2, 99) : ""}`; } while (usedNames.has(name) && ++tries < 20);
  usedNames.add(name);
  const price = round10(pMin * Math.pow(pMax / pMin, Math.pow(rand(), 1.6)));   // skewed toward cheaper items
  const top = leaf.parent;
  products.push({
    _id: new ObjectId(), sku: `SKU-${PREFIX[top]}-${String(10000 + i).padStart(5, "0")}`, name, brand,
    categoryId: leaf._id, categoryPath: [top, leaf._id], price,
    discountPct: pickW([[0, 55], [5, 10], [10, 15], [15, 8], [20, 7], [30, 4], [40, 1]]),
    specs: specGen(), tags: [leaf._id, top, brand.toLowerCase().replace(/[^a-z]/g, "")],
    stock: { onHand: 0, reserved: 0, reorderLevel: price > 50000 ? ri(2, 5) : ri(10, 30) },
    rating: { avg: 0, count: 0 }, recentReviews: [], isActive: true,
    createdAt: new Date(START.getTime() - ri(10, 200) * DAY),
    _pop: Math.pow(rand(), 2.5) * pop * (price > 100000 ? 0.4 : 1) + 0.02,   // popularity (removed before insert)
    _quality: 3.2 + rand() * 1.7                                              // drives review ratings
  });
}

// =====================================================================
// simulate the shop: purchase orders (IN), sales (OUT), cancellations
// and returns (RETURN), damage adjustments (ADJUST)
// =====================================================================
const productsById = new Map(products.map(p => [p._id.toHexString(), p]));
const movements = [];
let poCounter = 1;
function move(p, type, qty, at, ref, note) {
  p.stock.onHand += qty;
  const m = { productId: p._id, sku: p.sku, type, qty, at };
  if (ref) m.ref = ref; if (note) m.note = note;
  movements.push(m);
}
products.forEach(p => move(p, "IN", p.price > 100000 ? ri(5, 15) : ri(30, 150), p.createdAt, "OPENING", "Opening stock"));

const cum = []; products.reduce((a, p, i) => (cum[i] = a + p._pop), 0);
const totalPop = cum[cum.length - 1];
function pickProduct() { const r = rand() * totalPop; let lo = 0, hi = cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; } return products[lo]; }
const custWeight = customers.map(() => Math.pow(rand(), 3) * 10 + 0.3);   // a few very loyal customers
const ccum = []; custWeight.reduce((a, w, i) => (ccum[i] = a + w), 0);
function pickCustomer() { const r = rand() * ccum[ccum.length - 1]; let lo = 0, hi = ccum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (ccum[m] < r) lo = m + 1; else hi = m; } return customers[lo]; }

// order timestamps: growing business + Eid / 11.11 / Black Friday peaks
const times = [];
const span = NOW - START;
while (times.length < N_ORDERS) {
  const t = START.getTime() + rand() * span;
  const d = new Date(t), m = d.getUTCMonth(), day = d.getUTCDate();
  let w = 0.6 + 0.4 * ((t - START) / span);                       // growth over time
  if ((m === 10 && day >= 8 && day <= 12) || (m === 10 && day >= 24 && day <= 30)) w *= 2.2;  // 11.11, Black Friday
  if (d.getUTCFullYear() === 2025 && m === 2 && day >= 20) w *= 1.8;   // Eid ul Fitr 2025 (end of March)
  if (d.getUTCFullYear() === 2026 && m === 2 && day >= 9 && day <= 19) w *= 1.8;  // Eid ul Fitr 2026 (mid March)
  if (rand() * 2.2 < w) times.push(t);
}
times.sort((a, b) => a - b);

const orders = [], reviews = [];
const reviewed = new Set();
const spend = new Map();
const PAY = [["COD", 55], ["Card", 18], ["JazzCash", 16], ["EasyPaisa", 11]];
times.forEach((t, idx) => {
  const placedAt = new Date(t);
  const cust = pickCustomer();
  const nItems = pickW([[1, 55], [2, 25], [3, 12], [4, 5], [5, 3]]);
  const chosen = new Map();
  while (chosen.size < nItems) { const p = pickProduct(); if (!chosen.has(p)) chosen.set(p, 0); }
  const items = [];
  for (const p of chosen.keys()) {
    const qty = ["grocery", "books-stationery"].includes(p.categoryPath[0]) ? pickW([[1, 50], [2, 25], [3, 15], [6, 10]])
              : p.price > 50000 ? 1 : pickW([[1, 85], [2, 12], [3, 3]]);
    if (p.stock.onHand < qty) {                                   // restock before selling (purchase order)
      const at = new Date(t - ri(1, 48) * 3600 * 1000);
      move(p, "IN", (p.price > 100000 ? ri(5, 15) : ri(40, 200)), at, `PO-${String(poCounter++).padStart(5, "0")}`, "Supplier delivery");
    }
    const unitPrice = Math.round(p.price * (100 - p.discountPct) / 100);
    items.push({ productId: p._id, sku: p.sku, name: p.name, categoryId: p.categoryId, unitPrice, qty, lineTotal: unitPrice * qty });
  }
  const subtotal = items.reduce((a, i) => a + i.lineTotal, 0);
  const hasCoupon = rand() < 0.18;
  const discount = hasCoupon ? Math.min(Math.round(subtotal * 0.1), 2000) : 0;
  const shippingFee = subtotal - discount >= 5000 ? 0 : 250;
  const addr = cust.addresses.length > 1 && rand() < 0.25 ? cust.addresses[1] : cust.addresses[0];
  const method = pickW(PAY);
  const ageDays = (NOW - placedAt) / DAY;
  let status;
  if (ageDays < 1) status = pick(["Pending", "Confirmed"]);
  else if (ageDays < 4) status = pickW([["Confirmed", 30], ["Shipped", 60], ["Cancelled", 10]]);
  else status = pickW([["Delivered", 85 - (method === "COD" ? 4 : 0)], ["Cancelled", method === "COD" ? 10 : 5], ["Returned", 4]]);
  // a few old orders are stuck in Pending (for the "stuck orders" query)
  if (ageDays >= 4 && rand() < 0.003) status = "Pending";

  const order = {
    _id: new ObjectId(), orderNo: `ORD-${placedAt.getUTCFullYear()}-${String(idx + 1).padStart(6, "0")}`,
    customerId: cust._id, customer: { name: cust.name, email: cust.email },
    items, totals: { subtotal, discount, shippingFee, grandTotal: subtotal - discount + shippingFee },
    shippingAddress: { line1: addr.line1, city: addr.city, province: addr.province, postalCode: addr.postalCode },
    payment: { method, status: "Pending" }, status, placedAt, updatedAt: placedAt
  };
  if (hasCoupon) order.coupon = pick(["WELCOME10", "SALE10", "ELEVEN11", "EIDMUBARAK"]);

  // stock leaves the warehouse when the order is placed
  items.forEach(it => move(productsById.get(it.productId.toHexString()), "OUT", -it.qty, placedAt, order.orderNo, "Sale"));
  const CITY_DELAY = { Lahore: 0, Karachi: 0, Islamabad: 0.3, Rawalpindi: 0.5, Faisalabad: 1, Gujranwala: 1, Sialkot: 1.5,
                       Multan: 1.5, Hyderabad: 1.5, Peshawar: 2, Quetta: 3 };
  const deliveryDays = ri(1, 3) + Math.round((CITY_DELAY[addr.city] || 1) * (0.6 + rand() * 0.8));
  if (status === "Delivered" || status === "Returned") {
    order.deliveredAt = new Date(t + deliveryDays * DAY + ri(1, 10) * 3600 * 1000);
    order.updatedAt = order.deliveredAt;
    order.payment.status = "Paid";
  } else if (status === "Shipped" || status === "Confirmed") {
    order.payment.status = method === "COD" ? "Pending" : "Paid"; order.updatedAt = new Date(t + ri(2, 20) * 3600 * 1000);
  }
  if (status === "Cancelled") {
    order.payment.status = method === "COD" ? "Cancelled" : "Refunded";
    const at = new Date(t + ri(1, 30) * 3600 * 1000); order.updatedAt = at;
    items.forEach(it => move(productsById.get(it.productId.toHexString()), "RETURN", it.qty, at, order.orderNo, "Order cancelled"));
  }
  if (status === "Returned") {
    order.payment.status = "Refunded";
    const at = new Date(order.deliveredAt.getTime() + ri(2, 7) * DAY); order.updatedAt = at;
    items.forEach(it => move(productsById.get(it.productId.toHexString()), "RETURN", it.qty, at, order.orderNo, "Customer return"));
  }
  if (order.updatedAt > NOW) order.updatedAt = new Date(NOW.getTime() - 3600 * 1000);
  if (order.deliveredAt && order.deliveredAt > NOW) { order.status = "Shipped"; delete order.deliveredAt; order.payment.status = method === "COD" ? "Pending" : "Paid"; }
  orders.push(order);
  if (order.status === "Delivered") spend.set(cust._id.toHexString(), (spend.get(cust._id.toHexString()) || 0) + order.totals.grandTotal);

  // reviews from delivered orders
  if (order.status === "Delivered") items.forEach(it => {
    const p = productsById.get(it.productId.toHexString());
    const key = it.productId.toHexString() + cust._id.toHexString();
    if (rand() < 0.28 && !reviewed.has(key)) {
      reviewed.add(key);
      const rating = Math.max(1, Math.min(5, Math.round(p._quality + (rand() - 0.5) * 2.2)));
      const at = new Date(order.deliveredAt.getTime() + ri(1, 12) * DAY);
      if (at > NOW) return;
      reviews.push({ _id: new ObjectId(), productId: p._id, customerId: cust._id, orderId: order._id, customerName: cust.name, rating,
        title: ["Terrible", "Not good", "Average", "Good value", "Excellent!"][rating - 1],
        comment: ["Stopped working in a week.", "Quality is below expectation.", "Okay for the price.", "Good quality, fast delivery.", "Exactly as described, highly recommended."][rating - 1],
        verifiedPurchase: true, createdAt: at });
    }
  });
});

// occasional damage write-offs
for (let i = 0; i < Math.round(400 * SCALE); i++) {
  const p = pick(products); if (p.stock.onHand < 2) continue;
  move(p, "ADJUST", -ri(1, Math.min(3, p.stock.onHand)), new Date(START.getTime() + rand() * span), `ADJ-${i + 1}`, "Damaged in warehouse");
}

// rating summary + 3 newest reviews (subset pattern)
const byProduct = new Map();
reviews.forEach(r => { const k = r.productId.toHexString(); (byProduct.get(k) || byProduct.set(k, []).get(k)).push(r); });
products.forEach(p => {
  const rs = byProduct.get(p._id.toHexString()) || [];
  p.rating = { avg: rs.length ? Math.round(rs.reduce((a, r) => a + r.rating, 0) / rs.length * 100) / 100 : 0, count: rs.length };
  p.recentReviews = rs.sort((a, b) => b.createdAt - a.createdAt).slice(0, 3)
    .map(r => ({ customerName: r.customerName, rating: r.rating, title: r.title, at: r.createdAt }));
  delete p._pop; delete p._quality;
});
// a handful of discontinued products
products.forEach(p => { if (rand() < 0.02) p.isActive = false; });
// loyalty tier from delivered spend
customers.forEach(c => { const sp = spend.get(c._id.toHexString()) || 0;
  c.tier = sp >= 300000 ? "Platinum" : sp >= 100000 ? "Gold" : sp >= 30000 ? "Silver" : "Bronze"; });

// =====================================================================
// insert
// =====================================================================
function insert(coll, docs, size = 5000) {
  for (let i = 0; i < docs.length; i += size) db[coll].insertMany(docs.slice(i, i + size), { ordered: false });
  print(`  ${coll.padEnd(16)} ${db[coll].countDocuments().toLocaleString()}`);
}
print("Inserting...");
const t0 = Date.now();
insert("categories", categories);
insert("customers", customers);
insert("products", products);
insert("orders", orders);
insert("reviews", reviews);
insert("stock_movements", movements);
print(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
