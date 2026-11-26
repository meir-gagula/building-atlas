"""Makes two small vector PDF plans (architecture + structure) to test the plan builder.
No libraries needed. Scale 1:100 on A3. The structure plan has column B2 shifted 30 cm on purpose.
Run:  python make_sample_plans.py
"""
import os

K = 72 / 25.4 * 1000 / 100  # points per metre at 1:100
OX, OY = 220, 230
AX = [('A', 0.0), ('B', 7.5), ('C', 15.0)]
AZ = [('1', 0.0), ('2', 4.5), ('3', 9.0)]


def P(x, z):
    return OX + x * K, OY + z * K


class Page:
    def __init__(self):
        self.ops = []

    def line(self, x1, z1, x2, z2, w=0.7, dash=None):
        a, b = P(x1, z1), P(x2, z2)
        d = f"[{dash[0]} {dash[1]}] 0 d" if dash else "[] 0 d"
        self.ops.append(f"q {w} w {d} {a[0]:.2f} {a[1]:.2f} m {b[0]:.2f} {b[1]:.2f} l S Q")

    def rect(self, x, z, w, h, fill=True):
        a = P(x, z)
        self.ops.append(f"q 0.6 w {a[0]:.2f} {a[1]:.2f} {w * K:.2f} {h * K:.2f} re {'B' if fill else 'S'} Q")

    def arc(self, cx, cz, r, start_deg):
        # quarter circle from start_deg to start_deg+90 (bezier)
        import math
        k = 0.5523
        a0 = math.radians(start_deg); a1 = a0 + math.pi / 2
        p0 = (cx + r * math.cos(a0), cz + r * math.sin(a0)); p3 = (cx + r * math.cos(a1), cz + r * math.sin(a1))
        p1 = (p0[0] - k * r * math.sin(a0), p0[1] + k * r * math.cos(a0)); p2 = (p3[0] + k * r * math.sin(a1), p3[1] - k * r * math.cos(a1))
        q = [P(*p) for p in (p0, p1, p2, p3)]
        self.ops.append(f"q 0.4 w {q[0][0]:.2f} {q[0][1]:.2f} m {q[1][0]:.2f} {q[1][1]:.2f} {q[2][0]:.2f} {q[2][1]:.2f} {q[3][0]:.2f} {q[3][1]:.2f} c S Q")

    def circle(self, x, z, r):
        for s in (0, 90, 180, 270):
            self.arc(x, z, r, s)

    def text(self, x, z, s, size=10, raw=False):
        a = (x, z) if raw else P(x, z)
        s = s.replace('(', '\\(').replace(')', '\\)')
        self.ops.append(f"BT /F1 {size} Tf {a[0]:.2f} {a[1]:.2f} Td ({s}) Tj ET")

    def axes(self):
        for n, x in AX:
            self.line(x, -2.2, x, 11.2, 0.4, (6, 4)); self.circle(x, -2.7, 0.45); self.text(x - 0.12, -2.85, n, 11)
        for n, z in AZ:
            self.line(-2.2, z, 17.2, z, 0.4, (6, 4)); self.circle(-2.7, z, 0.45); self.text(-2.82, z - 0.15, n, 11)

    def wall(self, axis, at, a, b, t, gaps=()):
        """axis 'x': wall runs along x at z=at. gaps: (centre, width, kind)."""
        h = t / 2
        cuts = sorted(gaps)
        cur = a
        pieces = []
        for c, w, kind in cuts:
            pieces.append((cur, c - w / 2)); cur = c + w / 2
            if kind == 'window':
                if axis == 'x': self.line(c - w / 2, at, c + w / 2, at, 0.3); self.line(c - w / 2, at - h, c - w / 2, at + h, 0.3); self.line(c + w / 2, at - h, c + w / 2, at + h, 0.3)
                else: self.line(at, c - w / 2, at, c + w / 2, 0.3); self.line(at - h, c - w / 2, at + h, c - w / 2, 0.3); self.line(at - h, c + w / 2, at + h, c + w / 2, 0.3)
            else:  # door: leaf + swing
                if axis == 'x':
                    self.line(c - w / 2, at + h, c - w / 2, at + h + w, 0.4); self.arc(c - w / 2, at + h, w, 0)
                else:
                    self.line(at + h, c - w / 2, at + h + w, c - w / 2, 0.4); self.arc(at + h, c - w / 2, w, 0)
        pieces.append((cur, b))
        for p0, p1 in pieces:
            if p1 - p0 < 0.01: continue
            if axis == 'x':
                self.line(p0, at - h, p1, at - h, 0.8); self.line(p0, at + h, p1, at + h, 0.8)
                self.line(p0, at - h, p0, at + h, 0.8); self.line(p1, at - h, p1, at + h, 0.8)
            else:
                self.line(at - h, p0, at - h, p1, 0.8); self.line(at + h, p0, at + h, p1, 0.8)
                self.line(at - h, p0, at + h, p0, 0.8); self.line(at - h, p1, at + h, p1, 0.8)

    def title(self, no, name, disc, rev):
        self.ops.append("q 1 w 860 30 300 110 re S Q")
        for i, s in enumerate([f"{no}   REV {rev}", name, f"{disc}   SCALE 1:100", "SAMPLE PROJECT - NOT FOR CONSTRUCTION"]):
            self.ops.append(f"BT /F1 {12 if i == 0 else 9} Tf 870 {118 - i * 24} Td ({s}) Tj ET")


def write_pdf(path, page):
    content = "\n".join(page.ops).encode('latin-1')
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += f"{i} 0 obj\n".encode() + o + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    for o in offs:
        out += f"{o:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    open(path, 'wb').write(out)


here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'samples')
os.makedirs(here, exist_ok=True)

# ---- architecture ----
a = Page(); a.axes()
for (n, x) in AX:
    for (m, z) in AZ:
        a.rect(x - 0.2, z - 0.2, 0.4, 0.4, fill=False)
for k in range(2):
    x0, x1 = AX[k][1] + 0.2, AX[k + 1][1] - 0.2
    mid = (AX[k][1] + AX[k + 1][1]) / 2
    a.wall('x', 0.0, x0, x1, 0.25, [(mid, 1.6, 'window')])
    a.wall('x', 9.0, x0, x1, 0.25, [(mid - 1.5, 1.2, 'window'), (mid + 1.6, 2.2, 'window')])
for (n, x) in (AX[0], AX[2]):
    for k in range(2):
        z0, z1 = AZ[k][1] + 0.2, AZ[k + 1][1] - 0.2
        a.wall('z', x, z0, z1, 0.25, [((z0 + z1) / 2, 1.2, 'window')])
a.wall('x', 4.5, 0.2, 7.3, 0.1, [(3.0, 0.9, 'door')])
a.wall('x', 4.5, 7.7, 14.8, 0.1, [(11.5, 0.9, 'door')])
a.wall('z', 10.5, 0.125, 4.45, 0.1, [(2.0, 0.8, 'door')])
a.wall('z', 4.0, 4.55, 8.875, 0.1, [(6.0, 0.8, 'door')])
a.title('A-101', 'TYPICAL FLOOR PLAN', 'ARCHITECTURE', 'B')
write_pdf(os.path.join(here, 'A-101_typical_floor.pdf'), a)

# ---- structure: columns only, B2 moved 30 cm east ----
s = Page(); s.axes()
for (n, x) in AX:
    for (m, z) in AZ:
        dx = 0.3 if (n, m) == ('B', '2') else 0
        s.rect(x - 0.2 + dx, z - 0.2, 0.4, 0.4, fill=True)
s.text(860, 160, 'CONCRETE B-30, COLUMNS 40/40', 9, raw=True)
s.title('S-201', 'COLUMNS AND SLAB PLAN', 'STRUCTURAL', 'C')
write_pdf(os.path.join(here, 'S-201_columns.pdf'), s)
print('written to', here)
