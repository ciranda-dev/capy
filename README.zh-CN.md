<p align="center">
  <img src="brand/capy-logo-gradient.svg" alt="" width="96" height="96">
</p>

<h1 align="center">Capy</h1>

<p align="center"><a href="README.md">English</a> · <b>简体中文</b></p>

<p align="center">适用于桌面的点对点会议房间，通话的笔记和文字记录都在你自己的电脑上生成。</p>

<p align="center">
  <img alt="许可证：AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue">
  <img alt="状态：Beta" src="https://img.shields.io/badge/status-beta-orange">
  <img alt="macOS、Windows 和 Linux" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-lightgrey">
</p>

<p align="center">
  <img src=".github/readme/hero.png" alt="Capy 中的一场视频通话：三个人在主画面上，旁边是实时文字记录，通话栏中有“决定”和“任务”" width="820">
</p>

## 为什么选择 Capy

- **围绕通话打造的房间。** 用语音和视频通话开站会、一对一会议、面试和复盘会，通话中就有议程、共享笔记和白板。
- **你的房间和公司的房间。** 使用 Capy Enterprise 时，组织的房间和你自己的房间在同一个列表、同一个应用里。
- **快聊和问答。** 发起不向任何人响铃的快聊，还可以在通话中开启问答，让大家投票把问题顶上去。
- **清晰的声音。** 在你的电脑上降噪，提供全局静音快捷键、按键说话和纯语音通话，还有一个浮在工作窗口上方的通话小窗。
- **混合房间。** 会议室里的一台电脑可以在文字记录中标出周围各人声音对应的姓名。
- **状态和联系人。** 可以设置到时自动清除的表情和一行文字；通话时显示“会议中”；联系人接受后，你就能给对方发消息。
- **在你的设备上生成笔记。** 按发言人整理的文字记录、会议纪要、决定和任务，都由 [QVAC](https://github.com/tetherto/qvac) 在你自己的电脑上写成，绝不经由云服务。你在通话中记的私人笔记保存在你的电脑上，每一行下面附有文字记录中的要点，只有你选择分享时，它们才会进入共享笔记。每个房间为文字记录保留自己的人名和术语，你可以修改某一行或重命名发言人。Capy 还能朗读消息和笔记。
- **安全房间。** 适合 2 到 16 人：除聊天外不保留任何内容，通话结束时即被抹除。
- **点对点。** 房间、消息和文件直接在房间成员之间传输，端到端加密。
- **为你的 AI 工具提供记忆。** 把房间分享给你电脑上的 AI 工具（例如 Claude Code），它就能读取房间的笔记、决定和任务，但绝不能写入（[docs/ai-tools.md](docs/ai-tools.md)）。
- **没有账号，也没有能读取房间的服务器。** 你用 24 个单词登录，这些单词保留在你的设备上。
- **你的语言。** English、Português、Español、العربية、简体中文、Français、Italiano、Deutsch、Nederlands、Polski、Русский、Українська、Türkçe、日本語、한국어 和 हिन्दी。

## 平台

| 系统                  | 安装包                               | 版本  | 状态     |
| --------------------- | ------------------------------------ | ----- | -------- |
| macOS 13 或更高版本   | 适用于 Apple 芯片和 Intel 的 `.dmg`  | 1.2.3 | Beta     |
| Windows 10 或更高版本 | `.msix`（x64）                       | 1.2.3 | 测试版本 |
| Linux                 | Snap Store、AppImage（x64 和 ARM64） | 1.2.3 | 测试版本 |

适用于 iPhone 和 Android 的 Capy 是 [capy-mobile](https://github.com/ciranda-dev/capy-mobile)。从 Mac（或手机）添加你的 Apple Watch 后，手表即可独立使用，附近无需 iPhone。

## 安装

从 [capy.ciranda.dev/downloads](https://capy.ciranda.dev/downloads) 下载适用于你系统的 Capy（该页面还有各系统的安装步骤），也可以从 [releases](https://github.com/ciranda-dev/capy/releases) 下载。在 Linux 上，Capy 发布在 Snap Store 的 beta 频道：

```sh
sudo snap install capy --beta
```

如果同一网络中的两台设备无法连接，可能是防火墙阻挡了它们。Windows 安装程序会自动在 Windows 防火墙中放行 Capy；如果这样还不够，或者你使用的是 macOS 或 Linux，请按照[让 Capy 通过防火墙](https://capy.ciranda.dev/firewall)中的说明操作。

Capy 通过点对点网络自行更新；snap 版本由 Snap Store 更新。如需自行构建，请参阅[从源代码构建](#从源代码构建)。

## 各部分如何配合

| 仓库                                                                    | 说明                                                                   |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **capy**（本仓库）                                                      | 适用于 macOS、Windows 和 Linux 的桌面应用（Electron）                  |
| [capy-mobile](https://github.com/ciranda-dev/capy-mobile)               | 适用于 iPhone 和 Android 的手机应用（Expo、React Native）              |
| [capy-watch](https://github.com/ciranda-dev/capy-watch)                 | Apple Watch 应用，基于 Bare                                            |
| [capy-worker](https://github.com/ciranda-dev/capy-worker)               | 每个应用都运行的 Pear-end：房间、通话、文件、设备和设备端 AI           |
| [capy-watch-gateway](https://github.com/ciranda-dev/capy-watch-gateway) | 通过 HTTP 将手表接入点对点网络的中继，不做任何托管                     |
| [capy-kit](https://github.com/ciranda-dev/capy-kit)                     | 公司为 Capy 自建的服务器：盲中继、盲节点、引导节点、手表网关和推送网关 |

Capy Enterprise（面向公司的组织、角色、席位和许可证）是 capy-worker 的商业扩展，由 Ciranda 开发：[capy.ciranda.dev/enterprise](https://capy.ciranda.dev/enterprise)。

## 从源代码构建

```sh
npm install
npm start         # 以开发模式运行应用，更新已关闭
npm test          # 单元测试：先用 Node（含覆盖率），再用 Bare
npm run make      # 安装包生成在 out/make/ 中
```

你需要 Node.js 和 npm。其余内容见 [CONTRIBUTING.md](CONTRIBUTING.md)，代码的位置见 [STRUCTURE.md](STRUCTURE.md)。

## 项目

|                                                                                 |                                                  |
| ------------------------------------------------------------------------------- | ------------------------------------------------ |
| [更新日志](https://capy.ciranda.dev/changelog)                                  | 每个版本的变化                                   |
| [CONTRIBUTING.md](CONTRIBUTING.md)                                              | 如何构建、测试和提交 pull request                |
| [STRUCTURE.md](STRUCTURE.md)                                                    | 代码的位置                                       |
| [docs/ai-tools.md](docs/ai-tools.md)                                            | 让你电脑上的 AI 工具读取你分享给它的房间         |
| [SECURITY.md](SECURITY.md)                                                      | 如何私下报告漏洞，以及 Capy 在设计上如何抵御攻击 |
| [SUPPORT.md](SUPPORT.md)                                                        | 提问、报告错误和功能请求                         |
| [行为准则](https://github.com/ciranda-dev/.github/blob/main/CODE_OF_CONDUCT.md) | 我们如何彼此相待                                 |

由 [Ciranda](https://ciranda.dev) 基于 Holepunch 的 [Pear](https://pears.com) 技术栈（Bare、Hyperswarm、Autobase）和 [Electron](https://www.electronjs.org) 构建。

<a href="https://github.com/tetherto/qvac"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/tetherto/qvac/refs/heads/main/docs/branding/qvac-badge-inline-green-dark.svg" /><img alt="使用 QVAC 构建" src="https://raw.githubusercontent.com/tetherto/qvac/refs/heads/main/docs/branding/qvac-badge-inline-green-light.svg" /></picture></a>

## 帮助

如需帮助或有疑问，请发邮件至 support@ciranda.dev。在 Capy 中，通过**设置 → 帮助与反馈**可以直接向团队发送报告。如果发现错误或有想法，请提交 [issue](https://github.com/ciranda-dev/capy/issues)，或者到 [Keet 上的 beta 群组](https://keet.io/chat/#gfoorrxeerrmedak9prhmx8ft6s97xxczutaymcaxftrikgm88rnkp8zz86enxt3hhzbk8jwrox6j4aiccr5m3m6n3bcc88q6j475kq1nfw7fzewtzckujj6uxhc74j4kn4wzsfg6eoyhpwcdgtdrxs4wcor1yedwm74yuqa7ktxzenpy17kf67yjwzz4ya)和我们交流。安全问题请参阅 [SECURITY.md](SECURITY.md)；隐私问题请发邮件至 privacy@ciranda.dev；有关 Capy Enterprise、许可证或报价，请发邮件至 hello@ciranda.dev。

## 许可证

[AGPL-3.0-only](LICENSE)。第三方代码保留各自的许可证：每个安装包都在 `THIRD-PARTY-NOTICES.txt` 和**设置 → 关于 → 开源许可证**中列出其包含的内容（由 `scripts/notices.js` 根据 `node_modules` 和 [`scripts/notices/`](scripts/notices/) 生成），`renderer/vendor/backdrop/` 附有自己的 Apache-2.0 `LICENSE`。Capy 起步于 Holepunch 的 hello-pear-electron 模板，该模板采用 ISC 许可证（[NOTICE](NOTICE)）。Capy 和 Myna 的名称及徽标归 Ciranda 所有（[TRADEMARKS.md](TRADEMARKS.md)）：分叉项目必须使用自己的名称和徽标。贡献内容须依据 [CLA](CLA.md) 接受。

Capy Enterprise 可从 Ciranda 获得商业许可证：https://capy.ciranda.dev/enterprise
