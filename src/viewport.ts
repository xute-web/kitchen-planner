import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

const fitted = { x: 0, y: 0, zoom: 1 };
export const drawingWidth = 680;
export const drawingHeight = 470;

export function drawingPoint(svg: SVGSVGElement, x: number, y: number, vector = false) {
  const matrix = svg.getScreenCTM();
  return matrix ? new DOMPoint(x, y, 0, vector ? 0 : 1).matrixTransform(matrix.inverse()) : null;
}

export function useViewport(panMode = false) {
  const [view, setView] = useState(fitted);
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const [panning, setPanning] = useState(false);
  const space = useRef(false);
  const pan = useRef<{ id: number; x: number; y: number } | null>(null);

  function zoom(factor: number, point?: { x: number; y: number }) {
    setView(current => {
      const next = Math.max(1, Math.min(8, current.zoom * factor));
      if (next === 1) return fitted;
      const anchor = point ?? { x: current.x + drawingWidth / (2 * current.zoom), y: current.y + drawingHeight / (2 * current.zoom) };
      const ratio = current.zoom / next;
      return { x: anchor.x + (current.x - anchor.x) * ratio, y: anchor.y + (current.y - anchor.y) * ratio, zoom: next };
    });
  }

  useEffect(() => {
    if (!svg) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const point = drawingPoint(svg, event.clientX, event.clientY);
      zoom(event.deltaY < 0 ? 1.2 : 1 / 1.2, point ?? undefined);
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space' && (event.target === svg || svg.contains(event.target as Node))) {
        event.preventDefault();
        space.current = true;
      }
    };
    const keyUp = (event: KeyboardEvent) => { if (event.code === 'Space') space.current = false; };
    const blur = () => { space.current = false; };
    svg.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', blur);
    return () => {
      svg.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', blur);
    };
  }, [svg]);

  function start(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || pan.current || (event.target as Element).closest('.movable-module, .resize-handle, [data-upper-kind]') && !space.current && !panMode) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    setPanning(true);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const start = pan.current;
    if (!start || event.pointerId !== start.id) return;
    const delta = drawingPoint(event.currentTarget, event.clientX - start.x, event.clientY - start.y, true);
    start.x = event.clientX;
    start.y = event.clientY;
    if (delta) setView(current => ({ ...current, x: current.x - delta.x, y: current.y - delta.y }));
  }

  function finish(event: PointerEvent<SVGSVGElement>) {
    if (pan.current?.id !== event.pointerId) return;
    pan.current = null;
    setPanning(false);
  }

  return {
    zoom, level: view.zoom, reset: () => setView(fitted), panning,
    svgProps: { ref: setSvg, tabIndex: 0, viewBox: `${view.x} ${view.y} ${drawingWidth / view.zoom} ${drawingHeight / view.zoom}`,
      onPointerDownCapture: start, onPointerMove: move, onLostPointerCapture: finish },
  };
}
