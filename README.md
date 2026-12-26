<div align="center">
  <img src="app/favicon.svg" width="72" height="72" alt="">
  <h1>DestructWar Process Manager</h1>
  <p>Live Windows process list with search, CPU and memory usage, and guarded closing of nonessential apps.</p>
  <p><a href="https://github.com/DestructWar/destructwar-process-manager/releases/latest"><strong>Download for Windows</strong></a> &nbsp;|&nbsp; <a href="#use">How to use it</a> &nbsp;|&nbsp; <a href="CHANGELOG.md">Changelog</a></p>
</div>

![Programs with their processes and usage](docs/screenshots/overview.png)

## What it does

| | |
|---|---|
| **Live list** | Processor use, private memory, threads and start time, grouped by program |
| **Search and filter** | By name, company or process ID, and by apps, background or protected |
| **Close safely** | Apps are asked to close first, so they can save your work |
| **End process** | For programs that do not respond, after a clear warning |
| **Protection** | Windows, services and security software cannot be closed from here |

## Install

Requires Windows 10 or 11, 64 bit.

**Installer.** Download the setup file from [Releases](https://github.com/DestructWar/destructwar-process-manager/releases/latest). It installs for your account only and needs no administrator rights. The file is not code signed, so Windows SmartScreen warns about an unknown publisher. Compare its SHA-256 with `SHA256SUMS.txt` from the same release before you continue:

```powershell
Get-FileHash .\destructwar-process-manager-setup-1.0.0.exe
```

**From source.** With [Node.js](https://nodejs.org) 22 or newer. The tool itself has no dependencies, so `npm install` is not needed:

```sh
git clone https://github.com/DestructWar/destructwar-process-manager.git
cd destructwar-process-manager
npm start
```

The interface opens in your browser. `npm run sample` starts it with generated data, which is what the screenshots show.

## Use

1. Sort by processor or memory to find what is busy.
2. Select a program to see its processes, file and recent load.
3. Press **Close app**. Use **End process** only when that does not work.

## Good to know

- A process is protected when it is part of Windows, runs as a service, is critical to the system, belongs to another account, comes from a known security vendor, or runs this tool.
- Protection is decided again at the moment of closing. The start time is compared too, so a reused process ID can never hit the wrong program.

## Limits

- Protected programs have to be managed with Windows itself. There is no switch to turn protection off.
- Security software is recognized by its folder and publisher. An unknown vendor may not be recognized.
- The tool runs without administrator rights, so programs started as administrator cannot be closed.

## Privacy

Everything stays on your PC. There is no telemetry, update check or account. The interface talks to a small server that listens on this computer only and requires a random key for each session. Details are in [SECURITY.md](SECURITY.md).

## Development

```sh
npm install        # type checker and Electron, for development only
npm test           # unit, service and browser tests, need Chrome or Edge
npm run typecheck
npm run desktop    # the desktop window
npm run package    # the installer, written to release/
```

| Folder | Content |
|---|---|
| `app` | Interface, plain ES modules without a build step |
| `server` | Local server. `native.cs` holds every call into Windows |
| `desktop` | Electron window around the same server |
| `test` | Automated tests |

## License

[MIT](LICENSE). The bundled Onest and JetBrains Mono fonts are under the [SIL Open Font License](app/ds/fonts).
