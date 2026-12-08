import { describe, expect, it } from 'vitest';
import type { Lang } from '../src/data/bodies';
import {
  DOCK_WORDS,
  MAP_ALT,
  type MapKind,
  mapKind,
  myDigits,
  PORT_WORDS,
  THUMB_CAPTION,
  WORDS,
} from '../src/ui/destinationPickerCopy';

const LANGS: readonly Lang[] = ['en', 'ja', 'my'];
const MAP_KINDS: readonly MapKind[] = ['mission', 'illustration', 'generated'];

describe('destination picker copy tables', () => {
  it('keeps matching keys and non-empty strings across all languages', () => {
    for (const [name, table] of [
      ['WORDS', WORDS],
      ['DOCK_WORDS', DOCK_WORDS],
      ['PORT_WORDS', PORT_WORDS],
    ] as const) {
      const enKeys = Object.keys(table.en).sort();
      expect(enKeys.length, name).toBeGreaterThan(0);
      for (const lang of LANGS) {
        expect(Object.keys(table[lang]).sort(), `${name}.${lang} keys`).toEqual(enKeys);
        for (const [key, value] of Object.entries(table[lang])) {
          expect(value.trim().length, `${name}.${lang}.${key}`).toBeGreaterThan(0);
        }
      }
    }

    for (const lang of LANGS) {
      expect(THUMB_CAPTION[lang].trim().length, `THUMB_CAPTION.${lang}`).toBeGreaterThan(0);
      expect(WORDS[lang].step, `WORDS.${lang}.step`).toContain('{n}');
    }
  });

  it('converts ASCII digits to Myanmar digits while preserving other characters', () => {
    expect(myDigits('0123456789')).toBe('၀၁၂၃၄၅၆၇၈၉');
    expect(myDigits('3.72 m/s²')).toBe('၃.၇၂ m/s²');
    expect(myDigits('Step 2 of 3')).toBe('Step ၂ of ၃');
    expect(myDigits('Jezero Crater')).toBe('Jezero Crater');
  });

  it('classifies map textures into mission, illustration, and generated kinds', () => {
    for (const file of ['io.jpg', 'europa.jpg', 'ganymede.jpg', 'callisto.jpg', 'titan.jpg', 'pluto.jpg']) {
      expect(mapKind(file, false), file).toBe('mission');
      expect(mapKind(file, true), `${file} fallback`).toBe('generated');
    }
    for (const file of ['mars.jpg', 'moon.jpg', 'venus.jpg']) {
      expect(mapKind(file, false), file).toBe('illustration');
      expect(mapKind(file, true), `${file} fallback`).toBe('generated');
    }
    expect(mapKind(undefined, false)).toBe('generated');
    expect(mapKind('', false)).toBe('generated');
  });

  it('produces distinct, body-named accessible descriptions for every language and map kind', () => {
    for (const lang of LANGS) {
      const labels = MAP_KINDS.map((kind) => MAP_ALT[lang]('Europa', kind));
      for (const label of labels) {
        expect(label.trim().length, `${lang} label`).toBeGreaterThan(0);
        expect(label, `${lang} includes body`).toContain('Europa');
      }
      expect(new Set(labels).size, `${lang} distinct kinds`).toBe(MAP_KINDS.length);
    }
  });
});
