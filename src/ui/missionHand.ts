const svgNS = 'http://www.w3.org/2000/svg';
let handId = 0;

/** Decorative open-palm cue. The adjacent instruction describes the gesture. */
export function missionHand(): SVGSVGElement {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 110 125');
  svg.setAttribute('width', '84');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  const id = `mission-palm-${++handId}`;
  const gradient = document.createElementNS(svgNS, 'linearGradient');
  gradient.id = id;
  gradient.setAttribute('x2', '0%');
  gradient.setAttribute('y2', '100%');
  for (const [offset, opacity] of [['0', '.44'], ['.45', '.13'], ['.77', '.26'], ['1', '.02']]) {
    const stop = document.createElementNS(svgNS, 'stop');
    stop.setAttribute('offset', offset);
    stop.setAttribute('stop-color', '#28e4ee');
    stop.setAttribute('stop-opacity', opacity);
    gradient.append(stop);
  }
  svg.append(gradient);

  function line(d: string, width: number, alpha: number) {
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', '#80faff');
    path.setAttribute('stroke-width', String(width));
    path.setAttribute('stroke-opacity', String(alpha));
    svg.append(path);
    return path;
  }

  const contour = `M44 120 Q44 110 37 105 Q27 98 20 85 L6 66
    C1 59 9 54 17 60 Q22 64 29 73 Q35 79 34 68
    L23 20 C21 10 33 8 36 17 L47 54 Q49 57 49 52
    L46 10 C45 0 59 -1 60 10 L62 52 Q63 56 65 52
    L70 17 C72 7 84 10 83 20 L78 57 Q78 62 81 59
    L94 34 C98 26 109 31 105 40 L93 70
    C90 81 92 93 82 104 Q78 109 78 120`;
  line(contour, 5, 0.12);
  line(contour, 1.8, 1).setAttribute('fill', `url(#${id})`);

  // Tendons, palm creases and paired flexion marks.
  line('M48 115 L38 81 L29 73 M55 115 L41 63 L30 19 M61 115 L56 59 L53 10 M67 115 L71 61 L77 17 M74 115 L85 68 L99 36', 1, 0.33);
  line('M37 67 Q57 56 86 74 M41 75 Q67 75 81 85 M37 79 Q54 82 55 103 M45 111 Q60 107 77 111 M46 116 H76', 1.1, 0.58);
  line('M29 31 l6 -2 M33 45 l6 -2 M50 24 h7 M51 39 h7 M72 31 l6 1 M70 45 l6 1 M93 46 l5 2 M88 56 l6 2 M17 72 l5 -4', 1.3, 0.74);

  for (const [x, y] of [[13, 64], [30, 19], [53, 11], [76, 18], [99, 37], [62, 83]]) {
    const ring = document.createElementNS(svgNS, 'circle');
    ring.setAttribute('cx', String(x));
    ring.setAttribute('cy', String(y));
    ring.setAttribute('r', y === 83 ? '6' : '3.2');
    ring.setAttribute('stroke', '#acffff');
    ring.setAttribute('stroke-width', '1.25');
    svg.append(ring);
    line(`M${x} ${y}h.01`, 2, 1);
  }
  return svg;
}
