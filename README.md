# dsh-pin-top

**Always on top** for the DeepSeek Harness desktop window. A pin button appears in the window caption row, immediately left of **Minimize**. Click it once and the Harness window stays above every other normal application window 鈥?browser, editor, chat, terminal 鈥?while you work in them. Click it again and the window returns to the ordinary stacking order.

[![A Harness window pinned above another application window](docs/preview.svg)](docs/preview.svg)

## Why

Harness runs as an ordinary desktop window. The moment you switch to a browser or an editor, that window covers Harness, and checking the session again costs a click and an alt-tab. Pinning keeps the session in sight while you drive other applications.

This is *window pinning* (Always on Top / `TopMost` / 鎬诲湪鏈€鍓?, not "lock the highest layer" and not "float above the browser only": it applies to all normal windows, and it deliberately does **not** try to outrank other topmost windows, the UAC secure desktop, or Task Manager.

## Requirements

- Windows 10 or 11.
- The DSH desktop app. The plugin reaches the Win32 API through the `koffi` FFI build that already ships inside DSH (`resources/app.asar.unpacked/dsh/node_modules/koffi`); nothing is downloaded and no native code is compiled.
- A **custom-drawn caption row**. The button is rendered by the Web layer into the window's caption band at `var(--dsh-windows-titlebar-height)`, so it only appears when the app runs its own title bar. With the system title bar the plugin stays loaded but draws nothing.

## Install

From a release tarball (recommended 鈥?this is the same way other DSH plugins ship):

```text
https://github.com/wr229/dsh-pin-top/releases/download/v1.0.1/dsh-pin-top-1.0.1.tgz
```

Swap `v1.0.1` for any later tag in [Releases](../../releases); each tag carries its own packed tarball.

Add that URL in **Plugins 鈫?Install** (plugin manager), or install the package by name after it is published to a registry. For a local checkout, point the installer at the directory instead; the installer links the folder and picks up edits on restart.

A newly installed bundle activates through HMR, so the pin button normally appears without restarting the app. Replacing an already-installed package needs one restart to load the new JavaScript generation.

## Usage

| Action | Result |
| --- | --- |
| Hover the pin | Tooltip `绐楀彛缃《` (off) or `鍙栨秷绐楀彛缃《` (on) |
| Click the pin | Toggles `WS_EX_TOPMOST` on the app window; the filled blue pin marks the pinned state |
| Click another app | That app activates normally 鈥?it simply no longer covers Harness while pinned |

The state is per session and starts **off**, so the app never covers dialogs or the installer on startup. Maximize, restore, dragging between monitors, and DPI changes preserve the state; toggling does not move, resize, or flicker the window. Focus, minimize, maximize, restore, and close keep their normal behavior.

## How it works

Two halves, one small contract:

- **Host half** (`index.js`) 鈥?a Cordis plugin. It finds the app window with `FindWindowW` on the Electron window class, loads `koffi` from the DSH installation, binds `SetWindowPos` / `GetWindowLongPtrW` / `SetWindowLongPtrW`, and flips `WS_EX_TOPMOST`. It reports the truth back by reading `WS_EX_TOPMOST` from the window, not by trusting the toggle.
- **Client half** (`client.js`) 鈥?a Web plugin that registers an overlay into the `shell.overlay` slot and draws the button in the caption row.
- **Transport** 鈥?same-origin HTTP routes served by the host half, which is why no IPC channel, preload patch, or CORS exception is needed:

| Route | Method | Purpose |
| --- | --- | --- |
| `/dsh-pin-top/state` | GET | `{ ok, available, pinned, title, size, level }` read from the live window |
| `/dsh-pin-top/set` | POST | `{ pinned: boolean }` 鈫?applies and reports the new state |
| `/dsh-pin-top/toggle` | POST | Flips the current state |

If the window cannot be found or `koffi` cannot be loaded, `available` is `false`, the button hides itself, and the app keeps working.

## Diagnostics

`DSH_PIN_TOP_KOFFI` overrides the `koffi` search path (separate several candidates with `;`). A successful load logs the resolved path to the DSH log. The `state` route is the ground truth for "is the window actually topmost right now".

## Not included

Outranking other topmost windows; covering UAC, the secure desktop, or Task Manager; changing other applications' z-order; auto-pinning Harness sub-windows; global hotkeys; a persisted on/off preference.

## Uninstall

Remove the bundle in **Plugins**. Nothing is written outside the profile, no registry keys, no startup entries.

## 涓枃璇存槑

**绐楀彛缃《**锛圓lways on Top / 鎬诲湪鏈€鍓嶏級锛氭爣棰樻爮鏈€灏忓寲鎸夐挳宸﹁竟澶氫竴涓浘閽夋寜閽€傜偣涓€涓嬶紝Harness 绐楀彛灏卞帇鍦ㄦ墍鏈夋櫘閫氬簲鐢ㄧ獥鍙ｄ箣涓娾€斺€旀祻瑙堝櫒銆佺紪杈戝櫒銆佽亰澶╁伐鍏烽兘鐩栦笉浣忓畠锛涘啀鐐逛竴涓嬫仮澶嶆櫘閫氬眰绾с€?
- 鐘舵€佸彧瀛樺湪浜庢湰娆¤繍琛岋紝**鍚姩鏃堕粯璁や笉缃《**锛涙渶澶у寲銆佽繕鍘熴€佽法鏄剧ず鍣ㄦ嫋鍔ㄣ€丏PI 缂╂斁鍚庣姸鎬侀兘淇濇寔锛涘垏鎹㈡椂涓嶉棯鐑併€佷笉璺充綅銆佷笉鏀瑰昂瀵革紱鐒︾偣銆佹渶灏忓寲銆佹渶澶у寲銆佽繕鍘熴€佸叧闂叏閮ㄧ収鏃с€?- 涓嶈鐩栧叾浠栧悓鏍风疆椤剁殑绐楀彛锛屼篃涓嶈鐩?UAC銆佸畨鍏ㄦ闈€佷换鍔＄鐞嗗櫒銆?- 鍚庡彴鍗婄敤 `koffi` 璋冪敤 Win32 `SetWindowPos` 缈?`WS_EX_TOPMOST`锛屽苟涓?*浠庣獥鍙ｆ湰韬鍥炵姸鎬?*锛屼笉鏄寜閽嚜鎶ワ紱鍓嶅彴鍗婃妸鎸夐挳鐢昏繘鑷粯鏍囬鏍忋€備袱鍗婇€氳繃鍚屾簮 HTTP 璺敱閫氫俊锛屾墍浠ヤ笉鐢ㄦ敼 preload銆佷笉鐢ㄥ紑 IPC 閫氶亾銆?- 渚濊禆 DSH 鑷甫鐨勯偅浠?`koffi`锛屼笉涓嬭浇銆佷笉缂栬瘧浠讳綍涓滆タ锛涙壘涓嶅埌绐楀彛鎴栧姞杞藉け璐ユ椂鎸夐挳鑷姩闅愯棌锛屼笉褰卞搷鏈綋銆?
## License

MIT

