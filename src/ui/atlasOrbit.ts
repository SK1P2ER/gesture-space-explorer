// SpaceLine's elliptical viewfinder, scaled to the stage. Coordinates are diagrammatic.
export function atlasOrbit(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const chart = document.createElementNS(ns, 'svg');
  chart.classList.add('sl-orbits');
  chart.setAttribute('viewBox', '0 0 1000 1000');
  chart.setAttribute('preserveAspectRatio', 'none');
  chart.setAttribute('aria-hidden', 'true');
  for (let index = 1; index <= 9; index++) {
    const x = 140 + 840 * index / 9;
    const y = 150 + 760 * index / 9;
    const arc = document.createElementNS(ns, 'path');
    arc.setAttribute('d', `M0 ${1000 - y} A${x} ${y} 0 0 1 ${x} 1000`);
    chart.append(arc);
  }
  return chart;
}
