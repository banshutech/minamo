import { expect, test } from 'bun:test';
import { findInstalled, isReplaced } from '../src/installed';

const list = (version: string, installedTimestamp?: number) =>
  JSON.stringify([
    { identifier: { id: 'someone.other' }, version: '9.9.9' },
    { identifier: { id: 'banshutech.minamo' }, version, metadata: { installedTimestamp } },
  ]);

test('入っている版と時刻を読む', () => {
  expect(findInstalled(list('0.6.3', 5), 'Banshutech.minamo')).toEqual({
    version: '0.6.3',
    installedAt: 5,
  });
  expect(findInstalled(list('0.6.3'), 'banshutech.none')).toBeUndefined();
  expect(findInstalled('[{"identifier"', 'banshutech.minamo')).toBeUndefined();
});

test('版か時刻が変わると、入れ直されたとみなす', () => {
  const running = { version: '0.6.3', installedAt: 5 };
  expect(isReplaced(running, { version: '0.6.3', installedAt: 5 })).toBe(false);
  expect(isReplaced(running, { version: '0.6.3', installedAt: 6 })).toBe(true);
  expect(isReplaced(running, { version: '0.6.4', installedAt: 5 })).toBe(true);
  const unknown = { version: '0.6.3', installedAt: undefined };
  expect(isReplaced(unknown, { version: '0.6.3', installedAt: 5 })).toBe(false);
});
