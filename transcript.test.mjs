import test from 'node:test';
import assert from 'node:assert/strict';
import { clock,normalizeChunks,exportTranscript,safeFilename } from './dist/transcript.js';
test('timestamps carry rounded milliseconds into seconds and hours', () => {
  assert.equal(clock(59.9996,true,','),'00:01:00,000');
  assert.equal(clock(3661.125,true),'01:01:01.125');
  assert.equal(clock(-2),'00:00:00');
});
test('Whisper segments get a valid end time without inventing speaker labels', () => {
  assert.deepEqual(normalizeChunks({chunks:[{text:' hello ',timestamp:[0,2]},{text:' world',timestamp:[2,null]}]},4),[{start:0,end:2,text:'hello'},{start:2,end:4,text:'world'}]);
  assert.deepEqual(normalizeChunks({text:' hello'},2),[{start:0,end:2,text:'hello'}]);
  assert.deepEqual(normalizeChunks({chunks:[{text:'',timestamp:[0,1]}]},1),[]);
});
test('exports preserve edits, exact subtitle timing, and the TXT timestamp switch', () => {
  const segments = [{start:1.25,end:3.75,text:'Edited words.'},{start:4,end:6,text:'The next thought.'}];
  assert.equal(exportTranscript(segments,'srt'),'1\n00:00:01,250 --> 00:00:03,750\nEdited words.\n\n2\n00:00:04,000 --> 00:00:06,000\nThe next thought.\n');
  assert.equal(exportTranscript(segments,'vtt'),'WEBVTT\n\n00:00:01.250 --> 00:00:03.750\nEdited words.\n\n00:00:04.000 --> 00:00:06.000\nThe next thought.\n');
  assert.equal(exportTranscript(segments,'txt',false),'Edited words.\n\nThe next thought.\n');
  assert.match(exportTranscript(segments,'txt'),/^\[00:00:01\] Edited words./);
});
test('subtitle text cannot inject cue markup and empty edits do not generate blank cues', () => {
  assert.equal(exportTranscript([{start:0,end:1,text:' <b>Hi</b> & bye\n\nNext '}],'vtt'),'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n&lt;b&gt;Hi&lt;/b&gt; &amp; bye\nNext\n');
  assert.equal(exportTranscript([{start:0,end:1,text:' '},{start:2,end:3,text:'Hi'}],'srt'),'1\n00:00:02,000 --> 00:00:03,000\nHi\n');
});
test('download names remove unsafe path characters', () => {
  assert.equal(safeFilename('my:meeting?.mp3'),'my-meeting--transcript');
  assert.equal(safeFilename('.wav'),'transcript-transcript');
});
