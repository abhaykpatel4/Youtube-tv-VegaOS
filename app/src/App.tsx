import {WebView} from '@amazon-devices/webview';
import * as React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {BackHandler, Dimensions, StyleSheet, Text, View} from 'react-native';
import {
  useHideSplashScreenCallback,
  usePreventHideSplashScreen,
  useTVEventHandler,
} from '@amazon-devices/react-native-kepler';
import {SockServer} from '@amazon-devices/sockserver';
import {UPLOAD_PAGE} from './uploadPage';
import {NativePlayer, PlayerHandle} from './NativePlayer';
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

// Runs inside YouTube before it loads: hides ad slots, skips video ads, and
// skips SponsorBlock segments (sponsors, self-promo, "like & subscribe").
const YOUTUBE_SCRIPT = `
(function () {
  if (window.__yttv) { return; }
  window.__yttv = true;
  var css = [
    'ytlr-ad-slot-renderer', 'ytlr-promoted-sparkles-text-search-renderer',
    'ytlr-display-ad-renderer', 'ytlr-banner-promo-renderer',
    'ytlr-masthead-renderer', 'ytlr-masthead-ad-renderer', 'ytlr-statement-banner-renderer',
    '.ytp-ad-overlay-container'
  ].join(',') + '{display:none !important;}';
  function addStyle() {
    if (!document.head) { return false; }
    var s = document.createElement('style'); s.textContent = css;
    document.head.appendChild(s); return true;
  }
  if (!addStyle()) { document.addEventListener('DOMContentLoaded', addStyle); }

  window.__yttvVideoId = function () {
    var m = String(location.href).match(/[?&]v=([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  };

  var SKIP = ['.ytp-ad-skip-button', '.ytp-ad-skip-button-modern', '.ytp-skip-ad-button',
    'ytlr-skip-button-renderer', '.ytlr-skip-ad-button', '[class*="skip-ad"]'];
  function adPlaying() {
    return !!document.querySelector(
      '.ad-showing, .ad-interrupting, ytlr-ad-preview-renderer, ytlr-player-ad-overlay-renderer');
  }

  var sbVideo = null, segments = [];
  function loadSegments(id) {
    sbVideo = id; segments = [];
    var cats = encodeURIComponent('["sponsor","selfpromo","interaction"]');
    fetch('https://sponsor.ajay.app/api/skipSegments?videoID=' + id + '&categories=' + cats)
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (list) {
        if (sbVideo === id) { segments = list.map(function (s) { return s.segment; }); }
      }).catch(function () {});
  }

  setInterval(function () {
    try {
      var video = document.querySelector('video');
      if (!video) { return; }
      if (adPlaying()) {
        video.muted = true;
        if (isFinite(video.duration) && video.duration > 0) { video.currentTime = video.duration; }
        else { video.playbackRate = 16; }
        SKIP.forEach(function (sel) { var b = document.querySelector(sel); if (b) { b.click(); } });
        return;
      }
      var id = window.__yttvVideoId();
      if (id && id !== sbVideo) { loadSegments(id); }
      var t = video.currentTime;
      for (var i = 0; i < segments.length; i++) {
        var s = segments[i];
        if (t >= s[0] && t < s[1] - 0.5) { video.currentTime = s[1]; break; }
      }
    } catch (e) {}
  }, 300);

  document.addEventListener('playing', function (ev) {
    var v = ev.target;
    if (v && v.tagName === 'VIDEO' && !adPlaying() && v.muted) { v.muted = false; v.playbackRate = 1; }
  }, true);


  // Hide unwanted sections from YouTube's menu, plus Shorts shelves.
  var HIDE = ['shorts', 'podcasts', 'live', 'movies & tv', 'movies and tv', 'gaming', 'sports'];
  function hideMenu() {
    if (!document.body) { return; }
    var all = document.body.getElementsByTagName('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.children.length > 1 || el.__yttvChecked) { continue; }
      var txt = (el.textContent || '').trim().toLowerCase();
      if (!txt || txt.length > 14 || HIDE.indexOf(txt) < 0) { continue; }
      // Menu entries for all; whole shelves only for Shorts (a "LIVE" badge
      // on a video must not hide its shelf).
      var re = txt === 'shorts' ? /GUIDE-ENTRY|GUIDE-ITEM|TAB-RENDERER|CHIP|SHELF/
        : /GUIDE-ENTRY|GUIDE-ITEM|TAB-RENDERER|CHIP/;
      var node = el;
      for (var up = 0; up < 8 && node && node !== document.body; up++) {
        var tag = node.tagName || '';
        if (re.test(tag)) {
          node.style.setProperty('display', 'none', 'important');
          break;
        }
        node = node.parentElement;
      }
      el.__yttvChecked = true;
    }
  }
  setInterval(hideMenu, 1000);



  var lastRoute = null;
  setInterval(function () {
    var signin = !!document.querySelector('ytlr-welcome, ytlr-url-sign-in-renderer, ytlr-qr-code-renderer, ytlr-sign-in-renderer, ytlr-account-selector');
    var r = String(location.hash || '') + (signin ? '|signin' : '');
    if (r !== lastRoute && window.ReactNativeWebView) {
      lastRoute = r;
      window.ReactNativeWebView.postMessage('route:' + r);
    }
  }, 700);
})();
true;
`;

type Mode = 'youtube' | 'videos';

// Sizes below are designed for a 1920-wide screen; scale to the real layout width.
const SCALE = Dimensions.get('window').width / 1920;
const px = (n: number) => Math.round(n * SCALE);

// Home-ish YouTube screens where the "add videos" panel is shown.
const isHomeRoute = (r: string) =>
  !/watch|search|settings|account|channel|playlist|player|signin|sign_in/i.test(r);

export const App = () => {
  const webRef = useRef<any>(null);
  const [mode, setMode] = useState<Mode>('youtube');
  const [offline, setOffline] = useState(false);
  const [route, setRoute] = useState('');
  const [ip, setIp] = useState('');
  const [serverError, setServerError] = useState('');
  const [playing, setPlaying] = useState<string | null>(null); // file name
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
      .then(txt => webRef.current?.injectJavaScript(`window.__setData && window.__setData(${txt});true;`))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (mode !== 'videos') { return; }
    const push = pushList;
    const first = setTimeout(push, 800);
    const t = setInterval(push, 3000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [mode, pushList]);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    const data = e.nativeEvent.data;
    if (data === 'exit-library') { setOffline(false); setMode('youtube'); return; }
    if (data === 'need-data') { pushList(); return; }
    if (data.startsWith('route:')) { setRoute(data.slice(6)); }
    if (data.startsWith('play:')) { setPlaying(data.slice(5)); }
  }, [pushList]);

  // Remote: ☰ opens/closes My Videos; in My Videos, Back and Play/Pause go to the page.
  useTVEventHandler((evt: any) => {
    if (!evt || evt.eventKeyAction !== 0) { return; }
    const web = webRef.current;
    if (playing) {
      const p = playerRef.current;
      if (evt.eventType === 'select' || evt.eventType === 'playpause') { p?.togglePause(); }
      else if (evt.eventType === 'right' || evt.eventType === 'skip_forward' || evt.eventType === 'forward') { p?.seekBy(10); }
      else if (evt.eventType === 'left' || evt.eventType === 'skip_backward' || evt.eventType === 'rewind') { p?.seekBy(-10); }
      else if (evt.eventType === 'back' || evt.eventType === 'menu') { setPlaying(null); }
      return;
    }
    if (evt.eventType === 'menu' || evt.eventType === 'context_menu') {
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

  const showPanel = mode === 'youtube' && isHomeRoute(route);

  return (
    <View style={[styles.container, playing ? styles.clear : null]}>
      {playing ? null : (
      <WebView
        key={mode}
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
          if (mode === 'youtube') { webRef.current?.injectJavaScript(YOUTUBE_SCRIPT); } else { pushList(); }
        }}
        onError={({nativeEvent: {code, url, description}}: WebViewErrorEvent) => {
          console.error(`[YTTV onError]: (${code}: ${url}) ${description}`);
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
          ref={playerRef}
          title={playing.replace(/\.[^.]+$/, '')}
          urls={[
            `http://127.0.0.1:${PORT}/v/${encodeURIComponent(playing)}`,
            ...(ip ? [`http://${ip}:${PORT}/v/${encodeURIComponent(playing)}`] : []),
          ]}
          onClose={() => setPlaying(null)}
        />
      ) : null}
      {showPanel && !playing ? (
        <View style={styles.pill} pointerEvents="none">
          <Text style={styles.pillText} numberOfLines={1}>
            {link ? 'Add videos: ' : 'Connect to Wi-Fi to add videos'}
            {link ? <Text style={styles.pillLink}>{link}</Text> : null}
            {'   ·   ☰ My Videos'}
            {serverError ? `   (server: ${serverError})` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#000000'},
  clear: {backgroundColor: 'transparent'},
  webview: {flex: 1, backgroundColor: '#000000'},
  // Small one-line hint in the top-right corner of YouTube's home screen.
  pill: {
    position: 'absolute',
    top: px(30),
    right: px(48),
    paddingHorizontal: px(24),
    paddingVertical: px(10),
    borderRadius: px(40),
    borderWidth: px(2),
    borderColor: '#e8317a',
    backgroundColor: 'rgba(14,14,18,0.88)',
  },
  pillText: {color: '#d6d6de', fontSize: px(26)},
  pillLink: {color: '#ff5aa5', fontWeight: '700'},
});
