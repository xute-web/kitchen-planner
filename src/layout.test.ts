import { expect, it } from 'vitest';
import { initialPlan } from './plan';
import { arrange, findFreePosition, keepInside, makeModule, moduleIssue, nearestFreePosition, overlaps, placementCheck, rotateModule, shiftGroup, snapToWalls } from './layout';

const requested = ['cabinet', 'dishwasher', 'sink', 'worktop'] as const;

it('blocks the full door swing and allows modules outside the arc', () => {
  const fits = placementCheck(initialPlan);
  const counter = makeModule('worktop', 600);
  expect(fits({ ...counter, x: 650, y: 2400 })).toBe(false);
  expect(fits({ ...counter, x: 900, y: 2400 })).toBe(true);
  expect(fits({ ...counter, x: 850, y: 1900, height: 500 })).toBe(true);
  const cabinet = { ...makeModule('cabinet'), x: 650, y: 1400, height: 560 };
  expect(fits(cabinet)).toBe(true);
  expect(moduleIssue(initialPlan, cabinet, [])).toContain('Зона открывания');
});

it('resolves an overlapping drop to the closest free grid position', () => {
  const cabinet = makeModule('cabinet');
  const obstacle = { ...cabinet, x: 600, y: 600 };
  expect(nearestFreePosition(initialPlan, { ...cabinet, x: 1100, y: 620 }, [obstacle]))
    .toMatchObject({ x: 1200, y: 620 });
});

it('can drop inside the open notch of an L cabinet without a collision', () => {
  const corner = { ...makeModule('cornerL'), model: undefined };
  const small = { ...makeModule('cabinet'), x: 600, y: 600, width: 300, height: 300 };
  expect(nearestFreePosition(initialPlan, small, [corner])).toEqual(small);
});

it('fills an irregular wall to the millimeter without moving the selected modules', () => {
  const plan = { ...initialPlan, room: { length: 2470, width: 3200 },
    openings: { ...initialPlan.openings, window: { ...initialPlan.openings.window, offset: 1000 } } };
  const { modules } = arrange(plan, 'straight', 'north', Array(4).fill('cabinet'), 0, { fill: true });
  expect(modules.map(module => module.width)).toEqual([600, 600, 600, 600, 70]);
  expect(modules.at(-1)).toMatchObject({ kind: 'filler', x: 2400 });
});

it.each(['cornerL', 'cornerBlind'] as const)('fits both legs around a corner unit: %s', corner => {
  const plan = { ...initialPlan, room: { length: 4213, width: 3221 } };
  const { modules } = arrange(plan, 'corner', 'north', [...requested], 0, { fill: true, corner, end: 'end' });
  expect(modules[0]).toMatchObject({ kind: corner, corner: 'east' });
  expect(modules.every(placementCheck(plan))).toBe(true);
  expect(modules.every((module, index) => modules.slice(0, index).every(other => !overlaps(module, other)))).toBe(true);
  expect(modules[0]).toMatchObject(corner === 'cornerL' ? { width: 900, height: 900 } : { width: 1000, height: 600 });
});

it('adds modules to free cells and rejects overlapping groups', () => {
  const first = makeModule('cabinet');
  const next = findFreePosition(initialPlan, first, [first]);
  expect(next).toMatchObject({ x: 600, y: 0 });
  expect(shiftGroup(initialPlan, [first, first], 'north', 50)).toBeNull();
});

it.each(['straight', 'corner'] as const)('uses the requested modules on the selected wall: %s', mode => {
  const { modules } = arrange(initialPlan, mode, 'north', [...requested]);
  expect(modules.map(module => module.kind)).toEqual(mode === 'corner' ? ['cornerL', ...requested] : requested);
  expect(modules.every(placementCheck(initialPlan))).toBe(true);
  expect(modules.every((module, i) => modules.slice(0, i).every(other => !overlaps(module, other)))).toBe(true);
  expect(modules.some(module => module.y === 0)).toBe(true);
  expect(modules.every(module => module.y === 0)).toBe(mode === 'straight');
});

it('rejects the whole selection when it cannot fit on the selected wall', () => {
  expect(arrange(initialPlan, 'straight', 'east', Array(6).fill('cabinet')).modules).toEqual([]);
});

it('snaps and clamps a wide module to grid cells fully inside an irregular room', () => {
  const plan = { ...initialPlan, room: { length: 4213, width: 3223 } };
  const module = { ...makeModule('worktop'), x: 9900, y: -15 };
  expect(keepInside(plan, module)).toMatchObject({ x: 3410, y: 0 });
  expect(snapToWalls(plan, { ...module, x: 3401, y: 17 })).toMatchObject({ x: 3413, y: 0 });
});

it('returns a module to the same dimensions, anchor and front after four turns', () => {
  const original = { ...makeModule('dishwasher'), x: 500, y: 300, rotation: 0 };
  let rotated: ReturnType<typeof rotateModule> = original;
  for (let count = 0; count < 4; count++) rotated = rotateModule(rotated);
  expect(rotated).toEqual(original);
});

it('shifts the entire group by one cell and rejects a move outside the walls', () => {
  const { modules } = arrange(initialPlan, 'straight', 'north', [...requested]);
  expect(shiftGroup(initialPlan, modules, 'north', 50)?.map(module => module.x))
    .toEqual(modules.map(module => module.x + 50));
  expect(shiftGroup(initialPlan, modules, 'north', -50)).toBeNull();
});
