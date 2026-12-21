// Full-screen player for videos stored on the Fire Stick, using Vega's native
// media player (the WebView is not allowed to load them itself).
import * as React from 'react';
import {forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {Dimensions, StyleSheet, Text, View} from 'react-native';
import {KeplerVideoSurfaceView, VideoPlayer} from '@amazon-devices/react-native-w3cmedia';

const SCALE = Dimensions.get('window').width / 1920;
const px = (n: number) => Math.round(n * SCALE);

export type PlayerHandle = {
  togglePause: () => void;
  seekBy: (seconds: number) => void;
};

type Props = {
  urls: string[]; // tried in order until one plays
  title: string;
  onClose: () => void;
};

const fmtTime = (t: number) => {
  if (!isFinite(t) || t < 0) { return '0:00'; }
  const s = Math.floor(t % 60), m = Math.floor(t / 60) % 60, h = Math.floor(t / 3600);
  const ss = s < 10 ? `0${s}` : `${s}`;
  return h ? `${h}:${m < 10 ? '0' : ''}${m}:${ss}` : `${m}:${ss}`;
};

export const NativePlayer = forwardRef<PlayerHandle, Props>(({urls, title, onClose}, ref) => {
  const playerRef = useRef<VideoPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('Loading…');
  const [osd, setOsd] = useState(true);
  const [time, setTime] = useState({cur: 0, dur: 0, paused: false});
  const osdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const urlIdx = useRef(0);

  const showOsd = useCallback(() => {
    setOsd(true);
    if (osdTimer.current) { clearTimeout(osdTimer.current); }
    osdTimer.current = setTimeout(() => setOsd(false), 3500);
  }, []);

  useEffect(() => {
    let alive = true;
    const p = new VideoPlayer();
    playerRef.current = p;
    p.initialize()
      .then(() => {
        if (!alive) { return; }
        p.autoplay = false;
        p.src = urls[0];
        setReady(true);
      })
      .catch((e: unknown) => setStatus(`Player could not start: ${String(e)}`));

    const onPlaying = () => { setStatus(''); showOsd(); };
    const onEnded = () => onClose();
    const onError = () => {
      // Try the next address (e.g. the Fire Stick's network IP instead of 127.0.0.1).
      if (urlIdx.current + 1 < urls.length) {
        urlIdx.current += 1;
        p.src = urls[urlIdx.current];
        p.play();
        return;
      }
      const err: any = (p as any).error;
      setStatus(`This video can't be played${err && err.code ? ` (error ${err.code})` : ''}. MP4 (H.264) works best.`);
    };
    p.addEventListener('playing', onPlaying);
    p.addEventListener('ended', onEnded);
    p.addEventListener('error', onError);

    const tick = setInterval(() => {
      if (!alive) { return; }
      setTime({cur: p.currentTime, dur: p.duration, paused: p.paused});
    }, 500);

    return () => {
      alive = false;
      clearInterval(tick);
      if (osdTimer.current) { clearTimeout(osdTimer.current); }
      p.removeEventListener('playing', onPlaying);
      p.removeEventListener('ended', onEnded);
      p.removeEventListener('error', onError);
      try { p.pause(); } catch (e) { /* ignore */ }
      p.deinitialize().catch(() => {});
      playerRef.current = null;
    };
    // urls/title change => new player instance
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urls.join('|')]);

  useImperativeHandle(ref, () => ({
    togglePause: () => {
      const p = playerRef.current;
      if (!p) { return; }
      if (p.paused) { p.play(); } else { p.pause(); }
      showOsd();
    },
    seekBy: (seconds: number) => {
      const p = playerRef.current;
      if (!p) { return; }
      const dur = isFinite(p.duration) ? p.duration : Number.MAX_SAFE_INTEGER;
      p.currentTime = Math.max(0, Math.min(dur - 1, p.currentTime + seconds));
      showOsd();
    },
  }), [showOsd]);

  const pct = time.dur > 0 ? Math.min(100, (time.cur / time.dur) * 100) : 0;

  return (
    <View style={styles.root}>
      {ready ? (
        <KeplerVideoSurfaceView
          style={styles.surface}
          onSurfaceViewCreated={(handle: string) => {
            const p = playerRef.current;
            if (!p) { return; }
            p.setSurfaceHandle(handle);
            p.play();
          }}
          onSurfaceViewDestroyed={(_handle: string) => {
            playerRef.current?.clearSurfaceHandle(null as any);
          }}
        />
      ) : null}
      {status ? (
        <View style={styles.center}><Text style={styles.status}>{status}</Text></View>
      ) : null}
      {osd || time.paused ? (
        <View style={styles.osd}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <View style={styles.barBg}><View style={[styles.barFg, {width: `${pct}%`}]} /></View>
          <Text style={styles.time}>
            {time.paused ? '❚❚  Paused   ' : ''}{fmtTime(time.cur)} / {fmtTime(time.dur)}
            {'      OK: play/pause   ◀ ▶: 10s   Back: close'}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  // Must stay transparent: Vega draws video in a layer below the app window.
  root: {...StyleSheet.absoluteFillObject, backgroundColor: 'transparent'},
  surface: {...StyleSheet.absoluteFillObject, zIndex: 0},
  center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
  status: {color: '#fff', fontSize: px(34), textAlign: 'center', paddingHorizontal: px(120)},
  osd: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    paddingHorizontal: px(80), paddingTop: px(40), paddingBottom: px(50),
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  title: {color: '#fff', fontSize: px(36), fontWeight: '700', marginBottom: px(18)},
  barBg: {height: px(8), borderRadius: px(4), backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden'},
  barFg: {height: '100%', backgroundColor: '#e8317a'},
  time: {color: '#d6d6de', fontSize: px(26), marginTop: px(14)},
});
