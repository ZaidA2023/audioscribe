# AudioScribe

A browser application inspired by AudioToText.com. Upload audio, transcribe locally with Whisper, edit segments, play from timestamps, and export TXT, SRT or WebVTT.

Live app: [AudioScribe](https://zaida2023.github.io/audioscribe/).

GitHub Actions checks the timestamped exports and deploys the `dist/` folder to GitHub Pages whenever `main` is updated. The site needs no server, API key, or build step.

Run with Node.js 20 or later:

    npm start

Open http://127.0.0.1:4173. There are no build or install steps.

    npm test

The app loads Transformers.js 3.8.1 from jsDelivr and quantized Whisper Tiny models from Hugging Face in a module worker. The first run requires internet and downloads approximately 40 MB for English. Transcription runs on the device using WebAssembly. Model files may be cached by the browser. No API key is needed, and no audio is sent to a server.

The browser must support WebAssembly, module workers, AudioContext and OfflineAudioContext. Browser codec support determines which audio/video files can be decoded; MP3 or WAV is a reliable fallback. The upload limit is 100 MB / 60 minutes. Local processing can be slow for long audio, and the tiny model's accuracy varies with language, noise and accents. There is no speaker diarization.

The latest eight transcripts, including edits, are saved in localStorage in this browser. The original audio remains in memory and must be reattached after reopening a saved transcript. Export important transcripts because browser data can be cleared.

The included 11-second sample comes from https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav and contains an excerpt of John F. Kennedy's 1961 inaugural address (U.S. federal government speech).

The reference file URL redirected to the public homepage, so the editor is an original implementation of the requested upload/transcribe/timestamped-export workflow.
