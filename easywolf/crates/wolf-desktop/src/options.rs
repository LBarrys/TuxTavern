//! The command line: the game, `--game-passphrase`, `--keys-file`, and the presentation and pacing
//! switches. Every switch is a flag with an environment equivalent, parsed here
//! and nowhere else; a flag beats its environment variable, which beats the
//! default, and the defaults are today's behaviour.
//!
//! | flag                          | environment               | default      |
//! |-------------------------------|---------------------------|--------------|
//! | `--renderer auto\|wgpu\|software` | `EASYWOLF_RENDERER`    | `auto`       |
//! | `--gpu-power low\|high`        | `EASYWOLF_GPU_POWER`      | `low`        |
//! | `--present-mode MODE`         | `EASYWOLF_PRESENT_MODE`   | `auto-vsync` |
//! | `--frame-latency 1\|2\|3`      | `EASYWOLF_FRAME_LATENCY`  | `1`          |
//! | `--tick-source auto\|timer\|vsync` | `EASYWOLF_TICK_SOURCE` | `auto`     |
//! | `--timer default\|precise`    | `EASYWOLF_TIMER`          | `default`    |
//! | `--spin-ms N`                 | `EASYWOLF_SPIN_MS`        | `0` (`1` with `--timer precise`) |
//! | `--scale-filter auto\|nearest\|linear` | `EASYWOLF_SCALE_FILTER` | `auto` |
//! | `--sharp-text on\|off`        | `EASYWOLF_SHARP_TEXT`     | `on`         |
//! | `--integer-scale on\|off`     | `EASYWOLF_INTEGER_SCALE`  | `off`        |
//! | `--host-locale ja\|en`        | `EASYWOLF_HOST_LOCALE`    | `ja`         |
//! | `--pacing-log FILE`           | `EASYWOLF_PACING_LOG`     | none         |
//! | `--game-passphrase HEX`           | `EASYWOLF_GAME_PASSPHRASE`    | none         |
//! | `--keys-file PATH`            | `EASYWOLF_KEYS_FILE`      | none         |
//! | `--load-state PATH`           | `EASYWOLF_LOAD_STATE`     | none         |
//! | `--paused`                    | `EASYWOLF_PAUSED` (`1`)   | off          |

use std::ffi::OsString;
use std::path::PathBuf;
use std::time::Duration;

/// A setting with a fixed set of spellings.
trait Choice: Sized + Copy + PartialEq + 'static {
    const CHOICES: &'static [(&'static str, Self)];

    fn parse(value: &str) -> Option<Self> {
        let value = value.trim().to_ascii_lowercase();
        Self::CHOICES
            .iter()
            .find(|(name, _)| *name == value)
            .map(|&(_, choice)| choice)
    }

    fn name(self) -> &'static str {
        Self::CHOICES
            .iter()
            .find(|&&(_, choice)| choice == self)
            .map_or("?", |&(name, _)| name)
    }

    fn names() -> String {
        Self::CHOICES
            .iter()
            .map(|&(name, _)| name)
            .collect::<Vec<_>>()
            .join(", ")
    }
}

impl Choice for wolf_core::HostLocale {
    const CHOICES: &'static [(&'static str, Self)] = &[
        (Self::Japanese.name(), Self::Japanese),
        (Self::English.name(), Self::English),
    ];
}

/// wgpu's present modes, as `--present-mode` names them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PresentModeChoice {
    /// `Fifo` or `FifoRelaxed`, whichever the surface offers (today's).
    #[default]
    AutoVsync,
    Fifo,
    FifoRelaxed,
    Mailbox,
    Immediate,
    /// Immediate, Mailbox or Fifo, in that order of preference.
    AutoNoVsync,
}

impl Choice for PresentModeChoice {
    const CHOICES: &'static [(&'static str, Self)] = &[
        ("auto-vsync", Self::AutoVsync),
        ("fifo", Self::Fifo),
        ("fifo-relaxed", Self::FifoRelaxed),
        ("mailbox", Self::Mailbox),
        ("immediate", Self::Immediate),
        ("auto-no-vsync", Self::AutoNoVsync),
    ];
}

impl PresentModeChoice {
    pub fn to_wgpu(self) -> wgpu::PresentMode {
        match self {
            Self::AutoVsync => wgpu::PresentMode::AutoVsync,
            Self::Fifo => wgpu::PresentMode::Fifo,
            Self::FifoRelaxed => wgpu::PresentMode::FifoRelaxed,
            Self::Mailbox => wgpu::PresentMode::Mailbox,
            Self::Immediate => wgpu::PresentMode::Immediate,
            Self::AutoNoVsync => wgpu::PresentMode::AutoNoVsync,
        }
    }

    /// The name `--present-mode` takes.
    pub fn label(self) -> &'static str {
        self.name()
    }
}

/// What decides when a tick runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum TickSource {
    /// Presented frames when the display's rate allows it, else the timer,
    /// sharpened, without a notice.
    #[default]
    Auto,
    /// A free-running 60 Hz clock.
    Timer,
    /// Presented frames, when the display's rate allows it.
    Vsync,
}

impl Choice for TickSource {
    const CHOICES: &'static [(&'static str, Self)] = &[
        ("auto", Self::Auto),
        ("timer", Self::Timer),
        ("vsync", Self::Vsync),
    ];
}

impl TickSource {
    pub fn label(self) -> &'static str {
        self.name()
    }
}

/// The operating system's timer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum TimerMode {
    #[default]
    Default,
    /// Raises the timer resolution (Windows) and spins the last stretch.
    Precise,
}

impl Choice for TimerMode {
    const CHOICES: &'static [(&'static str, Self)] =
        &[("default", Self::Default), ("precise", Self::Precise)];
}

impl TimerMode {
    pub fn label(self) -> &'static str {
        self.name()
    }
}

/// How the game's frame is sampled when it is scaled into the window.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ScaleFilter {
    /// Crisp at a whole multiple of the game's size, linear at any other, as PMJS.
    #[default]
    Auto,
    Nearest,
    Linear,
}

impl Choice for ScaleFilter {
    const CHOICES: &'static [(&'static str, Self)] = &[
        ("auto", Self::Auto),
        ("nearest", Self::Nearest),
        ("linear", Self::Linear),
    ];
}

impl ScaleFilter {
    pub fn label(self) -> &'static str {
        self.name()
    }

    pub fn to_wgpu(self) -> wgpu::FilterMode {
        match self {
            Self::Auto | Self::Nearest => wgpu::FilterMode::Nearest,
            Self::Linear => wgpu::FilterMode::Linear,
        }
    }
}

/// Which presentation backend shows the game, as `--renderer` names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum RendererChoice {
    /// wgpu, or the software presenter when the GPU cannot be initialized.
    #[default]
    Auto,
    /// wgpu only: an initialization failure is an error.
    Wgpu,
    /// The CPU presenter (softbuffer) only: no GPU adapter is ever requested.
    Software,
}

impl Choice for RendererChoice {
    // `softbuffer` is the spelling `EASYWOLF_RENDERER` accepted before `--renderer` existed.
    const CHOICES: &'static [(&'static str, Self)] = &[
        ("auto", Self::Auto),
        ("wgpu", Self::Wgpu),
        ("software", Self::Software),
        ("softbuffer", Self::Software),
    ];
}

impl RendererChoice {
    pub fn label(self) -> &'static str {
        self.name()
    }
}

/// Which GPU of a machine with two draws the game, as `--gpu-power` names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum GpuPower {
    /// The integrated GPU, which a 2D game needs no more than; the other when there is none.
    #[default]
    Low,
    /// The discrete GPU.
    High,
}

impl Choice for GpuPower {
    const CHOICES: &'static [(&'static str, Self)] = &[("low", Self::Low), ("high", Self::High)];
}

impl GpuPower {
    pub fn label(self) -> &'static str {
        self.name()
    }

    pub fn to_wgpu(self) -> wgpu::PowerPreference {
        match self {
            Self::Low => wgpu::PowerPreference::LowPower,
            Self::High => wgpu::PowerPreference::HighPerformance,
        }
    }
}

/// An on/off switch.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OnOff {
    On,
    Off,
}

impl Choice for OnOff {
    const CHOICES: &'static [(&'static str, Self)] = &[("on", Self::On), ("off", Self::Off)];
}

/// The longest `--spin-ms`: past a tick interval the wait would never sleep.
pub const MAX_SPIN_MS: u32 = 16;

/// The presentation and pacing switches.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PacingOptions {
    /// Which backend presents the frames.
    pub renderer: RendererChoice,
    /// Which GPU the wgpu presenter asks for.
    pub gpu_power: GpuPower,
    pub present_mode: PresentModeChoice,
    /// `desired_maximum_frame_latency`: 1, 2 or 3.
    pub frame_latency: u32,
    pub tick_source: TickSource,
    /// `--timer`, if given (see [`Self::timer_mode`]).
    pub timer: Option<TimerMode>,
    /// `--spin-ms`, if given (see [`Self::spin`]).
    pub spin_ms: Option<u32>,
    pub scale_filter: ScaleFilter,
    /// Scale the game by whole factors only.
    pub integer_scale: bool,
    /// Text is drawn at the display's resolution instead of the game's.
    pub sharp_text: bool,
    /// Where the per-frame CSV goes.
    pub pacing_log: Option<PathBuf>,
    /// `--host-locale`: the Windows host the engine stands for ([`wolf_core::HostLocale`]).
    pub host_locale: wolf_core::HostLocale,
}

impl Default for PacingOptions {
    fn default() -> Self {
        Self {
            renderer: RendererChoice::default(),
            gpu_power: GpuPower::default(),
            present_mode: PresentModeChoice::default(),
            frame_latency: 1,
            tick_source: TickSource::default(),
            timer: None,
            spin_ms: None,
            scale_filter: ScaleFilter::default(),
            integer_scale: false,
            sharp_text: true,
            pacing_log: None,
            host_locale: wolf_core::HostLocale::default(),
        }
    }
}

impl PacingOptions {
    /// The switches in effect, for the boot log.
    pub fn summary(&self) -> String {
        let (timer, spin) = if self.auto_sharpens_timer() {
            ("auto", "auto".to_owned())
        } else {
            let spin = format!("{}ms", self.spin().as_millis());
            (self.timer_mode().label(), spin)
        };
        let log = self
            .pacing_log
            .as_deref()
            .map_or_else(|| "none".to_owned(), |path| path.display().to_string());
        format!(
            "renderer={} present-mode={} frame-latency={} tick-source={} timer={timer} spin={spin} \
             scale-filter={} integer-scale={} gpu-power={} host-locale={} pacing-log={log}",
            self.renderer.label(),
            self.present_mode.label(),
            self.frame_latency,
            self.tick_source.label(),
            self.scale_filter.label(),
            if self.integer_scale { "on" } else { "off" },
            self.gpu_power.label(),
            self.host_locale.name(),
        )
    }

    /// The timer asked for: `--timer`, else the operating system's as it is.
    pub fn timer_mode(&self) -> TimerMode {
        self.timer.unwrap_or_default()
    }

    /// Whether `--tick-source auto`, when it leaves the ticks on the timer, may
    /// raise the timer resolution and spin: neither `--timer` nor `--spin-ms`
    /// was given.
    pub fn auto_sharpens_timer(&self) -> bool {
        self.tick_source == TickSource::Auto && self.timer.is_none() && self.spin_ms.is_none()
    }

    /// How long before a tick's deadline the timer tick source stops sleeping
    /// and spins: `--spin-ms`, else 1 ms with `--timer precise`, else none
    /// ([`Self::auto_sharpens_timer`] aside).
    pub fn spin(&self) -> Duration {
        let ms = self
            .spin_ms
            .unwrap_or(u32::from(self.timer_mode() == TimerMode::Precise));
        Duration::from_millis(u64::from(ms))
    }
}

/// Game.exe's launch arguments (`01control`, "Game.exe's start-up
/// arguments"), which a game's shortcut or batch file passes on. They keep
/// Game.exe's spelling: no `--`, and the folder names follow their flag as a
/// separate argument.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BootFlags {
    /// `Test_Of_Main`: starts in test play, as the editor does (system
    /// variable 112 reads 1).
    pub test_play: bool,
    /// `Use_Debug_Window`: opens the debug window at start. Only counts
    /// together with [`Self::test_play`].
    pub debug_window: bool,
    /// `-basic "<folder>"`: the base data folder replacing `BasicData`.
    pub basic: Option<String>,
    /// `-basic2 "<folder>"`: the base data folder tried when [`Self::basic`]
    /// names none that exists; `BasicData` after both.
    pub basic2: Option<String>,
    /// `-f "<folder>"`: the data folder replacing `Data`.
    pub data_folder: Option<String>,
}

impl BootFlags {
    /// Whether the debug window opens at start: asked for, and in test play.
    pub const fn opens_debug_window(&self) -> bool {
        self.test_play && self.debug_window
    }

    /// The base data folder names to try for `BasicData`, in order of
    /// preference, ending with `BasicData` itself.
    pub fn basic_folders(&self) -> Vec<&str> {
        self.basic
            .iter()
            .chain(&self.basic2)
            .map(String::as_str)
            .chain(std::iter::once(BASIC_DATA_FOLDER))
            .collect()
    }
}

/// The developer's launch options ([`crate::app::DesktopApp::apply_debug_launch`]): a savestate
/// to start from and the developer pause. Either unlocks the developer keys for the session.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DebugLaunch {
    /// `--load-state PATH`: a `.ewstate` savestate, or a `.ewbug.zip` bug bundle's
    /// `state.ewstate`, restored as the game starts.
    pub load_state: Option<PathBuf>,
    /// `--paused`: the game starts in the developer pause, on its first frame (or the loaded
    /// one).
    pub paused: bool,
}

/// The environment variable that starts the game paused, as `--paused`: `1`, `true`, `on` or
/// `yes`.
pub const PAUSED_ENV: &str = "EASYWOLF_PAUSED";

/// The environment variable a developer sets to `1` to have every frame presented, also one
/// identical to the frame on screen.
pub const PRESENT_ALL_ENV: &str = "EASYWOLF_PRESENT_ALL";

/// Whether [`PRESENT_ALL_ENV`] is set to `1`.
#[must_use]
pub fn presents_every_frame() -> bool {
    std::env::var_os(PRESENT_ALL_ENV).is_some_and(|value| value == "1")
}
/// The switch that starts the game paused.
const PAUSED: &str = "--paused";

/// Whether the environment value `value` switches something on.
fn is_on(value: &str) -> bool {
    matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "1" | "true" | "on" | "yes"
    )
}

/// The base data folder of a game that names no other.
pub const BASIC_DATA_FOLDER: &str = "BasicData";

/// What the command line asks for.
#[derive(Debug, PartialEq, Eq)]
pub struct CommandLine {
    /// The game: a folder, or a `.zip`, `.7z`, `.rar` or `.wolf` file.
    pub game: Option<PathBuf>,
    /// The game passphrase in hexadecimal, from `--game-passphrase` or the environment.
    pub game_passphrase: Option<String>,
    /// The `keys.toml` to read in addition to the ones found by the search, from `--keys-file` or
    /// the environment.
    pub keys_file: Option<PathBuf>,
    /// `--help` or `-h`: print [`help_text`] and stop.
    pub help: bool,
    pub pacing: PacingOptions,
    /// Game.exe's own launch arguments.
    pub boot: BootFlags,
    /// `--load-state` and `--paused`.
    pub debug: DebugLaunch,
    /// `tt --edit-save`'s two halves, and the save they work on, from the game's folder.
    pub save_values: Option<(SaveValues, String)>,
}

/// What to do with a save's values instead of playing ([`crate::values`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SaveValues {
    /// `--read-save PATH`: print them.
    Read,
    /// `--write-save PATH`: store those on standard input.
    Write,
}

/// Game.exe's launch arguments, as `01control` spells them.
const TEST_OF_MAIN: &str = "Test_Of_Main";
const USE_DEBUG_WINDOW: &str = "Use_Debug_Window";
const BASIC: &str = "-basic";
const BASIC2: &str = "-basic2";
const DATA_FOLDER: &str = "-f";

/// The environment variable that names the game passphrase, as `--game-passphrase`.
pub const GAME_PASSPHRASE_ENV: &str = "EASYWOLF_GAME_PASSPHRASE";

/// One flag: its name, environment equivalent, argument and description.
struct Flag {
    name: &'static str,
    env: &'static str,
    value: &'static str,
    help: &'static str,
}

const GAME_PASSPHRASE: Flag = Flag {
    name: "--game-passphrase",
    env: GAME_PASSPHRASE_ENV,
    value: "HEX",
    help: "The game passphrase of a game its creator locked, in hexadecimal.",
};
const KEYS_FILE: Flag = Flag {
    name: "--keys-file",
    env: "EASYWOLF_KEYS_FILE",
    value: "PATH",
    help: "A keys.toml file that adds archive parameters to the built-in ones. The file must exist \
           and be valid. Without it, a keys.toml beside the executable, in the game's folder or in \
           the user's configuration folder is read when present.",
};
const LOAD_STATE: Flag = Flag {
    name: "--load-state",
    env: "EASYWOLF_LOAD_STATE",
    value: "PATH",
    help: "Start from a savestate: a .ewstate file (Shift+F6 writes quicksave.ewstate) or a \
           .ewbug.zip bug bundle (F10), whose state.ewstate is restored as the game starts. \
           Unlocks the developer keys for the session.",
};
const PACING_LOG: Flag = Flag {
    name: "--pacing-log",
    env: "EASYWOLF_PACING_LOG",
    value: "FILE",
    help: "Write a CSV row per presented frame to FILE, and a summary of the run to FILE.summary.txt \
           and stderr on exit. Off by default.",
};
const RENDERER: Flag = Flag {
    name: "--renderer",
    env: "EASYWOLF_RENDERER",
    value: "auto|wgpu|software",
    help: "Which backend presents the game: auto (default), wgpu (the GPU) with the software \
           presenter as the fallback when no adapter starts; wgpu, the GPU only, and a failure \
           to start it is an error; or software, the CPU presenter (softbuffer), which never \
           touches a GPU driver and so keeps the memory a driver takes (--gpu-power, \
           --present-mode, --frame-latency and --scale-filter then have no effect). softbuffer is \
           accepted as another spelling of software.",
};
const GPU_POWER: Flag = Flag {
    name: "--gpu-power",
    env: "EASYWOLF_GPU_POWER",
    value: "low|high",
    help: "Which GPU the wgpu presenter asks for on a machine with two: low (default), the \
           integrated one, which takes less power and memory and is enough for a 2D game; or high, \
           the discrete one. With a single GPU both pick it.",
};
const PRESENT_MODE: Flag = Flag {
    name: "--present-mode",
    env: "EASYWOLF_PRESENT_MODE",
    value: "MODE",
    help: "How frames reach the screen: auto-vsync (default), fifo, fifo-relaxed, mailbox, immediate \
           or auto-no-vsync. A mode the GPU does not offer falls back to auto-vsync with a notice.",
};
const FRAME_LATENCY: Flag = Flag {
    name: "--frame-latency",
    env: "EASYWOLF_FRAME_LATENCY",
    value: "1|2|3",
    help: "How many frames the GPU may queue ahead (the swapchain's desired maximum frame latency). \
           Default 1.",
};
const TICK_SOURCE: Flag = Flag {
    name: "--tick-source",
    env: "EASYWOLF_TICK_SOURCE",
    value: "auto|timer|vsync",
    help: "What decides when a tick runs: auto (default), presented frames when the monitor \
           refreshes at a whole multiple k of the game's frame rate (240 Hz for 60 fps) and \
           presenting waits for it, else the timer; timer, a free-running clock; or vsync, one tick \
           every k-th presented frame, with a notice when it has to fall back to the timer.",
};
const TIMER: Flag = Flag {
    name: "--timer",
    env: "EASYWOLF_TIMER",
    value: "default|precise",
    help: "default (default), the operating system's timer as it is; precise raises the timer \
           resolution to 1 ms for the life of the process (Windows) and, in the timer tick source, \
           sleeps to 1 ms before a tick and spins the rest (see --spin-ms). With neither --timer nor \
           --spin-ms, --tick-source auto does the same when it runs on the timer.",
};
const SPIN_MS: Flag = Flag {
    name: "--spin-ms",
    env: "EASYWOLF_SPIN_MS",
    value: "N",
    help: "In the timer tick source, how many ms before a tick's deadline to stop sleeping and spin, \
           0 to 16. Default 0 (1 with --timer precise, or with --tick-source auto on the timer).",
};
const SCALE_FILTER: Flag = Flag {
    name: "--scale-filter",
    env: "EASYWOLF_SCALE_FILTER",
    value: "auto|nearest|linear",
    help: "How the game's pictures and windows are enlarged: auto (default) keeps their pixels at a \
           whole multiple of the game's size and smooths them at any other, nearest never smooths \
           and linear always does. The filter chosen in the settings (F2) comes first.",
};
const SHARP_TEXT: Flag = Flag {
    name: "--sharp-text",
    env: "EASYWOLF_SHARP_TEXT",
    value: "on|off",
    help: "on (default) draws text at the window's resolution, where the game has it; off draws it at \
           the game's and enlarges it. Pixel fonts are always enlarged.",
};
const INTEGER_SCALE: Flag = Flag {
    name: "--integer-scale",
    env: "EASYWOLF_INTEGER_SCALE",
    value: "on|off",
    help: "on scales the frame by whole factors only (black margins around it); off (default) fills \
           the window as far as its aspect ratio allows.",
};

const HOST_LOCALE: Flag = Flag {
    name: "--host-locale",
    env: "EASYWOLF_HOST_LOCALE",
    value: "ja|en",
    help: "The Windows the engine stands for. ja (default) is a Japanese Windows, where a game \
           built before v2.20 that names its font in Japanese gets that font (MS Gothic, Meiryo). \
           en is an English Windows, which cannot read the name and draws Courier New instead.",
};
const FLAGS: &[&Flag] = &[
    &GAME_PASSPHRASE,
    &KEYS_FILE,
    &LOAD_STATE,
    &PACING_LOG,
    &RENDERER,
    &GPU_POWER,
    &PRESENT_MODE,
    &FRAME_LATENCY,
    &TICK_SOURCE,
    &TIMER,
    &SPIN_MS,
    &SCALE_FILTER,
    &INTEGER_SCALE,
    &SHARP_TEXT,
    &HOST_LOCALE,
];

/// A setting's value and where it came from (the flag, or the variable).
type Given = Option<(&'static str, String)>;

/// `value` as one of `T`'s spellings.
fn choice<T: Choice>(given: Given) -> Result<Option<T>, String> {
    let Some((source, value)) = given else {
        return Ok(None);
    };
    T::parse(&value)
        .map(Some)
        .ok_or_else(|| format!("{source}: \"{value}\" is not one of {}", T::names()))
}

/// `value` as a whole number in `range`; `expected` finishes the message.
fn number(
    given: Given,
    range: std::ops::RangeInclusive<u32>,
    expected: &str,
) -> Result<Option<u32>, String> {
    let Some((source, value)) = given else {
        return Ok(None);
    };
    value
        .trim()
        .parse::<u32>()
        .ok()
        .filter(|n| range.contains(n))
        .map(Some)
        .ok_or_else(|| format!("{source}: \"{value}\" is not {expected}"))
}

/// Reads `args` (the program name first) and `env` (a variable's value, if set).
///
/// # Errors
///
/// An unknown option, a flag without its value, a value that is not one of the
/// choices (the message names the flag or the variable it came from), or a
/// second game.
pub fn parse_command_line(
    args: impl IntoIterator<Item = OsString>,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<CommandLine, String> {
    let Scanned {
        game,
        help,
        paused,
        boot,
        save_values,
        given,
    } = scan_args(args)?;
    let lookup = Lookup { given: &given, env };
    Ok(CommandLine {
        game,
        game_passphrase: lookup.get(&GAME_PASSPHRASE).map(|(_, key)| key),
        keys_file: lookup.get(&KEYS_FILE).map(|(_, path)| PathBuf::from(path)),
        help,
        pacing: pacing_options(&lookup)?,
        boot,
        debug: DebugLaunch {
            load_state: lookup.get(&LOAD_STATE).map(|(_, path)| PathBuf::from(path)),
            paused: paused || env(PAUSED_ENV).is_some_and(|value| is_on(&value)),
        },
        save_values,
    })
}

/// What the arguments say before the flags are read: the game, `--help`, the boot flags
/// and the other flags with their values, in order.
struct Scanned {
    game: Option<PathBuf>,
    help: bool,
    paused: bool,
    boot: BootFlags,
    save_values: Option<(SaveValues, String)>,
    given: Vec<(&'static Flag, String)>,
}

/// Scans `args` (the program name first).
fn scan_args(args: impl IntoIterator<Item = OsString>) -> Result<Scanned, String> {
    let mut scanned = Scanned {
        game: None,
        help: false,
        paused: false,
        boot: BootFlags::default(),
        save_values: None,
        given: Vec::new(),
    };
    let mut args = args.into_iter().skip(1).peekable();
    while let Some(arg) = args.next() {
        let text = arg.to_string_lossy();
        if text == "--help" || text == "-h" {
            scanned.help = true;
        } else if text == PAUSED {
            scanned.paused = true;
        } else if text == "--read-save" || text == "--write-save" {
            let how = if text == "--read-save" {
                SaveValues::Read
            } else {
                SaveValues::Write
            };
            let path = args.next().ok_or_else(|| format!("{text} needs a save"))?;
            scanned.save_values = Some((how, path.to_string_lossy().into_owned()));
        } else if text == TEST_OF_MAIN {
            scanned.boot.test_play = true;
        } else if text == USE_DEBUG_WINDOW {
            scanned.boot.debug_window = true;
        } else if let Some(slot) = [BASIC, BASIC2, DATA_FOLDER]
            .into_iter()
            .find(|name| text == *name)
        {
            let value = folder_value(slot, args.next())?;
            match slot {
                BASIC => scanned.boot.basic = Some(value),
                BASIC2 => scanned.boot.basic2 = Some(value),
                _ => scanned.boot.data_folder = Some(value),
            }
        } else if text.starts_with("--") {
            scanned.given.push(flag_value(&text, &mut args)?);
        } else if scanned.game.is_none() {
            scanned.game = Some(PathBuf::from(&arg));
        } else {
            return Err(format!("unexpected argument {text}"));
        }
    }
    Ok(scanned)
}

/// The folder name after the boot flag `slot`, its quotes trimmed; an error when it is
/// missing or empty.
fn folder_value(slot: &str, next: Option<OsString>) -> Result<String, String> {
    let value = next
        .ok_or_else(|| format!("{slot} needs a folder name"))?
        .to_string_lossy()
        .into_owned();
    let value = value.trim_matches('"').to_owned();
    if value.is_empty() {
        return Err(format!("{slot} needs a folder name"));
    }
    Ok(value)
}

/// The flag `text` names (`--name=value` or `--name value`) and its value.
fn flag_value(
    text: &str,
    args: &mut impl Iterator<Item = OsString>,
) -> Result<(&'static Flag, String), String> {
    let (name, inline) = match text.split_once('=') {
        Some((name, value)) => (name, Some(value.to_owned())),
        None => (text, None),
    };
    let flag = FLAGS
        .iter()
        .find(|flag| flag.name == name)
        .ok_or_else(|| format!("unknown option {name} (see --help)"))?;
    let value = match inline {
        Some(value) => value,
        None => args
            .next()
            .ok_or_else(|| format!("{} needs a value: {}", flag.name, flag.value))?
            .to_string_lossy()
            .into_owned(),
    };
    Ok((flag, value))
}

/// Where a flag's value comes from: the last occurrence of the flag, else its variable when
/// that is not blank.
struct Lookup<'a> {
    given: &'a [(&'static Flag, String)],
    env: &'a dyn Fn(&str) -> Option<String>,
}

impl Lookup<'_> {
    fn get(&self, flag: &'static Flag) -> Given {
        self.given
            .iter()
            .rev()
            .find(|(candidate, _)| candidate.name == flag.name)
            .map(|(_, value)| (flag.name, value.clone()))
            .or_else(|| {
                (self.env)(flag.env)
                    .filter(|value| !value.trim().is_empty())
                    .map(|value| (flag.env, value))
            })
    }
}

/// The presentation and pacing options, each from its flag or the default.
fn pacing_options(lookup: &Lookup<'_>) -> Result<PacingOptions, String> {
    let defaults = PacingOptions::default();
    Ok(PacingOptions {
        renderer: choice(lookup.get(&RENDERER))?.unwrap_or(defaults.renderer),
        gpu_power: choice(lookup.get(&GPU_POWER))?.unwrap_or(defaults.gpu_power),
        present_mode: choice(lookup.get(&PRESENT_MODE))?.unwrap_or(defaults.present_mode),
        frame_latency: number(lookup.get(&FRAME_LATENCY), 1..=3, "1, 2 or 3")?
            .unwrap_or(defaults.frame_latency),
        tick_source: choice(lookup.get(&TICK_SOURCE))?.unwrap_or(defaults.tick_source),
        timer: choice(lookup.get(&TIMER))?,
        spin_ms: number(
            lookup.get(&SPIN_MS),
            0..=MAX_SPIN_MS,
            &format!("a whole number of ms, 0 to {MAX_SPIN_MS}"),
        )?,
        scale_filter: choice(lookup.get(&SCALE_FILTER))?.unwrap_or(defaults.scale_filter),
        integer_scale: choice::<OnOff>(lookup.get(&INTEGER_SCALE))?
            .map_or(defaults.integer_scale, |switch| switch == OnOff::On),
        sharp_text: choice::<OnOff>(lookup.get(&SHARP_TEXT))?
            .map_or(defaults.sharp_text, |switch| switch == OnOff::On),
        pacing_log: lookup.get(&PACING_LOG).map(|(_, path)| PathBuf::from(path)),
        host_locale: choice(lookup.get(&HOST_LOCALE))?.unwrap_or(defaults.host_locale),
    })
}

/// `text` broken into lines of at most `width` characters, each after `indent`.
fn wrap(text: &str, width: usize, indent: &str) -> String {
    let mut out = String::new();
    let mut line = String::new();
    for word in text.split_whitespace() {
        if !line.is_empty() && line.len() + 1 + word.len() > width {
            out.push_str(indent);
            out.push_str(&line);
            out.push('\n');
            line.clear();
        }
        if !line.is_empty() {
            line.push(' ');
        }
        line.push_str(word);
    }
    if !line.is_empty() {
        out.push_str(indent);
        out.push_str(&line);
        out.push('\n');
    }
    out
}

/// The text of `--help`.
pub fn help_text() -> String {
    use std::fmt::Write as _;
    let mut text = String::from(
        "Usage: wolf-desktop [OPTIONS] [GAME]\n\n\
         Plays a WOLF RPG game in a window. GAME is a .zip, .7z or .rar archive or a game folder\n\
         of any shape; without one the data folder comes from EASYWOLF_DATA_DIR or the usual\n\
         places.\n\n\
         Every option has an environment variable; the option wins over it. The defaults are the\n\
         behaviour without any option.\n\nOptions:\n",
    );
    for flag in FLAGS {
        let usage = format!("  {} {}", flag.name, flag.value);
        let _ = writeln!(text, "{}", usage.trim_end());
        text.push_str(&wrap(flag.help, 84, "        "));
        let _ = writeln!(text, "        Environment: {}", flag.env);
    }
    let _ = writeln!(text, "  {PAUSED}");
    text.push_str(&wrap(
        "Start in the developer pause ([PAUSED]) on the first frame, or the one --load-state \
         restored: F6 resumes and . runs one tick. Unlocks the developer keys for the session.",
        84,
        "        ",
    ));
    let _ = writeln!(text, "        Environment: {PAUSED_ENV}=1");
    text.push_str("  -h, --help\n        Print this text and exit.\n");
    text.push_str(
        "\nGame.exe's launch arguments, as a game's shortcut passes them:\n\
         \x20 Test_Of_Main\n        Start in test play (system variable 112 reads 1).\n\
         \x20 Use_Debug_Window\n        Open the debug window at start; only with Test_Of_Main.\n\
         \x20 -basic FOLDER\n        Read the base data from FOLDER instead of BasicData.\n\
         \x20 -basic2 FOLDER\n        The folder to use when the -basic one is missing; BasicData after both.\n\
         \x20 -f FOLDER\n        Read the game from the FOLDER next to Game.exe instead of Data.\n",
    );
    text
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn parse_with(args: &[&str], env: &[(&str, &str)]) -> Result<CommandLine, String> {
        let env: Vec<(String, String)> = env
            .iter()
            .map(|&(k, v)| (k.to_owned(), v.to_owned()))
            .collect();
        parse_command_line(
            std::iter::once("easywolf")
                .chain(args.iter().copied())
                .map(OsString::from),
            &|name| env.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone()),
        )
    }

    fn parse(args: &[&str]) -> Result<CommandLine, String> {
        parse_with(args, &[])
    }

    fn pacing(args: &[&str]) -> PacingOptions {
        parse(args).unwrap().pacing
    }

    #[test]
    fn a_save_is_read_or_written_instead_of_playing() {
        let asked = |flag| parse(&[flag, "Save/A.sav", "game"]).unwrap();
        let read = asked("--read-save");
        assert_eq!(
            read.save_values,
            Some((SaveValues::Read, "Save/A.sav".into()))
        );
        assert_eq!(read.game, Some(PathBuf::from("game")));
        let write = asked("--write-save").save_values.unwrap();
        assert_eq!(write.0, SaveValues::Write);
        assert!(parse(&["--read-save"]).is_err());
    }

    #[test]
    fn the_defaults_pace_to_the_display() {
        let command = parse(&[]).unwrap();
        assert_eq!(command.game, None);
        assert_eq!(command.game_passphrase, None);
        assert_eq!(command.keys_file, None);
        assert!(!command.help);
        let options = command.pacing;
        assert_eq!(options, PacingOptions::default());
        assert_eq!(options.renderer, RendererChoice::Auto);
        assert_eq!(options.gpu_power, GpuPower::Low);
        assert_eq!(options.present_mode, PresentModeChoice::AutoVsync);
        assert_eq!(options.frame_latency, 1);
        assert_eq!(options.tick_source, TickSource::Auto);
        assert_eq!(options.timer, None);
        assert_eq!(options.timer_mode(), TimerMode::Default);
        assert_eq!(options.spin(), Duration::ZERO);
        assert!(options.auto_sharpens_timer());
        assert_eq!(options.scale_filter, ScaleFilter::Auto);
        assert!(!options.integer_scale);
        assert!(options.sharp_text);
        assert!(!pacing(&["--sharp-text", "off"]).sharp_text);
        assert_eq!(options.host_locale, wolf_core::HostLocale::Japanese);
        assert_eq!(options.pacing_log, None);
    }

    #[test]
    fn auto_sharpens_the_timer_unless_it_was_set_by_hand() {
        assert!(pacing(&["--tick-source", "auto"]).auto_sharpens_timer());
        for args in [
            ["--timer", "default"],
            ["--timer", "precise"],
            ["--spin-ms", "0"],
            ["--spin-ms", "2"],
            ["--tick-source", "timer"],
            ["--tick-source", "vsync"],
        ] {
            assert!(!pacing(&args).auto_sharpens_timer(), "{args:?}");
        }
    }

    #[test]
    fn load_state_and_paused_start_a_debugging_session() {
        assert_eq!(parse(&["Game"]).unwrap().debug, DebugLaunch::default());
        let command = parse(&["--load-state", "bug.ewbug.zip", "--paused", "Game"]).unwrap();
        assert_eq!(command.game, Some(PathBuf::from("Game")));
        assert_eq!(
            command.debug,
            DebugLaunch {
                load_state: Some(PathBuf::from("bug.ewbug.zip")),
                paused: true,
            }
        );
        let from_env = parse_with(
            &["Game"],
            &[
                ("EASYWOLF_LOAD_STATE", "quicksave.ewstate"),
                (PAUSED_ENV, "1"),
            ],
        )
        .unwrap();
        assert_eq!(
            from_env.debug.load_state,
            Some(PathBuf::from("quicksave.ewstate"))
        );
        assert!(from_env.debug.paused);
        assert!(!parse_with(&[], &[(PAUSED_ENV, "0")]).unwrap().debug.paused);
        assert!(
            parse_with(&[], &[(PAUSED_ENV, " Yes ")])
                .unwrap()
                .debug
                .paused
        );
        // The flag beats the variable.
        let flag = parse_with(
            &["--load-state=a.ewstate"],
            &[("EASYWOLF_LOAD_STATE", "b.ewstate")],
        )
        .unwrap();
        assert_eq!(flag.debug.load_state, Some(PathBuf::from("a.ewstate")));
        assert!(parse(&["--load-state"]).is_err(), "the path is missing");
        let help = help_text();
        assert!(help.contains("--load-state PATH") && help.contains("EASYWOLF_LOAD_STATE"));
        assert!(help.contains("--paused") && help.contains("EASYWOLF_PAUSED=1"));
    }

    #[test]
    fn game_exes_launch_arguments_are_read() {
        let command = parse(&[
            "Test_Of_Main",
            "Use_Debug_Window",
            "-basic",
            "BasicD2",
            "-basic2",
            "\"Basic Data\"",
            "-f",
            "Data2",
            "Game",
        ])
        .unwrap();
        assert_eq!(command.game, Some(PathBuf::from("Game")));
        assert_eq!(
            command.boot,
            BootFlags {
                test_play: true,
                debug_window: true,
                basic: Some("BasicD2".to_owned()),
                basic2: Some("Basic Data".to_owned()),
                data_folder: Some("Data2".to_owned()),
            }
        );
        assert!(command.boot.opens_debug_window());
        assert_eq!(
            command.boot.basic_folders(),
            ["BasicD2", "Basic Data", "BasicData"]
        );
        // Without them nothing changes.
        let plain = parse(&["Game"]).unwrap().boot;
        assert_eq!(plain, BootFlags::default());
        assert_eq!(plain.basic_folders(), ["BasicData"]);
        assert!(!plain.test_play && plain.data_folder.is_none());
    }

    #[test]
    fn the_debug_window_needs_test_play() {
        let boot = parse(&["Use_Debug_Window"]).unwrap().boot;
        assert!(boot.debug_window && !boot.test_play);
        assert!(!boot.opens_debug_window());
        assert!(parse(&["Test_Of_Main"]).unwrap().boot.test_play);
    }

    #[test]
    fn a_folder_flag_needs_its_folder() {
        for flag in ["-basic", "-basic2", "-f"] {
            let error = parse(&[flag]).unwrap_err();
            assert!(error.contains("needs a folder name"), "{error}");
            let error = parse(&[flag, "\"\""]).unwrap_err();
            assert!(error.contains("needs a folder name"), "{error}");
        }
    }

    #[test]
    fn the_help_names_the_launch_arguments() {
        let help = help_text();
        for name in ["Test_Of_Main", "Use_Debug_Window", "-basic2", "-f FOLDER"] {
            assert!(help.contains(name), "{name}");
        }
    }

    #[test]
    fn every_present_mode_parses_and_maps_to_wgpu() {
        for (name, mode, wgpu_mode) in [
            (
                "auto-vsync",
                PresentModeChoice::AutoVsync,
                wgpu::PresentMode::AutoVsync,
            ),
            ("fifo", PresentModeChoice::Fifo, wgpu::PresentMode::Fifo),
            (
                "fifo-relaxed",
                PresentModeChoice::FifoRelaxed,
                wgpu::PresentMode::FifoRelaxed,
            ),
            (
                "mailbox",
                PresentModeChoice::Mailbox,
                wgpu::PresentMode::Mailbox,
            ),
            (
                "immediate",
                PresentModeChoice::Immediate,
                wgpu::PresentMode::Immediate,
            ),
            (
                "auto-no-vsync",
                PresentModeChoice::AutoNoVsync,
                wgpu::PresentMode::AutoNoVsync,
            ),
        ] {
            let parsed = pacing(&["--present-mode", name]).present_mode;
            assert_eq!(parsed, mode, "{name}");
            assert_eq!(parsed.to_wgpu(), wgpu_mode, "{name}");
            assert_eq!(parsed.label(), name);
        }
        assert_eq!(
            pacing(&["--present-mode=FIFO"]).present_mode,
            PresentModeChoice::Fifo,
            "the = form, any case"
        );
    }

    #[test]
    fn the_frame_latency_is_one_two_or_three() {
        for latency in 1..=3 {
            assert_eq!(
                pacing(&["--frame-latency", &latency.to_string()]).frame_latency,
                latency
            );
        }
        for bad in ["0", "4", "-1", "two", ""] {
            let error = parse(&["--frame-latency", bad]).unwrap_err();
            assert!(
                error.contains("--frame-latency") && error.contains("1, 2 or 3"),
                "{error}"
            );
        }
    }

    #[test]
    fn the_host_locale_switch_parses_ja_and_en_and_defaults_to_ja() {
        assert_eq!(pacing(&[]).host_locale, wolf_core::HostLocale::Japanese);
        assert_eq!(
            pacing(&["--host-locale", "en"]).host_locale,
            wolf_core::HostLocale::English
        );
        assert_eq!(
            pacing(&["--host-locale=JA"]).host_locale,
            wolf_core::HostLocale::Japanese
        );
        let error = parse(&["--host-locale", "fr"]).unwrap_err();
        assert!(
            error.contains("--host-locale") && error.contains("ja, en"),
            "{error}"
        );
    }

    #[test]
    fn the_tick_source_timer_and_scale_switches_parse() {
        let options = pacing(&[
            "--tick-source",
            "vsync",
            "--timer=precise",
            "--scale-filter",
            "linear",
            "--integer-scale",
            "on",
            "--pacing-log",
            "logs/run.csv",
        ]);
        assert_eq!(options.tick_source, TickSource::Vsync);
        assert_eq!(options.timer, Some(TimerMode::Precise));
        assert_eq!(options.scale_filter, ScaleFilter::Linear);
        assert!(options.integer_scale);
        assert_eq!(options.pacing_log, Some(PathBuf::from("logs/run.csv")));
        assert!(!pacing(&["--integer-scale", "off"]).integer_scale);
        assert_eq!(options.tick_source.label(), "vsync");
        assert_eq!(options.timer_mode().label(), "precise");
        assert_eq!(options.scale_filter.label(), "linear");
        assert_eq!(options.scale_filter.to_wgpu(), wgpu::FilterMode::Linear);
        assert_eq!(ScaleFilter::Nearest.to_wgpu(), wgpu::FilterMode::Nearest);
    }

    #[test]
    fn the_gpu_power_comes_from_its_flag_or_variable() {
        assert_eq!(pacing(&["--gpu-power", "high"]).gpu_power, GpuPower::High);
        assert_eq!(pacing(&["--gpu-power= LOW "]).gpu_power, GpuPower::Low);
        let from = |args: &[&str], env: &str| {
            parse_with(args, &[("EASYWOLF_GPU_POWER", env)]).map(|c| c.pacing.gpu_power)
        };
        assert_eq!(from(&[], "high"), Ok(GpuPower::High));
        assert_eq!(from(&["--gpu-power", "low"], "high"), Ok(GpuPower::Low));
        assert_eq!(from(&[], "  "), Ok(GpuPower::Low));
        let error = from(&[], "turbo").unwrap_err();
        assert!(error.starts_with("EASYWOLF_GPU_POWER"), "{error}");
        let error = parse(&["--gpu-power", "max"]).unwrap_err();
        assert!(
            error.contains("--gpu-power") && error.contains("high"),
            "{error}"
        );
        assert!(help_text().contains("--gpu-power low|high"));
        assert!(help_text().contains("EASYWOLF_GPU_POWER"));
    }

    #[test]
    fn the_summary_lists_every_switch_in_effect() {
        assert_eq!(
            PacingOptions::default().summary(),
            "renderer=auto present-mode=auto-vsync frame-latency=1 tick-source=auto \
             timer=auto spin=auto scale-filter=auto integer-scale=off gpu-power=low host-locale=ja pacing-log=none"
        );
        let options = pacing(&[
            "--renderer",
            "software",
            "--present-mode",
            "fifo",
            "--frame-latency",
            "1",
            "--tick-source",
            "vsync",
            "--timer",
            "precise",
            "--scale-filter",
            "linear",
            "--integer-scale",
            "on",
            "--host-locale",
            "en",
            "--pacing-log",
            "a.csv",
        ]);
        assert_eq!(
            options.summary(),
            "renderer=software present-mode=fifo frame-latency=1 tick-source=vsync \
             timer=precise spin=1ms scale-filter=linear integer-scale=on gpu-power=low host-locale=en pacing-log=a.csv"
        );
    }

    #[test]
    fn the_renderer_is_auto_wgpu_or_software() {
        for (name, expected) in [
            ("auto", RendererChoice::Auto),
            ("wgpu", RendererChoice::Wgpu),
            ("software", RendererChoice::Software),
            // The spelling `EASYWOLF_RENDERER` took before `--renderer` existed.
            ("softbuffer", RendererChoice::Software),
            (" SoftWare ", RendererChoice::Software),
        ] {
            assert_eq!(pacing(&["--renderer", name]).renderer, expected, "{name}");
        }
        assert_eq!(
            pacing(&["--renderer=software"]).renderer,
            RendererChoice::Software
        );
        let error = parse(&["--renderer", "opengl"]).unwrap_err();
        assert!(
            error.contains("--renderer") && error.contains("software"),
            "{error}"
        );
    }

    #[test]
    fn the_renderer_flag_beats_its_variable_which_beats_the_default() {
        let from =
            |args: &[&str], env: &[(&str, &str)]| parse_with(args, env).unwrap().pacing.renderer;
        assert_eq!(
            from(&[], &[("EASYWOLF_RENDERER", "software")]),
            RendererChoice::Software
        );
        assert_eq!(
            from(
                &["--renderer", "wgpu"],
                &[("EASYWOLF_RENDERER", "software")]
            ),
            RendererChoice::Wgpu
        );
        assert_eq!(
            from(&[], &[("EASYWOLF_RENDERER", "  ")]),
            RendererChoice::Auto
        );
        let error = parse_with(&[], &[("EASYWOLF_RENDERER", "opengl")]).unwrap_err();
        assert!(error.contains("EASYWOLF_RENDERER"), "{error}");
    }

    #[test]
    fn the_spin_defaults_follow_the_timer_unless_given() {
        assert_eq!(pacing(&[]).spin(), Duration::ZERO);
        assert_eq!(
            pacing(&["--timer", "precise"]).spin(),
            Duration::from_millis(1)
        );
        assert_eq!(
            pacing(&["--timer", "precise", "--spin-ms", "2"]).spin(),
            Duration::from_millis(2)
        );
        assert_eq!(pacing(&["--spin-ms", "3"]).spin(), Duration::from_millis(3));
        assert_eq!(
            pacing(&["--timer", "precise", "--spin-ms", "0"]).spin(),
            Duration::ZERO,
            "an explicit 0 turns the spin off"
        );
        assert_eq!(pacing(&["--spin-ms", "16"]).spin_ms, Some(16));
        for bad in ["17", "-1", "1.5", "x", ""] {
            let error = parse(&["--spin-ms", bad]).unwrap_err();
            assert!(
                error.contains("--spin-ms") && error.contains("0 to 16"),
                "{error}"
            );
        }
    }

    #[test]
    fn invalid_values_name_the_flag_and_the_choices() {
        for (flag, bad, choice) in [
            ("--present-mode", "vsync", "auto-no-vsync"),
            ("--tick-source", "frame", "timer, vsync"),
            ("--timer", "fast", "default, precise"),
            ("--scale-filter", "cubic", "nearest, linear"),
            ("--integer-scale", "maybe", "on, off"),
        ] {
            let error = parse(&[flag, bad]).unwrap_err();
            assert!(error.starts_with(flag), "{error}");
            assert!(
                error.contains(&format!("\"{bad}\"")) && error.contains(choice),
                "{error}"
            );
        }
    }

    #[test]
    fn a_flag_without_its_value_or_an_unknown_option_is_an_error() {
        for flag in [
            "--present-mode",
            "--frame-latency",
            "--tick-source",
            "--timer",
            "--spin-ms",
            "--scale-filter",
            "--integer-scale",
            "--pacing-log",
            "--game-passphrase",
            "--keys-file",
            "--gpu-power",
        ] {
            let error = parse(&[flag]).unwrap_err();
            assert!(error.contains(flag) && error.contains("needs"), "{error}");
        }
        let error = parse(&["--turbo"]).unwrap_err();
        assert!(
            error.contains("unknown option") && error.contains("--turbo"),
            "{error}"
        );
        assert!(
            parse(&["Game", "Other"])
                .unwrap_err()
                .contains("unexpected argument")
        );
    }

    #[test]
    fn the_environment_supplies_what_the_flags_leave_out() {
        let command = parse_with(
            &[],
            &[
                ("EASYWOLF_PRESENT_MODE", "mailbox"),
                ("EASYWOLF_FRAME_LATENCY", "1"),
                ("EASYWOLF_TICK_SOURCE", "vsync"),
                ("EASYWOLF_TIMER", "precise"),
                ("EASYWOLF_SPIN_MS", "2"),
                ("EASYWOLF_SCALE_FILTER", "linear"),
                ("EASYWOLF_INTEGER_SCALE", "on"),
                ("EASYWOLF_SHARP_TEXT", "off"),
                ("EASYWOLF_HOST_LOCALE", "en"),
                ("EASYWOLF_PACING_LOG", "run.csv"),
                ("EASYWOLF_RENDERER", "software"),
                ("EASYWOLF_GPU_POWER", "high"),
                ("EASYWOLF_GAME_PASSPHRASE", "ff"),
                ("EASYWOLF_KEYS_FILE", "keys.toml"),
            ],
        )
        .unwrap();
        assert_eq!(
            command.pacing,
            PacingOptions {
                renderer: RendererChoice::Software,
                gpu_power: GpuPower::High,
                present_mode: PresentModeChoice::Mailbox,
                frame_latency: 1,
                tick_source: TickSource::Vsync,
                timer: Some(TimerMode::Precise),
                spin_ms: Some(2),
                scale_filter: ScaleFilter::Linear,
                integer_scale: true,
                sharp_text: false,
                pacing_log: Some(PathBuf::from("run.csv")),
                host_locale: wolf_core::HostLocale::English,
            }
        );
        assert_eq!(command.game_passphrase.as_deref(), Some("ff"));
        assert_eq!(command.keys_file, Some(PathBuf::from("keys.toml")));
    }

    #[test]
    fn a_flag_beats_its_environment_variable() {
        let command = parse_with(
            &[
                "--present-mode",
                "fifo",
                "--frame-latency=3",
                "--pacing-log",
                "a.csv",
            ],
            &[
                ("EASYWOLF_PRESENT_MODE", "mailbox"),
                ("EASYWOLF_FRAME_LATENCY", "1"),
                ("EASYWOLF_PACING_LOG", "b.csv"),
            ],
        )
        .unwrap();
        assert_eq!(command.pacing.present_mode, PresentModeChoice::Fifo);
        assert_eq!(command.pacing.frame_latency, 3);
        assert_eq!(command.pacing.pacing_log, Some(PathBuf::from("a.csv")));
    }

    #[test]
    fn an_invalid_environment_value_is_an_error_that_names_the_variable() {
        let error = parse_with(&[], &[("EASYWOLF_PRESENT_MODE", "bogus")]).unwrap_err();
        assert!(error.starts_with("EASYWOLF_PRESENT_MODE"), "{error}");
        let error = parse_with(&[], &[("EASYWOLF_FRAME_LATENCY", "9")]).unwrap_err();
        assert!(error.starts_with("EASYWOLF_FRAME_LATENCY"), "{error}");
        // A flag that overrides it makes the bad variable moot.
        assert!(
            parse_with(
                &["--present-mode", "fifo"],
                &[("EASYWOLF_PRESENT_MODE", "bogus")]
            )
            .is_ok()
        );
    }

    #[test]
    fn an_empty_environment_variable_is_unset() {
        let command = parse_with(
            &[],
            &[("EASYWOLF_PRESENT_MODE", ""), ("EASYWOLF_PACING_LOG", "  ")],
        )
        .unwrap();
        assert_eq!(command.pacing, PacingOptions::default());
    }

    #[test]
    fn the_last_occurrence_of_a_flag_wins() {
        assert_eq!(
            pacing(&["--present-mode", "fifo", "--present-mode", "mailbox"]).present_mode,
            PresentModeChoice::Mailbox
        );
    }

    #[test]
    fn help_is_a_flag_and_needs_no_game() {
        assert!(parse(&["--help"]).unwrap().help);
        assert!(parse(&["-h"]).unwrap().help);
        assert!(!parse(&["Game"]).unwrap().help);
    }

    #[test]
    fn the_help_lists_every_flag_its_variable_and_its_default() {
        let help = help_text();
        for flag in FLAGS {
            assert!(help.contains(flag.name), "{} missing\n{help}", flag.name);
            assert!(help.contains(flag.env), "{} missing\n{help}", flag.env);
        }
        assert!(FLAGS.len() >= 9);
        assert!(help.contains("--help"));
        assert!(help.contains("Usage:"));
        for mode in PresentModeChoice::CHOICES {
            assert!(help.contains(mode.0), "{}", mode.0);
        }
        assert!(help.contains("default"), "{help}");
    }

    #[test]
    fn the_help_wraps_its_lines() {
        let help = help_text();
        assert!(help.lines().all(|line| line.len() <= 96), "{help}");
        assert_eq!(wrap("one two three", 7, "> "), "> one two\n> three\n");
        assert_eq!(wrap("", 7, "> "), "");
    }

    #[test]
    fn the_game_and_the_game_passphrase_parse_as_before() {
        let command = |game: Option<&str>, key: Option<&str>| {
            (game.map(PathBuf::from), key.map(str::to_owned))
        };
        let read = |args: &[&str], env: Option<&str>| {
            let env: Vec<(&str, &str)> =
                env.map(|k| (GAME_PASSPHRASE_ENV, k)).into_iter().collect();
            parse_with(args, &env).map(|c| (c.game, c.game_passphrase))
        };
        assert_eq!(read(&[], None), Ok(command(None, None)));
        assert_eq!(read(&["Game"], None), Ok(command(Some("Game"), None)));
        assert_eq!(
            read(&["--game-passphrase", "4a6f", "Game"], None),
            Ok(command(Some("Game"), Some("4a6f")))
        );
        assert_eq!(
            read(&["Game", "--game-passphrase=4a6f"], Some("ff")),
            Ok(command(Some("Game"), Some("4a6f"))),
            "the flag wins over the environment"
        );
        assert_eq!(
            read(&["Game"], Some("ff")),
            Ok(command(Some("Game"), Some("ff")))
        );
        assert_eq!(read(&["Game"], Some("  ")), Ok(command(Some("Game"), None)));
        assert!(read(&["--game-passphrase"], None).is_err());
        assert!(read(&["A", "B"], None).is_err());
    }

    #[test]
    fn the_keys_file_comes_from_the_flag_or_the_variable() {
        let read = |args: &[&str], env: &[(&str, &str)]| {
            parse_with(args, env).map(|command| command.keys_file)
        };
        assert_eq!(read(&[], &[]), Ok(None));
        assert_eq!(
            read(&["--keys-file", "a.toml"], &[]),
            Ok(Some(PathBuf::from("a.toml")))
        );
        assert_eq!(
            read(&["--keys-file=a.toml", "Game"], &[]),
            Ok(Some(PathBuf::from("a.toml")))
        );
        assert_eq!(
            read(&[], &[("EASYWOLF_KEYS_FILE", "b.toml")]),
            Ok(Some(PathBuf::from("b.toml")))
        );
        assert_eq!(
            read(
                &["--keys-file", "a.toml"],
                &[("EASYWOLF_KEYS_FILE", "b.toml")]
            ),
            Ok(Some(PathBuf::from("a.toml"))),
            "the flag wins over the environment"
        );
        assert_eq!(read(&[], &[("EASYWOLF_KEYS_FILE", " ")]), Ok(None));
        assert!(read(&["--keys-file"], &[]).is_err());
    }
}
