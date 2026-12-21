// =====================================================================
//  08_export_sample_data.js — saves 50 documents of each collection to
//  data/*.json (Extended JSON) for GitHub and for Compass import:
//    Compass → collection → ADD DATA → Import JSON
//  The full dataset is always rebuilt by 02_insert_sample_data.js.
// =====================================================================
db = db.getSiblingDB("shopDB");
const fs = require("fs");
if (!fs.existsSync("data")) fs.mkdirSync("data");
const summary = {};
["categories", "customers", "products", "orders", "reviews", "stock_movements"].forEach(c => {
  const docs = db[c].find().sort({ _id: 1 }).limit(c === "categories" ? 100 : 50).toArray();
  fs.writeFileSync(`data/${c}.sample.json`, EJSON.stringify(docs, null, 2, { relaxed: false }));
  summary[c] = db[c].countDocuments();
  print(`data/${c}.sample.json (${docs.length} docs)`);
});
fs.writeFileSync("data/dataset_summary.json", JSON.stringify({ generatedBy: "scripts/02_insert_sample_data.js", seed: 77123, counts: summary }, null, 2));
print("data/dataset_summary.json");
