import {cueText, extrasFor, isCompanion, parseSubtitles} from '../src/extras';

test('companion files belong to their video', () => {
  const files = ['a.mp4', 'a.mp4.thumb.jpg', 'a.mp4.sub.vtt', 'a.mp4.audio.mp3', 'b.mp4', 'song.mp3'];
  expect(files.filter(f => !isCompanion(f))).toEqual(['a.mp4', 'b.mp4', 'song.mp3']);
  expect(extrasFor('a.mp4', files)).toEqual({subtitles: 'a.mp4.sub.vtt', audio: 'a.mp4.audio.mp3'});
  expect(extrasFor('b.mp4', files)).toEqual({});
});

test('srt', () => {
  const c = parseSubtitles('\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i>\r\n{\\an8}नमस्ते\r\n\r\n2\r\n01:00:00,5 --> 01:00:01,000\r\nTom &amp; Co\r\n');
  expect(c).toEqual([
    {start: 1, end: 2.5, text: 'Hello\nनमस्ते'},
    {start: 3600.5, end: 3601, text: 'Tom & Co'},
  ]);
  expect(cueText(c, 1)).toBe('Hello\nनमस्ते');
  expect(cueText(c, 2.5)).toBe('');
});

test('vtt', () => {
  const c = parseSubtitles('WEBVTT\n\nNOTE x\n\nid\n00:01.000 --> 00:04.000 align:start\n<v Bob>One\n\n00:03.000 --> 00:05.000\nTwo\n');
  expect(cueText(c, 3.5)).toBe('One\nTwo');
  expect(parseSubtitles('not a subtitle file')).toEqual([]);
});
