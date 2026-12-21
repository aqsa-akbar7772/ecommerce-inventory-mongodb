# Generates docs/database_design.{drawio,svg} for the E-commerce PBL from one layout spec
import html, sys, os
out = sys.argv[1]
W, ROW, HEAD = 380, 19, 30
C = {
 "categories": (40, 40, "#e1d5e7", [("_id", "string slug e.g. 'mobiles'", "PK"), ("name", "string", ""),
   ("parent", "string → categories._id (tree)", "FK"), ("ancestors[ ]", "path, e.g. ['electronics']", "E"), ("level", "int 1–3", "")]),
 "customers": (40, 270, "#ffe6cc", [("_id", "ObjectId", "PK"), ("name", "string", ""), ("email", "string lower-case", "UQ"),
   ("phone", "string 03XX-XXXXXXX", ""), ("addresses[ ]", "{ label, line1, city, province, isDefault } ≤5", "E"),
   ("tier", "enum Bronze/Silver/Gold/Platinum", ""), ("isActive", "bool (soft delete)", ""), ("createdAt", "date", "")]),
 "products": (680, 40, "#d5e8d4", [("_id", "ObjectId", "PK"), ("sku", "string SKU-XX-#####", "UQ"), ("name", "string", ""),
   ("brand", "string", ""), ("categoryId", "string → categories", "FK"), ("categoryPath[ ]", "['electronics','mobiles'] copy", "E"),
   ("price", "int PKR ≥ 1", ""), ("discountPct", "int 0–70", ""), ("specs[ ]", "{ k, v } attribute pattern", "E"),
   ("tags[ ]", "string, unique items", "E"), ("stock", "{ onHand ≥ 0, reserved ≤ onHand, reorderLevel }", "E"),
   ("rating", "{ avg, count } summary", "E"), ("recentReviews[ ]", "3 newest reviews (subset)", "E"),
   ("isActive", "bool", ""), ("createdAt", "date", "")]),
 "orders": (680, 480, "#f8cecc", [("_id", "ObjectId", "PK"), ("orderNo", "string ORD-YYYY-######", "UQ"),
   ("customerId", "ObjectId → customers", "FK"), ("customer", "{ name, email } snapshot", "E"),
   ("items[ ]", "{ productId, sku, name, unitPrice, qty, lineTotal }", "E"),
   ("totals", "{ subtotal, discount, shippingFee, grandTotal }", "E"), ("coupon", "string (optional)", ""),
   ("shippingAddress", "{ line1, city, province } copy", "E"), ("payment", "{ method, status }", "E"),
   ("status", "enum Pending … Delivered/Cancelled/Returned", ""), ("placedAt", "date", ""), ("deliveredAt", "date (optional)", ""),
   ("updatedAt", "date", "")]),
 "reviews": (1320, 40, "#dae8fc", [("_id", "ObjectId", "PK"), ("productId", "ObjectId → products", "FK"),
   ("customerId", "ObjectId → customers", "FK"), ("(productId, customerId)", "one review per buyer", "UQ"),
   ("orderId", "ObjectId → orders", "FK"), ("customerName", "string", ""), ("rating", "int 1–5", ""),
   ("title / comment", "string", ""), ("verifiedPurchase", "bool", ""), ("createdAt", "date", "")]),
 "stock_movements": (1320, 330, "#fff2cc", [("_id", "ObjectId", "PK"), ("productId", "ObjectId → products", "FK"),
   ("sku", "string", ""), ("type", "enum IN / OUT / RETURN / ADJUST", ""), ("qty", "int ≠ 0 (OUT < 0, IN > 0)", ""),
   ("ref", "orderNo / PO number", "FK"), ("note", "string", ""), ("at", "date", "")]),
}
TAGCOL = {"PK": "#b85450", "FK": "#6c8ebf", "UQ": "#9673a6", "E": "#82b366", "": "#666666"}
def h(n): return HEAD + len(C[n][3]) * ROW + 8
def box(n): x, y, _, _ = C[n]; return x, y, W, h(n)
cx, cy, cw, ch = box("categories"); ux, uy, uw, uh = box("customers"); px, py, pw, ph = box("products")
ox, oy, ow, oh = box("orders"); rx, ry, rw, rh = box("reviews"); sx, sy, sw, sh = box("stock_movements")
BOTTOM = max(oy + oh, uy + uh) + 50
E = [
 ("categories", "products", "1 : N|products.categoryId", [(cx+cw, cy+60), (px, cy+60)], False),
 ("products", "reviews", "1 : N|reviews.productId", [(px+pw, py+60), (rx, py+60)], False),
 ("products", "stock_movements", "1 : N|stock_movements.productId", [(px+pw, sy+40), (sx, sy+40)], False),
 ("products", "orders", "1 : N|orders.items.productId", [(px+pw/2, py+ph), (ox+ow/2, oy)], False),
 ("customers", "orders", "1 : N|orders.customerId", [(ux+uw, uy+60), (560, uy+60), (560, oy+60), (ox, oy+60)], False),
 ("orders", "stock_movements", "1 : N|ref = orderNo", [(ox+ow, oy+60), (1260, oy+60), (1260, sy+sh-30), (sx, sy+sh-30)], True),
 ("customers", "reviews", "1 : N  reviews.customerId", [(ux+uw-20, uy+uh), (ux+uw-20, BOTTOM-20), (1760, BOTTOM-20), (1760, ry+60), (rx+rw, ry+60)], False),
]
TOTAL_W, TOTAL_H = 1800, BOTTOM
LEG = (40, uy + uh + 40)
LEGEND = [("PK", "primary key (_id)"), ("FK", "reference to another collection"), ("UQ", "unique index (no duplicates)"),
          ("E", "embedded document / array"), ("", "$jsonSchema + $expr validation on all 6 collections")]
TITLE = ["E-commerce & Inventory Management", "MongoDB database design — shopDB", "Snapshots (customer, address, item price)", "are copied into each order on purpose:", "an old order must never change."]

cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>']; nid = [2]
def new_id(): nid[0] += 1; return f"c{nid[0]}"
ids = {}
for name, (x, y, col, rows) in C.items():
    bid = new_id(); ids[name] = bid
    cells.append(f'<mxCell id="{bid}" value="{name}" style="swimlane;fontStyle=1;fontSize=14;childLayout=stackLayout;horizontal=1;startSize={HEAD};horizontalStack=0;resizeParent=1;collapsible=1;marginBottom=0;fillColor={col};strokeColor=#555555;rounded=1;arcSize=4;" vertex="1" parent="1"><mxGeometry x="{x}" y="{y}" width="{W}" height="{h(name)}" as="geometry"/></mxCell>')
    for i, (f, t, tag) in enumerate(rows):
        label = f"<b>{html.escape(f)}</b> : {html.escape(t)}" + (f' <font color="{TAGCOL[tag]}"><b>[{tag}]</b></font>' if tag else "")
        style = "text;html=1;align=left;verticalAlign=middle;spacingLeft=8;overflow=hidden;rotatable=0;fontSize=11;" + ("fontStyle=2;" if tag == "E" else "")
        cells.append(f'<mxCell id="{new_id()}" value="{html.escape(label)}" style="{style}" vertex="1" parent="{bid}"><mxGeometry y="{HEAD + i*ROW}" width="{W}" height="{ROW}" as="geometry"/></mxCell>')
for (a, b, label, pts, dashed) in E:
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    ax0, ay0, aw0, ah0 = box(a); bx0, by0, bw0, bh0 = box(b)
    style = (f"edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=ERmany;startArrow=ERmandOne;endFill=0;startFill=0;strokeWidth=1.5;fontSize=11;labelBackgroundColor=#ffffff;"
             f"exitX={(x0-ax0)/aw0:.3f};exitY={(y0-ay0)/ah0:.3f};exitDx=0;exitDy=0;entryX={(x1-bx0)/bw0:.3f};entryY={(y1-by0)/bh0:.3f};entryDx=0;entryDy=0;" + ("dashed=1;" if dashed else ""))
    mids = "".join(f'<mxPoint x="{px_}" y="{py_}"/>' for px_, py_ in pts[1:-1])
    arr = f'<Array as="points">{mids}</Array>' if mids else ""
    cells.append(f'<mxCell id="{new_id()}" value="{html.escape(label.replace("|", "<br>"))}" style="{style}" edge="1" parent="1" source="{ids[a]}" target="{ids[b]}"><mxGeometry relative="1" as="geometry">{arr}</mxGeometry></mxCell>')
lx, ly = LEG
leg = "<b>Legend</b><br>" + "<br>".join((f'<font color="{TAGCOL[t]}"><b>[{t}]</b></font> ' if t else "• ") + html.escape(d) for t, d in LEGEND)
cells.append(f'<mxCell id="{new_id()}" value="{html.escape(leg)}" style="rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=10;fillColor=#f5f5f5;strokeColor=#999999;fontSize=11;arcSize=6;" vertex="1" parent="1"><mxGeometry x="{lx}" y="{ly}" width="340" height="140" as="geometry"/></mxCell>')
tt = f"<b style='font-size:17px'>{html.escape(TITLE[0])}</b><br>{html.escape(TITLE[1])}<br><br>" + " ".join(html.escape(t) for t in TITLE[2:])
cells.append(f'<mxCell id="{new_id()}" value="{html.escape(tt)}" style="text;html=1;whiteSpace=wrap;align=left;verticalAlign=top;fontSize=12;" vertex="1" parent="1"><mxGeometry x="{lx}" y="{ly+160}" width="340" height="110" as="geometry"/></mxCell>')
xml = f'<mxfile host="app.diagrams.net"><diagram id="shopdb" name="Database Design"><mxGraphModel dx="1600" dy="1000" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{TOTAL_W}" pageHeight="{TOTAL_H}" math="0" shadow="0"><root>{"".join(cells)}</root></mxGraphModel></diagram></mxfile>'
open(os.path.join(out, "database_design.drawio"), "w").write(xml)

e = html.escape
s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{TOTAL_W}" height="{TOTAL_H}" viewBox="0 0 {TOTAL_W} {TOTAL_H}" font-family="Inter, DejaVu Sans, sans-serif">',
     '<rect width="100%" height="100%" fill="#ffffff"/>',
     '<defs><marker id="many" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" orient="auto"><path d="M11,6 L1,1 M11,6 L1,11 M11,6 L1,6" stroke="#333" stroke-width="1.3" fill="none"/></marker>'
     '<marker id="one" viewBox="0 0 12 12" refX="1" refY="6" markerWidth="12" markerHeight="12" orient="auto"><path d="M4,1 L4,11 M7,1 L7,11" stroke="#333" stroke-width="1.3"/></marker></defs>']
for (a, b, label, pts, dashed) in E:
    d = "M" + " L".join(f"{x},{y}" for x, y in pts)
    dash = 'stroke-dasharray="6 4"' if dashed else ""
    s.append(f'<path d="{d}" fill="none" stroke="#333" stroke-width="1.5" {dash} marker-start="url(#one)" marker-end="url(#many)"/>')
for name, (x, y, col, rows) in C.items():
    H = h(name)
    s.append(f'<rect x="{x}" y="{y}" width="{W}" height="{H}" rx="6" fill="#fff" stroke="#555" stroke-width="1.2"/>')
    s.append(f'<path d="M{x},{y+HEAD} V{y+6} Q{x},{y} {x+6},{y} H{x+W-6} Q{x+W},{y} {x+W},{y+6} V{y+HEAD} Z" fill="{col}" stroke="#555" stroke-width="1.2"/>')
    s.append(f'<text x="{x+W/2}" y="{y+20}" text-anchor="middle" font-size="15" font-weight="700" fill="#222">{name}</text>')
    for i, (f, t, tag) in enumerate(rows):
        ty = y + HEAD + i*ROW + 14
        if i % 2: s.append(f'<rect x="{x+1}" y="{y+HEAD+i*ROW}" width="{W-2}" height="{ROW}" fill="#fafafa"/>')
        it = ' font-style="italic"' if tag == "E" else ""
        s.append(f'<text x="{x+8}" y="{ty}" font-size="11.5" fill="#222"{it}><tspan font-weight="700">{e(f)}</tspan><tspan fill="#555"> : {e(t)}</tspan></text>')
        if tag: s.append(f'<text x="{x+W-8}" y="{ty}" text-anchor="end" font-size="11" font-weight="700" fill="{TAGCOL[tag]}">[{tag}]</text>')
for (a, b, label, pts, dashed) in E:
    segs = list(zip(pts, pts[1:])); p, q = max(segs, key=lambda g: abs(g[0][0]-g[1][0]) + abs(g[0][1]-g[1][1]))
    mx, my = (p[0]+q[0])/2, (p[1]+q[1])/2
    lines = label.split("|")
    wb = max(len(l) for l in lines) * 6.4 + 14; hb = 16 * len(lines) + 4
    s.append(f'<rect x="{mx-wb/2}" y="{my-hb/2}" width="{wb}" height="{hb}" rx="3" fill="#fff" stroke="#bbb" stroke-width="0.6"/>')
    for k, l in enumerate(lines): s.append(f'<text x="{mx}" y="{my-hb/2+14+k*16}" text-anchor="middle" font-size="11" fill="#333">{e(l.strip())}</text>')
s.append(f'<rect x="{lx}" y="{ly}" width="340" height="140" rx="6" fill="#f5f5f5" stroke="#999"/><text x="{lx+12}" y="{ly+22}" font-size="13" font-weight="700">Legend</text>')
for k, (t, d) in enumerate(LEGEND):
    yy = ly + 44 + k*19
    s.append(f'<text x="{lx+12}" y="{yy}" font-size="11.5" font-weight="700" fill="{TAGCOL[t]}">{"["+t+"]" if t else "•"}</text><text x="{lx+48}" y="{yy}" font-size="11.5" fill="#333">{e(d)}</text>')
s.append(f'<text x="{lx}" y="{ly+180}" font-size="17" font-weight="700" fill="#222">{e(TITLE[0])}</text><text x="{lx}" y="{ly+201}" font-size="13" fill="#444">{e(TITLE[1])}</text>')
for k, l in enumerate(TITLE[2:]): s.append(f'<text x="{lx}" y="{ly+228+k*17}" font-size="12" fill="#444">{e(l)}</text>')
s.append("</svg>")
open(os.path.join(out, "database_design.svg"), "w").write("\n".join(s))
print("ok", TOTAL_W, TOTAL_H)
