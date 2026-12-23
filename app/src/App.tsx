import {WebView} from '@amazon-devices/webview';
import * as React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {BackHandler, StyleSheet, View} from 'react-native';
import {
  useHideSplashScreenCallback,
  usePreventHideSplashScreen,
  useTVEventHandler,
} from '@amazon-devices/react-native-kepler';
import {SockServer} from '@amazon-devices/sockserver';
import {UPLOAD_PAGE} from './uploadPage';
import {YOUTUBE_SCRIPT} from './youtubeScript';
import {UploadLink} from './UploadLink';
import {extrasFor, isCompanion} from './extras';
import {NativePlayer, PlayerHandle} from './NativePlayer';
import {PLAY_MODES, PlayMode, nextVideo, usePlayMode} from './playMode';
import {
  WebViewErrorEvent,
  WebViewMessageEvent,
} from '@amazon-devices/webview/dist/types/WebViewTypes';

const YOUTUBE_URL = 'https://www.youtube.com/tv';
// The on-stick video server (upload page + My Videos playback).
const PORT = 8080;
const videosUrl = (host: string, offline = false) =>
  `file:///pkg/assets/videos.html?port=${PORT}&host=${encodeURIComponent(host || '127.0.0.1')}${offline ? '&offline=1' : ''}`;
// YouTube only serves its TV (leanback) interface to TV browsers.
const TV_USER_AGENT =
  'Mozilla/5.0 (Linux armeabi-v7a; Android) Cobalt/25.lts.30.1034943-gold ' +
  '(unlike Gecko) v8/8.8.278.17-jit gles Starboard/15, ' +
  'Amazon_ATV_mt8696_2025/0 (Amazon, AFTKRT, Wireless) com.amazon.firetv.youtube/25';

type Mode = 'youtube' | 'videos';

// Home-ish YouTube screens where the "add videos" panel is shown.
const isHomeRoute = (r: string) =>
  !/watch|search|settings|account|channel|playlist|player|signin|sign_in/i.test(r);

export const App = () => {
  const webRef = useRef<any>(null);
  const [mode, setMode] = useState<Mode>('youtube');
  const [offline, setOffline] = useState(false);
  const [route, setRoute] = useState('');
  const [homeReady, setHomeReady] = useState(false); // YouTube's home screen has loaded once
  const [ip, setIp] = useState('');
  const [serverError, setServerError] = useState('');
  const [playing, setPlaying] = useState<string | null>(null); // file name
  const [playMode, setPlayMode] = usePlayMode();
  const [opened, setOpened] = useState(0); // times My Videos had to be opened again
  const pageUp = useRef(false); // the My Videos page is running
  const filesRef = useRef<string[]>([]); // My Videos, in the order shown
  const allFilesRef = useRef<string[]>([]); // the same, with thumbnails, subtitles and added audio
  const playedRef = useRef<string[]>([]); // played in this shuffle round
  const failedRef = useRef(0); // videos in a row that could not be played
  const playerRef = useRef<PlayerHandle | null>(null);
  usePreventHideSplashScreen();
  const hideSplashScreenCallback = useHideSplashScreenCallback();
  useEffect(() => {
    const t = setTimeout(() => hideSplashScreenCallback(), 12000);
    return () => clearTimeout(t);
  }, [hideSplashScreenCallback]);

  // Start the video server while the app is open, and keep the link current
  // (the IP changes when the Fire Stick joins another network).
  useEffect(() => {
    try {
      const res = SockServer.start(PORT, UPLOAD_PAGE);
      if (res !== 'ok') { setServerError(res); }
    } catch (e) {
      setServerError(String(e));
    }
    const readIp = () => {
      try { setIp(SockServer.getIpAddress()); } catch (e) { setIp(''); }
    };
    readIp();
    const t = setInterval(readIp, 4000);
    return () => clearInterval(t);
  }, []);

  const link = ip ? `http://${ip}:${PORT}` : '';
  const videosUrlRef = useRef(videosUrl(ip));
  if (mode === 'youtube' || offline) { videosUrlRef.current = videosUrl(ip, offline); }
  useEffect(() => {
    if (mode === 'videos' && ip) {
      webRef.current?.injectJavaScript(`window.__setHost && window.__setHost(${JSON.stringify(ip)});true;`);
    }
  }, [ip, mode]);

  const pushList = useCallback(() => {
    fetch(`http://127.0.0.1:${PORT}/api/list`)
      .then(r => r.text())
      .then(txt => {
        allFilesRef.current = (JSON.parse(txt).files as {name: string}[]).map(f => f.name);
        filesRef.current = allFilesRef.current.filter(n => !isCompanion(n));
        webRef.current?.injectJavaScript(`window.__setData && window.__setData(${txt});true;`);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (mode !== 'videos') { return; }
    const push = pushList;
    const first = setTimeout(push, 800);
    const t = setInterval(push, 3000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [mode, pushList]);

  // Keep the shuffle/repeat button in My Videos in step.
  const pushMode = useCallback(() => {
    webRef.current?.injectJavaScript(`window.__setMode && window.__setMode(${JSON.stringify(playMode)});true;`);
  }, [playMode]);
  useEffect(() => { if (mode === 'videos' && !playing) { pushMode(); } }, [mode, playing, pushMode]);

  const cycleMode = useCallback(() => {
    const ids = Object.keys(PLAY_MODES) as PlayMode[];
    setPlayMode(ids[(ids.indexOf(playMode) + 1) % ids.length]);
  }, [playMode, setPlayMode]);

  // Move on from the current video: by itself at the end, or with the Down key.
  const playNext = useCallback((byUser: boolean) => {
    if (playing) { setPlaying(nextVideo(filesRef.current, playing, playMode, playedRef.current, byUser)); }
  }, [playMode, playing]);

  // SponsorBlock: YouTube's page is not allowed to contact it, so ask from here.
  const sendSegments = useCallback((id: string) => {
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) { return; }
    const cats = '["sponsor","selfpromo","interaction","intro","outro","preview","music_offtopic","filler"]';
    fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${id}&categories=${encodeURIComponent(cats)}`)
      .then(r => (r.ok ? r.json() : [])) // 404 = nothing marked for this video
      .then(list => webRef.current?.injectJavaScript(
        `window.__tubenestSegments && window.__tubenestSegments(${JSON.stringify(id)}, ${JSON.stringify(list)});true;`))
      .catch(() => {});
  }, []);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    const data = e.nativeEvent.data;
    if (data === 'exit-library') { setOffline(false); setMode('youtube'); return; }
    if (data === 'need-data') { pageUp.current = true; pushList(); pushMode(); return; }
    if (data === 'home-ready') { setHomeReady(true); return; }
    if (data === 'cycle-mode') { cycleMode(); return; }
    if (data.startsWith('segments:')) { sendSegments(data.slice(9)); return; }
    if (data.startsWith('route:')) { setRoute(data.slice(6)); }
    if (data.startsWith('play:')) {
      playedRef.current = [];
      failedRef.current = 0;
      setPlaying(data.slice(5));
    }
  }, [pushList, pushMode, cycleMode, sendSegments]);

  // When ☰ is pressed while YouTube is still starting, the WebView sometimes never loads
  // My Videos. The page reports within a second, so open it again if it stays silent.
  useEffect(() => {
    if (mode !== 'videos' || playing) { return; }
    pageUp.current = false;
    const t = setTimeout(() => { if (!pageUp.current) { setOpened(n => n + 1); } }, 3000);
    return () => clearTimeout(t);
  }, [mode, playing, opened]);

  // Remote: ☰ opens/closes My Videos (or the player options during a YouTube video); in My Videos, Back and Play/Pause go to the page.
  useTVEventHandler((evt: any) => {
    if (!evt || evt.eventKeyAction !== 0) { return; }
    const web = webRef.current;
    if (playing) {
      const p = playerRef.current;
      if (evt.eventType === 'select' || evt.eventType === 'playpause') { p?.togglePause(); }
      else if (evt.eventType === 'right' || evt.eventType === 'skip_forward' || evt.eventType === 'forward') { p?.seekBy(10); }
      else if (evt.eventType === 'left' || evt.eventType === 'skip_backward' || evt.eventType === 'rewind') { p?.seekBy(-10); }
      else if (evt.eventType === 'up') { cycleMode(); p?.showInfo(); }
      else if (evt.eventType === 'down') { playNext(true); }
      else if (evt.eventType === 'menu' && p?.toggleSubtitles()) { /* done */ }
      else if (evt.eventType === 'back' || evt.eventType === 'menu') { setPlaying(null); }
      return;
    }
    if (evt.eventType === 'menu' || evt.eventType === 'context_menu') {
      if (mode === 'youtube' && /watch\?/.test(route)) { // during a video: player options
        web?.injectJavaScript('window.__tubenestPanel && window.__tubenestPanel();true;');
        return;
      }
      setOffline(false);
      setMode(m => (m === 'youtube' ? 'videos' : 'youtube'));
    } else if (mode === 'videos' && evt.eventType === 'back') {
      web?.injectJavaScript('window.__libBack && window.__libBack();true;');
    } else if (mode === 'videos' && evt.eventType === 'playpause') {
      web?.injectJavaScript('window.__libPlayPause && window.__libPlayPause();true;');
    }
  });

  // Back inside My Videos returns to YouTube instead of closing the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => mode === 'videos' || !!playing);
    return () => sub.remove();
  }, [mode, playing]);

  // Addresses of a stored file: on the stick itself, then through its network address.
  const fileUrls = (name: string) =>
    ['127.0.0.1', ip].filter(Boolean).map(h => `http://${h}:${PORT}/v/${encodeURIComponent(name)}`);
  const extras = playing ? extrasFor(playing, allFilesRef.current) : {};

  const showPanel = mode === 'youtube' && isHomeRoute(route);

  return (
    <View style={[styles.container, playing ? styles.clear : null]}>
      {playing ? null : (
      <WebView
        key={mode === 'videos' ? `videos${opened}` : mode}
        ref={webRef}
        style={styles.webview}
        allowSystemKeyEvents
        allowsDefaultMediaControl
        domStorageEnabled
        hasTVPreferredFocus
        javaScriptEnabled
        thirdPartyCookiesEnabled
        allowFileAccess
        mediaPlaybackRequiresUserAction={false}
        mixedContentMode="always"
        userAgent={mode === 'youtube' ? TV_USER_AGENT : undefined}
        injectedJavaScriptBeforeContentLoaded={mode === 'youtube' ? YOUTUBE_SCRIPT : 'true;'}
        source={{uri: mode === 'youtube' ? YOUTUBE_URL : videosUrlRef.current}}
        onMessage={onMessage}
        onLoad={() => {
          hideSplashScreenCallback();
          if (mode === 'youtube') { webRef.current?.injectJavaScript(YOUTUBE_SCRIPT); } else { pushList(); pushMode(); }
        }}
        onError={({nativeEvent: {code, url, description}}: WebViewErrorEvent) => {
          console.error(`[TubeNest onError]: (${code}: ${url}) ${description}`);
          hideSplashScreenCallback();
          // YouTube itself could not load (no internet): open My Videos instead,
          // which works offline. Errors from YouTube's own sub-requests are ignored.
          const u = String(url || '');
          if (mode === 'youtube' && (u === '' || u.startsWith(YOUTUBE_URL))) {
            setOffline(true);
            setMode('videos');
          }
        }}
      />
      )}
      {playing ? (
        <NativePlayer
          key={playing}
          ref={playerRef}
          mode={playMode}
          title={playing.replace(/\.[^.]+$/, '')}
          urls={fileUrls(playing)}
          subtitles={extras.subtitles && fileUrls(extras.subtitles)[0]}
          audioUrls={extras.audio ? fileUrls(extras.audio) : undefined}
          onPlaying={() => { failedRef.current = 0; }}
          onEnded={() => {
            if (playMode === 'one') { return true; } // the player starts it again
            playNext(false);
            return false;
          }}
          onFailed={() => {
            // Skip a file that can't be played, unless nothing can.
            failedRef.current += 1;
            if (playMode === 'loop' || playMode === 'shuffle') {
              if (failedRef.current < filesRef.current.length) { playNext(false); }
            }
          }}
        />
      ) : null}
      <UploadLink visible={showPanel && !playing} ready={homeReady} link={link} error={serverError} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#000000'},
  clear: {backgroundColor: 'transparent'},
  webview: {flex: 1, backgroundColor: '#000000'},
});
