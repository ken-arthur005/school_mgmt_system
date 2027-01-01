import type { LevelStage } from '@school-mgmt/shared';
import { squash, wordsOf } from './text';

export interface ImportClass {
  id: string;
  name: string;
  levelName: string;
  levelCode: string;
  stage: LevelStage;
  stream: string | null;
}

/** The ways people write each kind of level, before its number. */
const SPELLINGS: Record<LevelStage, readonly string[]> = {
  creche: ['creche', 'daycare'],
  nursery: ['nursery', 'nur', 'n'],
  kindergarten: ['kg', 'kindergarten', 'k'],
  primary: ['basic', 'bs', 'b', 'primary', 'pry', 'pri', 'p', 'class', 'grade', 'stage'],
  jhs: ['jhs', 'jss', 'j', 'form'],
};

const ROMAN: Readonly<Record<string, string>> = {
  i: '1',
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
};

/** "JHS II" → "jhs2". */
function classKey(text: string): string {
  const words = wordsOf(text);
  const hasDigit = /\d/.test(text);
  return squash(
    words.map((word, index) => (index > 0 && !hasDigit ? (ROMAN[word] ?? word) : word)).join(''),
  );
}

/** Finds one of this year's classes from the way it is written in the sheet. */
export function classFinder(classes: readonly ImportClass[]): (text: string) => ImportClass | null {
  const found = new Map<string, ImportClass | null>();
  const add = (key: string, item: ImportClass) => {
    const other = found.get(key);
    // A spelling that could be two classes is no use.
    found.set(key, other === undefined || other?.id === item.id ? item : null);
  };
  for (const item of classes) {
    const stream = item.stream ?? '';
    const number = /\d+/.exec(item.levelName)?.[0] ?? '';
    for (const level of [item.levelName, item.levelCode]) add(squash(level + stream), item);
    for (const spelling of SPELLINGS[item.stage]) add(squash(spelling + number + stream), item);
    // JHS 1–3 are also Basic 7–9.
    if (item.stage === 'jhs' && number !== '') {
      for (const spelling of ['basic', 'bs', 'b', 'grade']) {
        add(squash(`${spelling}${String(Number(number) + 6)}${stream}`), item);
      }
    }
  }
  // Our own names always win.
  for (const item of classes) found.set(squash(item.name), item);
  return (text) => found.get(classKey(text)) ?? found.get(squash(text)) ?? null;
}

/** How a class name from the sheet is remembered, so every spelling of it is matched once. */
export const writtenClass = (text: string) => wordsOf(text).join(' ');
