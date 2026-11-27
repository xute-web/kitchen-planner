import { expect, it } from 'vitest';
import { arrange, faceRoomAtWall, makeModule, moduleIssue, overlaps, pointInModule, rotateModule } from './layout';
import { createModule, getFootprint, migrateModule, resizeFromEdge, resizeModule, tryRotation } from './modules';
import { initialPlan } from './plan';

it('faces into the room when pressed against a wall and retains a valid direction at a corner', () => {
  const sink = { ...makeModule('sink'), x: 3600, y: 800 };
  expect(faceRoomAtWall(initialPlan, sink)).toMatchObject({ rotation: 90, x: 3640, y: 800, width: 560, height: 600 });
  const bottom = { ...makeModule('sink'), x: 400, y: 2640 };
  expect(faceRoomAtWall(initialPlan, bottom)).toMatchObject({ rotation: 180, x: 400, y: 2640 });
  const corner = makeModule('sink');
  expect(faceRoomAtWall(initialPlan, corner)).toBe(corner);
});

it.each([0, 90, 180, 270] as const)('projects dimensions at %i degrees', rotation => {
  const box = getFootprint({ ...createModule('cabinet'), rotation });
  expect([box.width, box.height]).toEqual(rotation % 180 ? [560, 600] : [600, 560]);
});

it.each([90, 180, 270, 0])('selects rotation %i or keeps the original', degrees => {
  const original = { ...makeModule('cabinet'), x: 1000, y: 1000 };
  const result = tryRotation(initialPlan, original, box => degrees !== 0 && box.rotation === degrees, rotateModule);
  expect(result.degrees).toBe(degrees);
  if (!degrees) expect(result.module).toBe(original);
  else expect(result.module.x + result.module.width / 2).toBe(original.x + original.width / 2);
});

it('clamps editable dimensions and stops an edge resize at an obstacle', () => {
  const cabinet = createModule('cabinet');
  expect(resizeModule(cabinet, 900, 500)).toMatchObject({ width: 800, depth: 510 });
  expect(resizeModule(createModule('dishwasher'), 600, 610)).toMatchObject({ width: 450, depth: 560 });
  const start = { ...getFootprint(cabinet), x: 1300, y: 1200 };
  const neighbor = { ...makeModule('worktop'), x: 2000, y: 1200 };
  expect(resizeFromEdge(start, 'right', 400, box => !moduleIssue(initialPlan, box, [neighbor])).width).toBe(700);
  expect(resizeFromEdge(start, 'right', 67, () => true, [1973]).width).toBe(673);
});

it('handles the L cutout and forbids blocking the working corner door', () => {
  const corner = makeModule('cornerL');
  const block = { x: 600, y: 600, width: 300, height: 300 };
  expect(pointInModule(corner, 100, 700)).toBe(true);
  expect(pointInModule(corner, 700, 700)).toBe(false);
  expect(overlaps(corner, block)).toBe(false);
  expect(moduleIssue(initialPlan, corner, [block])).toContain('упирается');
  expect(moduleIssue(initialPlan, { ...makeModule('cabinet'), rotation: 180 }, [])).toContain('стену');
});

it('allows opposing drawers at 900 mm, and reports a shorter passage', () => {
  const first = { ...makeModule('drawers'), x: 1000, y: 500 };
  const second = { ...makeModule('drawers'), x: 1000, y: 1960, rotation: 180 };
  expect(moduleIssue(initialPlan, first, [second])).toBe('');
  const extended = getFootprint({ ...createModule('drawers'), x: 1000, y: 500, drawerReach: 500 });
  const opposite = getFootprint({ ...createModule('drawers'), x: 1000, y: 1960, rotation: 180, drawerReach: 500 });
  expect(moduleIssue(initialPlan, extended, [opposite])).toBe('');
  expect(moduleIssue(initialPlan, first, [{ ...second, y: 1959 }])).toContain('900');
});

it('anchors the corner cabinet and preserves a locked island', () => {
  const island = getFootprint({ ...createModule('worktop', 800, 'island'), x: 1800, y: 2200, locked: true });
  const proposal = arrange(initialPlan, 'corner', 'north', ['cabinet', 'sink'], 0, { locked: [island] });
  expect(proposal.modules[0]).toEqual(island);
  expect(proposal.modules[1]).toMatchObject({ kind: 'cornerL', x: 0, y: 0 });
});

it('migrates legacy names and oriented dimensions without moving the module', () => {
  const migrated = migrateModule({ kind: 'cornerL', x: 117, y: 260, width: 880, height: 880, rotation: 90 }, 'legacy-1');
  expect(migrated).toMatchObject({ id: 'legacy-1', name: 'уг. шкафчик', width: 880, depth: 880, x: 117, y: 260 });
  expect(migrateModule({ ...migrated, name: 'Старое каталожное имя' }, 'unused').name).toBe('уг. шкафчик');
});
