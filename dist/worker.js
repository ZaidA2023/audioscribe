let transcriber;
let currentModel;
self.onmessage = async ({ data }) => {
  try {
    const { pipeline, env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    const model = data.language === 'english' ? 'Xenova/whisper-tiny.en' : 'Xenova/whisper-tiny';
    if (currentModel !== model) {
      if (transcriber) await transcriber.dispose();
      transcriber = null;
      currentModel = null;
    }
    if (!transcriber) {
      self.postMessage({ type: 'loading' });
      transcriber = await pipeline('automatic-speech-recognition', model, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: progress => {
          if (progress.status === 'progress' && progress.total) {
            self.postMessage({ type: 'download', file: progress.file, loaded: progress.loaded, total: progress.total });
          }
        }
      });
      currentModel = model;
    }
    self.postMessage({ type: 'transcribing' });
    const options = { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5, task: 'transcribe' };
    if (data.language !== 'auto') options.language = data.language;
    // English-only Whisper does not use language or task tokens.
    if (data.language === 'english') { delete options.language; delete options.task; }
    const result = await transcriber(data.audio, options);
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message || String(error) });
  }
};
