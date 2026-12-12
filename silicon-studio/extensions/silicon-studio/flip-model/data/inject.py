"""Silicon Studio - Flip corpus: puts real layout defects into a routed sky130hd GDSII for the /signoff data.

  python inject.py <in.gds> <out.gds> <seed> <defect>[,<defect>...]

Defects (on the routing layers of the top cell, sky130 GDS numbers): spacing (a met2 copy 0.07 um from a wire),
width (a 0.10 um met1 strip), area (a 0.10 um met1 square), short (a met2 bridge between two wires), open (a met2 wire
removed). The checkers decide what each one breaks; the answers read only their reports.
"""
import random
import sys

import klayout.db as db

MET1, MET2 = (68, 20), (69, 20)


def boxes(top, li):
	return [s for s in top.shapes(li).each() if s.is_box() or s.is_path() or s.is_polygon()]


def main():
	src, dst, seed, kinds = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4].split(',')
	rng = random.Random(seed)
	ly = db.Layout()
	ly.read(src)
	top = ly.top_cell()
	um = lambda v: int(round(v / ly.dbu))
	m1, m2 = ly.layer(*MET1), ly.layer(*MET2)
	core = top.bbox().enlarged(-um(8), -um(8))
	done = []
	for kind in kinds:
		wires = [s for s in boxes(top, m2) if core.contains(s.bbox().center())]
		if kind == 'spacing' and wires:
			b = rng.choice(wires).bbox()
			if b.width() >= b.height():
				top.shapes(m2).insert(db.Box(b.left, b.top + um(0.07), b.right, b.top + um(0.07) + b.height()))
			else:
				top.shapes(m2).insert(db.Box(b.right + um(0.07), b.bottom, b.right + um(0.07) + b.width(), b.top))
		elif kind in ('width', 'area'):
			c = db.Point(rng.randint(core.left, core.right), rng.randint(core.bottom, core.top))
			w, h = (um(0.10), um(1.2)) if kind == 'width' else (um(0.10), um(0.10))
			top.shapes(m1).insert(db.Box(c.x, c.y, c.x + w, c.y + h))
		elif kind == 'short' and len(wires) > 1:
			a = rng.choice(wires).bbox()
			near = sorted((s.bbox() for s in wires if not s.bbox().overlaps(a) and not s.bbox().touches(a)), key=lambda b: a.center().distance(b.center()))
			if not near:
				continue
			b = near[0]
			x0, x1 = sorted((a.center().x, b.center().x))
			y0, y1 = sorted((a.center().y, b.center().y))
			top.shapes(m2).insert(db.Box(x0, y0 - um(0.07), x1 + um(0.14), y0 + um(0.07)))
			top.shapes(m2).insert(db.Box(x1, y0 - um(0.07), x1 + um(0.14), y1 + um(0.07)))
		elif kind == 'open' and wires:
			long = sorted(wires, key=lambda s: -max(s.bbox().width(), s.bbox().height()))[:10]
			top.shapes(m2).erase(rng.choice(long))
		else:
			continue
		done.append(kind)
	ly.write(dst)
	print(','.join(done))


if __name__ == '__main__':
	main()
