/**
 * dsh-pin-top — host half.
 *
 * The desktop shell draws its own caption (Windows WCO: minimize / maximize / close come from
 * Chromium), so the pin button itself lives in the client half. This half is the only place with
 * the real window handle: it flips the window between always-on-top and ordinary stacking with
 * the user32 API, and answers the client half over a same-origin HTTP route.
 *
 * Nothing here may throw into the plugin loader: a startup entry that fails is fatal for the
 * desktop shell, so every step is guarded and a missing capability is reported as an answer
 * instead of an exception.
 */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

export const name = 'dsh-pin-top'
/** Only the web server is required; a host without it simply cannot serve the button. */
export const inject = ['webServer']

const BASE_PATH = '/dsh-pin-top'

/* user32 / kernel32 constants */
const GWL_EXSTYLE = -20
const WS_EX_TOPMOST = 0x0008
const GW_HWNDNEXT = 2
const SWP_NOSIZE = 0x0001
const SWP_NOMOVE = 0x0002
const SWP_NOACTIVATE = 0x0010
const SWP_FLAGS = SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE
const HWND_TOPMOST = -1
const HWND_NOTOPMOST = -2
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
/** A caption-less helper window is never the shell window; the smallest real one is far bigger. */
const MIN_AREA = 20_000
const MAX_WINDOW_WALK = 800
const WINDOW_CLASS = 'Chrome_WidgetWin_1'
/** The shell's own executable; the window title is the current session name, so it cannot match. */
const WINDOW_IMAGE = /DeepSeek Harness\.exe$/iu

function log(line) {
  try {
    console.log(`[dsh-pin-top] ${line}`)
  } catch {
    /* a closed stdout must not cost a request */
  }
}

/* ------------------------------------------------------------------ FFI */

let cachedFfi
let ffiFailure = null

/**
 * koffi ships as a dependency of the app itself, behind `app.asar`: a native `.node` file cannot be
 * read out of an archive, so it is looked up in the matching `app.asar.unpacked` tree next to the
 * running executable. Node-API keeps the binary valid inside the Electron helper process.
 */
function koffiCandidates() {
  const seen = new Set()
  const roots = []
  const push = (value) => {
    if (typeof value !== 'string' || value === '') return
    if (seen.has(value)) return
    seen.add(value)
    roots.push(value)
  }
  /** The packaged app keeps its archive under `resources`, next to (or above) the executable. */
  const climb = (from) => {
    let dir = from
    for (let depth = 0; depth < 5 && dir !== ''; depth += 1) {
      push(dir)
      push(join(dir, 'resources'))
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
  }
  // A test or an unusual launcher can point straight at the FFI runtime.
  const paths = String(process.env.DSH_PIN_TOP_KOFFI ?? '')
    .split(';')
    .map((value) => value.trim())
    .filter((value) => value !== '')
  try {
    climb(dirname(process.execPath))
  } catch {}
  try {
    climb(process.cwd())
  } catch {}
  for (const root of roots) {
    paths.push(join(root, 'app.asar.unpacked', 'dsh', 'node_modules', 'koffi'))
    paths.push(join(root, 'app.asar.unpacked', 'node_modules', 'koffi'))
  }
  return paths
}

function loadFfi() {
  if (cachedFfi !== undefined) return cachedFfi
  if (process.platform !== 'win32') {
    ffiFailure = 'platform'
    cachedFfi = null
    return null
  }
  for (const dir of koffiCandidates()) {
    try {
      const entry = existsSync(join(dir, 'index.cjs')) ? join(dir, 'index.cjs') : join(dir, 'index.js')
      if (existsSync(entry) === false) continue
      const require = createRequire(entry)
      const koffi = require(entry)
      const u = koffi.load('user32.dll')
      const k = koffi.load('kernel32.dll')
      cachedFfi = {
        koffi,
        GetTopWindow: u.func('__stdcall', 'GetTopWindow', 'void *', ['void *']),
        GetWindow: u.func('__stdcall', 'GetWindow', 'void *', ['void *', 'uint']),
        GetWindowTextW: u.func('__stdcall', 'GetWindowTextW', 'int', ['void *', 'void *', 'int']),
        GetClassNameW: u.func('__stdcall', 'GetClassNameW', 'int', ['void *', 'void *', 'int']),
        IsWindowVisible: u.func('__stdcall', 'IsWindowVisible', 'bool', ['void *']),
        GetWindowThreadProcessId: u.func('__stdcall', 'GetWindowThreadProcessId', 'uint', ['void *', 'void *']),
        GetWindowRect: u.func('__stdcall', 'GetWindowRect', 'bool', ['void *', 'void *']),
        GetWindowLongPtrW: u.func('__stdcall', 'GetWindowLongPtrW', 'intptr_t', ['void *', 'int']),
        SetWindowPos: u.func('__stdcall', 'SetWindowPos', 'bool', ['void *', 'void *', 'int', 'int', 'int', 'int', 'uint']),
        OpenProcess: k.func('__stdcall', 'OpenProcess', 'void *', ['uint', 'bool', 'uint']),
        QueryFullProcessImageNameW: k.func('__stdcall', 'QueryFullProcessImageNameW', 'bool', ['void *', 'uint', 'void *', 'void *']),
        CloseHandle: k.func('__stdcall', 'CloseHandle', 'bool', ['void *']),
      }
      log(`ffi ready from ${dir}`)
      return cachedFfi
    } catch (error) {
      ffiFailure = String(error?.message ?? error)
    }
  }
  log(`no usable ffi (${ffiFailure ?? 'koffi not found'})`)
  cachedFfi = null
  return null
}

function windowText(ffi, fn, hwnd) {
  try {
    const buffer = Buffer.alloc(1024)
    const written = fn(hwnd, buffer, 512)
    return written > 0 ? buffer.toString('utf16le', 0, written * 2) : ''
  } catch {
    return ''
  }
}

function imageName(ffi, pid) {
  try {
    const handle = ffi.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
    if (!handle) return ''
    const buffer = Buffer.alloc(1024)
    const size = Buffer.alloc(4)
    size.writeUInt32LE(512, 0)
    const ok = ffi.QueryFullProcessImageNameW(handle, 0, buffer, size)
    ffi.CloseHandle(handle)
    if (!ok) return ''
    return buffer.toString('utf16le', 0, size.readUInt32LE(0) * 2)
  } catch {
    return ''
  }
}

/**
 * The shell window, found by process image rather than by title: the caption carries the current
 * session name, and a welcome or login window is a separate `BrowserWindow` of the same process.
 * The visible, captioned window with the largest area is the shell; a modal is smaller.
 */
function findWindow(ffi) {
  const pidBuffer = Buffer.alloc(4)
  const rect = Buffer.alloc(16)
  let handle = ffi.GetTopWindow(null)
  let best = null
  let walked = 0
  while (handle && walked < MAX_WINDOW_WALK) {
    walked += 1
    try {
      if (ffi.IsWindowVisible(handle) && windowText(ffi, ffi.GetClassNameW, handle) === WINDOW_CLASS) {
        ffi.GetWindowThreadProcessId(handle, pidBuffer)
        if (WINDOW_IMAGE.test(imageName(ffi, pidBuffer.readUInt32LE(0)))) {
          ffi.GetWindowRect(handle, rect)
          const width = rect.readInt32LE(8) - rect.readInt32LE(0)
          const height = rect.readInt32LE(12) - rect.readInt32LE(4)
          const area = width * height
          if (area > MIN_AREA && (best === null || area > best.area)) {
            best = {
              handle,
              area,
              width,
              height,
              title: windowText(ffi, ffi.GetWindowTextW, handle),
            }
          }
        }
      }
    } catch {
      /* one unreadable window must not end the walk */
    }
    handle = ffi.GetWindow(handle, GW_HWNDNEXT)
  }
  return best
}

function isTopmost(ffi, handle) {
  const style = Number(ffi.GetWindowLongPtrW(handle, GWL_EXSTYLE))
  return (style & WS_EX_TOPMOST) !== 0
}

function applyTopmost(ffi, handle, pinned) {
  const insertAfter = ffi.koffi.as(pinned ? HWND_TOPMOST : HWND_NOTOPMOST, 'void *')
  return ffi.SetWindowPos(handle, insertAfter, 0, 0, 0, 0, SWP_FLAGS) === true
}

/**
 * Read or change the shell window's stacking. The window's own extended style is the truth: the
 * plugin keeps no copy that could drift when something else touches the window.
 */
function readState(config) {
  const ffi = loadFfi()
  if (ffi === null) return { ok: false, available: false, pinned: false, reason: ffiFailure ?? 'no-ffi' }
  const window = findWindow(ffi)
  if (window === null) return { ok: false, available: false, pinned: false, reason: 'no-window' }
  const pinned = isTopmost(ffi, window.handle)
  return {
    ok: true,
    available: true,
    pinned,
    title: window.title,
    size: { width: window.width, height: window.height },
    level: config?.level === 'screen-saver' ? 'screen-saver' : 'normal',
  }
}

function writeState(desired, config) {
  const ffi = loadFfi()
  if (ffi === null) return { ok: false, available: false, pinned: false, reason: ffiFailure ?? 'no-ffi' }
  const window = findWindow(ffi)
  if (window === null) return { ok: false, available: false, pinned: false, reason: 'no-window' }
  const before = isTopmost(ffi, window.handle)
  if (before !== desired) {
    const changed = applyTopmost(ffi, window.handle, desired)
    if (changed === false) {
      return { ok: false, available: true, pinned: before, reason: 'setwindowpos-failed' }
    }
  }
  const pinned = isTopmost(ffi, window.handle)
  return { ok: pinned === desired, available: true, pinned, title: window.title }
}

/* ------------------------------------------------------------------ HTTP */

function sendJson(res, status, payload) {
  try {
    if (res.writableEnded === true || res.destroyed === true) return
    let body = ''
    try {
      body = JSON.stringify(payload)
    } catch {
      body = '{"ok":false,"reason":"unserializable"}'
    }
    if (res.headersSent === true) {
      res.end()
      return
    }
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
    })
    res.end(body)
  } catch {
    try {
      if (res.writableEnded !== true && res.destroyed !== true) res.end()
    } catch {}
  }
}

/** The press sends one small JSON body; anything larger is not this route's answer. */
function readJsonBody(req, limit = 4096) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    const done = (value) => {
      try {
        resolve(value)
      } catch {}
    }
    try {
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > limit) {
          done(null)
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        if (chunks.length === 0) {
          done({})
          return
        }
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          done(parsed !== null && typeof parsed === 'object' ? parsed : null)
        } catch {
          done(null)
        }
      })
      req.on('error', () => done(null))
    } catch {
      done(null)
    }
  })
}

function wantPinned(body, url, fallback) {
  const direct = body?.pinned
  if (typeof direct === 'boolean') return direct
  const query = url?.searchParams?.get('pinned')
  if (query === '1' || query === 'true') return true
  if (query === '0' || query === 'false') return false
  return fallback
}

function guard(path, handler) {
  return (req, res) => {
    const fallback = (error) => {
      log(`${path}: ${error?.message ?? error}`)
      try {
        if (res?.headersSent !== true) sendJson(res, 503, { ok: false, available: false, pinned: false, reason: 'route-failed' })
        else if (res?.writableEnded !== true) res.end()
      } catch {}
    }
    try {
      const answer = handler(req, res)
      if (answer !== null && typeof answer === 'object' && typeof answer.then === 'function') answer.then(undefined, fallback)
      return answer
    } catch (error) {
      fallback(error)
      return undefined
    }
  }
}

function serve(ctx, config) {
  const server = ctx?.get?.('webServer')
  if (server === undefined || server === null || typeof server.register !== 'function') {
    log('no web server: the pin button has nothing to talk to')
    return null
  }

  const stateHandler = guard(`${BASE_PATH}/state`, (req, res) => {
    const method = String(req?.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { ok: false, available: false, pinned: false, reason: 'method' })
      return
    }
    sendJson(res, 200, readState(config))
  })

  const setHandler = guard(`${BASE_PATH}/set`, async (req, res) => {
    const method = String(req?.method ?? 'GET').toUpperCase()
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, available: false, pinned: false, reason: 'method' })
      return
    }
    let url = null
    try {
      url = new URL(String(req?.url ?? ''), 'http://localhost')
    } catch {}
    const body = await readJsonBody(req)
    const confirmed = wantPinned(body, url, null)
    if (confirmed === null) {
      sendJson(res, 400, { ok: false, available: false, pinned: false, reason: 'bad-request' })
      return
    }
    const answer = writeState(confirmed, config)
    log(`pin -> ${answer.pinned ? 'on' : 'off'}${answer.ok ? '' : ` (${answer.reason ?? 'unknown'})`}`)
    sendJson(res, answer.ok ? 200 : 503, answer)
  })

  const toggleHandler = guard(`${BASE_PATH}/toggle`, async (req, res) => {
    const method = String(req?.method ?? 'GET').toUpperCase()
    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, available: false, pinned: false, reason: 'method' })
      return
    }
    const current = readState(config)
    if (current.available !== true) {
      sendJson(res, 503, { ...current, ok: false })
      return
    }
    const answer = writeState(!current.pinned, config)
    log(`toggle -> ${answer.pinned ? 'on' : 'off'}${answer.ok ? '' : ` (${answer.reason ?? 'unknown'})`}`)
    sendJson(res, answer.ok ? 200 : 503, answer)
  })

  const disposers = []
  for (const [path, handler] of [
    [`${BASE_PATH}/state`, stateHandler],
    [`${BASE_PATH}/set`, setHandler],
    [`${BASE_PATH}/toggle`, toggleHandler],
  ]) {
    try {
      const dispose = server.register({ kind: 'exact', path, handler })
      if (typeof dispose === 'function') disposers.push(dispose)
    } catch (error) {
      log(`cannot answer ${path}: ${error?.message ?? error}`)
    }
  }
  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {}
    }
  }
}

export function apply(ctx, config) {
  try {
    let stop = null
    try {
      stop = serve(ctx, config ?? {})
    } catch (error) {
      log(`cannot serve the pin routes: ${error?.message ?? error}`)
    }
    const on = ctx?.on
    if (typeof on === 'function' && typeof stop === 'function') {
      try {
        on.call(ctx, 'dispose', () => {
          try {
            // Leaving a topmost window behind with no button to release it is worse than losing
            // the preference: the plugin gives the stacking back when it stops.
            const ffi = loadFfi()
            if (ffi !== null) {
              const window = findWindow(ffi)
              if (window !== null && isTopmost(ffi, window.handle)) applyTopmost(ffi, window.handle, false)
            }
          } catch {}
          try {
            stop()
          } catch {}
        })
      } catch {}
    }
  } catch (error) {
    log(`apply failed: ${error?.message ?? error}`)
  }
}

/** Diagnostics for a probe run; not part of the plugin contract. */
export const internals = {
  loadFfi,
  findWindow,
  isTopmost,
  applyTopmost,
  readState,
  writeState,
}
