import { describe, expect, it } from 'vitest';
import { createDefaultWorld } from '../sim/world';
import { computeIsoWorldLayout, gridToIso } from './iso';
import { PICKING_CONFIG, computeWorldHitRadius, pickMovingEntityAtWorld } from './entityPicking';

describe('entityPicking', () => {
  it('picks a tech when clicking their upper body or floating initials badge', () => {
    const state = createDefaultWorld();
    const layout = computeIsoWorldLayout(state.grid.width, state.grid.height, 'iso', 0);
    const tech = state.techs[0];
    const pt = gridToIso(tech.pos.x, tech.pos.y, layout);

    expect(pickMovingEntityAtWorld(state, layout, pt.sx, pt.sy - 30, 1, false)).toEqual({
      kind: 'tech',
      id: tech.id,
    });
  });

  it('expands hit radius when zoomed out and gives touch larger forgiveness than mouse', () => {
    const halfW = 32;
    const mouseAtZoom1 = computeWorldHitRadius(
      halfW, 1, PICKING_CONFIG.tech.minScreenPxMouse, PICKING_CONFIG.tech.baseHalfWRatio, PICKING_CONFIG.tech.maxHalfWRatio,
    );
    const mouseZoomedOut = computeWorldHitRadius(
      halfW, 0.65, PICKING_CONFIG.tech.minScreenPxMouse, PICKING_CONFIG.tech.baseHalfWRatio, PICKING_CONFIG.tech.maxHalfWRatio,
    );
    const touchZoomedOut = computeWorldHitRadius(
      halfW, 0.65, PICKING_CONFIG.tech.minScreenPxTouch, PICKING_CONFIG.tech.baseHalfWRatio, PICKING_CONFIG.tech.maxHalfWRatio,
    );

    expect(mouseZoomedOut).toBeGreaterThan(mouseAtZoom1);
    expect(touchZoomedOut).toBeGreaterThanOrEqual(mouseZoomedOut);

    const state = createDefaultWorld();
    const layout = computeIsoWorldLayout(state.grid.width, state.grid.height, 'iso', 0);
    state.techs = [];
    state.patrons = [{
      id: 'patron-1',
      x: 4,
      y: 4,
      state: 'WALKING_TO_CABINET',
      targetMachineId: 'cab-1',
      path: [],
      patience: 80,
      sessionRemainingSec: 10,
    }];
    const pt = gridToIso(4, 4, layout);
    const patMouse = computeWorldHitRadius(
      halfW, 0.65, PICKING_CONFIG.patron.minScreenPxMouse, PICKING_CONFIG.patron.baseHalfWRatio, PICKING_CONFIG.patron.maxHalfWRatio,
    );
    const patTouch = computeWorldHitRadius(
      halfW, 0.65, PICKING_CONFIG.patron.minScreenPxTouch, PICKING_CONFIG.patron.baseHalfWRatio, PICKING_CONFIG.patron.maxHalfWRatio,
    );
    const offset = (patMouse + patTouch) / 2;
    expect(pickMovingEntityAtWorld(state, layout, pt.sx + offset, pt.sy, 0.65, false)).toBeNull();
    expect(pickMovingEntityAtWorld(state, layout, pt.sx + offset, pt.sy, 0.65, true)).toEqual({
      kind: 'patron',
      id: 'patron-1',
    });
  });

  it('keeps top-down patron picking centered on the token rather than vertically shifted', () => {
    const state = createDefaultWorld();
    const layout = computeIsoWorldLayout(state.grid.width, state.grid.height, 'topdown', 0);
    state.techs = [];
    state.patrons = [{
      id: 'patron-td',
      x: 5,
      y: 5,
      state: 'PLAYING',
      targetMachineId: 'cab-1',
      path: [],
      patience: 90,
      sessionRemainingSec: 12,
    }];
    const pt = gridToIso(5, 5, layout);

    expect(pickMovingEntityAtWorld(state, layout, pt.sx, pt.sy, 1, false)).toEqual({
      kind: 'patron',
      id: 'patron-td',
    });
    expect(pickMovingEntityAtWorld(state, layout, pt.sx, pt.sy - 32, 1, false)).toBeNull();
  });

  it('prioritizes tech > inspector > patron when overlapping', () => {
    const state = createDefaultWorld();
    const layout = computeIsoWorldLayout(state.grid.width, state.grid.height, 'iso', 0);
    const tech = state.techs[0];
    tech.pos = { x: 6, y: 6 };
    state.techs = [tech];
    state.inspector = {
      status: 'ON_SITE',
      etaSec: 0,
      onSiteRemainingSec: 30,
      visitType: 'STANDARD',
      x: 6,
      y: 6,
    };
    state.patrons = [{
      id: 'patron-overlap',
      x: 6,
      y: 6,
      state: 'WALKING_TO_CABINET',
      targetMachineId: null,
      path: [],
      patience: 75,
      sessionRemainingSec: 15,
    }];
    const pt = gridToIso(6, 6, layout);

    expect(pickMovingEntityAtWorld(state, layout, pt.sx, pt.sy - 10, 1, false)).toEqual({
      kind: 'tech',
      id: tech.id,
    });
    state.techs = [];
    expect(pickMovingEntityAtWorld(state, layout, pt.sx, pt.sy - 10, 1, false)).toEqual({
      kind: 'inspector',
    });
    state.inspector.status = 'IDLE';
    expect(pickMovingEntityAtWorld(state, layout, pt.sx, pt.sy - 10, 1, false)).toEqual({
      kind: 'patron',
      id: 'patron-overlap',
    });
  });
});
