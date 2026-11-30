import { describe, expect, it } from 'vitest';
import { railSegments, rimSegments } from '../../src/world/breakableWalls';
import { buildLayout } from '../../src/world/layout';
import { NavGraph } from '../../src/world/navgraph';
import { onRoad } from '../../src/world/roads';

describe('cliff-top walls', () => {
  it('line the Pétrusse and Alzette rims, never across a street', () => {
    const rims = rimSegments();
    expect(rims.length).toBeGreaterThan(80);
    expect(railSegments().length).toBeGreaterThan(20);
    for (const s of rims) expect(onRoad(s.x, s.z, 1)).toBe(false);
  });

  it('leave every delivery address reachable', () => {
    const layout = buildLayout();
    const g = new NavGraph();
    for (const s of layout.stops) expect(g.path(layout.start.x, layout.start.z, s.zone.x, s.zone.z), s.address).not.toBeNull();
  });
});
