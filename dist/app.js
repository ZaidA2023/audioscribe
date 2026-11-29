import { clock, normalizeChunks, exportTranscript, safeFilename } from './transcript.js';
const $ = id => document.getElementById(id);
let file, audioUrl, audioData, worker, busy = false, current, activeIndex = -1, saveTimer, toastTimer;
let reattaching = false, preparing = false, preparationId = 0, idleBlocked = false;
const savedKey = 'audioscribe.transcripts.v1';
let history = [];
try {
  const stored = JSON.parse(localStorage.getItem(savedKey) || '[]');
  if (Array.isArray(stored)) history = stored.filter(t => t && typeof t.name === 'string' && Array.isArray(t.segments) && t.segments.every(s => typeof s.text === 'string' && Number.isFinite(s.start) && Number.isFinite(s.end))).slice(0, 8);
} catch {}
$('history-count').textContent = history.length;
function wave(element, count, heights) {
  element.replaceChildren(...Array.from({ length: count }, (_, i) => {
    const bar = document.createElement('i');
    bar.style.height = (heights ? heights[i] : 7 + (Math.sin(i * 1.7) ** 2) * 28 + Math.sin(i * .49) ** 2 * 15) + 'px';
    return bar;
  }));
}
wave($('sample-wave'), 53);
function toast(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 4200);
}
function showError(message) { $('upload-error').textContent = message; $('upload-error').hidden = !message; }
function info(title, html) { $('info-title').textContent = title; $('info-body').innerHTML = html; $('info-dialog').showModal(); }
$('info-close').onclick = () => $('info-dialog').close();
$('how-button').onclick = () => info('From sound to something useful.', '<div class="info-content"><p><strong>Upload your audio.</strong> Choose a supported audio file up to 100 MB and 60 minutes. Select the language spoken in the recording.</p><p><strong>Let your device do the listening.</strong> A speech model downloads on the first run. Keep the tab open during transcription. The model runs in a background worker; your audio is never uploaded.</p><p><strong>Review, edit, and export.</strong> Click a timestamp to listen, edit any segment, then download TXT, SRT, or VTT. Transcripts are saved in this browser on this device.</p><p>Start with a short recording. Long files can take time and use significant memory. Model files are fetched from Hugging Face and the runtime from jsDelivr. Transcription requires a modern browser with WebAssembly.</p></div>');
$('guide-button').onclick = () => info('A format for every next step.', '<div class="info-content"><p><strong>TXT — Your everyday transcript.</strong><br>Plain text that opens almost anywhere. Include a timestamp at the start of every segment, or switch timestamps off.</p><p><strong>SRT — Subtitles for video.</strong><br>Numbered subtitle cues with start and end times to the millisecond. Import into video editors and subtitle players.</p><p><strong>VTT — Captions for the web.</strong><br>WebVTT captions for HTML video and compatible publishing platforms. Timing is always included.</p><p>Timestamps are estimated by the speech model. Review timing and wording before publishing.</p></div>');
function syncButtons() {
  $('transcribe-button').disabled = !audioData || busy || preparing;
  $('choose-button').disabled = busy || preparing;
  $('replace-button').disabled = busy || preparing;
  $('sample-button').disabled = busy || preparing;
  $('language').disabled = busy || preparing;
}
function setBusy(value) {
  busy = value; syncButtons();
  $('processing').hidden = !value; $('drop-empty').hidden = value || !!file; $('drop-selected').hidden = value || !file;
  $('step-transcribe').classList.toggle('current', value);
}
function pickFile() { if (!busy && !preparing) { reattaching = false; $('file-input').click(); } }
$('choose-button').onclick = pickFile; $('replace-button').onclick = pickFile;
$('reattach-button').onclick = () => { reattaching = true; $('file-input').click(); };
$('file-input').onchange = async event => {
  const picked = event.target.files[0]; event.target.value = '';
  if (picked) await prepareFile(picked, reattaching);
};
for (const eventName of ['dragenter','dragover']) $('dropzone').addEventListener(eventName, event => { event.preventDefault(); if (!busy && !preparing) $('dropzone').classList.add('dragging'); });
for (const eventName of ['dragleave','drop']) $('dropzone').addEventListener(eventName, event => { event.preventDefault(); $('dropzone').classList.remove('dragging'); });
$('dropzone').addEventListener('drop', event => { if (!busy && !preparing && event.dataTransfer.files[0]) prepareFile(event.dataTransfer.files[0]); });
window.addEventListener('dragover', event => event.preventDefault());
window.addEventListener('drop', event => event.preventDefault());
async function decodeAudio(buffer) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass || !window.OfflineAudioContext) throw new Error('This browser does not support audio decoding. Please use a recent version of Chrome, Edge, Firefox, or Safari.');
  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(buffer);
    if (decoded.duration > 3600) throw new Error('Please choose a recording under 60 minutes, or split it into smaller files.');
    if (!decoded.length || !decoded.duration) throw new Error('This recording is empty.');
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
    const source = offline.createBufferSource(); source.buffer = decoded; source.connect(offline.destination); source.start();
    const mono = await offline.startRendering();
    return { samples: mono.getChannelData(0).slice(), duration: decoded.duration };
  } finally { await context.close(); }
}
async function prepareFile(picked, attach = false) {
  if (busy || preparing) return;
  showError('');
  if (!picked.size || picked.size > 100 * 1024 * 1024) { showError('Choose a non-empty audio file smaller than 100 MB.'); toast('Choose a non-empty audio file smaller than 100 MB.'); return; }
  if (!/\.(mp3|wav|m4a|flac|aac|ogg|opus|mp4|webm|aif|aiff)$/i.test(picked.name) && !/^(audio|video)\//.test(picked.type)) { showError('Choose a supported audio or video file.'); toast('That file type is not supported.'); return; }
  const request = ++preparationId;
  preparing = true; syncButtons(); $('choose-button').textContent = 'Reading audio…';
  try {
    const decoded = await decodeAudio(await picked.arrayBuffer());
    if (request !== preparationId) return;
    if (attach && current && Math.abs(decoded.duration - current.duration) > 2) throw new Error('This recording has a different duration. Attach the original audio file to keep timestamps aligned.');
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    file = picked; audioData = decoded.samples; audioUrl = URL.createObjectURL(picked);
    file.audioDuration = decoded.duration;
    $('selected-name').textContent = picked.name;
    $('selected-meta').textContent = clock(decoded.duration) + ' · ' + (picked.size / (1024 * 1024)).toFixed(1) + ' MB · Ready to transcribe';
    const n = 65, block = Math.max(1, Math.floor(audioData.length / n));
    wave($('selected-wave'), n, Array.from({length:n}, (_, i) => { let sum = 0, count = 0; for (let j = i * block; j < Math.min((i + 1) * block, audioData.length); j += 32) { sum += audioData[j] ** 2; count++; } return Math.min(43, Math.max(4, Math.sqrt(sum / Math.max(1, count)) * 160)); }));
    if (attach && current) { mountAudio(); toast('Audio attached. Timestamps are ready to play.'); }
  } catch (error) {
    const message = /decode|EncodingError|Unable to decode/i.test(error.message) ? 'Your browser could not read this recording. Try converting it to MP3 or WAV.' : error.message;
    showError(message); toast(message);
  } finally {
    preparing = false; $('choose-button').innerHTML = '<svg><use href="#i-plus"/></svg>Choose audio file';
    setBusy(false);
  }
}
$('sample-button').onclick = async () => {
  try {
    $('sample-button').disabled = true; toast('Loading a short JFK speech sample…');
    const response = await fetch('./sample.wav');
    if (!response.ok) throw new Error('The sample could not load. Please choose your own audio file.');
    await prepareFile(new File([await response.blob()], 'JFK-inaugural-address.wav', { type: 'audio/wav' }));
    if (audioData && file?.name === 'JFK-inaugural-address.wav') { $('language').value = 'english'; startTranscription(); }
  } catch (error) { showError(error.message); toast(error.message); }
  finally { syncButtons(); }
};
function stopWorker() { if (worker) worker.terminate(); worker = null; }
$('cancel-button').onclick = () => { stopWorker(); setBusy(false); toast('Transcription cancelled. Your audio is ready to try again.'); };
$('transcribe-button').onclick = startTranscription;
function startTranscription() {
  if (!audioData || busy || preparing) return;
  setBusy(true); showError('');
  $('progress-title').textContent = 'Getting the speech model ready';
  $('progress-detail').textContent = 'The first run downloads model files. Future runs reuse them.';
  $('progress-note').textContent = 'Keep this tab open. Your audio stays on your device.';
  $('progress-bar').removeAttribute('value');
  const downloads = new Map();
  try {
    if (!worker) worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({data}) => {
      if (!busy) return;
      if (data.type === 'download') {
        downloads.set(data.file, data);
        const loaded = [...downloads.values()].reduce((n, x) => n + x.loaded, 0);
        const total = [...downloads.values()].reduce((n, x) => n + x.total, 0);
        $('progress-title').textContent = 'Downloading the speech model';
        $('progress-detail').textContent = (loaded / 1048576).toFixed(1) + ' MB received · ' + data.file.split('/').pop();
        $('progress-bar').value = total ? loaded / total * 100 : 0;
      } else if (data.type === 'transcribing') {
        $('progress-title').textContent = 'Finding the words in your audio';
        $('progress-detail').textContent = 'Transcribing ' + clock(file.audioDuration) + ' of audio. This may take a few minutes.';
        $('progress-note').textContent = 'Longer recordings take more time. You can cancel at any point.';
        $('progress-bar').removeAttribute('value');
      } else if (data.type === 'result') {
        const segments = normalizeChunks(data.result, file.audioDuration);
        if (!segments.length) { showError('No speech was detected. Try a clearer recording or select another language.'); setBusy(false); return; }
        current = { id: crypto.randomUUID(), name: file.name, duration: file.audioDuration, language: $('language').value, date: new Date().toISOString(), segments };
        setBusy(false); saveCurrent(); openEditor(); toast('Your transcript is ready. Make it yours.');
      } else if (data.type === 'error') {
        stopWorker(); setBusy(false);
        showError('Transcription could not finish. Check your connection for the first model download, then try again with a shorter file. Details: ' + data.message);
      }
    };
    worker.onerror = event => { event.preventDefault(); stopWorker(); setBusy(false); showError('The transcription engine could not load. Check your connection and try again in a modern browser.'); };
    // Keep the original samples available so cancelling never destroys the selected audio.
    const samples = audioData.slice();
    worker.postMessage({ audio: samples, language: $('language').value }, [samples.buffer]);
  } catch (error) { stopWorker(); setBusy(false); showError('Could not start transcription: ' + error.message); }
}
function saveCurrent() {
  if (!current) return;
  clearTimeout(saveTimer);
  history = [current, ...history.filter(t => t.id !== current.id)].slice(0, 8);
  $('history-count').textContent = history.length;
  try { localStorage.setItem(savedKey, JSON.stringify(history)); $('save-state').textContent = 'Saved on this device'; }
  catch { $('save-state').textContent = 'Not saved — export a copy'; if (!idleBlocked) { toast('Browser storage is unavailable. Export your transcript to keep it.'); idleBlocked = true; } }
}
function mountAudio() {
  const available = !!audioUrl;
  $('audio-player').hidden = !available;
  $('audio-missing').hidden = available; $('reattach-button').hidden = available;
  $('audio-name').textContent = current.name;
  if (available) { $('audio-player').src = audioUrl; $('audio-player').load(); }
  else { $('audio-player').removeAttribute('src'); $('audio-player').load(); }
}
function openEditor() {
  $('upload-view').hidden = true; $('editor-view').hidden = false; $('breadcrumb').textContent = 'Transcript';
  $('editor-title').textContent = current.name.replace(/\.[^.]+$/, '');
  $('editor-meta').textContent = clock(current.duration) + ' of audio · ' + current.language.replace(/^./, c => c.toUpperCase()) + ' · Saved in this browser';
  $('transcript-search').value = ''; mountAudio(); renderSegments(); window.scrollTo({top:0,behavior:'instant'});
}
function renderSegments() {
  const root = $('segments'); root.replaceChildren(); activeIndex = -1;
  current.segments.forEach((segment, index) => {
    const row = document.createElement('div'); row.className = 'segment'; row.dataset.index = index;
    const time = document.createElement('button'); time.className = 'segment-time'; time.textContent = clock(segment.start);
    time.setAttribute('aria-label', 'Play from ' + clock(segment.start));
    time.onclick = () => {
      if (!audioUrl) { toast('Attach the original audio to listen to this moment.'); return; }
      $('audio-player').currentTime = segment.start;
      $('audio-player').play().catch(() => toast('Use the audio player to start playback.'));
    };
    const text = document.createElement('div'); text.className = 'segment-text'; text.contentEditable = 'plaintext-only';
    text.setAttribute('role','textbox'); text.setAttribute('aria-label','Transcript segment ' + (index + 1)); text.setAttribute('aria-multiline','true'); text.textContent = segment.text;
    text.oninput = () => { segment.text = text.innerText.replace(/\r/g,'').trim(); $('save-state').textContent = 'Saving…'; clearTimeout(saveTimer); saveTimer = setTimeout(saveCurrent, 400); updateCounts(); };
    text.onblur = saveCurrent; row.append(time,text); root.append(row);
  });
  $('segments').classList.toggle('hide-timestamps', !$('show-timestamps').checked);
  updateCounts();
}
function updateCounts() {
  const text = current.segments.map(s => s.text).join(' ').trim();
  $('word-count').textContent = (text ? text.split(/\s+/).length : 0) + ' words';
  $('segment-count').textContent = current.segments.length + ' segments';
}
$('show-timestamps').onchange = () => $('segments').classList.toggle('hide-timestamps', !$('show-timestamps').checked);
$('transcript-search').oninput = () => {
  const query = $('transcript-search').value.toLocaleLowerCase().trim(); let visible = 0;
  [...$('segments').children].forEach((row, i) => { row.hidden = !current.segments[i].text.toLocaleLowerCase().includes(query); if (!row.hidden) visible++; });
  $('no-results').hidden = visible !== 0;
};
$('audio-player').ontimeupdate = () => {
  if (!current) return;
  const time = $('audio-player').currentTime;
  const index = current.segments.findIndex(s => time >= s.start && time < s.end);
  if (index === activeIndex) return;
  if (activeIndex >= 0) $('segments').children[activeIndex]?.classList.remove('active-segment');
  activeIndex = index;
  if (index >= 0) $('segments').children[index]?.classList.add('active-segment');
};
function newTranscription() {
  if (busy || preparing) { toast('Finish or cancel the current transcription first.'); return; }
  if (current) saveCurrent();
  current = null; $('audio-player').pause(); $('audio-player').removeAttribute('src');
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  file = null; audioUrl = null; audioData = null;
  $('upload-view').hidden = false; $('editor-view').hidden = true; $('breadcrumb').textContent = 'Transcribe'; showError(''); setBusy(false);
}
$('new-button').onclick = newTranscription;
$('nav-new').onclick = () => { if (!$('editor-view').hidden) newTranscription(); };
$('nav-history').onclick = () => {
  if (busy || preparing) { toast('Finish or cancel the current transcription first.'); return; }
  $('info-title').textContent = 'My transcripts'; $('info-body').replaceChildren();
  const list = document.createElement('div'); list.className = 'history-list';
  if (!history.length) { const empty = document.createElement('p'); empty.className = 'history-empty'; empty.textContent = 'Your next good idea starts with a recording. Completed transcripts will appear here, saved only in this browser.'; list.append(empty); }
  history.forEach(item => {
    const button = document.createElement('button'); button.className = 'history-item';
    const name = document.createElement('strong'); name.textContent = item.name;
    const meta = document.createElement('small'); meta.textContent = clock(item.duration) + ' · ' + new Date(item.date).toLocaleDateString() + ' · ' + item.segments.length + ' segments';
    button.append(name,meta); button.onclick = () => {
      if (current) saveCurrent();
      if (current?.id !== item.id) { if (audioUrl) URL.revokeObjectURL(audioUrl); audioUrl = null; audioData = null; file = null; }
      current = item; $('info-dialog').close(); openEditor();
    }; list.append(button);
  });
  $('info-body').append(list); $('info-dialog').showModal();
};
$('copy-button').onclick = async () => {
  try { await navigator.clipboard.writeText(exportTranscript(current.segments,'txt',$('show-timestamps').checked)); toast('Transcript copied.'); }
  catch { toast('Clipboard access is unavailable. Download a TXT copy instead.'); }
};
$('export-button').onclick = () => { saveCurrent(); $('export-dialog').showModal(); };
document.querySelectorAll('[name=format]').forEach(radio => radio.onchange = () => {
  const text = document.querySelector('[name=format]:checked').value === 'txt';
  $('export-timestamps').disabled = !text;
  $('export-format-note').textContent = text ? 'Timestamps help you find your way back to the audio.' : 'Subtitle formats always include start and end timestamps.';
});
$('download-button').onclick = () => {
  saveCurrent();
  const format = document.querySelector('[name=format]:checked').value;
  const content = exportTranscript(current.segments,format,$('export-timestamps').checked);
  const blob = new Blob([content],{type:format === 'vtt' ? 'text/vtt;charset=utf-8' : 'text/plain;charset=utf-8'});
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = safeFilename(current.name) + '.' + format;
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url),60000);
  $('export-dialog').close(); toast(format.toUpperCase() + ' transcript downloaded.');
};
window.addEventListener('beforeunload', event => { if (current) saveCurrent(); if (busy) { event.preventDefault(); event.returnValue = ''; } });
