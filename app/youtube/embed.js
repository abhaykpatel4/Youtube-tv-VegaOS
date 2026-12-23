// Turns youtube.js into a string the app can inject. Runs before every build.
const fs = require('fs');
const path = require('path');
const manifest = fs.readFileSync(path.join(__dirname, '../manifest.toml'), 'utf8');
const value = key => manifest.match(new RegExp(`^${key} = "?([^"\\n]+)"?`, 'm'))[1];
const js = fs.readFileSync(path.join(__dirname, 'youtube.js'), 'utf8')
  .replace('__VERSION__', value('version'))
  .replace('__BUILD__', value('build-number'))
  .replace('__APP_ID__', value('id'));
fs.writeFileSync(
  path.join(__dirname, '../src/youtubeScript.ts'),
  `// Generated from youtube/youtube.js by youtube/embed.js. Do not edit.\nexport const YOUTUBE_SCRIPT = ${JSON.stringify(js + '\ntrue;')};\n`,
);
