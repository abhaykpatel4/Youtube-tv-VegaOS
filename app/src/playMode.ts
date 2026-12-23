// Shuffle / repeat for My Videos. The choice is remembered between launches.
import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import {useCallback, useEffect, useState} from 'react';

export const PLAY_MODES = {
  loop: 'Loop all',
  shuffle: 'Shuffle',
  one: 'Repeat one',
  once: 'Play once',
};
export type PlayMode = keyof typeof PLAY_MODES;

const KEY = 'videos.playMode';

export function usePlayMode(): [PlayMode, (m: PlayMode) => void] {
  const [mode, setMode] = useState<PlayMode>('loop');
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then(v => { if (v && v in PLAY_MODES) { setMode(v as PlayMode); } })
      .catch(() => {});
  }, []);
  const set = useCallback((m: PlayMode) => {
    setMode(m);
    AsyncStorage.setItem(KEY, m).catch(() => {});
  }, []);
  return [mode, set];
}

/**
 * The video to play after `cur`, or null to return to the list.
 * `played` holds this shuffle round's videos, so none repeats before all have played.
 */
export function nextVideo(
  files: string[], cur: string, mode: PlayMode, played: string[], byUser: boolean,
): string | null {
  if (mode === 'once' && !byUser) { return null; }
  if (files.length < 2) { return byUser ? cur : null; }
  if (mode === 'shuffle') {
    if (!played.includes(cur)) { played.push(cur); }
    let left = files.filter(f => !played.includes(f));
    if (!left.length) {
      played.length = 0;
      played.push(cur);
      left = files.filter(f => f !== cur);
    }
    return left[Math.floor(Math.random() * left.length)];
  }
  return files[(files.indexOf(cur) + 1) % files.length];
}
