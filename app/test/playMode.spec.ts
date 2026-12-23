import {nextVideo} from '../src/playMode';

jest.mock('@amazon-devices/react-native-async-storage__async-storage', () => ({
  __esModule: true, default: {getItem: jest.fn(), setItem: jest.fn()},
}));

const files = ['a', 'b', 'c', 'd'];

test('loop goes round', () => {
  expect(nextVideo(files, 'a', 'loop', [], false)).toBe('b');
  expect(nextVideo(files, 'd', 'loop', [], false)).toBe('a');
});

test('shuffle plays every video once per round and never twice in a row', () => {
  for (let n = 0; n < 50; n++) {
    const played: string[] = [];
    let cur = 'a';
    const round = [cur];
    for (let i = 0; i < 3; i++) { cur = nextVideo(files, cur, 'shuffle', played, false)!; round.push(cur); }
    expect([...round].sort()).toEqual(files);
    expect(nextVideo(files, cur, 'shuffle', played, false)).not.toBe(cur);
  }
});

test('play once returns to the list, but Down still moves on', () => {
  expect(nextVideo(files, 'a', 'once', [], false)).toBeNull();
  expect(nextVideo(files, 'a', 'once', [], true)).toBe('b');
  expect(nextVideo(['a'], 'a', 'loop', [], false)).toBeNull();
});
