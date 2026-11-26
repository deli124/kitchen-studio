// The drawing the demo imports, apart from the demo itself so it can be read and tested alone.

/**
 * A flat as a designer would send it: 9.4 by 6.4 metres, drawn in millimetres with every wall as
 * its two faces, doors as gaps and windows as two lines in a gap. A kitchen-living room, a
 * bedroom, a hall and a bathroom.
 */
export function demoDrawing() {
  const walls = [
    { a: [0, 0], b: [9.4, 0], t: 0.2, holes: [[6.0, 6.9, 'door']] },
    { a: [0, 6.4], b: [9.4, 6.4], t: 0.2, holes: [[1.4, 3.4, 'window'], [6.6, 8.4, 'window']] },
    { a: [0, 0], b: [0, 6.4], t: 0.2, holes: [[2.2, 3.8, 'window']] },
    { a: [9.4, 0], b: [9.4, 6.4], t: 0.2, holes: [] },
    { a: [5.4, 0], b: [5.4, 6.4], t: 0.1, holes: [[1.2, 2.1, 'door']] },
    { a: [5.4, 3.0], b: [9.4, 3.0], t: 0.1, holes: [[0.4, 1.3, 'door']] },
    { a: [7.4, 0], b: [7.4, 3.0], t: 0.1, holes: [[1.0, 1.8, 'door']] },
  ]
  const lines = []
  for (const { a, b, t, holes } of walls) {
    const level = a[1] === b[1]
    const length = level ? b[0] - a[0] : b[1] - a[1]
    const at = (along, across) => (level ? [a[0] + along, a[1] + across] : [a[0] + across, a[1] + along])
    const line = (s0, c0, s1, c1) => lines.push([...at(s0, c0), ...at(s1, c1)])
    const stretches = []
    let from = -t / 2
    for (const [h0, h1] of holes) {
      stretches.push([from, h0])
      from = h1
    }
    stretches.push([from, length + t / 2])
    for (const [s0, s1] of stretches) {
      line(s0, -t / 2, s1, -t / 2)
      line(s0, t / 2, s1, t / 2)
      line(s0, -t / 2, s0, t / 2)
      line(s1, -t / 2, s1, t / 2)
    }
    for (const [h0, h1, kind] of holes)
      if (kind === 'window') {
        line(h0, -t / 6, h1, -t / 6)
        line(h0, t / 6, h1, t / 6)
      }
  }
  const mm = (n) => Math.round(n * 1000)
  return ['0', 'SECTION', '2', 'ENTITIES', ...lines.flatMap(([x1, y1, x2, y2]) => ['0', 'LINE', '8', 'A-WALL', '10', mm(x1), '20', mm(y1), '11', mm(x2), '21', mm(y2)]), '0', 'ENDSEC', '0', 'EOF', ''].join('\n')
}
