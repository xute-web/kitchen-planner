import { drawingHeight, drawingWidth } from './viewport';

export function downloadFile(content: string, type: string, filename: string) {
  downloadBlob(new Blob([content], { type }), filename);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface DrawingItem {
  name: string;
  dimensions: string;
  note?: string;
}

export async function downloadDrawing(drawing: SVGSVGElement, room: string, floor: DrawingItem[], upper: DrawingItem[]) {
  const copy = drawing.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('viewBox', `0 0 ${drawingWidth} ${drawingHeight}`);
  copy.setAttribute('width', String(drawingWidth));
  copy.setAttribute('height', String(drawingHeight));
  copy.removeAttribute('tabindex');
  copy.style.background = '#f9f9f1';

  // Preserve the drawing's presentation when the SVG is opened outside the app.
  const properties = ['color', 'fill', 'fill-opacity', 'stroke', 'stroke-width',
    'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'paint-order',
    'font-family', 'font-size', 'font-style', 'font-weight'];
  const copies = copy.querySelectorAll<SVGElement>('[class], text');
  drawing.querySelectorAll<SVGElement>('[class], text').forEach((node, index) => {
    const style = getComputedStyle(node);
    for (const property of properties) {
      const value = style.getPropertyValue(property);
      // The SVG already contains local references to its patterns and gradients.
      if (value && !value.startsWith('url(')) copies[index].style.setProperty(property, value);
    }
  });
  copy.querySelectorAll('.resize-handle, .drag-ghost, .snap-guide, .opening-zone').forEach(node => node.remove());

  const source = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], {
    type: 'image/svg+xml;charset=utf-8',
  }));
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = 2.5;
    const padding = 26;
    const drawingTop = 85;
    const groups = [
      { title: 'Нижний ряд · ширина × глубина', prefix: 'Н', items: floor },
      { title: 'Верхний ряд · ширина × высота × глубина', prefix: 'В', items: upper },
    ].filter(group => group.items.length);
    const rowHeight = 30;
    const canvas = document.createElement('canvas');
    canvas.width = (drawingWidth + 2 * padding) * scale;
    canvas.height = Math.ceil((drawingTop + drawingHeight + padding +
      groups.reduce((total, group) => total + 42 + group.items.length * rowHeight, 0)) * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.scale(scale, scale);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width / scale, canvas.height / scale);
    context.fillStyle = '#18372d';
    context.font = 'bold 24px system-ui, sans-serif';
    context.fillText('План кухни', padding, 36);
    context.font = '15px system-ui, sans-serif';
    context.fillText(room, padding, 62);
    context.drawImage(image, padding, drawingTop, drawingWidth, drawingHeight);

    copy.querySelectorAll<SVGElement>('[data-drawing-label]').forEach(node => {
      const [x, y] = node.getAttribute('data-drawing-point')!.split(' ').map(Number);
      const label = node.getAttribute('data-drawing-label')!;
      const cx = padding + x;
      const cy = drawingTop + y;
      context.font = 'bold 8px system-ui, sans-serif';
      const width = context.measureText(label).width + 7;
      context.fillStyle = label.startsWith('В') ? '#375882' : '#25594c';
      context.fillRect(cx - width / 2, cy - 6, width, 12);
      context.fillStyle = '#fff';
      context.textAlign = 'center';
      context.fillText(label, cx, cy + 3);
    });

    let y = drawingTop + drawingHeight + 20;
    context.textAlign = 'left';
    for (const group of groups) {
      context.fillStyle = '#18372d';
      context.font = 'bold 16px system-ui, sans-serif';
      context.fillText(group.title, padding, y);
      y += 14;
      group.items.forEach((item, index) => {
        context.fillStyle = index % 2 ? '#fff' : '#eff4ef';
        context.fillRect(padding, y, drawingWidth, rowHeight);
        context.fillStyle = '#18372d';
        context.font = '13px system-ui, sans-serif';
        context.fillText(`${group.prefix}${index + 1}   ${item.name}`, padding + 8, y + 19, 350);
        context.fillText(`${item.dimensions} мм${item.note ? `, ${item.note}` : ''}`, padding + 370, y + 19, drawingWidth - 378);
        y += rowHeight;
      });
      y += 28;
    }

    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('PNG unavailable');
    downloadBlob(png, 'plan-kuhni.png');
  } finally {
    URL.revokeObjectURL(source);
  }
}
