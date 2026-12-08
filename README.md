# Wave for Windows (small build, about 7 MB)

Tauri app: Rust backend + the Wave interface and audio engine (tempo, pitch, A-B loop, waveform, lyrics,
equalizer, effects, library, tag editor, 6 languages). Uses the WebView2 that ships with Windows 10/11.

## Build on GitHub
1. Push this folder to a GitHub repository (keep `.github/` at the top level).
2. Actions tab > "Build Wave (Windows)" > Run workflow.
3. Download `Wave-setup.exe` (installer) or `Wave-portable.exe` from the run's Artifacts or from Releases.
The workflow fails if any file is larger than 25 MB.

## Local build (Windows, needs Node 20 and Rust)
    npm install
    npm run build
