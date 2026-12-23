// Full-screen player for videos stored on the Fire Stick, using Vega's native
// media player (the WebView is not allowed to load them itself).
import * as React from 'react';
import {forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {Dimensions, Image, StyleSheet, Text, View} from 'react-native';
import {AudioPlayer, KeplerVideoSurfaceView, VideoPlayer} from '@amazon-devices/react-native-w3cmedia';

import {Cue, cueText, parseSubtitles} from './extras';
import {PLAY_MODES, PlayMode} from './playMode';

const MODE_ICONS = {
  loop: require('./icons/loop.png'),
  shuffle: require('./icons/shuffle.png'),
  one: require('./icons/one.png'),
  once: require('./icons/once.png'),
};

const SCALE = Dimensions.get('window').width / 1920;
const px = (n: number) => Math.round(n * SCALE);

export type PlayerHandle = {
  togglePause: () => void;
  seekBy: (seconds: number) => void;
  showInfo: () => void;
  toggleSubtitles: () => boolean; // false: this video has none
};

type Props = {
  urls: string[]; // tried in order until one plays
  subtitles?: string; // address of an .srt / .vtt file
  audioUrls?: string[]; // audio to play instead of the video's own, tried in order
  title: string;
  mode: PlayMode;
  onPlaying: () => void;
  onEnded: () => boolean; // true: play this video again
  onFailed: () => void;
};

const fmtTime = (t: number) => {
  if (!isFinite(t) || t < 0) { return '0:00'; }
  const s = Math.floor(t % 60), m = Math.floor(t / 60) % 60, h = Math.floor(t / 3600);
  const ss = s < 10 ? `0${s}` : `${s}`;
  return h ? `${h}:${m < 10 ? '0' : ''}${m}:${ss}` : `${m}:${ss}`;
};

/**
 * Plays a separate audio file along with the (muted) video. The video leads: the audio is
 * paused, moved and restarted to follow it. Returns a function that stops it.
 */
function followWithAudio(video: VideoPlayer, urls: string[], onFailed: () => void): () => void {
  const audio = new AudioPlayer();
  let alive = true, usable = false, idx = 0;
  let last = -1, movedAt = 0;
  let lead = 0; // how far ahead to aim, because moving the audio takes a moment
  // The player does not always report a file it can't read, so silence counts as a failure too.
  let limit: ReturnType<typeof setTimeout> | null = null;
  const stopLimit = () => { if (limit) { clearTimeout(limit); } };
  const load = () => { limit = setTimeout(fail, 5000); audio.src = urls[idx]; };
  const fail = () => {
    if (!alive || idx >= urls.length) { return; }
    stopLimit();
    usable = false;
    idx += 1;
    if (idx < urls.length) { load(); return; }
    video.muted = false; // better the original sound than none
    onFailed();
  };
  const loaded = () => { stopLimit(); usable = idx < urls.length; };
  audio.addEventListener('loadedmetadata', loaded);
  audio.addEventListener('error', fail);
  video.muted = true;
  audio.initialize()
    .then(() => {
      if (!alive) { return; }
      audio.autoplay = false;
      load();
    })
    .catch(() => { idx = urls.length - 1; fail(); });

  const timer = setInterval(() => {
    if (!usable) { return; }
    const t = video.currentTime;
    const running = !video.paused && !video.seeking && t !== last; // t stands still while buffering
    last = t;
    if (!running) {
      if (!audio.paused) { audio.pause(); }
      return;
    }
    if (isFinite(audio.duration) && t >= audio.duration - 0.3) { return; } // the audio file is shorter
    if (audio.seeking) { return; }
    const off = audio.currentTime - t, settled = Date.now() - movedAt > 2000;
    if (Math.abs(off) > 1.5 || (Math.abs(off) > 0.15 && settled)) {
      if (settled && movedAt && Math.abs(off) < 1.5) { lead = Math.max(0, Math.min(1.5, lead - off)); }
      if (settled || Math.abs(off) > 1.5 + lead) {
        audio.currentTime = Math.max(0, t + lead);
        movedAt = Date.now();
      }
    }
    if (audio.paused) { audio.play(); }
  }, 250);

  return () => {
    alive = false;
    stopLimit();
    clearInterval(timer);
    audio.removeEventListener('loadedmetadata', loaded);
    audio.removeEventListener('error', fail);
    try { audio.pause(); } catch (e) { /* ignore */ }
    audio.deinitialize().catch(() => {});
  };
}

export const NativePlayer = forwardRef<PlayerHandle, Props>((props, ref) => {
  const {urls, title, mode, subtitles, audioUrls} = props;
  const latest = useRef(props); // the handlers below outlive a render
  latest.current = props;
  const playerRef = useRef<VideoPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('Loading…');
  const [osd, setOsd] = useState(true);
  const [time, setTime] = useState({cur: 0, dur: 0, paused: false});
  const cues = useRef<Cue[]>([]);
  const [subsOn, setSubsOn] = useState(true);
  const [line, setLine] = useState(''); // the subtitle showing now
  const [note, setNote] = useState('');
  const osdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const urlIdx = useRef(0);
  const failTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showOsd = useCallback(() => {
    setOsd(true);
    if (osdTimer.current) { clearTimeout(osdTimer.current); }
    osdTimer.current = setTimeout(() => setOsd(false), 3500);
  }, []);

  useEffect(() => {
    let alive = true;
    const p = new VideoPlayer();
    playerRef.current = p;
    let stopAudio = () => {};
    p.initialize()
      .then(() => {
        if (!alive) { return; }
        p.autoplay = false;
        p.src = urls[0];
        if (audioUrls && audioUrls.length) {
          stopAudio = followWithAudio(p, audioUrls, () => setNote('The added audio can\'t be played; using the video\'s own.'));
        }
        setReady(true);
      })
      .catch((e: unknown) => setStatus(`Player could not start: ${String(e)}`));

    const onPlaying = () => { setStatus(''); showOsd(); latest.current.onPlaying(); };
    const onEnded = () => {
      if (!alive || !latest.current.onEnded()) { return; }
      p.currentTime = 0;
      p.play();
    };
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
      if (!failTimer.current) { failTimer.current = setTimeout(() => latest.current.onFailed(), 4000); }
    };
    p.addEventListener('playing', onPlaying);
    p.addEventListener('ended', onEnded);
    p.addEventListener('error', onError);

    const tick = setInterval(() => {
      if (!alive) { return; }
      setTime({cur: p.currentTime, dur: p.duration, paused: p.paused});
    }, 500);

    const subTick = setInterval(() => { if (cues.current.length) { setLine(cueText(cues.current, p.currentTime)); } }, 200);

    return () => {
      alive = false;
      stopAudio();
      clearInterval(subTick);
      clearInterval(tick);
      if (osdTimer.current) { clearTimeout(osdTimer.current); }
      if (failTimer.current) { clearTimeout(failTimer.current); }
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

  useEffect(() => {
    if (!subtitles) { return; }
    fetch(subtitles)
      .then(r => r.text())
      .then(txt => {
        cues.current = parseSubtitles(txt);
        if (!cues.current.length) { setNote('The subtitle file has no readable lines.'); }
      })
      .catch(() => setNote('The subtitle file could not be loaded.'));
  }, [subtitles]);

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
    showInfo: showOsd,
    toggleSubtitles: () => {
      if (!subtitles) { return false; }
      setSubsOn(on => !on);
      showOsd();
      return true;
    },
  }), [showOsd, subtitles]);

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
      {subsOn && line ? (
        <View style={[styles.subs, osd || time.paused ? styles.subsRaised : null]}>
          <Text style={styles.subsText}>{line}</Text>
        </View>
      ) : null}
      {osd || time.paused ? (
        <View style={styles.osd}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <View style={styles.barBg}><View style={[styles.barFg, {width: `${pct}%`}]} /></View>
          <Text style={styles.time}>
            {time.paused ? '❚❚  Paused   ' : ''}{fmtTime(time.cur)} / {fmtTime(time.dur)}
            {'      OK: play/pause   ◀ ▶: 10s   ▼: next   Back: close'}
            {subtitles ? `   ☰: subtitles ${subsOn ? 'off' : 'on'}` : ''}
          </Text>
          {note ? <Text style={styles.time}>{note}</Text> : null}
          <View style={styles.mode}>
            <Text style={styles.modeText}>▲</Text>
            <Image source={MODE_ICONS[mode]} style={styles.modeIcon} />
            <Text style={styles.modeText}>{PLAY_MODES[mode]}</Text>
          </View>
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
  subs: {position: 'absolute', left: px(160), right: px(160), bottom: px(70), alignItems: 'center'},
  subsRaised: {bottom: px(250)},
  subsText: {
    color: '#fff', fontSize: px(46), lineHeight: px(60), textAlign: 'center',
    paddingHorizontal: px(24), paddingVertical: px(8), borderRadius: px(10), backgroundColor: 'rgba(0,0,0,0.6)',
  },
  osd: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    paddingHorizontal: px(80), paddingTop: px(40), paddingBottom: px(50),
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  title: {color: '#fff', fontSize: px(36), fontWeight: '700', marginBottom: px(18), marginRight: px(360)},
  barBg: {height: px(8), borderRadius: px(4), backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden'},
  barFg: {height: '100%', backgroundColor: '#e8317a'},
  mode: {position: 'absolute', right: px(80), top: px(34), flexDirection: 'row', alignItems: 'center'},
  modeIcon: {width: px(44), height: px(44), marginHorizontal: px(14)},
  modeText: {color: '#fff', fontSize: px(28)},
  time: {color: '#d6d6de', fontSize: px(26), marginTop: px(14)},
});
