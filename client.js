/**
 * dsh-pin-top — client half.
 *
 * One button in the desktop caption row, immediately left of the native minimize control. The
 * button itself only reports intent; the window's stacking is changed by this plugin's host half,
 * which is the only place holding the native window handle.
 */
window.__ModuleLoader__.load({
  id: 'dsh-pin-top',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const ENDPOINT = '/dsh-pin-top'
    /** The three native caption buttons at 100%: 46 DIPs each, independent of the DPI scale. */
    const CAPTION_CONTROLS_DIP = 138
    const STYLE_ID = 'dsh-pin-top-styles'

    const CSS = `
.dsh-pin-top {
  position: absolute;
  top: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: var(--dsh-windows-titlebar-height, 40px);
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a8f98);
  cursor: default;
  pointer-events: auto;
  -webkit-app-region: no-drag;
  transition: background-color 120ms ease, color 120ms ease;
}
.dsh-pin-top:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.18));
  color: var(--dsw-alias-label-primary, #e6e8eb);
}
.dsh-pin-top:active {
  background: var(--dsw-alias-interactive-bg-active, rgba(127, 127, 127, 0.26));
}
.dsh-pin-top[data-pinned='true'] {
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dsh-pin-top:focus-visible {
  outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: -3px;
}
`.trim()

    /** Where the caption buttons start, measured in DIPs; the pin sits just before them. */
    function captionInset() {
      try {
        const overlay = navigator.windowControlsOverlay
        if (overlay && typeof overlay.getTitlebarAreaRect === 'function') {
          const rect = overlay.getTitlebarAreaRect()
          if (rect && typeof rect.width === 'number' && rect.width > 0) {
            const inset = Math.round(window.innerWidth - rect.x - rect.width)
            if (inset >= 0 && inset < 400) return inset
          }
        }
      } catch {
        /* an interface without the overlay API keeps the constant */
      }
      return CAPTION_CONTROLS_DIP
    }

    function useStyleSheet() {
      React.useEffect(() => {
        if (document.getElementById(STYLE_ID) !== null) return undefined
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
        return () => {
          try {
            style.remove()
          } catch {}
        }
      }, [])
    }

    /** The Windows caption is an attribute of the document, not a prop: watch it. */
    function useWindowsCaption() {
      const has = () => {
        try {
          return document.documentElement.hasAttribute('data-windows-titlebar')
        } catch {
          return false
        }
      }
      const [present, setPresent] = React.useState(has)
      React.useEffect(() => {
        if (present) return undefined
        const root = document.documentElement
        const observer = new MutationObserver(() => {
          if (has()) setPresent(true)
        })
        observer.observe(root, { attributes: true, attributeFilter: ['data-windows-titlebar'] })
        if (has()) setPresent(true)
        return () => observer.disconnect()
      }, [present])
      return present
    }

    function PinIcon({ pinned }) {
      return h(
        'svg',
        {
          width: 14,
          height: 14,
          viewBox: '0 0 16 16',
          'aria-hidden': 'true',
          focusable: 'false',
        },
        h('path', {
          d: 'M6.1 2.4h3.8l-.55 4.05 2.35 2.85c.28.34.04.86-.4.86H4.7c-.44 0-.68-.52-.4-.86l2.35-2.85z',
          fill: pinned ? 'currentColor' : 'none',
          stroke: 'currentColor',
          strokeWidth: pinned ? 0.6 : 1.15,
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M8 10.2v3.5',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.15,
          strokeLinecap: 'round',
        }),
      )
    }

    async function readState() {
      const response = await fetch(`${ENDPOINT}/state`, { credentials: 'same-origin', cache: 'no-store' })
      return response.json()
    }

    async function writeState(pinned) {
      const response = await fetch(`${ENDPOINT}/set`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pinned }),
      })
      return response.json()
    }

    function PinToggle() {
      useStyleSheet()
      const caption = useWindowsCaption()
      const [pinned, setPinned] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [inset, setInset] = React.useState(captionInset)
      const [failure, setFailure] = React.useState(null)

      React.useEffect(() => {
        let live = true
        const sync = async () => {
          try {
            const state = await readState()
            if (!live || state === null || typeof state !== 'object') return
            if (typeof state.pinned === 'boolean') setPinned(state.pinned)
            setFailure(state.available === false ? String(state.reason ?? 'unavailable') : null)
          } catch {
            if (live) setFailure('offline')
          }
        }
        sync()
        const onFocus = () => {
          sync()
        }
        window.addEventListener('focus', onFocus)
        return () => {
          live = false
          window.removeEventListener('focus', onFocus)
        }
      }, [])

      React.useEffect(() => {
        const update = () => setInset(captionInset())
        update()
        window.addEventListener('resize', update)
        const overlay = navigator.windowControlsOverlay
        const target = overlay && typeof overlay.addEventListener === 'function' ? overlay : null
        if (target !== null) target.addEventListener('geometrychange', update)
        return () => {
          window.removeEventListener('resize', update)
          if (target !== null) target.removeEventListener('geometrychange', update)
        }
      }, [])

      if (!caption) return null

      const label = pinned ? '取消窗口置顶' : '窗口置顶'
      const toggle = async () => {
        if (busy) return
        const wanted = !pinned
        setBusy(true)
        setPinned(wanted)
        setFailure(null)
        try {
          const state = await writeState(wanted)
          if (state !== null && typeof state === 'object') {
            if (typeof state.pinned === 'boolean') setPinned(state.pinned)
            if (state.ok === false) setFailure(String(state.reason ?? 'failed'))
          }
        } catch {
          setPinned(!wanted)
          setFailure('offline')
        } finally {
          setBusy(false)
        }
      }

      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-pin-top',
          'data-pinned': pinned ? 'true' : 'false',
          'aria-pressed': pinned,
          'aria-label': label,
          title: failure === null ? label : `${label}（${failure}）`,
          style: { right: `${inset + 4}px` },
          onClick: toggle,
        },
        h(PinIcon, { pinned }),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'dsh-pin-top',
              order: 10,
              label: () => '窗口置顶',
            },
            PinToggle,
          ),
        )
      },
    }
  },
})
