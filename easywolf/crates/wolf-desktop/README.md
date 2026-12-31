# wolf-desktop

[![Docs](https://img.shields.io/badge/docs-quickstart--desktop-informational.svg)](https://mysterken.github.io/EasyWolf/tutorials/quickstart_desktop.html)
[![API](https://img.shields.io/badge/api-rustdoc-blue.svg)](https://mysterken.github.io/EasyWolf/api/wolf_desktop/)

> **Standalone desktop player with hardware-accelerated WGPU presentation and console game shelf.**

`wolf-desktop` is the native desktop runner for EasyWolf, supporting **Windows (x64, x86, ARM64), Linux (Desktop & Steam Deck), and macOS (Apple Silicon & Intel)**. It wraps [`wolf_host::EngineHost`](../wolf-host/) in a responsive `winit` window with dual presentation backends: hardware compositing via `wgpu`, and a CPU software fallback via `softbuffer`.

> **Note on Rustdoc Surface:** As a desktop application crate ([`main.rs`](src/main.rs)), `wolf-desktop` keeps internal windowing, CLI parsing, and presenter modules private so downstream host wrappers interact only with [`run`](src/lib.rs) and [`default_window_scale`](src/lib.rs).

## Key Features

* **Direct Game & Archive Execution:** Launch directly from an uncompressed game directory or a `.zip`, `.7z`, or `.rar` archive without copying files out first.

* **Dual Presentation Backends:** `--renderer auto` selects hardware `wgpu` (DirectX 12 first on Windows, Vulkan/Metal elsewhere, OpenGL fallback) and falls back to CPU `softbuffer` when needed, including when the only adapter is a software adapter (`llvmpipe`, `lavapipe`); `--renderer wgpu` still accepts it. On hybrid-GPU machines, `--gpu-power low` (default, `EASYWOLF_GPU_POWER`) requests the integrated GPU with `MemoryHints::MemoryUsage`; pass `--gpu-power high` to select the discrete GPU. On `wgpu`, frames are drawn by the hardware scene rasterizer (`wolf_render::gpu::GpuRenderer`) and the display pass samples them in place in VRAM (backends that cannot view the frame as sRGB, such as OpenGL ES, copy it into the display texture first); the CPU rasterizer draws frames it cannot draw identically.

* **Console Game Shelf:** Launch `wolf-desktop` with no arguments to open the interactive game library browser with box art cards and settings.

* **In-Game Diagnostics & Settings:**
  * **F1 / F3 / F7 / F8 / F9:** Performance and telemetry HUD overlay tabs (frame time, UPS, active events, variables, memory stats).
  * **F2:** In-game settings modal (display, audio, controls, system).
  * **F12:** Soft reset back to the game title screen.

* **Custom Key Configs (`keys.toml`):** Supports `--keys-file <PATH>` / `EASYWOLF_KEYS_FILE` plus `--game-passphrase <HEX>`.

* **Dedicated Audio Thread:** Low-latency MIDI synthesis and audio mixing powered by `cpal`, `rodio`, and `rustysynth`.

## Feature Flags

| Feature | Default | Description |
| :--- | :--- | :--- |
| `archive-7z` | **Yes** | Enables `.7z` archive container support via `wolf-host`. |
| `archive-rar` | **Yes** | Enables `.rar` archive container support via `wolf-host`. |
| `linux-gamepad` | **Yes** | Enables physical gamepad input and rumble on Linux (`gilrs` over `evdev`, requires `libudev` development headers when building on Linux). Windows and macOS read gamepads natively without this feature. |
| `bundled-sample` | No | Bundles sample assets when requested by packaging targets. |

## Running & CLI Usage

```bash
# Launch a game folder
cargo run -p wolf-desktop --release -- path/to/game_directory/

# Launch a compressed archive
cargo run -p wolf-desktop --release -- path/to/game.zip

# Launch the Console Game Shelf
cargo run -p wolf-desktop --release

# Select specific renderer or custom archive key file
cargo run -p wolf-desktop --release -- --renderer software --keys-file keys.toml path/to/game.zip
```

## Internal Modules

| Module | Purpose |
| :--- | :--- |
| [`main.rs`](src/main.rs), [`launch.rs`](src/launch.rs), [`options.rs`](src/options.rs) | CLI argument parsing, environment inspection, bootstrap |
| [`app`](src/app/mod.rs) ([`input`](src/app/input.rs), [`redraw`](src/app/redraw.rs)), [`engine.rs`](src/engine.rs), [`tick_source.rs`](src/tick_source.rs) | Main event loop, window lifecycle, input handlers, `TickSource::Auto` / VSync watchdog pacing, sub-tick interpolation |
| [`wgpu_presenter.rs`](src/wgpu_presenter.rs), [`overlay_pass.rs`](src/overlay_pass.rs) | Hardware texture uploading, shader presentation, overlay pass |
| [`shelf.rs`](src/shelf.rs) | Interactive console game library shelf and settings UI |
| [`manifest.rs`](src/manifest.rs) | Runtime `easywolf.toml` discovery, per-game `settings.ini` isolation, and `[platform.desktop.window]` startup options |
| [`input_map.rs`](src/input_map.rs), [`pointer_map.rs`](src/pointer_map.rs) | Keyboard, mouse, and gamepad event translation |
| [`audio.rs`](src/audio.rs), [`cpal_out.rs`](src/cpal_out.rs), [`midi.rs`](src/midi.rs) | Audio device management, SoundFont loading, and mixing |
| [`speech.rs`](src/speech.rs) ([`command`](src/speech/command.rs), [`windows`](src/speech/windows.rs)) | The synthetic voice of `<<MS_VOICE_PLAY`, on its own thread: WinRT on Windows, `say` on macOS, `spd-say` (Speech Dispatcher, run-time only) on Linux |
| [`diagnostics.rs`](src/diagnostics.rs), [`pacing_log.rs`](src/pacing_log.rs) | Runtime telemetry, HUD tabs, and frame pacing logs |

---

## In-Depth Documentation

* [**Desktop Quickstart Guide**](https://mysterken.github.io/EasyWolf/tutorials/quickstart_desktop.html): Step-by-step launch instructions, Steam Deck integration, and controller bindings.
* [**CLI Tools & Diagnostics Reference**](https://mysterken.github.io/EasyWolf/reference/cli_tools.html): Complete command-line flags and environment variables.

## Testing & Quality Assurance

```bash
# Run desktop test suites
cargo test -p wolf-desktop
```
