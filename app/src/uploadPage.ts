// Served by the Fire Stick at "/" — opened on a phone or PC to upload and
// manage videos stored on the Fire Stick.
export const UPLOAD_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TubeNest videos</title>
<style>
  :root { --bg:#0f0f12; --card:#1c1c22; --line:#2c2c34; --text:#f2f2f5; --dim:#a0a0ab;
          --accent:#e8317a; --accent2:#b52bd6; --ok:#3ecf8e; --bad:#ff5a5a; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text);
         font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  .wrap { max-width:760px; margin:0 auto; padding:22px 16px 60px; }
  h1 { font-size:24px; margin:4px 0 2px; }
  .sub { color:var(--dim); margin:0 0 18px; }
  .drop { display:block; border:2px dashed var(--line); border-radius:16px; padding:30px 18px;
          text-align:center; background:var(--card); cursor:pointer; }
  .drop.over { border-color:var(--accent); }
  .drop b { display:block; font-size:20px; margin-bottom:6px; }
  .btn { display:inline-block; margin-top:14px; padding:12px 22px; border-radius:999px; border:0;
         color:#fff; font-weight:600; font-size:16px;
         background:linear-gradient(90deg,var(--accent),var(--accent2)); }
  input[type=file] { display:none; }
  .space { margin:16px 2px 6px; color:var(--dim); font-size:14px; }
  .meter { height:8px; border-radius:8px; background:var(--line); overflow:hidden; }
  .meter i { display:block; height:100%; background:linear-gradient(90deg,var(--accent),var(--accent2)); }
  h2 { font-size:18px; margin:26px 2px 10px; }
  .row { display:flex; align-items:center; gap:12px; background:var(--card); border-radius:12px;
         padding:12px 14px; margin-bottom:8px; }
  .row .name { flex:1; min-width:0; overflow-wrap:anywhere; }
  .row img, .row .noimg { width:96px; height:54px; object-fit:cover; border-radius:8px; background:var(--line); flex:none; }
  .row .meta { color:var(--dim); font-size:13px; }
  .row button { background:transparent; border:1px solid var(--line); color:var(--text);
                border-radius:10px; padding:8px 12px; font-size:14px; }
  .row button.del:hover { border-color:var(--bad); color:var(--bad); }
  .bar { height:6px; border-radius:6px; background:var(--line); margin-top:6px; overflow:hidden; }
  .bar i { display:block; height:100%; width:0; background:var(--ok); transition:width .2s; }
  .err { color:var(--bad); }
  .empty { color:var(--dim); padding:14px 2px; }
  details { margin:10px 2px 0; color:var(--dim); font-size:14px; }
  summary { cursor:pointer; padding:4px 0; }
  .opt { display:flex; align-items:center; gap:10px; margin:8px 0; flex-wrap:wrap; }
  .opt b { width:120px; font-weight:500; color:var(--text); }
  .opt input { display:block; flex:1; min-width:200px; color:var(--dim); font-size:13px; }
  .row .ex { background:none; border:0; padding:4px 14px 0 0; color:var(--dim); font-size:12px; cursor:pointer; text-decoration:underline; }
  .row .ex.on { color:var(--ok); text-decoration:none; }
  .note { color:var(--dim); font-size:13px; margin-top:28px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>TubeNest</h1>
  <p class="sub">Upload videos here &mdash; watch them on the TV under <b>My Videos</b> (press &#9776; in the app).</p>

  <label class="drop" id="drop">
    <b>Choose videos to upload</b>
    <span class="sub">or drag &amp; drop them here &middot; MP4 (H.264) plays best</span><br>
    <span class="btn">Select files</span>
    <input type="file" id="file" accept="video/*,audio/*,.mkv,.mp4,.webm,.mov,.m4v" multiple>
  </label>

  <details id="extras">
    <summary>Optional: subtitles or different audio</summary>
    <div class="opt"><b>Subtitles</b><input type="file" id="sub" accept=".srt,.vtt"></div>
    <div class="opt"><b>Audio (MP3)</b><input type="file" id="aud" accept=".mp3,audio/mpeg"></div>
    <div id="exnote">Choose these first, then the video. They are added to that one video; the MP3 plays instead of its own sound.</div>
  </details>
  <input type="file" id="later">

  <div class="space" id="space">Checking space&hellip;</div>
  <div class="meter"><i id="meter" style="width:0"></i></div>

  <div id="queue"></div>

  <h2>On the Fire Stick</h2>
  <div id="list"><div class="empty">Loading&hellip;</div></div>

  <p class="note">Keep TubeNest open on the TV while uploading. If this page stops
  responding, the TV may have moved to another network &mdash; check the new link on the TV.</p>
</div>
<script>
(function () {
  var fileInput = document.getElementById('file');
  var drop = document.getElementById('drop');
  var queueEl = document.getElementById('queue');
  var listEl = document.getElementById('list');
  var queue = [], busy = false;

  function fmt(b) {
    if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    return Math.max(1, Math.round(b / 1024)) + ' KB';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }

  // Optional files are stored next to the video as <video>.sub.srt / .sub.vtt / .audio.mp3
  var COMPANION = /\\.(thumb\\.jpg|sub\\.(srt|vtt)|audio\\.mp3)$/i;
  var SUBS = ['.sub.srt', '.sub.vtt'], AUDIO = ['.audio.mp3'];
  function remove(name) { return fetch('/api/delete?name=' + encodeURIComponent(name), {method: 'POST'}).catch(function () {}); }
  function removeAll(video, ends) { return Promise.all(ends.map(function (e) { return remove(video + e); })); }
  function extraButtons(name, have) {
    function one(kind, ends, label) {
      var on = ends.some(function (e) { return have[name + e]; });
      return '<button class="ex' + (on ? ' on' : '') + '" data-kind="' + kind + '" data-on="' + (on ? 1 : '') + '" data-name="' + esc(name) + '">' +
        (on ? label + ' added \\u2715' : 'Add ' + label.toLowerCase()) + '</button>';
    }
    return /\\.(mp3|m4a)$/i.test(name) ? '' : one('sub', SUBS, 'Subtitles') + one('aud', AUDIO, 'Audio');
  }
  // Subtitle files come in many encodings; the TV gets UTF-8.
  function asUtf8(file) {
    return file.arrayBuffer().then(function (b) {
      var u = new Uint8Array(b), enc = u[0] === 0xFF && u[1] === 0xFE ? 'utf-16le' : u[0] === 0xFE && u[1] === 0xFF ? 'utf-16be' : '';
      if (enc) { return new Blob([new TextDecoder(enc).decode(b)]); }
      try { return new Blob([new TextDecoder('utf-8', {fatal: true}).decode(b)]); }
      catch (e) { return new Blob([new TextDecoder('windows-1252').decode(b)]); }
    });
  }
  function kindOf(file) { return /\\.(srt|vtt)$/i.test(file.name) ? 'sub' : /\\.mp3$/i.test(file.name) ? 'aud' : ''; }
  // Queue an optional file for a video that is already on the stick.
  function addExtra(video, file, kind) {
    if (kindOf(file) !== kind) { alert(kind === 'sub' ? 'Choose an .srt or .vtt file.' : 'Choose an .mp3 file.'); return Promise.resolve(); }
    var ends = kind === 'sub' ? SUBS : AUDIO;
    var end = kind === 'sub' ? '.sub.' + file.name.split('.').pop().toLowerCase() : '.audio.mp3';
    return Promise.all([kind === 'sub' ? asUtf8(file) : file, removeAll(video, ends)]).then(function (r) {
      enqueue(r[0], video + end, (kind === 'sub' ? 'Subtitles: ' : 'Audio: ') + file.name);
    });
  }

  function refresh() {
    fetch('/api/list', {cache: 'no-store'}).then(function (r) { return r.json(); }).then(function (d) {
      var used = d.total - d.free;
      document.getElementById('space').textContent = fmt(d.free) + ' free of ' + fmt(d.total);
      document.getElementById('meter').style.width = (d.total ? (used / d.total * 100) : 0) + '%';
      var thumbs = {}, have = {};
      d.files.forEach(function (f) {
        have[f.name] = 1;
        if (!/\.thumb\.jpg$/.test(f.name)) return;
        if (f.size < 2500) {   // an all-black frame from an older version: remake it
          fetch('/api/delete?name=' + encodeURIComponent(f.name), {method: 'POST'});
          return;
        }
        thumbs[f.name] = 1;
      });
      var vids = d.files.filter(function (f) { return !COMPANION.test(f.name); });
      if (!vids.length) { listEl.innerHTML = '<div class="empty">No videos yet.</div>'; return; }
      listEl.innerHTML = vids.map(function (f) {
        var t = f.name + '.thumb.jpg';
        return '<div class="row">' + (thumbs[t] ? '<img src="/v/' + encodeURIComponent(t) + '">' : '<div class="noimg"></div>') +
          '<div class="name">' + esc(f.name) +
          '<div class="meta">' + fmt(f.size) + ' &middot; ' + new Date(f.mtime * 1000).toLocaleString() + '</div>' + extraButtons(f.name, have) + '</div>' +
          '<a href="/v/' + encodeURIComponent(f.name) + '" target="_blank"><button>Play</button></a>' +
          '<button class="del" data-name="' + esc(f.name) + '">Delete</button></div>';
      }).join('');
      makeThumbs(vids.filter(function (f) { return !thumbs[f.name + '.thumb.jpg']; }));
    }).catch(function () {
      document.getElementById('space').innerHTML = '<span class="err">Can\\'t reach the Fire Stick. Is the app open on the TV?</span>';
    });
  }

  var later = document.getElementById('later'), laterFor = null;
  later.addEventListener('change', function () {
    if (later.files[0] && laterFor) { addExtra(laterFor.name, later.files[0], laterFor.kind); }
    later.value = '';
  });
  listEl.addEventListener('click', function (e) {
    var x = e.target.closest('button.ex');
    if (x) {
      var video = x.getAttribute('data-name'), kind = x.getAttribute('data-kind');
      if (!x.getAttribute('data-on')) {
        laterFor = {name: video, kind: kind};
        later.accept = kind === 'sub' ? '.srt,.vtt' : '.mp3,audio/mpeg';
        later.click();
      } else if (confirm('Remove the ' + (kind === 'sub' ? 'subtitles' : 'added audio') + ' from "' + video + '"?')) {
        removeAll(video, kind === 'sub' ? SUBS : AUDIO).then(refresh);
      }
      return;
    }
    var b = e.target.closest('button.del');
    if (!b) return;
    var name = b.getAttribute('data-name');
    if (!confirm('Delete "' + name + '" from the Fire Stick?')) return;
    fetch('/api/delete?name=' + encodeURIComponent(name), {method: 'POST'})
      .then(function () { return removeAll(name, ['.thumb.jpg'].concat(SUBS, AUDIO)); })
      .then(refresh, refresh);
  });


  // Thumbnails: this browser grabs a frame from each video that has none yet
  // (only a few seconds of the video are downloaded) and saves it on the stick.
  var thumbBusy = false, thumbFailed = {};
  function makeThumbs(missing) {
    if (thumbBusy || busy) return;
    var f = missing.filter(function (m) { return !thumbFailed[m.name]; })[0];
    if (!f) return;
    thumbBusy = true;
    var v = document.createElement('video'), done = false, tries = 0;
    var spots = [0.1, 0.25, 0.4, 0.6];             // fractions of the video to try
    v.muted = true; v.preload = 'auto'; v.playsInline = true;
    function finish(ok) {
      if (done) return; done = true;
      clearTimeout(timer);
      if (!ok) { thumbFailed[f.name] = 1; }
      v.removeAttribute('src'); v.load();
      thumbBusy = false; refresh();
    }
    var timer = setTimeout(function () { finish(false); }, 60000);
    function seekNext() {
      var d = isFinite(v.duration) && v.duration > 0 ? v.duration : 20;
      if (tries >= spots.length) { finish(false); return; }
      v.currentTime = Math.max(1, d * spots[tries++]);
    }
    function grab() {
      var w = 480, h = Math.round(w * (v.videoHeight || 270) / (v.videoWidth || 480));
      var c = document.createElement('canvas'); c.width = w; c.height = h;
      var g = c.getContext('2d');
      g.drawImage(v, 0, 0, w, h);
      // Reject black/empty frames (the frame may not have been drawn yet).
      var px = g.getImageData(0, 0, w, h).data, sum = 0, n = 0;
      for (var i = 0; i < px.length; i += 4 * 97) { sum += px[i] + px[i + 1] + px[i + 2]; n++; }
      if (sum / (n * 3) < 12) { seekNext(); return; }
      c.toBlob(function (blob) {
        if (!blob) { finish(false); return; }
        fetch('/api/upload?name=' + encodeURIComponent(f.name + '.thumb.jpg'), {method: 'POST', body: blob})
          .then(function () { finish(true); }, function () { finish(false); });
      }, 'image/jpeg', 0.75);
    }
    v.onerror = function () { finish(false); };
    v.onloadedmetadata = seekNext;
    v.onseeked = function () {
      // Wait until the decoded frame is actually presented before drawing it.
      var drawn = false;
      function go() { if (drawn) return; drawn = true; try { grab(); } catch (e) { finish(false); } }
      if (v.requestVideoFrameCallback) { v.requestVideoFrameCallback(go); }
      setTimeout(go, 1200);
    };
    v.src = '/v/' + encodeURIComponent(f.name);
  }

  function addFiles(files) {
    var subIn = document.getElementById('sub'), audIn = document.getElementById('aud');
    var extras = [[subIn.files[0], 'sub'], [audIn.files[0], 'aud']].filter(function (x) { return x[0]; });
    if (extras.length && files.length > 1) { alert('Choose one video at a time when adding subtitles or audio.'); return; }
    for (var i = 0; i < files.length; i++) {
      enqueue(files[i], files[i].name, files[i].name, extras.length ? function (saved) {
        extras.forEach(function (x) { addExtra(saved, x[0], x[1]); });
      } : null);
    }
    if (files.length) { subIn.value = audIn.value = ''; }
  }
  function enqueue(file, name, label, then) {
    var row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<div class="name">' + esc(label) + '<div class="meta">' + fmt(file.size) +
      ' &middot; <span class="st">waiting</span></div><div class="bar"><i></i></div></div>';
    queueEl.appendChild(row);
    queue.push({file: file, name: name, row: row, then: then});
    next();
  }

  function next() {
    if (busy || !queue.length) return;
    busy = true;
    var job = queue.shift();
    var st = job.row.querySelector('.st'), bar = job.row.querySelector('.bar i');
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload?name=' + encodeURIComponent(job.name));
    xhr.upload.onprogress = function (e) {
      if (!e.lengthComputable) return;
      var p = e.loaded / e.total * 100;
      bar.style.width = p + '%';
      st.textContent = 'uploading ' + p.toFixed(0) + '%';
    };
    xhr.onload = function () {
      if (xhr.status === 200) { st.textContent = 'done'; bar.style.width = '100%';
        setTimeout(function () { job.row.remove(); }, 1500);
        // The server may have stored it under another name, e.g. "movie (1).mp4".
        if (job.then) { job.then(JSON.parse(xhr.responseText).name); } }
      else { st.innerHTML = '<span class="err">failed: ' + esc(xhr.responseText || xhr.status) + '</span>'; }
      busy = false; refresh(); next();
    };
    xhr.onerror = function () {
      st.innerHTML = '<span class="err">failed: connection lost</span>';
      busy = false; refresh(); next();
    };
    xhr.send(job.file);
  }

  fileInput.addEventListener('change', function () { addFiles(fileInput.files); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) {
    e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) {
    e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });

  refresh();
  setInterval(function () { if (!busy) refresh(); }, 5000);
})();
</script>
</body>
</html>`;
