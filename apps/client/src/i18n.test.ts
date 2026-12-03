// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { BASE_TABLES, useLang } from './i18n';
import { translateServerText } from './i18n.serverText';
import { TUT_TABLES } from './tutorial/text';
import { UI_TABLES, t } from './ui/text';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translation catalogue', () => {
  for (const [name, tables] of [
    ['base', BASE_TABLES],
    ['ui', UI_TABLES],
    ['tutorial', TUT_TABLES],
  ] as const) {
    it(`${name}: German has every key, filled, with the same placeholders`, () => {
      const en = tables.en as Record<string, string>;
      const de = tables.de as Record<string, string>;
      expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
      for (const key of Object.keys(en)) {
        expect(de[key]?.trim(), key).toBeTruthy();
        expect(placeholders(de[key] as string), key).toEqual(placeholders(en[key] as string));
      }
    });
  }
});

describe('language switch', () => {
  afterEach(() => useLang.getState().setLang('en'));
  it('t() follows the selected language and persists it', () => {
    useLang.getState().setLang('de');
    expect(t('act.roll')).toBe('Würfeln');
    expect(localStorage.getItem('catan.lang')).toBe('de');
    useLang.getState().setLang('en');
    expect(t('act.roll')).toBe('Roll dice');
  });
});

describe('server text', () => {
  afterEach(() => useLang.getState().setLang('en'));
  it('is untouched in English and translated in German, unknown text falls through', () => {
    expect(translateServerText('Wrong room password.')).toBe('Wrong room password.');
    useLang.getState().setLang('de');
    expect(translateServerText('Wrong room password.')).toBe('Falsches Raum-Passwort.');
    expect(translateServerText('Kim rolled 8 (3 + 5).')).toBe('Kim hat 8 gewürfelt (3 + 5).');
    expect(translateServerText('Kim recruited 2 infantry and 1 archer.')).toBe(
      'Kim hat 2 Infanterie und 1 Bogenschütze angeworben.',
    );
    expect(translateServerText('Something brand new.')).toBe('Something brand new.');
  });
});
