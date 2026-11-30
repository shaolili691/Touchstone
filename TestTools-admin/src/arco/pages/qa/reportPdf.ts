/*
 * Report → PDF file in the browser (baseline "Export PDF"): the report is rendered at a fixed width, captured with
 * html2canvas and cut into A4 pages with jsPDF; the file is downloaded as "<report name>.pdf".
 * Pages are images (Chinese text needs no embedded font); a page footer carries "current / total".
 */

const A4_WIDTH = 595; // pt
const A4_HEIGHT = 842;
const MARGIN = 16;
const FOOTER = 20;
export const EXPORT_WIDTH = 1190; // px, width of the export container (baseline)
const PDF_WIDTH = A4_WIDTH - MARGIN * 2;
const PAGE_HEIGHT = A4_HEIGHT - MARGIN - FOOTER;

/** html2canvas draws SVG through an image, where CSS variables do not resolve: write the computed colors into the SVG. */
const inlineSvgColors = (root: HTMLElement) => {
  root.querySelectorAll<SVGElement>('svg, svg *').forEach((el) => {
    const cs = getComputedStyle(el);
    if (cs.fill && cs.fill !== 'none') el.setAttribute('fill', cs.fill);
    if (cs.stroke && cs.stroke !== 'none') el.setAttribute('stroke', cs.stroke);
    if (el.tagName.toLowerCase() === 'svg') {
      const r = el.getBoundingClientRect();
      if (!el.getAttribute('width') && r.width) el.setAttribute('width', String(r.width));
      if (!el.getAttribute('height') && r.height) el.setAttribute('height', String(r.height));
    }
  });
};

/** Block boundaries (cards) in canvas pixels, so a page break falls between cards where possible. */
const breakPoints = (root: HTMLElement, scale: number) => {
  const top = root.getBoundingClientRect().top;
  const points = new Set<number>();
  root.querySelectorAll<HTMLElement>('.ms-rp-head, .ms-rp-analysis, .ms-card, .arco-table-tr').forEach((el) => {
    const r = el.getBoundingClientRect();
    points.add(Math.round((r.bottom - top) * scale));
  });
  return Array.from(points).sort((a, b) => a - b);
};

export const exportReportPdf = async (root: HTMLElement, name: string) => {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
  inlineSvgColors(root);
  const scale = Math.min(2, (window.devicePixelRatio || 1) * 1.5);
  // page color = the report's own background (first non-transparent one up the tree)
  let background = '#f2f3f5';
  for (let el: HTMLElement | null = root; el; el = el.parentElement) {
    const c = getComputedStyle(el).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) { background = c; break; }
  }
  const canvas = await html2canvas(root, { scale, backgroundColor: background, useCORS: true, logging: false, windowWidth: root.scrollWidth });
  const pxPerPt = canvas.width / PDF_WIDTH; // canvas pixels per PDF point
  const pageHeightPx = Math.floor(PAGE_HEIGHT * pxPerPt);
  const points = breakPoints(root, scale);

  // page slices: as close to a full page as possible, ending at a card / row boundary when one is in the lower 40 %
  const slices: [number, number][] = [];
  let y = 0;
  while (y < canvas.height) {
    const start = y;
    const limit = Math.min(canvas.height, start + pageHeightPx);
    let end = limit;
    if (limit < canvas.height) {
      const candidates = points.filter((p) => p > start + pageHeightPx * 0.6 && p <= limit);
      if (candidates.length) end = candidates[candidates.length - 1];
    }
    slices.push([start, end]);
    y = end;
  }

  const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait', compress: true });
  slices.forEach(([from, to], i) => {
    if (i > 0) pdf.addPage();
    const part = document.createElement('canvas');
    part.width = canvas.width; part.height = to - from;
    const ctx = part.getContext('2d')!;
    ctx.fillStyle = background; ctx.fillRect(0, 0, part.width, part.height);
    ctx.drawImage(canvas, 0, from, canvas.width, to - from, 0, 0, canvas.width, to - from);
    const [br, bg, bb] = (background.match(/\d+(\.\d+)?/g) || ['247', '248', '250']).map(Number);
    pdf.setFillColor(br, bg, bb); pdf.rect(0, 0, A4_WIDTH, A4_HEIGHT, 'F');
    pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', MARGIN, MARGIN, PDF_WIDTH, (to - from) / pxPerPt);
    pdf.setFontSize(9); pdf.setTextColor(134, 144, 156);
    pdf.text(`${i + 1} / ${slices.length}`, A4_WIDTH / 2, A4_HEIGHT - 8, { align: 'center' });
  });
  pdf.save(`${name.replace(/[\\/:*?"<>|]/g, '_')}.pdf`);
};
