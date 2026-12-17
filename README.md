# dsh-pin-top

**Always on top** for the DeepSeek Harness desktop window. A pin button appears in the window caption row, immediately left of **Minimize**. Click it once and the Harness window stays above every other normal application window — browser, editor, chat, terminal — while you work in them. Click it again and the window returns to the ordinary stacking order.

[![A Harness window pinned above another application window](docs/preview.svg)](docs/preview.svg)

## Why

Harness runs as an ordinary desktop window. The moment you switch to a browser or an editor, that window covers Harness, and checking the session again costs a click and an alt-tab. Pinning keeps the session in sight while you drive other applications.

This is *window pinning* (Always on Top / `TopMost` / 总在最前), not "lock the highest layer" and not "float above the browser only": it applies to all normal windows, and it deliberately does **not** try to outrank other topmost windows, the UAC secure desktop, or Task Manager.

## Requirements

- Windows 10 or 11.
- The DSH desktop app. The plugin reaches the Win32 API through the `koffi` FFI build that already ships inside DSH (`resources/app.asar.unpacked/dsh/node_modules/koffi`); nothing is downloaded and no native code is compiled.
- A **custom-drawn caption row**. The button is rendered by the Web layer into the window's caption band at `var(--dsh-windows-titlebar-height)`, so it only appears when the app runs its own title bar. With the system title bar the plugin stays loaded but draws nothing.

## Install

From a release tarball (recommended — this is the same way other DSH plugins ship):

```text
https://github.com/wr229/dsh-pin-top/releases/download/v1.0.1/dsh-pin-top-1.0.1.tgz
```

Swap `v1.0.1` for any later tag in [Releases](../../releases); each tag carries its own packed tarball.

Add that URL in **Plugins → Install** (plugin manager), or install the package by name after it is published to a registry. For a local checkout, point the installer at the directory instead; the installer links the folder and picks up edits on restart.

A newly installed bundle activates through HMR, so the pin button normally appears without restarting the app. Replacing an already-installed package needs one restart to load the new JavaScript generation.

## Usage

| Action | Result |
| --- | --- |
| Hover the pin | Tooltip `窗口置顶` (off) or `取消窗口置顶` (on) |
| Click the pin | Toggles `WS_EX_TOPMOST` on the app window; the filled blue pin marks the pinned state |
| Click another app | That app activates normally — it simply no longer covers Harness while pinned |

The state is per session and starts **off**, so the app never covers dialogs or the installer on startup. Maximize, restore, dragging between monitors, and DPI changes preserve the state; toggling does not move, resize, or flicker the window. Focus, minimize, maximize, restore, and close keep their normal behavior.

## How it works

Two halves, one small contract:

- **Host half** (`index.js`) — a Cordis plugin. It finds the app window with `FindWindowW` on the Electron window class, loads `koffi` from the DSH installation, binds `SetWindowPos` / `GetWindowLongPtrW` / `SetWindowLongPtrW`, and flips `WS_EX_TOPMOST`. It reports the truth back by reading `WS_EX_TOPMOST` from the window, not by trusting the toggle.
- **Client half** (`client.js`) — a Web plugin that registers an overlay into the `shell.overlay` slot and draws the button in the caption row.
- **Transport** — same-origin HTTP routes served by the host half, which is why no IPC channel, preload patch, or CORS exception is needed:

| Route | Method | Purpose |
| --- | --- | --- |
| `/dsh-pin-top/state` | GET | `{ ok, available, pinned, title, size, level }` read from the live window |
| `/dsh-pin-top/set` | POST | `{ pinned: boolean }` → applies and reports the new state |
| `/dsh-pin-top/toggle` | POST | Flips the current state |

If the window cannot be found or `koffi` cannot be loaded, `available` is `false`, the button hides itself, and the app keeps working.

## Diagnostics

`DSH_PIN_TOP_KOFFI` overrides the `koffi` search path (separate several candidates with `;`). A successful load logs the resolved path to the DSH log. The `state` route is the ground truth for "is the window actually topmost right now".

## Not included

Outranking other topmost windows; covering UAC, the secure desktop, or Task Manager; changing other applications' z-order; auto-pinning Harness sub-windows; global hotkeys; a persisted on/off preference.

## Uninstall

Remove the bundle in **Plugins**. Nothing is written outside the profile, no registry keys, no startup entries.

## 中文说明

**窗口置顶**（Always on Top / 总在最前）：标题栏最小化按钮左边多一个图钉按钮。点一下，Harness 窗口就压在所有普通应用窗口之上——浏览器、编辑器、聊天工具都盖不住它；再点一下恢复普通层级。

- 状态只存在于本次运行，**启动时默认不置顶**；最大化、还原、跨显示器拖动、DPI 缩放后状态都保持；切换时不闪烁、不跳位、不改尺寸；焦点、最小化、最大化、还原、关闭全部照常。
- 不覆盖其他同样置顶的窗口，也不覆盖 UAC、安全桌面、任务管理器。
- 后台半用 `koffi` 调用 Win32 `SetWindowPos` 翻 `WS_EX_TOPMOST`，并从窗口本身读回状态，不是按钮自己说了算；前台半把按钮画进自绘标题栏。两半通过同源 HTTP 路由通信，所以不用改 preload、不用开 IPC 通道。
- 依赖 DSH 自带的那份 `koffi`，不下载、不编译任何东西；找不到窗口或加载失败时按钮自动隐藏，不影响本体。

## Credits / 致谢

- **DeepSeek** — the plugin was designed, written and published in a pairing session with DeepSeek (AI coding assistant). 本插件的需求梳理、源码编写、打包与发布由 wr229 与 DeepSeek（AI 编程助手）协作完成。

## License

MIT
