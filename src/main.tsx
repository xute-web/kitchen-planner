import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { animate } from 'motion/mini';
import {
  initialPlan, openingNames, validDistance, validatePlan, wallLength, wallNames, wallPoint,
} from './plan';
import type { KitchenPlan, Opening, OpeningKind, Wall } from './plan';
import './style.css';
import { arrange, catalog, faceRoomAtWall, findFreePosition, gridStep, hasStandardWidths, keepInside, makeModule, moduleIssue, moduleKinds, nearestFreePosition, openingZone, outline, overlaps, resizeSnapEdges, rotateModule, shiftGroup, snapToNeighbors, snapToWalls, widthsFor } from './layout';
import { defaultHeights, findUpperPosition, hoodAboveCooktop, roomHeightIssue, upperCatalog, upperError, upperFootprint, upperSize } from './upper';
import type { UpperUnit } from './upper';
import type { ArrangementOptions, Footprint, LayoutMode, ModuleKind } from './layout';
import { drawingHeight, drawingPoint, drawingWidth, useViewport } from './viewport';
import { createModule, fromFootprint, getFootprint, migrateModule, resizeFromEdge, resizeModule, tryRotation } from './modules';
import type { Handle, KitchenModule, ResizeEdge } from './modules';
import { downloadFile, downloadDrawing } from './download';
import { Home, KitchenMark } from './home';
import type { KitchenTemplate } from './home';

const kinds = ['window', 'door'] as const;
const walls = Object.keys(wallNames) as Wall[];
const floorKinds: ModuleKind[] = [...moduleKinds, 'cornerL', 'cornerBlind'];
const moduleLabels: Record<ModuleKind, string> = {
  cabinet: 'Тумба', drawers: 'Ящики', worktop: 'Столешница', dishwasher: 'ПММ',
  sink: 'Мойка', oven: 'Духовка', filler: 'Добор', cornerL: 'уг. шкафчик', cornerBlind: 'Глухой угол',
  dishwasherWide: 'ПММ', mixed: 'Ящик + дверь', push: 'Тумба', hob: 'Плита', fridge: 'Холодильник', tall: 'Пенал',
  fridgeCompact: 'Холодильник', fridgeWide: 'Холодильник', fridgeDouble: 'Холодильник',
};
type Mode = LayoutMode | 'manual' | '';
interface Snapshot {
  plan: KitchenPlan;
  mode: Mode;
  manual: KitchenModule[];
  wall: Wall;
  counts: Partial<Record<ModuleKind, number>>;
  upper: UpperUnit[];
  heights: typeof defaultHeights;
  widths?: Partial<Record<ModuleKind, number>>;
  arrangement?: ArrangementOptions;
}
interface SavedPlan { name: string; snapshot: Snapshot }
const storageKey = 'remontkomnat.plans.v2';
const legacyStorageKey = 'remontkomnat.plans.v1';
const sampleModules = [
  makeModule('cabinet', 400),
  { ...makeModule('worktop', 1200), x: 400 },
  { ...makeModule('sink'), x: 1600 },
  { ...makeModule('dishwasher'), x: 2200 },
  { ...makeModule('worktop', 650), x: 2650 },
  { ...makeModule('cornerL'), x: 3300, corner: 'east' },
  { ...rotateModule(makeModule('hob')), x: 3640, y: 900 },
  { ...makeModule('fridge'), x: 3600, y: 1500, rotation: 90 },
] satisfies Footprint[];
const sampleSelection = 2;
const sampleCounts = { cabinet: 1, hob: 1, worktop: 2, dishwasher: 1, sink: 1, fridge: 1 };
const sampleModels = () => sampleModules.map((box, i) => fromFootprint(box, `sample-${i}`));
const straightModules = [
  ...sampleModules.slice(0, 4),
  { ...makeModule('hob'), x: 2650 },
  { ...makeModule('fridge'), x: 3250 },
];
const templates: KitchenTemplate[] = [
  { name: 'Линейная', description: 'Гарнитур вдоль одной стены', modules: straightModules },
  { name: 'Г-образная', description: 'Две смежные стены', modules: sampleModules },
  { name: 'П-образная', description: 'Рабочие зоны вдоль трёх стен', modules: [
    makeModule('cornerL'),
    { ...makeModule('worktop', 700), x: 900 },
    ...sampleModules.slice(2),
    getFootprint({ ...createModule('worktop', 760), rotation: 270, y: 900 }),
  ] },
  { name: 'С островом', description: 'Отдельная столешница в центре', modules: [
    ...straightModules, { ...makeModule('worktop', 1200), x: 1500, y: 1650 },
  ] },
];
const plannerHash = '#planner';
const noop = () => {};

function migrateSnapshot(snapshot: Omit<Snapshot, 'manual'> & { manual: (KitchenModule | Footprint)[] }): Snapshot {
  if (!snapshot.plan?.room || !snapshot.plan.openings?.window || !snapshot.plan.openings?.door || !Array.isArray(snapshot.manual)
    || !Array.isArray(snapshot.upper) || !snapshot.heights || !snapshot.counts || !walls.includes(snapshot.wall)
    || !['', 'manual', 'straight', 'corner'].includes(snapshot.mode)) throw new Error('Неверный формат плана');
  const manual = snapshot.manual.map((item, i) => migrateModule(item, `module-${i}`));
  if (!manual.every(item => [item.x, item.y, item.width, item.depth, item.minWidth, item.maxWidth, item.minDepth, item.maxDepth]
    .every(value => Number.isSafeInteger(value)) && !!item.resizable && !!item.handle
    && ['none', 'door', 'drawers', 'door+drawers'].includes(item.handle.kind)
    && Number.isSafeInteger(item.handle.drawersCount) && item.handle.drawersCount >= 1 && item.handle.drawersCount <= 4
    && item.width > 0 && item.depth > 0 && item.x >= 0 && item.y >= 0 && [0, 90, 180, 270].includes(item.rotation))) {
    throw new Error('Неверные размеры модулей');
  }
  return { ...snapshot, manual };
}

function ModulePreview({ kind, width }: { kind: ModuleKind | UpperUnit['kind']; width: number }) {
  const corner = kind === 'cornerL';
  const height = kind === 'worktop' ? 9 : kind === 'hood' ? 25 : kind === 'filler' ? 76
    : kind === 'fridgeCompact' ? 65 : kind.startsWith('fridge') || kind === 'tall' ? 106 : 68;
  const faceWidth = Math.max(16, Math.min(137, 48 + (width - 200) / 8));
  const depth = kind === 'filler' ? 16 : kind === 'cupboard' || kind === 'hood' ? 42 : 62;
  const x = 150 - faceWidth / 2 + depth / 2;
  const y = height > 90 ? 54 : 75;
  const right = x + faceWidth;
  const back = y - depth * .38;
  const angle = faceWidth * .22;
  const fridge = kind.startsWith('fridge');
  const appliance = fridge || kind === 'dishwasher' || kind === 'dishwasherWide' || kind === 'oven' || kind === 'hood';
  const frontColor = appliance ? '#dce6e9' : 'url(#preview-wood)';
  const pull = (px: number, py: number) => <path d={`M${px - 8} ${py}h16`} fill="none" strokeWidth="3.5" strokeLinecap="round" />;
  const panel = <rect x="9" y="10" width="82" height="80" rx="2" fill="none" />;
  return <svg className="module-preview" viewBox="0 0 300 172" aria-hidden="true">
    <defs>
      <pattern id="preview-wood" width="14" height="28" patternUnits="userSpaceOnUse">
        <rect width="14" height="28" fill="#e8cd9e" />
        <path d="M2 0Q4 14 2 28M8 0Q6 15 8 28M12 0v28" fill="none" stroke="#b69765" opacity=".34" />
      </pattern>
    </defs>
    <g stroke="#514732" strokeWidth="1.3" strokeLinejoin="round">
      {corner ? <>
        <path d="M42 48 150 24 258 48 219 62 150 47 81 62Z" fill="#f1dbb5" />
        <path d="M42 48v99l39 14V62Z" fill="#d2af77" />
        <path d="M81 62 150 47v99l-69 15Z M150 47l69 15v99l-69-15Z" fill="url(#preview-wood)" />
        <path d="M219 62l39-14v99l-39 14Z" fill="#cba570" />
        <path d="M81 72l69-15 69 15M81 150l69-15 69 15" fill="none" />
      </> : <>
        <path d={`M${x - depth} ${back}L${x} ${y}v${height}l${-depth} ${back - y}Z`}
          fill={appliance ? '#a2b9bd' : '#cba570'} />
        <path d={`M${x} ${y}L${right} ${y - angle}v${height}l${-faceWidth} ${angle}Z`} fill={frontColor} />
        <g transform={`matrix(${faceWidth / 100} ${-angle / 100} 0 ${height / 100} ${x} ${y})`}>
          {kind === 'cabinet' && <>{panel}{pull(76, 24)}</>}
          {kind === 'push' && panel}
          {kind === 'drawers' && <>{panel}<path d="M9 37h82M9 63h82" />{pull(50, 24)}{pull(50, 50)}{pull(50, 77)}</>}
          {kind === 'mixed' && <>{panel}<path d="M9 34h82" />{pull(50, 22)}{pull(76, 51)}</>}
          {kind === 'sink' && <path d="M9 27h82m-66 12v48m50-48v48" fill="none" />}
          {kind === 'hob' && <path d="M9 24h82m-82 9h82" fill="none" />}
          {(kind === 'dishwasher' || kind === 'dishwasherWide') && <>{panel}<path d="M9 27h82" />{pull(50, 39)}<path d="M67 18h4m5 0h4" /></>}
          {kind === 'oven' && <><rect x="9" y="12" width="82" height="69" rx="3" fill="#34464a" />
            <rect x="19" y="39" width="62" height="33" rx="3" fill="#84999c" /><path d="M20 33h60" stroke="#edf5f3" />
            <circle cx="29" cy="22" r="4" fill="#edf5f3" /><circle cx="71" cy="22" r="4" fill="#edf5f3" /></>}
          {fridge && <>{panel}{kind === 'fridgeDouble'
            ? <><path d="M50 10v80" />{pull(40, 47)}{pull(60, 47)}</>
            : <><path d={kind === 'fridgeCompact' ? 'M9 32h82' : 'M9 65h82'} />
              {pull(kind === 'fridgeWide' ? 28 : 73, 19)}{pull(kind === 'fridgeWide' ? 28 : 73, 73)}</>}</>}
          {kind === 'tall' && <>{panel}<path d="M9 55h82" />{pull(74, 31)}{pull(74, 73)}</>}
          {kind === 'filler' && <path d="M50 8v84" opacity=".5" />}
          {kind === 'cornerBlind' && <><path d="M47 9H9v82h38m0-82v82" fill="none" /><rect x="48" y="10" width="43" height="80" fill="#ceae7a" />{pull(31, 25)}</>}
          {kind === 'cupboard' && <>{panel}<path d="M50 10v80" />{pull(36, 73)}{pull(64, 73)}</>}
          {kind === 'hood' && <><path d="M18 62h64M18 75h64" />{pull(80, 38)}</>}
        </g>
        <path d={`M${x - depth} ${back}l${faceWidth} ${-angle}L${right} ${y - angle}L${x} ${y}Z`}
          fill={appliance ? '#edf3f3' : '#f1dbb5'} />
        <g transform={`matrix(${faceWidth / 100} ${-angle / 100} ${-depth / 100} ${(back - y) / 100} ${x} ${y})`}>
          {kind === 'sink' && <><rect x="18" y="22" width="65" height="61" rx="10" fill="#8fa7a8" />
            <rect x="25" y="30" width="51" height="46" rx="8" fill="#cddddd" />
            <circle cx="50" cy="53" r="5" fill="#62787c" /><path d="M50 81v11" strokeWidth="4" /></>}
          {kind === 'hob' && <><rect x="13" y="13" width="74" height="73" rx="4" fill="#37464a" />
            {[31, 68].flatMap(px => [33, 66].map(py => <circle key={`${px}-${py}`} cx={px} cy={py} r="10" fill="none" stroke="#d7e5e2" />))}</>}
        </g>
      </>}
    </g>
  </svg>;
}

function DistanceField({ label, value, onChange, min = 1, commitOnBlur = false }: {
  label: string; value: number; onChange: (value: number) => void; min?: number; commitOnBlur?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayedValue = draft ?? (Number.isNaN(value) ? '' : value);
  return <label className="field">
    <span>{label}</span>
    <span className="number-field">
      <input type="number" inputMode="numeric" min={min} step="1" value={displayedValue}
        aria-invalid={!validDistance(displayedValue === '' ? NaN : Number(displayedValue), min)}
        onChange={event => {
          if (commitOnBlur) setDraft(event.currentTarget.value);
          else onChange(event.currentTarget.valueAsNumber);
        }}
        onBlur={commitOnBlur ? event => {
          if (draft === null) return;
          setDraft(null);
          onChange(event.currentTarget.valueAsNumber);
        } : undefined}
        onKeyDown={commitOnBlur ? event => {
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === 'Escape') setDraft(null);
        } : undefined} />
      <span aria-hidden="true">мм</span>
    </span>
  </label>;
}

function PlanDrawing({ plan, validation, activeOpening, modules, selected, conflicts, onMove, onSelect, upper, heights, onUpperMove, onUpperSelect, upperActive, onResize, selectedUpper, preview = false }: {
  preview?: boolean;
  selectedUpper: number | null;
  onResize: (index: number, box: Footprint) => void;
  upperActive: boolean;
  upper: UpperUnit[];
  heights: typeof defaultHeights;
  onUpperMove: (index: number, unit: UpperUnit) => void;
  onUpperSelect: (index: number) => void;
  modules: Footprint[];
  selected: number;
  conflicts: boolean[];
  onMove: (index: number, position: Pick<Footprint, 'x' | 'y'>) => void;
  onSelect: (index: number) => void;
  plan: KitchenPlan;
  validation: ReturnType<typeof validatePlan>;
  activeOpening: OpeningKind | null;
}) {
  const drag = useRef<{ pointer: number; x: number; y: number; module: Footprint } | null>(null);
  const upperDrag = useRef<{ pointer: number; x: number; y: number; box: Footprint; target?: UpperUnit } | null>(null);
  const [ghost, setGhost] = useState<{ index: number; position: Pick<Footprint, 'x' | 'y'> } | null>(null);
  const [upperGhost, setUpperGhost] = useState<{ index: number; unit: UpperUnit } | null>(null);
  const resize = useRef<{ pointer: number; index: number; edge: ResizeEdge; start: number; original: Footprint; current: Footprint } | null>(null);
  const [resizeGhost, setResizeGhost] = useState<{ index: number; box: Footprint; blocked: boolean } | null>(null);
  const [showZones, setShowZones] = useState(false);
  const [grid, setGrid] = useState(true);
  const [panMode, setPanMode] = useState(false);
  const [dimensions, setDimensions] = useState(true);
  const viewport = useViewport(panMode);
  if (!validation.roomValid) {
    return <div className="drawing-empty">Укажите длину и ширину комнаты в целых миллиметрах больше нуля.</div>;
  }

  const { room, openings } = plan;
  const scale = Math.min(520 / (room.length + 300), 340 / (room.width + 300));
  const width = room.length * scale;
  const height = room.width * scale;
  const left = (drawingWidth - width) / 2;
  const top = (drawingHeight - height) / 2;
  const wallThickness = 150 * scale;
  const dimensionOffset = wallThickness + 16;
  const origin = activeOpening && wallPoint(room, openings[activeOpening].wall, 0);
  const opening = activeOpening && openings[activeOpening];
  const vertical = opening?.wall === 'west' || opening?.wall === 'east';
  const inset = opening?.wall === 'south' || opening?.wall === 'east' ? -22 : 22;
  const workTriangle = ['sink', 'hob', 'fridge'].map(type => modules.find(box => box.model?.type === type));

  return <>
    {!preview && <div className="view-toolbar" role="group" aria-label="Инструменты чертежа">
      <button type="button" aria-pressed={!panMode} onClick={() => setPanMode(false)} title="Выделение" aria-label="Выделение">↖</button>
      <button type="button" aria-pressed={panMode} onClick={() => setPanMode(true)} title="Перемещение чертежа" aria-label="Перемещение чертежа">✥</button>
      <button type="button" aria-pressed={dimensions} onClick={() => setDimensions(!dimensions)} title="Размерные линии" aria-label="Размерные линии">⊣</button>
      <button type="button" aria-pressed={grid} onClick={() => setGrid(!grid)} title="Сетка" aria-label="Сетка">▦</button>
      <button type="button" aria-pressed={showZones} onClick={() => setShowZones(!showZones)} title="Показать зоны открывания" aria-label="Показать зоны открывания">▧</button>
      <span className="toolbar-divider" aria-hidden="true" />
      <button type="button" aria-label="Уменьшить" disabled={viewport.level <= 1} onClick={() => viewport.zoom(1 / 1.25)}>−</button>
      <button type="button" aria-label="Увеличить" disabled={viewport.level >= 8} onClick={() => viewport.zoom(1.25)}>+</button>
      <button type="button" onClick={viewport.reset} title="Вписать в экран" aria-label="Вписать в экран">{Math.round(viewport.level * 100)}% ⌄</button>
    </div>}
    <svg className={viewport.panning ? 'drawing panning' : 'drawing'} {...viewport.svgProps}
      viewBox={preview ? `${left - 62} ${top - 66} ${width + 99} ${height + 100}` : viewport.svgProps.viewBox}
      tabIndex={preview ? undefined : viewport.svgProps.tabIndex} role="img" aria-labelledby="drawing-title">
    <title id="drawing-title">План сверху. Комната {room.length} на {room.width} мм. {validation.valid ? 'Проёмы размещены корректно.' : 'Есть ошибки размещения проёмов.'}</title>
    <defs>
      <pattern id="wall-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
        <rect width="5" height="5" fill="#8a9e8d" /><path d="M0 0v5" stroke="#314b40" strokeWidth="1.5" />
      </pattern>
      <pattern id="plan-wood" width="110" height="46" patternUnits="userSpaceOnUse">
        <rect width="110" height="46" fill="#ecd4a9" />
        <path d="M0 5q33 4 66 0t44 0M0 16q48-6 110 0M0 26q40 5 110-1M0 41q45-5 110-1" fill="none" stroke="#aa8552" strokeOpacity=".42" strokeWidth="3" />
      </pattern>
      <pattern id="minor-grid" x={left} y={top} width={100 * scale} height={100 * scale} patternUnits="userSpaceOnUse">
        <path d={`M ${100 * scale} 0 H 0 V ${100 * scale}`} fill="none" stroke="#dce9e3" strokeWidth=".75" />
      </pattern>
      <pattern id="grid" x={left} y={top} width={500 * scale} height={500 * scale} patternUnits="userSpaceOnUse">
        <path d={`M ${500 * scale} 0 H 0 V ${500 * scale}`} fill="none" stroke="#aabfb5" strokeWidth="1" />
      </pattern>
    </defs>
    <rect x={left - wallThickness} y={top - wallThickness} width={width + 2 * wallThickness}
      height={height + 2 * wallThickness} fill="url(#wall-hatch)" stroke="#223d32" strokeWidth="2" />
    <rect x={left} y={top} width={width} height={height} fill="#f9fcfa" />
    {grid && <>
      <rect x={left} y={top} width={width} height={height} fill="url(#minor-grid)" />
      <rect x={left} y={top} width={width} height={height} fill="url(#grid)" />
    </>}
    {modules.map((box, index) => {
      const zone = openingZone(resizeGhost?.index === index ? resizeGhost.box : box);
      return zone && (selected === index || showZones) && <rect key={index} className="opening-zone"
        x={left + zone.x * scale} y={top + zone.y * scale} width={zone.width * scale} height={zone.height * scale} />;
    })}
    {modules.map((box, index) => {
      const m = resizeGhost?.index === index ? resizeGhost.box : box;
      const cornerArm = m.model?.armWidth ?? 560;
      const cornerRight = m.corner === 'east' || m.corner === 'south';
      const cornerBottom = m.corner === 'south' || m.corner === 'west';
      const cornerTransform = `translate(${cornerRight ? m.width : 0} ${cornerBottom ? m.height : 0}) scale(${cornerRight ? -1 : 1} ${cornerBottom ? -1 : 1})`;
      const appliance = m.model?.type === 'dishwasher' || m.model?.type === 'fridge';
      const fill = conflicts[index] ? '#f4b6af' : appliance ? '#dce6eb' : 'url(#plan-wood)';
      const stroke = selected === index ? '#007780' : '#69543b';
      const sideways = m.rotation === 90 || m.rotation === 270;
      const frontWidth = sideways ? m.height : m.width;
      const frontDepth = sideways ? m.width : m.height;
      const caption = moduleLabels[m.kind ?? 'cabinet'];
      const short = m.width < caption.length * 60 && caption.length > 6 ? caption.slice(0, 5).trimEnd() + '…' : caption;
      const labelSize = Math.min(117, (m.width - 50) / (short.length * .73), (m.kind === 'cornerL' ? cornerArm : m.height) / 3);
      const labelBox = outline(m)[0];
      return <g key={index} className="movable-module" data-drawing-label={`Н${index + 1}`}
      data-drawing-point={`${left + (labelBox.x + labelBox.width * .22) * scale} ${top + (labelBox.y + labelBox.height * .83) * scale}`}
      opacity={ghost?.index === index ? .35 : 1}
      transform={`translate(${left + m.x * scale} ${top + m.y * scale}) scale(${scale})`}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current || resize.current) return;
        if (m.model?.locked) { onSelect(index); return; }
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, module: m };
        onSelect(index);
      }}
      onPointerMove={event => {
        const start = drag.current;
        const svg = event.currentTarget.ownerSVGElement;
        if (!start || start.pointer !== event.pointerId || !svg || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const delta = drawingPoint(svg, event.clientX - start.x, event.clientY - start.y, true);
        if (!delta) return;
        setGhost({ index, position: {
          x: Math.round(start.module.x + delta.x / scale),
          y: Math.round(start.module.y + delta.y / scale),
        } });
      }}
      onPointerUp={event => {
        const start = drag.current;
        const svg = event.currentTarget.ownerSVGElement;
        if (start?.pointer !== event.pointerId || !svg) return;
        const delta = drawingPoint(svg, event.clientX - start.x, event.clientY - start.y, true);
        if (!delta) return;
        if (event.clientX !== start.x || event.clientY !== start.y) {
          onMove(index, {
            x: Math.round(start.module.x + delta.x / scale),
            y: Math.round(start.module.y + delta.y / scale),
          });
        }
      }}
      onLostPointerCapture={() => { drag.current = null; setGhost(null); }}>
      <title>{catalog[m.kind ?? 'cabinet'].name} · {m.width} × {m.height} мм</title>
      <clipPath id={`module-caption-${index}`}>
        {outline(m).map((part, i) => <rect key={i} x={part.x - m.x} y={part.y - m.y} width={part.width} height={part.height} />)}
      </clipPath>
      {m.kind === 'cornerL' ? <g transform={cornerTransform}>
        <path d={`M0 0H${m.width}V${cornerArm}H${cornerArm}V${m.height}H0Z`}
          fill={fill} stroke={stroke} strokeWidth={selected === index ? 1.5 : 1} vectorEffect="non-scaling-stroke" />
        <path d={`M${m.width - 25} ${cornerArm - 30}H${cornerArm - 30}V${m.height - 25}`}
          className={`module-facade ${selected === index ? 'selected' : ''}`} vectorEffect="non-scaling-stroke" />
        {m.model?.handle.has && <path d={`M${cornerArm + 45} ${cornerArm - 70}h100 M${cornerArm - 70} ${cornerArm + 45}v100`}
          stroke="#514732" strokeWidth="15" pointerEvents="none" />}
      </g> : <rect width={m.width} height={m.height} fill={fill} stroke={stroke}
        strokeWidth={selected === index ? 1.5 : 1} vectorEffect="non-scaling-stroke" />}
      {m.kind !== 'cornerL' && m.kind !== 'filler' && <path
        d={`M${-frontWidth / 2 + 18} ${frontDepth / 2 - 15}H${frontWidth / 2 - 18}`}
        transform={`translate(${m.width / 2} ${m.height / 2}) rotate(${m.rotation ?? 0})`}
        className={`module-facade ${selected === index ? 'selected' : ''}`} vectorEffect="non-scaling-stroke" />}
      {m.model?.handle.has && m.kind !== 'cornerL' && Array.from({ length: m.model.handle.kind.includes('drawers') ? m.model.handle.drawersCount : 1 }, (_, handleIndex) => {
        const center = m.model?.handle.side === 'left' ? -100 : m.model?.handle.side === 'right' ? 100 : 0;
        const y = (m.rotation === 90 || m.rotation === 270 ? m.width : m.height) / 2 - 50 - handleIndex * 45;
        return <line key={handleIndex} x1={center - 55} x2={center + 55} y1={y}
        y2={y}
        transform={`translate(${m.width / 2} ${m.height / 2}) rotate(${m.rotation ?? 0})`}
        stroke="#69543b" strokeWidth="16" />;
      })}
      {m.kind === 'filler' && <g clipPath={`url(#module-caption-${index})`}><text className="filler-size" x={m.width / 2} y={m.height / 2}
        textAnchor="middle" dominantBaseline="central"
        style={{ fontSize: Math.min(120, Math.min(m.width, m.height) * .65, Math.max(m.width, m.height) / 7) }}
        transform={m.width < m.height ? `rotate(-90 ${m.width / 2} ${m.height / 2})` : undefined}>
        {Math.min(m.width, m.height)} мм
      </text></g>}
      {(m.kind === 'hob' || m.kind === 'sink') && <g className="appliance-symbol" stroke="#30463b" strokeWidth="14" fill="#faf4df"
        transform={`translate(${m.width / 2} ${m.height / 2}) rotate(${m.rotation ?? 0}) translate(-155 -125)`}>
        <rect width="310" height="250" rx="18" />
        {m.kind === 'hob' ? [72, 238].flatMap(x => [68, 181].map(y => <circle key={`${x}-${y}`} cx={x} cy={y} r="40" fill="none" />))
          : <><rect x="26" y="22" width="258" height="205" rx="40" fill="#d4d9ce" /><circle cx="155" cy="125" r="17" fill="none" /><path d="M155 48V-13q0-27 26-27" fill="none" /></>}
      </g>}
      {m.kind !== 'filler' && m.kind !== 'hob' && m.kind !== 'sink' && labelSize > 0 &&
        <text className="module-label" x={m.width / 2} style={{ fontSize: labelSize }} clipPath={`url(#module-caption-${index})`}
        y={m.kind === 'cornerL' ? (m.corner === 'south' || m.corner === 'west' ? m.height - 300 : 300) : m.height / 2}
        textAnchor="middle" dominantBaseline="central">
        {short}
      </text>}
      {resizeGhost?.index === index && <text x={m.width / 2} y={-38} textAnchor="middle" className="module-label">{m.width} × {m.height} мм</text>}
    </g>; })}
    {ghost && (() => {
      const target = { ...modules[ghost.index], ...ghost.position };
      const neighbors = modules.filter((_, i) => i !== ghost.index);
      const snapped = faceRoomAtWall(plan, snapToWalls(plan, snapToNeighbors(target, neighbors)));
      const allowed = (position: Footprint) => !moduleIssue(plan, position, neighbors);
      const preview = allowed(snapped) ? snapped : target;
      const blocked = !allowed(preview);
      return <>
        {preview.x !== target.x && <line className="snap-guide" x1={left + (preview.x < target.x ? preview.x : preview.x + preview.width) * scale}
          x2={left + (preview.x < target.x ? preview.x : preview.x + preview.width) * scale} y1={top} y2={top + height} />}
        {preview.y !== target.y && <line className="snap-guide" y1={top + (preview.y < target.y ? preview.y : preview.y + preview.height) * scale}
          y2={top + (preview.y < target.y ? preview.y : preview.y + preview.height) * scale} x1={left} x2={left + width} />}
        {outline(preview).map((part, i) =>
        <rect key={i} className={blocked ? 'drag-ghost blocked' : 'drag-ghost'} x={left + part.x * scale} y={top + part.y * scale}
          width={part.width * scale} height={part.height * scale} />)}
      </>;
    })()}
    {modules[selected] && (['left', 'right', 'top', 'bottom'] as const).map(edge => {
        const index = selected;
        const box = modules[index];
        const m = resizeGhost?.index === index ? resizeGhost.box : box;
        if (m.model?.locked) return null;
        const horizontal = edge === 'left' || edge === 'right';
        const widthAxis = horizontal !== (m.rotation === 90 || m.rotation === 270);
        if (!(widthAxis ? m.model?.resizable.w : m.model?.resizable.d)) return null;
        const x = horizontal ? (edge === 'left' ? 0 : m.width) : m.width / 2;
        const y = horizontal ? m.height / 2 : (edge === 'top' ? 0 : m.height);
        return <g key={edge} data-resize-edge={edge} className={`resize-handle ${horizontal ? 'horizontal' : 'vertical'} ${resizeGhost?.blocked ? 'blocked' : ''}`}
          transform={`translate(${left + (m.x + x) * scale} ${top + (m.y + y) * scale}) scale(${scale})`}
          onPointerDown={event => {
            if (event.button !== 0 || resize.current) return;
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            resize.current = { pointer: event.pointerId, index, edge, start: horizontal ? event.clientX : event.clientY, original: box, current: box };
          }}
          onPointerMove={event => {
            const start = resize.current;
            const svg = event.currentTarget.ownerSVGElement;
            if (start?.pointer !== event.pointerId || !svg) return;
            const delta = (horizontal ? event.clientX : event.clientY) - start.start;
            const vector = drawingPoint(svg, horizontal ? delta : 0, horizontal ? 0 : delta, true);
            if (!vector) return;
            const distance = (horizontal ? vector.x : vector.y) / scale;
            const neighbors = modules.filter((_, i) => i !== index);
            const candidate = resizeFromEdge(start.original, edge, distance, item => !moduleIssue(plan, item, neighbors),
              resizeSnapEdges(plan, start.original, neighbors, horizontal));
            start.current = candidate;
            const changed = horizontal ? candidate.width - box.width : candidate.height - box.height;
            setResizeGhost({ index, box: candidate, blocked: Math.abs(changed - distance * (edge === 'left' || edge === 'top' ? -1 : 1)) > gridStep });
          }}
          onPointerUp={event => {
            const start = resize.current;
            if (start?.pointer === event.pointerId && start.current !== start.original) onResize(index, start.current);
          }}
          onLostPointerCapture={() => { resize.current = null; setResizeGhost(null); }}>
          <circle className="resize-touch-target" r={Math.min(16 / (scale * viewport.level), Math.min(m.width, m.height) * .36)} />
          <circle r={Math.max(20, 4 / scale)} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </g>;
      })}
    {upper.map((original, index) => {
      const unit = upperGhost?.index === index ? upperGhost.unit : original;
      const box = upperFootprint(plan, unit);
      const invalid = upperError(plan, heights, unit, upper.filter((_, i) => i !== index));
      const x = left + box.x * scale;
      const y = top + box.y * scale;
      const width = box.width * scale;
      const height = box.height * scale;
      const hood = unit.kind === 'hood';
      const active = selectedUpper === index && upperActive;
      const color = invalid ? '#a7362d' : active ? '#007d75' : hood ? '#375882' : '#28574c';
      const caption = hood ? 'Вытяжка' : 'Шкаф';
      return <g key={index} color={color} data-upper-kind={unit.kind} data-drawing-label={`В${index + 1}`}
        data-drawing-point={`${x + width * .24} ${y + height * .28}`}
        onPointerDown={event => {
          if (event.button !== 0 || upperDrag.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          upperDrag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, box };
          onUpperSelect(index);
        }}
        onPointerMove={event => {
          const start = upperDrag.current;
          const svg = event.currentTarget.ownerSVGElement;
          if (start?.pointer !== event.pointerId || !svg) return;
          const delta = drawingPoint(svg, event.clientX - start.x, event.clientY - start.y, true);
          if (!delta) return;
          const x = start.box.x + start.box.width / 2 + delta.x / scale;
          const y = start.box.y + start.box.height / 2 + delta.y / scale;
          const distances = { north: Math.abs(y), south: Math.abs(room.width - y), west: Math.abs(x), east: Math.abs(room.length - x) };
          const wall = walls.reduce((nearest, side) => distances[side] < distances[nearest] ? side : nearest);
          const span = upperSize(unit).width;
          const along = wall === 'north' || wall === 'south' ? x : y;
          const offset = Math.max(0, Math.min(Math.floor((wallLength(room, wall) - span) / gridStep),
            Math.round((along - span / 2) / gridStep))) * gridStep;
          start.target = { ...original, wall, offset };
          setUpperGhost({ index, unit: start.target });
        }}
        onPointerUp={event => {
          const start = upperDrag.current;
          if (start?.pointer === event.pointerId && start.target) onUpperMove(index, start.target);
        }}
        onLostPointerCapture={() => { upperDrag.current = null; setUpperGhost(null); }}>
        <title>{upperCatalog[unit.kind].name} · низ {unit.base} мм</title>
      <clipPath id={`upper-caption-${index}`}><rect x={x} y={y} width={width} height={height} /></clipPath>
      <rect className={upperActive ? 'upper-outline upper-active' : 'upper-outline'} x={x} y={y}
        width={width} height={height} fill="currentColor"
        stroke="currentColor" strokeDasharray={hood ? undefined : '5 3'} strokeWidth={active ? 2.5 : 1.7} />
      <rect className="upper-hit" x={x + width * .22} y={y + height * .2}
        width={width * .56} height={height * .6} fill="transparent" />
      {hood && <path className="hood-grille" d={[.22, .29, .36].map(fraction =>
        `M${x + width * .24} ${y + height * fraction}H${x + width * .76}`).join(' ')} />}
      <text className="upper-caption" x={x + width / 2} y={y + height * (hood ? .68 : .5)}
        style={{ fontSize: Math.min(13, width / (caption.length * .77), height / 3.4) }}
        clipPath={`url(#upper-caption-${index})`} dominantBaseline="central" textAnchor="middle">{caption}</text>
      </g>;
    })}
    {workTriangle.every(box => box !== undefined) && <polygon
      points={workTriangle.map(box => `${left + (box.x + box.width / 2) * scale},${top + (box.y + box.height / 2) * scale}`).join(' ')}
      fill="none" stroke="#476257" strokeWidth="1" strokeDasharray="4 4" pointerEvents="none">
      <title>Рабочий треугольник кухни</title>
    </polygon>}
    {dimensions && <><g fill="none" stroke="#72877d" strokeWidth="1">
      <path d={`M ${left} ${top - dimensionOffset} h ${width} M ${left} ${top - dimensionOffset - 7} v 14 M ${left + width} ${top - dimensionOffset - 7} v 14`} />
      <path d={`M ${left - dimensionOffset} ${top} v ${height} M ${left - dimensionOffset - 7} ${top} h 14 M ${left - dimensionOffset - 7} ${top + height} h 14`} />
    </g>
    <text x="340" y={top - dimensionOffset - 13} textAnchor="middle">{room.length} мм</text>
    <text transform={`translate(${left - dimensionOffset - 14},235) rotate(-90)`} textAnchor="middle">{room.width} мм</text>
    </>}
    <text className="room-area" x={left + width - 12} y={top + height - 14} textAnchor="end">
      {(room.length * room.width / 1000000).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} м²
    </text>
    {kinds.map((kind) => {
      const opening = openings[kind];
      const length = wallLength(room, opening.wall);
      if (!validDistance(opening.offset, 0) || !validDistance(opening.width) || opening.offset >= length) return null;
      const start = wallPoint(room, opening.wall, opening.offset);
      const end = wallPoint(room, opening.wall, Math.min(length, opening.offset + opening.width));
      const x1 = left + start.x * scale;
      const y1 = top + start.y * scale;
      const x2 = left + end.x * scale;
      const y2 = top + end.y * scale;
      const error = validation.errors[kind].length > 0;
      return <g key={kind} className={error ? 'conflict' : kind}>
        <title>{openingNames[kind]} · {opening.width} мм · отступ {opening.offset} мм</title>
        <rect x={x1 - (opening.wall === 'west' ? wallThickness : 0)}
          y={y1 - (opening.wall === 'north' ? wallThickness : 0)}
          width={x2 === x1 ? wallThickness : x2 - x1}
          height={y2 === y1 ? wallThickness : y2 - y1} fill="#e9f1ec" />
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="white" strokeWidth="10" />
        {kind === 'door' ? <path transform={`translate(${x1} ${y1}) rotate(${({ north: 0, east: 90, south: 180, west: 270 })[opening.wall]})`}
          d={`M0 0H${Math.hypot(x2 - x1, y2 - y1)} A${Math.hypot(x2 - x1, y2 - y1)} ${Math.hypot(x2 - x1, y2 - y1)} 0 0 1 0 ${Math.hypot(x2 - x1, y2 - y1)}Z`}
          fill="none" stroke="currentColor" strokeWidth="1" visibility={opening.wall === 'north' || opening.wall === 'east' ? 'visible' : 'hidden'} />
          : <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth="3" />}
        {kind === 'door' && (opening.wall === 'west' || opening.wall === 'south') && <path
          d={opening.wall === 'west'
            ? `M${x1} ${y1}V${y2}H${x1 + y2 - y1} A${y2 - y1} ${y2 - y1} 0 0 0 ${x1} ${y1}Z`
            : `M${x1} ${y1}H${x2} A${x2 - x1} ${x2 - x1} 0 0 0 ${x1} ${y1 - x2 + x1}Z`}
          fill="none" stroke="currentColor" strokeWidth="1" />}
      </g>;
    })}
    {activeOpening && origin && <g className={activeOpening} transform={`translate(${left + origin.x * scale} ${top + origin.y * scale})`}>
      <title>Угол отсчёта отступа</title>
      {opening && validDistance(opening.offset, 0) && opening.offset <= wallLength(room, opening.wall) && <g>
        <g transform={vertical ? 'matrix(0 1 1 0 0 0)' : undefined} fill="none" stroke="currentColor" strokeWidth="2">
          <path d={`M0 ${inset} h${opening.offset * scale} M0 0 V${inset * 1.25} M${opening.offset * scale} 0 V${inset * 1.25}`} />
        </g>
        <text className="offset-label"
          x={vertical ? inset * 1.5 : opening.offset * scale / 2}
          y={vertical ? Math.max(18, opening.offset * scale / 2) : inset > 0 ? inset + 28 : inset - 8}
          textAnchor={vertical ? (inset > 0 ? 'start' : 'end') : 'middle'}>
          {opening.offset} мм
        </text>
      </g>}
      <circle r="12" fill="white" stroke="currentColor" strokeWidth="4" />
      <circle r="4" fill="currentColor" />
    </g>}
  </svg></>;
}

function App() {
  const [plannerOpen, setPlannerOpen] = useState(() => location.hash === plannerHash);
  const hasOpenedPlanner = useRef(plannerOpen);
  const board = useRef<HTMLDivElement>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const quoteDialog = useRef<HTMLDialogElement>(null);
  const proposalDialog = useRef<HTMLDialogElement>(null);
  const nextUpperIndex = useRef<number | undefined>(undefined);
  const [downloadError, setDownloadError] = useState('');
  const moduleProperties = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    const syncRoute = () => setPlannerOpen(location.hash === plannerHash);
    window.addEventListener('hashchange', syncRoute);
    return () => window.removeEventListener('hashchange', syncRoute);
  }, []);
  useEffect(() => {
    if (!plannerOpen) return;
    hasOpenedPlanner.current = true;
    window.scrollTo(0, 0);
    editorHeading.current?.focus({ preventScroll: true });
  }, [plannerOpen]);
  const [plan, setPlan] = useState(initialPlan);
  const [activeOpening, setActiveOpening] = useState<OpeningKind | null>(null);
  const validation = validatePlan(plan);
  const [mode, setMode] = useState<Mode>('manual');
  const [models, setModels] = useState<KitchenModule[]>(sampleModels);
  const manual = models.map(getFootprint);
  const toModels = (boxes: Footprint[]) => boxes.map(box => fromFootprint(box, crypto.randomUUID()));
  function setManual(boxes: Footprint[]) {
    setModels(toModels(boxes));
  }
  const [selected, setSelected] = useState(sampleSelection);
  const [wall, setWall] = useState<Wall>('north');
  const [kind, setKind] = useState<ModuleKind>('cornerL');
  const [manualWidth, setManualWidth] = useState<number>(900);
  const [widths, setWidths] = useState<Partial<Record<ModuleKind, number>>>({});
  const [arrangement, setArrangement] = useState<ArrangementOptions>({ fill: true });
  const [counts, setCounts] = useState<Partial<Record<ModuleKind, number>>>(sampleCounts);
  const [groupMessage, setGroupMessage] = useState('');
  const [proposal, setProposal] = useState(false);
  const [moduleMessage, setModuleMessage] = useState('');
  const [roomMessage, setRoomMessage] = useState('');
  const [panel, setPanel] = useState<'room' | 'layout' | 'modules' | 'upper'>('modules');
  const [upper, setUpper] = useState<UpperUnit[]>([]);
  const [heights, setHeights] = useState(defaultHeights);
  const [upperDraft, setUpperDraft] = useState<UpperUnit>({ kind: 'cupboard', wall: 'north', offset: 0, base: 1450 });
  const [editingUpper, setEditingUpper] = useState<number | null>(null);
  const [upperMessage, setUpperMessage] = useState('');
  const [cooktopIndex, setCooktopIndex] = useState<number | null>(null);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [saved, setSaved] = useState<SavedPlan[]>(() => {
    try {
      const entries = JSON.parse(localStorage.getItem(storageKey) ?? localStorage.getItem(legacyStorageKey) ?? '[]') as SavedPlan[];
      return entries.map(item => ({ name: item.name, snapshot: migrateSnapshot(item.snapshot) }));
    }
    catch { return []; }
  });
  const [variant, setVariant] = useState('Вариант 1');
  const [storageMessage, setStorageMessage] = useState('');
  const snapshot = { plan, mode, manual: models, wall, counts, upper, heights, widths, arrangement };
  const heightIssue = roomHeightIssue(heights);
  const upperIssue = !validation.valid ? 'Сначала исправьте параметры комнаты и проёмов.'
    : upperError(plan, heights, upperDraft, upper.filter((_, index) => index !== editingUpper));
  const upperSuggestion = validation.valid && !heightIssue && upperIssue && editingUpper === null
    ? findUpperPosition(plan, heights, upperDraft, upper) : null;

  function editUpper(index: number | null) {
    setEditingUpper(index);
    setUpperMessage('');
    if (index !== null) setUpperDraft(upper[index]);
  }

  function submitUpper() {
    const target = upperIssue ? upperSuggestion : upperDraft;
    if (!target) return;
    remember();
    if (editingUpper === null) {
      setUpper([...upper, target]);
      setUpperMessage(`Добавлено: ${upperCatalog[target.kind].name}. Отступ ${target.offset} мм.`);
    } else {
      setUpper(upper.map((unit, index) => index === editingUpper ? target : unit));
      setUpperMessage('Изменения сохранены.');
    }
    setUpperDraft(target);
  }

  function remember() {
    setPast(previous => [...previous.slice(-99), snapshot]);
    setFuture([]);
  }

  function restore(next: Snapshot) {
    setPlan(next.plan);
    setMode(next.mode);
    setModels(next.manual);
    setProposal(false);
    setWall(next.wall);
    setCounts(next.counts);
    setUpper(next.upper);
    setHeights(next.heights);
    setWidths(next.widths ?? {});
    setArrangement(next.arrangement ?? { fill: true });
    setSelected(0);
    setEditingUpper(null);
    setUpperMessage('');
    setModuleMessage('');
    setGroupMessage('');
    setRoomMessage('');
  }

  function undo() {
    if (!past.length) return;
    setFuture([snapshot, ...future]);
    restore(past[past.length - 1]);
    setPast(past.slice(0, -1));
  }

  function redo() {
    if (!future.length) return;
    setPast([...past, snapshot]);
    restore(future[0]);
    setFuture(future.slice(1));
  }

  useEffect(() => {
    if (!plannerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || (event.target instanceof HTMLInputElement && event.target.type === 'text')) return;
      const key = event.code;
      if (key !== 'KeyZ' && key !== 'KeyY') return;
      event.preventDefault();
      if (key === 'KeyY' || event.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function saveVariants(next: SavedPlan[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setSaved(next);
      setStorageMessage('Варианты сохранены в этом браузере.');
    } catch {
      setStorageMessage('Браузер не разрешил сохранить варианты.');
    }
  }
  const requested = moduleKinds.flatMap(type => Array.from({ length: counts[type] ?? 0 }, () => makeModule(type, widths[type])));
  const layout = proposal && panel === 'layout' && (mode === 'straight' || mode === 'corner')
    ? arrange(plan, mode, wall, requested, 0, { ...arrangement, locked: manual.filter(box => box.model?.locked) }) : null;
  const modules = layout?.modules.length ? layout.modules : manual;
  function visibleSnapshot(): Snapshot {
    return modules === manual ? snapshot : { ...snapshot, mode: 'manual', manual: toModels(modules) };
  }
  const selectedModule = modules[selected]?.model;
  const selectedModuleKind = selectedModule?.kind;
  useEffect(() => {
    const fieldset = moduleProperties.current;
    if (!fieldset || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animation = animate(fieldset, { opacity: [.65, 1], transform: ['translateY(3px)', 'none'] },
      { duration: .16, ease: 'easeOut' });
    return () => animation.cancel();
  }, [plannerOpen, panel, selected, selectedModuleKind]);
  const previewModule = makeModule(kind, manualWidth).model!;
  const upperDimensions = upperSize(upperDraft);
  const moduleErrors = modules.map((module, index) => validation.roomValid
    ? moduleIssue(plan, module, modules.filter((_, i) => i !== index)) : '');
  const upperErrors = upper.map((unit, index) => validation.roomValid && !heightIssue
    ? upperError(plan, heights, unit, upper.filter((_, i) => i !== index)) : '');
  const conflicts = moduleErrors.map(Boolean);
  const issueCount = moduleErrors.filter(Boolean).length + upperErrors.filter(Boolean).length
    + validation.errors.window.length + validation.errors.door.length + Number(!validation.roomValid) + Number(!!heightIssue);
  const canRequestQuote = !issueCount && modules.length > 0;
  async function exportDrawing() {
    const drawing = board.current?.querySelector<SVGSVGElement>('svg.drawing');
    if (!drawing) return;
    setDownloadError('');
    const floorItems = modules.map(box => {
      const module = fromFootprint(box);
      const note = module.kind === 'cornerL' ? `глубина плеча ${module.armWidth ?? 560} мм` : undefined;
      return { name: module.name, dimensions: `${module.width} × ${module.depth}`, note };
    });
    const upperItems = upper.map(unit => {
      const { width, height, depth } = upperSize(unit);
      return { name: upperCatalog[unit.kind].name, dimensions: `${width} × ${height} × ${depth}` };
    });
    try {
      await downloadDrawing(drawing, `Комната ${plan.room.length} × ${plan.room.width} мм`, floorItems, upperItems);
    } catch {
      setDownloadError('Не удалось скачать PNG. Попробуйте ещё раз.');
    }
  }

  function applyProposal() {
    if (!layout?.modules.length) return;
    remember();
    setManual(layout.modules);
    setSelected(0);
    setMode('manual');
    setProposal(false);
  }

  function enterUpper(index?: number) {
    setPanel('upper');
    setProposal(false);
    setActiveOpening(null);
    setModuleMessage('');
    if (index !== undefined) editUpper(index);
  }

  function openUpper(index?: number) {
    if (layout?.modules.length) {
      nextUpperIndex.current = index;
      proposalDialog.current?.showModal();
      return;
    }
    enterUpper(index);
  }

  function navigateToPlanner() {
    location.hash = plannerHash;
    setPlannerOpen(true);
  }

  function openTemplate(template: KitchenTemplate) {
    remember();
    const manual = template.modules.map((box, index) => fromFootprint(box, `template-${index}`));
    const counts: Snapshot['counts'] = {};
    for (const module of manual) counts[module.kind] = (counts[module.kind] ?? 0) + 1;
    restore({ plan: initialPlan, mode: 'manual', manual, wall: 'north', counts, upper: [], heights: defaultHeights });
    setSelected(Math.max(0, manual.findIndex(module => module.kind === 'sink')));
    setPanel('modules');
    setActiveOpening(null);
    navigateToPlanner();
  }

  function downloadQuoteRequest() {
    const request = [
      'Запрос на расчёт кухни с установкой',
      '',
      `Комната: ${plan.room.length} × ${plan.room.width} мм.`,
      ...kinds.map(kind => {
        const { wall, offset, width } = plan.openings[kind];
        return `${openingNames[kind]}: ${wallNames[wall].toLowerCase()} стена, ширина ${width} мм, отступ ${offset} мм.`;
      }),
      '',
      'Напольные модули:',
      ...modules.map((box, index) =>
        `${index + 1}. ${catalog[box.kind ?? 'cabinet'].name} — ${box.model?.width ?? box.width} × ${box.model?.depth ?? box.height} мм; координаты ${box.x}, ${box.y} мм; поворот ${box.rotation ?? 0}°.`),
      ...upper.map(unit => {
        const size = upperSize(unit);
        return `Верхний ряд: ${upperCatalog[unit.kind].name} — ${size.width} × ${size.height} × ${size.depth} мм, ${wallNames[unit.wall].toLowerCase()} стена, отступ ${unit.offset} мм, низ от пола ${unit.base} мм.`;
      }),
      '',
      'Прошу указать отдельно стоимость гарнитура, доставки и установки.',
    ];
    downloadFile(request.join('\r\n'), 'text/plain;charset=utf-8', 'zapros-na-raschet-kuhni.txt');
  }
  const cooktops = modules.flatMap((module, index) => module.kind === 'hob' ? [{ module, index }] : []);
  const cooktop = cooktops.find(item => item.index === cooktopIndex) ?? cooktops[0];
  const alignedHood = cooktop ? hoodAboveCooktop(plan, cooktop.module, upperDraft.base) : null;
  const hoodIssue = !validation.valid ? 'Сначала исправьте параметры комнаты и проёмов.'
    : !cooktop ? 'Добавьте плиту в нижний ряд.'
    : !alignedHood ? 'Выбранная плита должна стоять у стены задней стороной.'
    : upperError(plan, heights, alignedHood, upper.filter((_, i) => i !== editingUpper));

  function placeHood() {
    if (!alignedHood || hoodIssue) return;
    remember();
    const index = editingUpper ?? upper.length;
    setUpper(editingUpper === null ? [...upper, alignedHood] : upper.map((unit, i) => i === index ? alignedHood : unit));
    setEditingUpper(index);
    setUpperDraft(alignedHood);
    setUpperMessage('Вытяжка установлена по центру плиты.');
  }

  const clearRoomAction = <div className="clear-room-block">
    <button className="clear-room" type="button" disabled={!manual.length && !upper.length} onClick={() => {
      if (!window.confirm('Убрать все нижние и верхние модули? Размеры комнаты и проёмы сохранятся. Действие можно отменить.')) return;
      remember(); setManual([]); setUpper([]); setProposal(false); setSelected(0); setMode('manual');
      setModuleMessage(''); setGroupMessage(''); editUpper(null);
    }}>Начать с пустой комнаты</button>
    <p className="hint">Убирает нижние и верхние модули. Размеры и проёмы сохраняются.</p>
  </div>;

  function updateModule(index: number, box: Footprint, hint = '') {
    const issue = moduleIssue(plan, box, modules.filter((_, i) => i !== index));
    if (issue) { setModuleMessage(issue); return; }
    remember();
    setProposal(false);
    setMode('manual');
    setManual(modules.map((module, i) => i === index ? box : module));
    setModuleMessage(hint);
  }

  function changeSize(axis: 'width' | 'depth', value: number) {
    if (!selectedModule || selectedModule.locked || !Number.isFinite(value)) return;
    const next = resizeModule(selectedModule, axis === 'width' ? value : selectedModule.width,
      axis === 'depth' ? value : selectedModule.depth);
    const min = axis === 'width' ? next.minWidth : next.minDepth;
    const max = axis === 'width' ? next.maxWidth : next.maxDepth;
    const hint = value < min || value > max ? `Допустимо от ${min} до ${max} мм.` : '';
    if (next[axis] === selectedModule[axis]) { setModuleMessage(hint); return; }
    updateModule(selected, getFootprint(next), hint);
  }

  function changeHandle(change: Partial<Handle>) {
    if (!selectedModule) return;
    updateModule(selected, getFootprint({ ...selectedModule, handle: { ...selectedModule.handle, ...change } }));
  }

  function moveModule(index: number, position: Pick<Footprint, 'x' | 'y'>, dragging = false) {
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || modules[index].model?.locked) return;
    const neighbors = modules.filter((_, i) => i !== index);
    const candidate = { ...modules[index], ...position };
    const snapped = faceRoomAtWall(plan, dragging ? snapToWalls(plan, snapToNeighbors(candidate, neighbors)) : candidate);
    const exactSnap = (snapped.x !== candidate.x || snapped.y !== candidate.y || snapped.rotation !== candidate.rotation)
      && !moduleIssue(plan, snapped, neighbors);
    const bounded = keepInside(plan, candidate);
    const placed = dragging
      ? exactSnap ? snapped : nearestFreePosition(plan, candidate, neighbors)
      : bounded && faceRoomAtWall(plan, bounded);
    const issue = placed ? moduleIssue(plan, placed, neighbors) : 'Модуль остался на допустимом месте.';
    if (!placed || issue) {
      setModuleMessage(issue);
      return;
    }
    if (placed.x !== modules[index].x || placed.y !== modules[index].y || placed.rotation !== modules[index].rotation) {
      remember();
      setMode('manual');
      setManual(modules.map((module, i) => i === index ? placed : module));
    }
    const target = keepInside(plan, candidate);
    const outside = candidate.x < 0 || candidate.y < 0 || candidate.x + candidate.width > plan.room.length
      || candidate.y + candidate.height > plan.room.width;
    setModuleMessage(outside ? 'Координаты ограничены внутренними границами комнаты.'
      : dragging && target && neighbors.some(other => overlaps(target, other))
        ? 'Модуль поставлен на ближайшее свободное место.' : '');
  }

  function moveUpper(index: number, unit: UpperUnit) {
    const issue = upperError(plan, heights, unit, upper.filter((_, i) => i !== index));
    if (issue) { setModuleMessage(issue); return; }
    setModuleMessage('');
    if (unit.wall === upper[index].wall && unit.offset === upper[index].offset) return;
    remember();
    setUpper(upper.map((other, i) => i === index ? unit : other));
    setUpperDraft(unit);
  }

  function removeSelectedModule() {
    if (!modules[selected]) return;
    remember();
    setManual(modules.filter((_, index) => index !== selected));
    setSelected(Math.max(0, selected - 1));
    setMode('manual');
    setModuleMessage('');
  }

  function updateOpening(kind: OpeningKind, change: Partial<Opening>) {
    remember();
    setPlan((current) => ({
      ...current, openings: { ...current.openings, [kind]: { ...current.openings[kind], ...change } },
    }));
  }

  if (!plannerOpen) return <Home templates={templates}
    projects={saved.map(({ name, snapshot }) => ({ name, plan: snapshot.plan, modules: snapshot.manual.map(getFootprint) }))}
    onStart={() => {
      if (!hasOpenedPlanner.current) {
        restore({ plan: initialPlan, mode: 'manual', manual: [], wall: 'north', counts: {}, upper: [], heights: defaultHeights });
        setPanel('room');
      }
      navigateToPlanner();
    }}
    onExample={() => openTemplate(templates[1])}
    onTemplate={openTemplate}
    onProject={name => {
      const entry = saved.find(item => item.name === name);
      if (!entry) return;
      remember();
      restore(entry.snapshot);
      setVariant(entry.name);
      setActiveOpening(null);
      navigateToPlanner();
    }}
    drawing={<PlanDrawing preview plan={initialPlan} validation={validatePlan(initialPlan)}
      activeOpening={null} modules={sampleModules} selected={sampleSelection} conflicts={[]}
      upper={[]} heights={defaultHeights} upperActive={false} selectedUpper={null}
      onMove={noop} onSelect={noop} onResize={noop} onUpperMove={noop} onUpperSelect={noop} />}
  />;

  return <main className="workspace">
    <header className="page-header">
      <h1><a className="editor-home-link" href="#top" aria-label="План кухни — на главную"><KitchenMark />План кухни</a></h1>
      <div className="plan-toolbar history-toolbar" role="group" aria-label="История действий">
        <a className="planner-home-button" href="#top">На главную страницу</a>
        <button type="button" className="icon-button" aria-label="Отменить" disabled={!past.length} onClick={undo} title="Отменить (Ctrl+Z)">↶</button>
        <button type="button" className="icon-button" aria-label="Повторить" disabled={!future.length} onClick={redo} title="Повторить (Ctrl+Y)">↷</button>
      </div>
      <div className="plan-toolbar variant-toolbar" role="group" aria-label="Варианты планировки">
        <span className="variant-heading">Варианты</span>
        <details className="variant-menu">
        <summary>{variant.trim() || 'Без названия'}</summary>
        <div className="variant-fields">
        <label className="field">Название варианта<input value={variant} onChange={event => setVariant(event.target.value)} /></label>
        {saved.length > 0 && <label className="field">Открыть вариант
          <select value="" onChange={event => {
            const item = saved.find(entry => entry.name === event.target.value);
            if (item) { remember(); restore(item.snapshot); setVariant(item.name); }
          }}>
            <option value="" disabled>Выберите вариант</option>
            {saved.map(item => <option key={item.name}>{item.name}</option>)}
          </select>
        </label>}
        <button type="button" onClick={() => downloadFile(JSON.stringify({ version: 2, snapshot: visibleSnapshot() }, null, 2),
          'application/json', 'plan-kuhni.json')}>Экспорт JSON</button>
        <label className="field">Импорт JSON
          <input type="file" accept=".json,application/json" onChange={async event => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            try {
              const data = JSON.parse(await file.text());
              if (data.version !== 2) throw new Error('Версия формата');
              const next = migrateSnapshot(data.snapshot);
              remember(); restore(next); setStorageMessage('План из файла открыт.');
            } catch { setStorageMessage('Не удалось открыть JSON-файл плана.'); }
            finally { input.value = ''; }
          }} />
        </label>
        </div>
        </details>
        <button type="button" className="save-button" disabled={!variant.trim()} onClick={() => {
          const name = variant.trim();
          saveVariants([...saved.filter(item => item.name !== name), { name, snapshot: visibleSnapshot() }]);
        }}>Сохранить</button>
      </div>
      {storageMessage && <p className="hint" role="status">{storageMessage}</p>}
    </header>
    <div className="layout">
      <section className={proposal && layout?.modules.length ? 'preview proposal-preview' : 'preview'} aria-labelledby="preview-title">
        <div className="preview-header"><h2 id="preview-title" ref={editorHeading} tabIndex={-1}>Вид сверху</h2></div>
        <div className="board" ref={board}><PlanDrawing plan={plan} validation={validation} activeOpening={activeOpening}
          modules={modules} selected={selected} conflicts={conflicts}
          onResize={updateModule}
          upper={upper} heights={heights} upperActive={panel === 'upper'} selectedUpper={editingUpper}
          onMove={(index, position) => moveModule(index, position, true)}
          onUpperMove={moveUpper} onUpperSelect={openUpper} onSelect={index => {
            setSelected(index);
            setPanel('modules');
            setActiveOpening(null);
            setModuleMessage('');
          }} /></div>
        <p className={`status ${issueCount ? 'error' : 'ok'}`} role="status">
          <span className="status-mark" aria-hidden="true">{issueCount ? '!' : '✓'}</span>
          {issueCount ? `Ошибок: ${issueCount}` : 'Ошибок нет'}
        </p>
        {!!issueCount && <details className="conflict-list" open>
          <summary>Конфликты на плане</summary>
          <ul>
            {!validation.roomValid && <li><button type="button" onClick={() => { setPanel('room'); setProposal(false); }}>Проверьте размеры комнаты</button></li>}
            {heightIssue && <li><button type="button" onClick={() => openUpper()}>{heightIssue}</button></li>}
            {kinds.flatMap(kind => validation.errors[kind].map(message => <li key={kind + message}>
              <button type="button" onClick={() => { setPanel('room'); setProposal(false); setActiveOpening(kind); }}>
                {openingNames[kind]} · {message}
              </button>
            </li>))}
            {moduleErrors.map((message, index) => message && <li key={`floor-${index}`}>
              <button type="button" onClick={() => {
                setSelected(index); setPanel('modules'); setProposal(false); setModuleMessage('');
              }}>{index + 1}. {catalog[modules[index].kind ?? 'cabinet'].name} · {message}</button>
            </li>)}
            {upperErrors.map((message, index) => message && <li key={`upper-${index}`}>
              <button type="button" onClick={() => openUpper(index)}>
                {upperCatalog[upper[index].kind].name} · {message}
              </button>
            </li>)}
          </ul>
        </details>}
        {layout && layout.modules.length > 0 && <p className="hint">{layout.message}</p>}
        {moduleMessage && <p className="error" role="status">{moduleMessage}</p>}
        {downloadError && <p className="error" role="status">{downloadError}</p>}
        <div className="planner-actions plan-output">
          <button type="button" disabled={!validation.roomValid} onClick={exportDrawing}>Скачать план</button>
          <button type="button" className="primary" disabled={!canRequestQuote}
            onClick={() => quoteDialog.current?.showModal()}>Получить расчёт кухни с установкой</button>
        </div>
      </section>
      <aside className="settings" aria-label="Параметры плана">
        <div className="panel-switch" role="group" aria-label="Разделы редактора">
          {([['room', 'Комната', 'Размеры и проёмы'], ['layout', 'Расстановка', 'Планировка и группы'],
            ['modules', 'Модули', 'Напольные шкафы'], ['upper', 'Верхние', 'Шкафы и вытяжка']] as const).map(([key, label, hint]) =>
            <button key={key} type="button" aria-label={label} aria-pressed={panel === key}
              onClick={() => {
                if (key === panel) return;
                if (key === 'upper') openUpper();
                else { setPanel(key); setProposal(false); }
              }}>
              <span>{label}</span><small aria-hidden="true">{hint}</small>
            </button>)}
        </div>
        {panel === 'room' && <>
        <fieldset>
          <legend>Комната</legend>
          <div className="field-row">
            {(['length', 'width'] as const).map((dimension) => <DistanceField key={dimension} commitOnBlur
              label={dimension === 'length' ? 'Длина' : 'Ширина'} value={plan.room[dimension]}
              onChange={value => {
                if (!validDistance(value)) { setRoomMessage('Введите целый размер больше 0 мм.'); return; }
                if (manual.some(module =>
                  dimension === 'length' ? module.x + module.width > value : module.y + module.height > value)) {
                  setRoomMessage('Перед уменьшением комнаты переместите или удалите модули у стены.');
                  return;
                }
                setRoomMessage('');
                if (value === plan.room[dimension]) return;
                remember();
                setPlan(current => ({ ...current, room: { ...current.room, [dimension]: value } }));
              }} />)}
          </div>
          {roomMessage && <p className="error" role="status">{roomMessage}</p>}
        </fieldset>
        {kinds.map((kind) => <fieldset key={kind} onFocus={() => setActiveOpening(kind)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setActiveOpening(null);
          }}>
          <legend><span className={`swatch ${kind}`} />{openingNames[kind]}</legend>
          <label className="field">
            <span>Стена</span>
            <select value={plan.openings[kind].wall} onChange={(event) => updateOpening(kind, { wall: event.target.value as Wall })}>
              {walls.map((wall) => <option key={wall} value={wall}>{wallNames[wall]}</option>)}
            </select>
          </label>
          <div className="field-row">
            <DistanceField label="Ширина проёма" value={plan.openings[kind].width} onChange={(width) => updateOpening(kind, { width })} />
            <DistanceField label="Отступ от угла" value={plan.openings[kind].offset} min={0} onChange={(offset) => updateOpening(kind, { offset })} />
          </div>
          <p className="hint">Отсчёт от {['north', 'south'].includes(plan.openings[kind].wall) ? 'левого' : 'верхнего'} угла стены.</p>
          <div aria-live="polite">
            {validation.errors[kind].map((error) => <p className="error" key={error}>{error}</p>)}
          </div>
        </fieldset>)}
        </>}
        {panel === 'layout' && <>
        <h2 className="arrangement-heading">Авторасстановка</h2>
        <fieldset className="arrangement-step">
          <legend>1. Схема и стена</legend>
          <div className="scheme-picker" role="group" aria-label="Схема кухни">
            {(['straight', 'corner'] as const).map(scheme => <button type="button" key={scheme}
              aria-pressed={mode === scheme} onClick={() => {
                if (mode !== scheme) { remember(); setMode(scheme); setProposal(false); setGroupMessage(''); }
              }}>
              <svg viewBox="0 0 56 34" aria-hidden="true">
                <path d="M5 29V5h46" fill="none" stroke="currentColor" strokeWidth="1" />
                <path d={scheme === 'straight' ? 'M10 10h37v8H10z' : 'M10 10h37v8H19v11h-9z'} fill="currentColor" />
              </svg>
              {scheme === 'straight' ? 'Прямая' : 'Угловая'}
            </button>)}
          </div>
          <label className="field"><span>Основная стена</span>
            <select value={wall} onChange={event => { remember(); setWall(event.target.value as Wall); setGroupMessage(''); }}>
              {walls.map(side => <option key={side} value={side}>{wallNames[side]}</option>)}
            </select>
          </label>
          {mode === 'corner' && <div className="field-row">
            <label className="field">Угловой модуль
              <select value={arrangement.corner ?? ''} onChange={event => {
                remember(); setArrangement({ ...arrangement, corner: (event.target.value || undefined) as ArrangementOptions['corner'] });
              }}>
                <option value="">Угловой шкаф по умолчанию</option>
                <option value="cornerL">уг. шкафчик · 900 × 900 мм</option>
                <option value="cornerBlind">уг. шкафчик (глухой) · 1000 × 600 мм</option>
              </select>
            </label>
            <label className="field">Угол основной стены
              <select value={arrangement.end ?? ''} onChange={event => {
                remember(); setArrangement({ ...arrangement, end: (event.target.value || undefined) as ArrangementOptions['end'] });
              }}>
                <option value="">Подобрать</option><option value="start">В начале</option><option value="end">В конце</option>
              </select>
            </label>
          </div>}
        </fieldset>
        <fieldset className="arrangement-step">
          <legend>2. Состав кухни</legend>
          <details className="composition"><summary>Выбрать модули · {requested.length} шт.</summary>
            <div className="field-row">
              {moduleKinds.map(type => <label className="field" key={type}>
                <span>{catalog[type].name} · количество</span>
                <input type="number" min="0" max="20" step="1" value={counts[type] ?? 0}
                  onChange={event => {
                    remember();
                    setCounts(previous => ({
                      ...previous, [type]: Math.max(0, Math.min(20, Math.floor(event.target.valueAsNumber || 0))),
                    }));
                  }} />
              </label>)}
            </div>
            <div className="field-row">
              {moduleKinds.filter(hasStandardWidths).map(type => <label className="field" key={type}>
                <span>{catalog[type].name} · ширина</span>
                <select value={widths[type] ?? catalog[type].width} onChange={event => {
                  remember(); setWidths({ ...widths, [type]: Number(event.target.value) });
                }}>{widthsFor(type).map(width => <option key={width} value={width}>{width} мм</option>)}</select>
              </label>)}
            </div>
          </details>
          <label className="fit-toggle"><input type="checkbox" checked={!!arrangement.fill} onChange={event => {
            remember(); setArrangement({ ...arrangement, fill: event.target.checked });
          }} /> Добавить добор при остатке меньше 300 мм</label>
        </fieldset>
        <fieldset className="arrangement-step">
          <legend>3. Предпросмотр</legend>
          <div className="module-actions">
            {!proposal && <button className="upper-submit" type="button" disabled={mode !== 'straight' && mode !== 'corner'}
              onClick={() => setProposal(true)}>Показать предложение</button>}
            {proposal && <>
              <button type="button" disabled={!layout?.modules.length} onClick={applyProposal}>Применить</button>
              <button type="button" onClick={() => setProposal(false)}>Отмена</button>
            </>}
          </div>
          {mode !== 'straight' && mode !== 'corner' && <p className="hint">Выберите прямую или угловую схему.</p>}
          {layout && !layout.modules.length && <p className="error" role="status">{layout.message}</p>}
        </fieldset>
        {clearRoomAction}
        {!proposal && modules.length > 0 && <fieldset>
          <legend>Вся группа</legend>
          <div className="module-actions">
            <button type="button" disabled={modules.some(module => module.model?.locked)} onClick={() => {
              if (modules.some(module => module.kind === 'cornerL' || module.kind === 'cornerBlind')) { setGroupMessage('Для переноса угловой кухни выберите другой угол в авторасстановке.'); return; }
              const moved = arrange(plan, 'straight', wall, modules);
              if (!moved.modules.length) { setGroupMessage(moved.message); return; }
              remember();
              setManual(moved.modules);
              setMode('manual');
              setGroupMessage('');
            }}>Перенести на выбранную стену</button>
            {[-50, 50].map(distance => <button key={distance} type="button" disabled={modules.some(module => module.model?.locked)} onClick={() => {
              const shifted = shiftGroup(plan, modules, wall, distance);
              if (!shifted) { setGroupMessage('Группу дальше сдвинуть нельзя.'); return; }
              remember();
              setManual(shifted);
              setMode('manual');
              setGroupMessage('');
            }}>{distance < 0 ? '−50 мм' : '+50 мм'}</button>)}
          </div>
          <p className="hint" role="status">{groupMessage || 'Сдвиг вдоль основной стены сохраняет форму группы.'}</p>
        </fieldset>}
        </>}
        {panel === 'modules' && <section className="modules-panel" aria-labelledby="modules-title">
          <h2 id="modules-title">Модули</h2>
          {modules.length > 0 && <>
            <h3>Выбранный модуль</h3>
            <label className="field"><span>Модуль</span>
              <select value={Math.min(selected, modules.length - 1)} onChange={event => setSelected(Number(event.target.value))}>
                {modules.map((module, index) => <option key={index} value={index}>
                  {catalog[module.kind ?? 'cabinet'].name} · {module.model?.width ?? module.width} × {module.model?.depth ?? module.height} мм
                </option>)}
              </select>
            </label>
            {modules[selected] && <>
              {selectedModule && <fieldset className="module-properties" ref={moduleProperties}>
                <legend>{selectedModule.name}</legend>
                <div className="field-row">
                  <DistanceField label="Ширина" value={selectedModule.width} min={selectedModule.minWidth}
                    onChange={value => changeSize('width', value)} />
                  <DistanceField label={selectedModule.kind === 'cornerL' ? 'Вторая сторона' : 'Глубина'}
                    value={selectedModule.depth} min={selectedModule.minDepth} onChange={value => changeSize('depth', value)} />
                </div>
                {selectedModule.resizable.w && <label className="field">Ширина ползунком
                  <input type="range" min={selectedModule.minWidth} max={selectedModule.maxWidth} step={10}
                    value={selectedModule.width} onChange={event => changeSize('width', Number(event.target.value))} />
                </label>}
                {selectedModule.kind === 'cornerL' && <>
                  <DistanceField label="Глубина плеча" value={selectedModule.armWidth ?? 560} min={560}
                    onChange={value => {
                      if (!Number.isFinite(value)) return;
                      const armWidth = Math.max(560, Math.min(600, Math.round(value)));
                      updateModule(selected, getFootprint({ ...selectedModule, armWidth }),
                        value === armWidth ? '' : 'Допустимо от 560 до 600 мм.');
                    }} />
                  <label className="field">Внешний угол шкафа
                    <select value={selectedModule.corner ?? 'north'} onChange={event =>
                      updateModule(selected, getFootprint({ ...selectedModule, corner: event.target.value as Wall }))}>
                      <option value="north">Слева сверху</option><option value="east">Справа сверху</option>
                      <option value="south">Справа снизу</option><option value="west">Слева снизу</option>
                    </select>
                  </label>
                </>}
                <label className="field">Ручки
                  <select value={selectedModule.handle.has ? 'yes' : 'no'} onChange={event => {
                    const has = event.target.value === 'yes'; changeHandle({ has, kind: has ? 'door' : 'none' });
                  }}><option value="yes">Есть</option><option value="no">Нет</option></select>
                </label>
                {selectedModule.handle.has && <>
                  <label className="field">Тип ручек
                    <select value={selectedModule.handle.kind} onChange={event => changeHandle({ kind: event.target.value as Handle['kind'] })}>
                      <option value="door">Дверца</option><option value="drawers">Выдвижные ящики</option>
                      <option value="door+drawers">Дверца + ящики</option>
                    </select>
                  </label>
                  {selectedModule.handle.kind.includes('drawers') && <label className="field">Количество ящиков
                    <select value={selectedModule.handle.drawersCount} onChange={event => changeHandle({ drawersCount: Number(event.target.value) })}>
                      {[1, 2, 3, 4].map(number => <option key={number}>{number}</option>)}
                    </select>
                  </label>}
                  {selectedModule.handle.kind.includes('drawers') && <DistanceField label="Ход ящика"
                    value={selectedModule.drawerReach ?? 450} min={450} onChange={value => {
                      if (!Number.isFinite(value)) return;
                      const drawerReach = Math.max(450, Math.min(500, Math.round(value)));
                      updateModule(selected, getFootprint({ ...selectedModule, drawerReach }),
                        value === drawerReach ? '' : 'Допустимо от 450 до 500 мм.');
                    }} />}
                  {selectedModule.handle.kind.includes('door') && <label className="field">Сторона ручки
                    <select value={selectedModule.handle.side} onChange={event => changeHandle({ side: event.target.value as Handle['side'] })}>
                      <option value="left">Слева</option><option value="right">Справа</option><option value="center">По центру</option>
                    </select>
                  </label>}
                </>}
                <label className="fit-toggle"><input type="checkbox" checked={!!selectedModule.locked} onChange={event =>
                  updateModule(selected, getFootprint({ ...selectedModule, locked: event.target.checked }))} /> Закрепить модуль</label>
              </fieldset>}
              <div className="field-row">
                <DistanceField label="Слева" value={modules[selected].x} min={0}
                  onChange={x => moveModule(selected, { x, y: modules[selected].y })} />
                <DistanceField label="Сверху" value={modules[selected].y} min={0}
                  onChange={y => moveModule(selected, { x: modules[selected].x, y })} />
              </div>
              <div className="module-actions">
              <button type="button" disabled={selectedModule?.locked} onClick={() => {
                const module = modules[selected];
                const others = modules.filter((_, index) => index !== selected);
                const rotated = tryRotation(plan, module, box => !moduleIssue(plan, box, others), rotateModule);
                if (!rotated.degrees) {
                  setModuleMessage('Повернуть нельзя: нет места.');
                  return;
                }
                updateModule(selected, rotated.module, rotated.degrees === 90 ? '' : `Повёрнут на ${rotated.degrees}°, так как для 90° нет места.`);
              }}><span aria-hidden="true">⟳</span> Повернуть на 90°</button>
              </div>
            </>}
          </>}
          <div className="catalog-card">
          <ModulePreview kind={kind} width={manualWidth} />
          <h3>{catalog[kind].name}</h3>
          <p className="catalog-size">{manualWidth} × {makeModule(kind, manualWidth).height} мм</p>
          <label className="field"><span>Тип нового модуля</span>
            <select value={kind} onChange={event => {
              const next = event.target.value as ModuleKind;
              setKind(next); setManualWidth(catalog[next].width);
            }}>
              {floorKinds.map(type => <option key={type} value={type}>{catalog[type].name} · {catalog[type].width} × {catalog[type].depth} мм</option>)}
            </select>
          </label>
          {hasStandardWidths(kind) && <label className="field">Ширина нового модуля
            <select value={manualWidth} onChange={event => setManualWidth(Number(event.target.value))}>
              {widthsFor(kind).map(width => <option key={width} value={width}>{width} мм</option>)}
            </select>
          </label>}
          <p className="hint">Предпросмотр свойств · {previewModule.width} × {previewModule.depth} мм ·
            {previewModule.handle.has ? ` ручки есть, ${previewModule.handle.kind === 'drawers' ? 'ящики' : previewModule.handle.kind === 'door+drawers' ? 'дверца и ящики' : 'дверца'}` : ' без ручек'}</p>
          <div className="module-actions catalog-action">
            <button type="button" disabled={!validation.valid || !keepInside(plan, makeModule(kind, manualWidth))} onClick={() => {
              const placed = findFreePosition(plan, makeModule(kind, manualWidth), modules);
              if (!placed) { setModuleMessage('Для этого модуля нет свободного места.'); return; }
              remember();
              setModuleMessage('');
              setManual([...modules, placed]);
              setSelected(modules.length);
              setMode('manual');
            }}><span aria-hidden="true">＋</span> Добавить модуль</button>
            <button type="button" aria-label="Удалить выбранный модуль" title="Удалить выбранный модуль"
              disabled={!modules[selected]} onClick={removeSelectedModule}>
              <svg width="19" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <path d="M3 5h14M7 5V2h6v3m2 0-1 13H6L5 5m3 3v7m4-7v7" />
              </svg>
            </button>
          </div>
          </div>
          {clearRoomAction}
        </section>}
        {panel === 'upper' && <>
          <div className="section-heading">
            <h2>Верхний ряд</h2>
            {editingUpper !== null && <button type="button" onClick={() => editUpper(null)}>＋ Новый модуль</button>}
          </div>
          <details className="upper-heights" open={heightIssue ? true : undefined}>
            <summary>Высоты помещения</summary>
            <div className="field-row">
              {([
                ['ceiling', 'Потолок'], ['windowBase', 'Низ окна'], ['windowHeight', 'Высота окна'], ['doorHeight', 'Высота двери'],
              ] as const).map(([key, label]) => <DistanceField key={key} label={label} value={heights[key]}
                min={key === 'windowBase' ? 0 : 1} onChange={value => {
                  if (!validDistance(value, key === 'windowBase' ? 0 : 1)) return;
                  remember();
                  setHeights({ ...heights, [key]: value });
                }} />)}
            </div>
          </details>
          {heightIssue && <p className="error" role="status">{heightIssue}</p>}
          <fieldset>
            <legend>{editingUpper === null ? 'Новый модуль' : 'Редактирование модуля'}</legend>
            <ModulePreview kind={upperDraft.kind} width={upperDimensions.width} />
            <label className="field">Тип
              <select value={upperDraft.kind} onChange={event => {
                setUpperMessage('');
                setUpperDraft({ kind: event.target.value as UpperUnit['kind'], wall: upperDraft.wall, offset: upperDraft.offset, base: upperDraft.base });
              }}>
                {Object.entries(upperCatalog).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
              </select>
            </label>
            <label className="field">Стена крепления
              <select value={upperDraft.wall} onChange={event => setUpperDraft({ ...upperDraft, wall: event.target.value as Wall })}>
                {walls.map(side => <option key={side} value={side}>{wallNames[side]}</option>)}
              </select>
            </label>
            <div className="field-row">
              <DistanceField label="Отступ от угла" value={upperDraft.offset} min={0}
                onChange={offset => setUpperDraft({ ...upperDraft, offset })} />
              <DistanceField label="Низ от пола" value={upperDraft.base} min={0}
                onChange={base => setUpperDraft({ ...upperDraft, base })} />
            </div>
            {upperDraft.kind === 'cupboard' ? <div className="field-row">
              {([['width', 'Ширина'], ['height', 'Высота'], ['depth', 'Глубина']] as const).map(([key, label]) =>
                <DistanceField key={key} label={label} value={upperDimensions[key]}
                  onChange={value => { setUpperMessage(''); setUpperDraft({ ...upperDraft, [key]: value }); }} />)}
            </div> : <p className="hint">{upperDimensions.width} × {upperDimensions.height} × {upperDimensions.depth} мм · ширина, высота, глубина</p>}
            {upperDraft.kind === 'hood' && <div className="hood-placement">
              {cooktops.length > 1 && <label className="field">Плита на плане
                <select value={cooktop?.index ?? ''} onChange={event => setCooktopIndex(Number(event.target.value))}>
                  {cooktops.map(({ module, index }) => <option key={index} value={index}>
                    {index + 1}. {catalog[module.kind ?? 'hob'].name}
                  </option>)}
                </select>
              </label>}
              <button type="button" disabled={!!hoodIssue} onClick={placeHood}>Поставить над плитой</button>
              {hoodIssue && <p className="hint error">Над плитой · {hoodIssue}</p>}
            </div>}
            {upperIssue && !heightIssue && <p className={upperSuggestion ? 'hint' : 'error'} role="status">
              {upperIssue}{upperSuggestion && ` Ближайшее свободное место на этой стене — отступ ${upperSuggestion.offset} мм.`}
            </p>}
            <div className="module-actions">
              <button className="upper-submit" type="button" disabled={!!upperIssue && !upperSuggestion} onClick={submitUpper}>
                {editingUpper !== null ? 'Сохранить изменения'
                  : `Добавить ${upperDraft.kind === 'hood' ? 'вытяжку' : 'шкаф'}${upperSuggestion ? ' на свободное место' : ''}`}
              </button>
              {editingUpper !== null && <button type="button" onClick={() => editUpper(null)}>Отмена</button>}
            </div>
            {upperMessage && <p className="hint ok" role="status">{upperMessage}</p>}
          </fieldset>
          {upper.length > 0 && <fieldset>
            <legend>На верхнем ряду</legend>
            {upper.map((unit, index) => <div key={index} className={editingUpper === index ? 'upper-item active' : 'upper-item'}>
              <div className="upper-item-title"><span className={`upper-symbol ${unit.kind}`} aria-hidden="true">{unit.kind === 'hood' ? '≡' : '□'}</span>
                <strong>{upperCatalog[unit.kind].name}</strong></div>
              <p className="hint">{wallNames[unit.wall]} стена · {unit.offset} мм от угла · низ {unit.base} мм</p>
              <p className="hint">{upperSize(unit).width} × {upperSize(unit).height} × {upperSize(unit).depth} мм</p>
              <div className="module-actions">
                <button type="button" onClick={() => editUpper(index)}>Изменить</button>
                <button type="button" onClick={() => {
                  remember(); setUpper(upper.filter((_, i) => i !== index)); editUpper(null);
                }}>Удалить</button>
              </div>
              {upperError(plan, heights, unit, upper.filter((_, i) => i !== index)) &&
                <p className="error">{upperError(plan, heights, unit, upper.filter((_, i) => i !== index))}</p>}
            </div>)}
          </fieldset>}
        </>}
      </aside>
    </div>
    <dialog className="quote-dialog" ref={proposalDialog} aria-labelledby="proposal-title">
      <h2 id="proposal-title">Применить авторасстановку?</h2>
      <p>Вы ещё не применили предложенную расстановку. Выберите, с каким нижним рядом перейти к верхним шкафам.</p>
      <div className="planner-actions">
        <button type="button" className="primary" onClick={() => {
          applyProposal();
          proposalDialog.current?.close();
          enterUpper(nextUpperIndex.current);
        }}>Применить и перейти</button>
        <button type="button" onClick={() => {
          proposalDialog.current?.close();
          enterUpper(nextUpperIndex.current);
        }}>Перейти без применения</button>
        <button type="button" autoFocus onClick={() => proposalDialog.current?.close()}>Остаться</button>
      </div>
    </dialog>
    <dialog className="quote-dialog" ref={quoteDialog} aria-labelledby="quote-title">
      <h2 id="quote-title">Расчёт кухни с установкой</h2>
      <p>Скачайте запрос с размерами и списком модулей. Передайте его вместе с планом исполнителю, чтобы он рассчитал стоимость гарнитура, доставки и монтажа.</p>
      {downloadError && <p className="error" role="status">{downloadError}</p>}
      <div className="planner-actions">
        <button type="button" className="primary" onClick={downloadQuoteRequest}>Скачать запрос</button>
        <button type="button" onClick={exportDrawing}>Скачать план</button>
        <button type="button" onClick={() => quoteDialog.current?.close()}>Закрыть</button>
      </div>
    </dialog>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
