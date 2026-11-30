import { describe, expect, it } from 'vitest';
import {
  APP_CONNECTORS,
  BUILTIN_CONNECTOR_IDS,
  BUILTIN_CONNECTORS,
  MODEL_CONNECTORS,
  MODULE_CONNECTORS,
} from './builtin-connectors';
import { BRANDED_CONNECTOR_IDS } from './connector-icons';
import { isBuiltinConnector, KNOWN_CONNECTORS, KNOWN_CONNECTORS_BY_ID } from './detect-apps';

describe('built-in connectors', () => {
  it('ships the CLI card, Data visuals and Video editing (HyperFrames is now Bobble motion, a module)', () => {
    expect(BUILTIN_CONNECTOR_IDS).toEqual(['cli-tools', 'data-visuals', 'video-editing']);
  });

  it('marks each builtin as kind:builtin with a sentinel empty command', () => {
    for (const c of BUILTIN_CONNECTORS) {
      expect(c.kind).toBe('builtin');
      // A sentinel empty command — a builtin never spawns a server.
      expect(c.template.command).toBe('');
    }
  });

  it('Bobble motion is our module over HeyGen\'s HyperFrames, installed rather than preinstalled', () => {
    // The user (2026-11-29): "upon fetching Bobble motion connector (have it as that)".
    expect(KNOWN_CONNECTORS_BY_ID.hyperframes).toBeUndefined();
    const bm = KNOWN_CONNECTORS_BY_ID['bobble-motion'];
    expect(bm?.name).toBe('Bobble motion');
    expect(bm?.kind).toBe('module');
    expect(bm?.moduleId).toBe('motion');
    expect(bm?.homepage).toContain('heygen');
    expect(bm?.description).toContain('HyperFrames');
    expect(MODULE_CONNECTORS.map((c) => c.id)).toContain('bobble-motion');
    const ve = KNOWN_CONNECTORS_BY_ID['video-editing'];
    expect(ve?.firstParty).toBe(true);
    expect(ve?.official).toBe(true);
  });

  it('carries a static tool list for the detail view', () => {
    const bm = KNOWN_CONNECTORS_BY_ID['bobble-motion'];
    expect(bm?.tools?.map((t) => t.name)).toEqual([
      'motion_new',
      'motion_blocks',
      'motion_make',
      'motion_render',
      'motion_look',
      'motion_check',
    ]);
    const ve = KNOWN_CONNECTORS_BY_ID['video-editing'];
    expect(ve?.tools?.map((t) => t.name)).toEqual(['video_edit', 'extract_frames', 'probe']);
    // Every tool has a one-line description.
    for (const c of BUILTIN_CONNECTORS) {
      for (const t of c.tools ?? []) expect(t.description.length).toBeGreaterThan(0);
    }
  });

  it('is merged to the FRONT of the exported catalog', () => {
    expect(KNOWN_CONNECTORS[0]?.id).toBe('cli-tools');
    expect(KNOWN_CONNECTORS[1]?.id).toBe('data-visuals');
    expect(KNOWN_CONNECTORS[2]?.id).toBe('video-editing');
  });

  it('renders a neutral (non-brand) inline SVG mark, in a hue of its own', () => {
    // The user (2026-09-17): "a bit more colorful … simple still but with a bit of
    // color, not so simple thin white lines only" — two tones of one mid-tone
    // hue (the strokes, and a 16% wash on the closed shapes).
    for (const id of BUILTIN_CONNECTOR_IDS) {
      expect(BRANDED_CONNECTOR_IDS).not.toContain(id);
      const svg = KNOWN_CONNECTORS_BY_ID[id]?.iconSvg ?? '';
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).toMatch(/stroke="#[0-9a-f]{6}"/);
      expect(svg).toContain('fill-opacity="0.16"');
    }
  });

  it('isBuiltinConnector is true only for the builtins', () => {
    expect(isBuiltinConnector('hyperframes')).toBe(false);
    expect(isBuiltinConnector('bobble-motion')).toBe(false);
    expect(isBuiltinConnector('video-editing')).toBe(true);
    expect(isBuiltinConnector('apple-apps')).toBe(false);
    expect(isBuiltinConnector('github')).toBe(false);
    expect(isBuiltinConnector('memory')).toBe(false);
    expect(isBuiltinConnector('does-not-exist')).toBe(false);
  });
});

describe('app connectors (Apple apps, Google Workspace)', () => {
  it('two first-party cards, switchable (kind app), never servers, replacing the five mac-* cards', () => {
    expect(APP_CONNECTORS.map((c) => c.id)).toEqual(['apple-apps', 'google-workspace']);
    for (const c of APP_CONNECTORS) {
      const k = KNOWN_CONNECTORS_BY_ID[c.id];
      expect(k?.kind).toBe('app');
      expect(k?.firstParty).toBe(true);
      expect(k?.template.command).toBe('');
      expect(isBuiltinConnector(c.id)).toBe(false);
      expect((k?.tools ?? []).length).toBeGreaterThan(3);
      for (const t of k?.tools ?? []) expect(t.description.length).toBeGreaterThan(0);
    }
    for (const id of [
      'mac-calendar',
      'mac-mail',
      'mac-messages',
      'mac-contacts',
      'mac-reminders',
    ]) {
      expect(KNOWN_CONNECTORS_BY_ID[id]).toBeUndefined();
    }
    // The community Google servers left the catalog with them.
    for (const id of ['gmail', 'google-drive', 'google-calendar']) {
      expect(KNOWN_CONNECTORS_BY_ID[id]).toBeUndefined();
    }
  });

  it("Google wears the catalog's Google mark; Apple apps a neutral glyph (no Apple logo drawn)", () => {
    expect(BRANDED_CONNECTOR_IDS).toContain('google-workspace');
    expect(BRANDED_CONNECTOR_IDS).not.toContain('apple-apps');
    expect(KNOWN_CONNECTORS_BY_ID['apple-apps']?.iconSvg).toContain('fill-opacity="0.16"');
  });

  it('their commands are the CLI shapes the model sees', () => {
    const apple = KNOWN_CONNECTORS_BY_ID['apple-apps']?.tools?.map((t) => t.name) ?? [];
    expect(apple).toContain('apple messages send');
    const google = KNOWN_CONNECTORS_BY_ID['google-workspace']?.tools?.map((t) => t.name) ?? [];
    expect(google).toContain('google mail send');
  });
});

describe('model connectors', () => {
  /* The edit that put this in the catalog was once asserted, replaced, and
     never written to disk — three ships went out without the card, and the
     Connectors page said "Nothing matches OmniSVG". This is the test that
     would have caught it in the first minute. */
  it('OmniSVG is in the exported catalog, as an installable model connector', () => {
    const c = KNOWN_CONNECTORS.find((k) => k.id === 'omnisvg');
    expect(c).toBeDefined();
    expect(c?.kind).toBe('model');
    expect(c?.modelId).toBe('omnisvg-1.1-4b');
    expect(c?.tools?.map((t) => t.name)).toEqual(['generate_svg']);
  });

  it('is NOT a builtin: it must be installable', () => {
    expect(BUILTIN_CONNECTOR_IDS).not.toContain('omnisvg');
    expect(MODEL_CONNECTORS.map((c) => c.id)).toEqual(['omnisvg']);
  });
});

describe('module connectors', () => {
  /* The user (2026-09-17): "3d should be a connector that gets recommended for
     install upon installing the 3d studio module". The card is the chat's use
     of the studio's engine: its own kind, so the app can answer install /
     state / recommendation from the module rather than from a model file or
     a server in the registry. */
  it('Bobble 3D is in the exported catalog, as a module connector on the 3d module', () => {
    const c = KNOWN_CONNECTORS.find((k) => k.id === 'bobble-3d');
    expect(c).toBeDefined();
    expect(c?.kind).toBe('module');
    expect(c?.moduleId).toBe('3d');
    expect(c?.firstParty).toBe(true);
    expect(c?.tools?.map((t) => t.name)).toEqual(['generate_3d', 'refine_3d']);
    expect(c?.iconSvg).toContain('<svg');
  });

  it('is neither a builtin nor a model connector: it is installable and switchable', () => {
    expect(BUILTIN_CONNECTOR_IDS).not.toContain('bobble-3d');
    expect(MODEL_CONNECTORS.map((c) => c.id)).not.toContain('bobble-3d');
    expect(MODULE_CONNECTORS.map((c) => c.id)).toEqual(['bobble-3d', 'bobble-motion']);
    expect(isBuiltinConnector('bobble-3d')).toBe(false);
  });
});
