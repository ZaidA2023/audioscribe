export function clock(seconds, milliseconds = false, separator = '.') {
  const total = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
  const h = Math.floor(total / 3600000);
  const m = Math.floor(total / 60000) % 60;
  const s = Math.floor(total / 1000) % 60;
  const base = [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
  return milliseconds ? base + separator + String(total % 1000).padStart(3, '0') : base;
}
export function normalizeChunks(output, duration) {
  const chunks = output.chunks?.length ? output.chunks : [{ text: output.text || '', timestamp: [0, duration] }];
  return chunks.map((chunk, index) => {
    const start = Math.max(0, Math.min(duration, Number(chunk.timestamp?.[0]) || 0));
    const nextStart = chunks[index + 1]?.timestamp?.[0];
    const candidate = chunk.timestamp?.[1] ?? nextStart ?? duration;
    const end = Math.min(duration, Math.max(start + 0.001, Number(candidate) || duration));
    return { start, end, text: String(chunk.text || '').trim() };
  }).filter(s => s.text && s.end > s.start);
}
export function exportTranscript(segments, format, timestamps = true) {
  if (format === 'txt') return segments.map(s => (timestamps ? '[' + clock(s.start) + '] ' : '') + s.text).join('\n\n') + '\n';
  if (!['srt', 'vtt'].includes(format)) throw new Error('Unsupported export format.');
  const cues = segments.filter(s => s.text.trim() && s.end > s.start).map((s, index) => {
    // Subtitle markup is escaped so edited text stays literal in players.
    const text = s.text.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n\s*\n/g, '\n');
    const separator = format === 'srt' ? ',' : '.';
    return (format === 'srt' ? index + 1 + '\n' : '') + clock(s.start, true, separator) + ' --> ' + clock(s.end, true, separator) + '\n' + text;
  });
  return (format === 'vtt' ? 'WEBVTT\n\n' : '') + cues.join('\n\n') + '\n';
}
export function safeFilename(name) {
  return (String(name).replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim().slice(0, 100) || 'transcript') + '-transcript';
}
