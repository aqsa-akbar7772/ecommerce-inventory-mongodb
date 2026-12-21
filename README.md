# E-commerce & Inventory Management System — MongoDB

**Course:** Advanced Database Management Systems · **Instructor:** M. Waleed Ashraf
**Programme:** BS Artificial Intelligence · Faculty of Information Technology, The University of Faisalabad
**Assessment:** Project-Based Learning (PBL) — *MongoDB-Based Application Development and Optimization*

This project is a MongoDB database for a Pakistani online store, similar to Daraz. It stores the product
catalogue, customers, orders, reviews and a full stock ledger. Stock can never go below zero. Every order
checks its own arithmetic. Every stock change is recorded, so the warehouse count can always be explained.

![Database design](docs/database_design.png)

## Results at a glance

| Item | Result |
|---|---|
| Sample data | 31 categories · 12,000 customers · 2,500 products · 60,000 orders · 25,232 reviews · 122,321 stock movements |
| Validation | `$jsonSchema` on all 6 collections, plus `$expr` rules: line totals, order totals, no negative stock, signed stock movements |
| No duplicates | Unique indexes on customer email, product SKU, order number and (product, customer) review |
| Indexes | 8 indexes; documents examined by the 10-query workload fell from **429,913 to 535 (−99.9%)** |
| Biggest gain | Stock ledger of one product: 122,327 documents scanned → 20, **71 ms → 1 ms** |
| Yearly report | A `$merge` daily summary answers it in 7 ms instead of 128 ms, with identical totals |
| Tests | **40 / 40 passed** |

## Project structure

```
ecommerce-inventory-mongodb/
├── scripts/
│   ├── 01_create_collections.js    database, 6 validated collections, unique indexes
│   ├── 02_insert_sample_data.js    day-by-day shop simulation (fixed seed, same data every run)
│   ├── 03_crud_operations.js       register, add address, add product, place/cancel order, review, delete
│   ├── 04_advanced_queries.js      13 advanced queries
│   ├── 05_aggregation_reports.js   10 business reports ($merge into customer_segments)
│   ├── 06_indexes_and_explain.js   8 indexes, explain() before/after, index tuning, 2 design tests
│   ├── 07_testing.js               40 automated tests
│   └── 08_export_sample_data.js    50 sample documents per collection → data/
├── data/                           sample JSON (Extended JSON, importable in Compass)
├── docs/
│   ├── database_design.drawio      editable diagram: app.diagrams.net → File → Open from → Device
│   ├── database_design.drawio.png  same diagram as a normal image that Draw.io can also edit
│   ├── database_design.png / .svg  exported diagram (view only)
│   └── make_diagram.py             script that generated the diagram
├── results/                        output of every script + performance.json + test_results.json
├── run_all.sh                      run everything (Linux / macOS / Git Bash)
└── run_all.bat                     run everything (Windows)
```

## How to run

Requirements: MongoDB Community Server 7.0 or 8.0, and mongosh 2.x. MongoDB Compass is optional and is used for browsing.

```bash
# Windows: start the MongoDB service, then double-click run_all.bat
./run_all.sh                                   # Linux / macOS
mongosh --quiet scripts/01_create_collections.js   # or one script at a time, in order
```

`01` deletes and recreates `shopDB`. On a slow laptop, set `SCALE = 0.25` in `02_insert_sample_data.js`.
Placing, cancelling and reviewing orders use transactions automatically when MongoDB runs as a replica set
(`mongod --replSet rs0`, then `rs.initiate()`).

## Main design decisions

| Data | Decision | Reason |
|---|---|---|
| Order lines, customer name, shipping address | **Embedded copy** in the order | An order must keep the price and address of the day it was placed. Loading orders with their lines is 19 ms embedded vs 36 ms with `$lookup`. |
| Customer addresses (≤ 5) | **Embedded** | Small, owned by the customer, always shown with the account |
| Product specs | **Embedded `{k, v}` array** (attribute pattern) | Phones, shoes and rice have different fields; one index serves every spec filter |
| Stock level | **Embedded** in product, with `onHand ≥ 0` | Allows an atomic "decrease only if enough stock" update, so the store cannot oversell |
| Stock history | **Separate `stock_movements`** collection | Unbounded (122,321 rows); the ledger sum must equal `onHand` (test T32) |
| Reviews | **Separate collection** + 3 newest **embedded** (subset pattern) | Product page needs 1 read (359 ms vs 474 ms for 300 pages), and the product document stays small |
| Categories | **Tree with `ancestors` array**; products keep a `categoryPath` copy | "Everything under Electronics" is one indexed query |

## Tools

MongoDB Community Server 8.0 · mongosh · MongoDB Compass · VS Code · Draw.io · GitHub
