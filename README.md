<p align="center">
  <img src="brand/capy-logo-gradient.svg" alt="" width="96" height="96">
</p>

<h1 align="center">Capy</h1>

<p align="center">Peer-to-peer meeting rooms for your desktop, with your calls' notes and transcripts made on your own computer.</p>

<p align="center">
  <img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue">
  <img alt="Status: beta" src="https://img.shields.io/badge/status-beta-orange">
  <img alt="macOS, Windows and Linux" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-lightgrey">
</p>

<p align="center">
  <img src=".github/readme/hero.png" alt="A video call in Capy: three people on the stage, the live transcript beside them, and Decision and Task in the call bar" width="820">
</p>

## Why Capy

- **Rooms built around calls.** Voice and video calls for standups, 1:1s, interviews and retros, with the agenda, shared notes and a whiteboard in the call.
- **Your rooms and your company's.** With Capy Enterprise, your organization's rooms sit in the same list as your own, in the same app.
- **Huddles and Q&A.** Start a huddle that rings nobody, and open a Q&A in a call where people vote the questions up.
- **Clear sound.** Noise suppression on your computer, a global mute shortcut, push-to-talk and audio-only calls, and a small call window that floats over your work.
- **Hybrid rooms.** One computer in a meeting room names the voices of the people around it in the transcript.
- **Status and contacts.** An emoji and a line of text that clear themselves, "In a meeting" while you are in a call, and contacts you message once they accept.
- **Notes made on your device.** A transcript by speaker, the minutes, decisions and action items, written on your own computer with [QVAC](https://github.com/tetherto/qvac), never by a cloud service. Your own private notes from the call stay on your computer, with points from the transcript under each line, and go to the shared notes only if you share them. Each room keeps its own names and terms for the transcript, and you can fix a line or rename a speaker. Capy can read messages and notes aloud.
- **Secure rooms.** For 2 to 16 people: they keep nothing but their chat and are erased when the call ends.
- **Peer to peer.** Rooms, messages and files go straight between the people in them, end-to-end encrypted.
- **Memory for your AI tools.** Share a room with an AI tool on your computer, such as Claude Code, and it can read its notes, decisions and tasks, never write ([docs/ai-tools.md](docs/ai-tools.md)).
- **No accounts, no servers that can read them.** You sign in with 24 words that stay on your device.

## Platforms

| System              | Package                                              | Version | Status     |
| ------------------- | ---------------------------------------------------- | ------- | ---------- |
| macOS 13 or later   | `.dmg` for Apple silicon and Intel                   | 1.2.2   | Beta       |
| Windows 10 or later | `.msix` (x64)                                        | 1.2.2   | Test build |
| Linux               | Snap Store, AppImage, `.deb`, `.rpm` (x64 and ARM64) | 1.2.2   | Test build |

Capy for iPhone and Android is [capy-mobile](https://github.com/ciranda-dev/capy-mobile). Add your Apple Watch from the Mac (or from the phone); it then works on its own, with no iPhone nearby.

## Install

Download Capy for your system from [capy.ciranda.dev/downloads](https://capy.ciranda.dev/downloads), which also has the steps for each one, or from the [releases](https://github.com/ciranda-dev/capy/releases). On Linux, Capy is on the Snap Store's beta channel:

```sh
sudo snap install capy --beta
```

The `.deb` and the `.rpm` install with your package manager (`sudo apt install ./Capy-linux-x64.deb`, `sudo dnf install ./Capy-linux-x64.rpm`, or `arm64` in place of `x64`). Moving from the AppImage, delete `~/Applications/Capy.AppImage`, `~/.local/share/applications/capy.desktop` and `~/.local/share/icons/hicolor/*/apps/capy.png` first, or the app menu keeps opening the AppImage.

Capy updates itself over the peer-to-peer network; the Snap Store updates the snap, and a newer `.deb` or `.rpm` updates the copy installed from one. To build it yourself, see [Build from source](#build-from-source).

## How it fits

| Repository                                                              | What it is                                                                                          |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **capy** (this one)                                                     | The desktop app for macOS, Windows and Linux (Electron)                                             |
| [capy-mobile](https://github.com/ciranda-dev/capy-mobile)               | The phone app for iPhone and Android (Expo, React Native)                                           |
| [capy-watch](https://github.com/ciranda-dev/capy-watch)                 | The Apple Watch app, on Bare                                                                        |
| [capy-worker](https://github.com/ciranda-dev/capy-worker)               | The Pear-end every app runs: rooms, calls, files, devices and the on-device AI                      |
| [capy-watch-gateway](https://github.com/ciranda-dev/capy-watch-gateway) | The relay that carries a watch to the peer-to-peer network over HTTP, without custody               |
| [capy-kit](https://github.com/ciranda-dev/capy-kit)                     | A company's own servers for Capy: blind relay, blind peer, bootstrap nodes, watch and push gateways |

Capy Enterprise (organizations, roles, seats and licenses for a company) is a commercial extension of capy-worker, made by Ciranda: [capy.ciranda.dev/enterprise](https://capy.ciranda.dev/enterprise).

## Build from source

```sh
npm install
npm start         # the app in development, with updates off
npm test          # unit tests: Node with coverage, then Bare
npm run make      # the installers in out/make/
```

You need Node.js with npm. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest, and [STRUCTURE.md](STRUCTURE.md) says where the code lives.

## Project

|                                                                                        |                                                                                   |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [Changelog](https://capy.ciranda.dev/changelog)                                        | What changed in each version                                                      |
| [CONTRIBUTING.md](CONTRIBUTING.md)                                                     | How to build, test and send a pull request                                        |
| [STRUCTURE.md](STRUCTURE.md)                                                           | Where the code lives                                                              |
| [docs/ai-tools.md](docs/ai-tools.md)                                                   | Let an AI tool on your computer read the rooms you share with it                  |
| [SECURITY.md](SECURITY.md)                                                             | How to report a vulnerability, privately, and how Capy is built to resist attacks |
| [SUPPORT.md](SUPPORT.md)                                                               | Questions, bugs and feature requests                                              |
| [Code of Conduct](https://github.com/ciranda-dev/.github/blob/main/CODE_OF_CONDUCT.md) | How we treat each other                                                           |

Built by [Ciranda](https://ciranda.dev) on Holepunch's [Pear](https://pears.com) stack (Bare, Hyperswarm, Autobase), with [Electron](https://www.electronjs.org).

<a href="https://github.com/tetherto/qvac"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/tetherto/qvac/refs/heads/main/docs/branding/qvac-badge-inline-green-dark.svg" /><img alt="Built with QVAC" src="https://raw.githubusercontent.com/tetherto/qvac/refs/heads/main/docs/branding/qvac-badge-inline-green-light.svg" /></picture></a>

## Help

For help or a question, write to support@ciranda.dev. In Capy, **Settings → Help & feedback** sends a report straight to the team. For a bug or an idea, open an [issue](https://github.com/ciranda-dev/capy/issues), or talk to us in the [beta group on Keet](https://keet.io/chat/#gfoorrxeerrmedak9prhmx8ft6s97xxczutaymcaxftrikgm88rnkp8zz86enxt3hhzbk8jwrox6j4aiccr5m3m6n3bcc88q6j475kq1nfw7fzewtzckujj6uxhc74j4kn4wzsfg6eoyhpwcdgtdrxs4wcor1yedwm74yuqa7ktxzenpy17kf67yjwzz4ya). For a security problem, see [SECURITY.md](SECURITY.md); for a privacy question, write to privacy@ciranda.dev; for Capy Enterprise, a license or a quote, write to hello@ciranda.dev.

## License

[AGPL-3.0-only](LICENSE). Third-party code keeps its own license: every package lists what it ships in
`THIRD-PARTY-NOTICES.txt` and in **Settings → About → Open-source licenses** (written by `scripts/notices.js` from
`node_modules` and [`scripts/notices/`](scripts/notices/)), and `renderer/vendor/backdrop/` carries its own Apache-2.0
`LICENSE`. Capy started from Holepunch's hello-pear-electron template, under the ISC License ([NOTICE](NOTICE)). The
Capy and Myna names and logos are Ciranda's ([TRADEMARKS.md](TRADEMARKS.md)): a fork must use its own. Contributions are
accepted under the [CLA](CLA.md).

Capy Enterprise is available under a commercial license from Ciranda: https://capy.ciranda.dev/enterprise
