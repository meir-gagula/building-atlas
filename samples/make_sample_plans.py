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


def write_pdf_pages(path, pages):
    n = len(pages)
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>",
            ("<< /Type /Pages /Kids [" + " ".join(f"{3 + 2 * i} 0 R" for i in range(n)) + f"] /Count {n} >>").encode()]
    font_id = 3 + 2 * n
    for i, pg in enumerate(pages):
        content = "\n".join(pg.ops).encode('latin-1')
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /Contents {4 + 2 * i} 0 R /Resources << /Font << /F1 {font_id} 0 R >> >> >>".encode())
        objs.append(b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream")
    objs.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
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
# opening marks, written next to each opening (they link the plan to the schedule)
for k in range(2):
    mid = (AX[k][1] + AX[k + 1][1]) / 2
    a.text(mid - 0.25, -0.9, 'W1', 9)
    a.text(mid - 1.75, 9.55, 'W2', 9)
    a.text(mid + 1.35, 9.55, 'W3', 9)
for x, dx in ((0.0, -1.1), (15.0, 0.45)):
    for k in range(2):
        zc = (AZ[k][1] + AZ[k + 1][1]) / 2
        a.text(x + dx, zc - 0.1, 'W4', 9)
a.text(2.75, 3.85, 'D1', 9)
a.text(11.25, 3.85, 'D1', 9)
a.text(9.75, 1.9, 'D2', 9)
a.text(3.25, 5.9, 'D2', 9)
# room names, as the architect writes them
for (x, z, n) in ((4.2, 2.0, 'LIVING'), (11.8, 2.0, 'KITCHEN'), (1.0, 6.6, 'BEDROOM'), (8.0, 6.6, 'MASTER BEDROOM')):
    a.text(x, z, n, 9)
a.title('A-101', 'TYPICAL FLOOR PLAN', 'ARCHITECTURE', 'B')
write_pdf(os.path.join(here, 'A-101_typical_floor.pdf'), a)

# ---- door and window schedule (W4 is 140 here but 120 on the plan, on purpose) ----
d = Page()
d.text(100, 760, 'DOOR AND WINDOW SCHEDULE', 14, raw=True)
cols = [100, 200, 300, 400, 500]
for x, h in zip(cols, ['MARK', 'WIDTH', 'HEIGHT', 'SILL', 'TYPE']):
    d.text(x, 720, h, 10, raw=True)
rows = [('W1', '160', '150', '90', 'ALUMINIUM WINDOW'), ('W2', '120', '150', '90', 'ALUMINIUM WINDOW'),
        ('W3', '220', '230', '0', 'SLIDING DOOR'), ('W4', '140', '150', '90', 'ALUMINIUM WINDOW'),
        ('D1', '90', '210', '-', 'WOOD DOOR'), ('D2', '80', '210', '-', 'WOOD DOOR')]
for i, r in enumerate(rows):
    y = 695 - i * 22
    for x, val in zip(cols, r):
        d.text(x, y, val, 10, raw=True)
    d.ops.append(f"q 0.4 w 95 {y - 7} m 700 {y - 7} l S Q")
d.ops.append("q 0.8 w 95 712 m 700 712 l S Q")
d.text(100, 520, 'ALL DIMENSIONS IN CM', 9, raw=True)
d.title('A-501', 'DOOR AND WINDOW SCHEDULE', 'ARCHITECTURE', 'B')
write_pdf(os.path.join(here, 'A-501_door_window_schedule.pdf'), d)

# ---- section with levels: floors are 3.30 m apart ----
c = Page()
x0, x1 = 300, 300 + 15 * K
for i, lv in enumerate([0.0, 3.3, 6.6, 9.9]):
    y = OY + lv * K / 1.0 * 0.55
    c.ops.append(f"q 1.2 w {x0:.1f} {y:.1f} m {x1:.1f} {y:.1f} l S Q")
    label = ('FIN. FLOOR' if i < 3 else 'ROOF')
    c.text(x1 + 20, y - 3, f"{'+' if lv > 0 else '±'}{lv:.2f}", 10, raw=True)
    c.text(x1 + 70, y - 3, label, 9, raw=True)
yp = OY + 11.0 * K * 0.55
c.text(x1 + 20, yp - 3, '+11.00', 10, raw=True); c.text(x1 + 70, yp - 3, 'PARAPET', 9, raw=True)
for lv in (2.7, 6.0, 9.3):
    y = OY + lv * K * 0.55
    c.ops.append(f"q 0.4 w [4 3] 0 d {x0:.1f} {y:.1f} m {x1:.1f} {y:.1f} l S Q")
    c.text(x0 - 60, y - 3, f'+{lv:.2f}', 9, raw=True); c.text(x0 - 110, y - 3, 'CLG', 9, raw=True)
# slab soffits 30 cm under each upper level, and beams hanging to 75 cm under it (short lines)
for lv in (3.3, 6.6, 9.9):
    ys = OY + (lv - 0.30) * K * 0.55
    c.ops.append(f"q 0.9 w {x0:.1f} {ys:.1f} m {x1:.1f} {ys:.1f} l S Q")
    yb = OY + (lv - 0.75) * K * 0.55
    for bx in (x0, x0 + 7.5 * K - 0.15 * K, x1 - 0.3 * K):
        c.ops.append(f"q 0.9 w {bx:.1f} {yb:.1f} m {bx + 0.3 * K:.1f} {yb:.1f} l S Q")
c.title('A-301', 'SECTION A-A', 'ARCHITECTURE', 'B')
write_pdf(os.path.join(here, 'A-301_section.pdf'), c)

# ---- general structural notes ----
nt = Page()
for i, line in enumerate(['GENERAL NOTES', '1. CONCRETE FOR COLUMNS: B-40', '2. CONCRETE FOR SLABS AND BEAMS: B-30',
                          '3. CONCRETE FOR FOUNDATIONS: B-30', '4. CONCRETE COVER 30 mm', '5. ALL DIMENSIONS IN CM']):
    nt.text(100, 760 - i * 24, line, 11 if i == 0 else 10, raw=True)
nt.title('S-001', 'GENERAL NOTES', 'STRUCTURAL', 'A')
write_pdf(os.path.join(here, 'S-001_general_notes.pdf'), nt)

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

# ---- technical specification, 2 pages (columns B-30 here, B-40 in the general notes: planted) ----
sp1, sp2 = Page(), Page()
sp1.text(100, 790, 'TECHNICAL SPECIFICATION', 14, raw=True)
for pg, lines in ((sp1, ['02.01 CAST IN SITU CONCRETE: ALL CONCRETE ACCORDING TO THE GENERAL NOTES.',
                         '02.02 CONCRETE FOR COLUMNS B-30, MAX AGGREGATE 19 MM, MECHANICAL VIBRATION.',
                         '02.03 CONCRETE FOR SLABS AND BEAMS B-30, WET CURING 7 DAYS.',
                         '04.01 MASONRY: EXTERIOR WALLS CONCRETE BLOCK 22 CM WITH THERMAL INSULATION 5 CM.',
                         '04.02 INTERIOR WALLS CONCRETE BLOCK 10 CM.',
                         '05.01 WATERPROOFING: ROOF BITUMEN MEMBRANES 2 LAYERS, FLOOD TEST 72 HOURS.']),
                  (sp2, ['06.01 DOORS: INTERIOR DOORS SOLID WOOD, STEEL FRAME 1.25 MM.',
                         '09.01 PLASTER: INTERIOR GYPSUM PLASTER 1.5 CM, EXTERIOR CEMENT PLASTER 3 LAYERS.',
                         '10.01 TILING: PORCELAIN 60X60 R10, WET ROOMS R11.',
                         '12.01 ALUMINIUM: WINDOWS SERIES 7000 OR EQUAL, DOUBLE GLAZING 4-12-4.'])):
    for i, line in enumerate(lines):
        pg.text(100, 750 - i * 26, line, 10, raw=True)
sp1.title('SP-01', 'TECHNICAL SPECIFICATION', 'SPECIFICATION', 'A')
sp2.title('SP-01', 'TECHNICAL SPECIFICATION', 'SPECIFICATION', 'A')
write_pdf_pages(os.path.join(here, 'SP-01_specification.pdf'), [sp1, sp2])
print('spec written')

# ---- sheet index (S-201 is listed at revision D, the uploaded sheet is C: planted) ----
gi = Page()
gi.text(100, 790, 'SHEET INDEX', 14, raw=True)
for x, h in zip((100, 190, 560), ('SHEET', 'TITLE', 'REV')):
    gi.text(x, 755, h, 10, raw=True)
gi.ops.append("q 0.8 w 95 747 m 620 747 l S Q")
index_rows = [('G-001', 'SHEET INDEX', 'A'), ('A-001', 'SITE PLAN AND BUILDING LINES', 'B'), ('A-101', 'TYPICAL FLOOR PLAN', 'B'),
              ('A-102', 'ROOF PLAN', 'A'), ('A-201', 'ELEVATIONS', 'B'), ('A-301', 'SECTION A-A', 'B'),
              ('A-501', 'DOOR AND WINDOW SCHEDULE', 'B'), ('A-601', 'REFLECTED CEILING PLAN', 'A'), ('S-001', 'GENERAL NOTES', 'A'),
              ('S-101', 'FOUNDATION PLAN', 'B'), ('S-201', 'COLUMNS AND SLAB PLAN', 'D'), ('S-301', 'REBAR SCHEDULES', 'A'),
              ('E-101', 'ELECTRICAL PLAN', 'A'), ('P-101', 'PLUMBING AND DRAINAGE PLAN', 'A'), ('M-101', 'HVAC PLAN', 'A'),
              ('FS-001', 'FIRE SAFETY PLAN', 'A'), ('L-001', 'LANDSCAPE PLAN', 'A'), ('SP-01', 'TECHNICAL SPECIFICATION', 'A')]
for i, (no, name, rev) in enumerate(index_rows):
    y = 728 - i * 22
    gi.text(100, y, no, 10, raw=True); gi.text(190, y, name, 10, raw=True); gi.text(560, y, rev, 10, raw=True)
    gi.ops.append(f"q 0.3 w 95 {y - 7} m 620 {y - 7} l S Q")
gi.title('G-001', 'SHEET INDEX', 'GENERAL', 'A')
write_pdf(os.path.join(here, 'G-001_sheet_index.pdf'), gi)
print('index written')

# ---- site plan with ground levels: existing (EGL) rises to the back, designed (FGL) is cut level ----
# Planted: FGL +48.58 at the entrance is 2 cm under the floor, the back yard slopes toward the building, a cut of about 1.3 m at the back.
lp = Page(); lp.axes()
for (x1, z1, x2, z2) in ((0, 0, 15, 0), (15, 0, 15, 9), (15, 9, 0, 9), (0, 9, 0, 0)):
    lp.line(x1, z1, x2, z2, 1.2)
lp.text(860, 175, '+-0.00 = +48.60', 10, raw=True)
lp.ops[-1] = lp.ops[-1].replace('(+-0.00', '(\xb10.00')
for (x, z, v, lab) in ((7.5, -1.2, '48.58', 'FGL'), (-1.5, 4.5, '48.30', 'FGL'), (16.5, 4.5, '48.30', 'FGL'), (7.5, 10.3, '48.25', 'FGL'),
                       (7.5, 15.0, '48.45', 'FGL'), (7.5, -5.0, '48.15', 'FGL'),
                       (-4.0, -6.0, '47.90', 'EGL'), (19.0, -6.0, '47.95', 'EGL'), (-4.0, 17.0, '49.90', 'EGL'), (19.0, 17.0, '50.00', 'EGL'), (3.0, 7.0, '48.90', 'EGL'), (7.5, 17.5, '49.85', 'EGL')):
    lp.circle(x, z, 0.12)
    lp.text(x + 0.2, z + 0.15, v, 8)
    lp.text(x + 1.5, z + 0.15, lab, 7)
lp.text(860, 160, 'FGL = FINISHED GROUND LEVEL, EGL = EXISTING GROUND LEVEL', 7, raw=True)
lp.title('L-001', 'SITE DEVELOPMENT AND LEVELS', 'LANDSCAPE', 'A')
write_pdf(os.path.join(here, 'L-001_site_levels.pdf'), lp)
print('site written')

# ---- foundation plan: bored piles under the columns; planted: no pile under C3 ----
fp = Page(); fp.axes()
for (n, x) in AX:
    for (m, z) in AZ:
        if (n, m) == ('C', '3'):
            continue
        fp.circle(x, z, 0.3)
for k, line in enumerate(['FOUNDATION NOTES', '1. BORED PILES D=60 cm L=14 m, CAST IN SITU', '2. CONCRETE FOR FOUNDATIONS B-30',
                          '3. PILE CAPS 120/120/90, GRADE BEAMS 40/60', '4. SUSPENDED GROUND SLAB ON CARDBOARD VOID FORMERS (SWELLING CLAY)']):
    fp.text(860, 300 - k * 16, line, 9 if k else 10, raw=True)
fp.title('S-101', 'FOUNDATION PLAN', 'STRUCTURAL', 'B')
write_pdf(os.path.join(here, 'S-101_foundation.pdf'), fp)
print('foundation written')
