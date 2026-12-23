// Optional files stored next to an uploaded video:
//   movie.mp4.sub.srt / movie.mp4.sub.vtt   subtitles
//   movie.mp4.audio.mp3                     audio played instead of the video's own
const COMPANION = /\.(thumb\.jpg|sub\.(srt|vtt)|audio\.mp3)$/i;

export const isCompanion = (name: string) => COMPANION.test(name);

export type Extras = {subtitles?: string; audio?: string};

export function extrasFor(video: string, files: string[]): Extras {
  return {
    subtitles: [`${video}.sub.srt`, `${video}.sub.vtt`].find(n => files.includes(n)),
    audio: [`${video}.audio.mp3`].find(n => files.includes(n)),
  };
}

export type Cue = {start: number; end: number; text: string};

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;
const seconds = (s: string) => {
  const m = TIME.exec(s);
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : NaN;
};
const ENTITIES: Record<string, string> = {amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', lrm: '', rlm: ''};
const plain = (s: string) =>
  s.replace(/<[^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '') // {\an8} and similar
    .replace(/&(\w+);/g, (all, e) => (e in ENTITIES ? ENTITIES[e] : all))
    .trim();

/** Reads SRT and WebVTT; anything that is not a timed block is skipped. */
export function parseSubtitles(file: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of file.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    const lines = block.split('\n');
    const at = lines.findIndex(l => l.includes('-->'));
    if (at < 0) { continue; }
    const [from, to] = lines[at].split('-->');
    const start = seconds(from), end = seconds(to);
    const text = plain(lines.slice(at + 1).join('\n'));
    if (end > start && text) { cues.push({start, end, text}); }
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** Everything to show at time `t` (lines may overlap). */
export const cueText = (cues: Cue[], t: number) =>
  cues.filter(c => t >= c.start && t < c.end).map(c => c.text).join('\n');
