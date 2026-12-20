import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const bundle = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const packageName = '@zerger/dsh-session-new-tab'
const parameter = 'agentMdaSessionTab'
const iconKey = 'agent-mda-session-new-tab.open'

function MockIcon() { return null }

function observable(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    publish(update) { snapshot = { ...snapshot, ...update }; for (const fn of [...listeners]) fn() },
    get listeners() { return listeners.size },
  }
}

function fixture(t, options = {}) {
  let time = 100
  let nextTimer = 0
  let descriptor
  let popupMode = 'ok'
  let language = 'en'
  const timers = new Map()
  const tabs = []
  const notices = []
  const opens = []
  const historyCalls = []
  const menuRegistrations = new Set()
  const slotIcons = new Map()
  const dictionaries = new Map()
  const lifetimes = []
  const forbidden = []
  const requiredModules = []
  const sessions = observable({ phase: 'ready', ids: ['current', 'target'], byId: {
    current: { id: 'current', displayTitle: 'Current' },
    target: { id: 'target', displayTitle: 'Target' },
  }, ...options.sessions })
  const workspaces = observable({ phase: 'ready', items: [], archivedSessionIds: [], ...options.workspaces })
  const locale = Object.assign(observable({ locale: 'en' }), {
    register(ns, values) { dictionaries.set(ns, values); return () => dictionaries.delete(ns) },
    bind(ns) { return key => dictionaries.get(ns)[language][key] },
  })
  const browser = {
    location: { href: options.href ?? 'http://localhost:3082/app?theme=dark#keep' },
    history: {
      state: { preserve: 'history-state' },
      replaceState(state, _title, href) {
        if (options.historyThrows) throw new Error('History API refused the URL')
        historyCalls.push({ state, href }); browser.location.href = href
      },
    },
    setTimeout(callback, ms) { const id = ++nextTimer; timers.set(id, { callback, due: time + ms }); return id },
    clearTimeout(id) { timers.delete(id) },
    open(href, target) {
      if (popupMode === 'blocked') return null
      if (popupMode === 'throw') throw new Error('open failed')
      let opener = browser
      const tab = { href, target, closed: false, location: { replace(url) {
        assert.equal(opener, null, 'Disconnect opener before assigning a URL')
        if (popupMode === 'navigation') throw new Error('navigation failed')
        tab.href = url
      } }, close() { tab.closed = true } }
      Object.defineProperty(tab, 'opener', { get: () => opener, set(value) {
        if (popupMode === 'opener') throw new Error('opener failed')
        if (popupMode === 'opener-ignored') return
        opener = value
      } })
      tabs.push(tab)
      return tab
    },
    __ModuleLoader__: { load(value) { descriptor = value } },
  }
  const requireModule = (specifier) => {
    requiredModules.push(specifier)
    if (specifier === '@deepseek-ai/dsh-client-ui-primitives') {
      return { IconRightUpOutlineRegular: MockIcon }
    }
    throw new Error(`Unexpected module require: ${specifier}`)
  }
  class ClockDate extends Date { static now() { return time } }
  vm.runInNewContext(bundle, { window: browser, URL, Date: ClockDate })
  assert.equal(descriptor.id, packageName)
  assert.equal(menuRegistrations.size, 0, 'Loader factory must not activate resources')
  let plugin = descriptor.factory(requireModule)
  assert.deepEqual(Object.keys(plugin).sort(), ['apply', 'inject'])
  assert.deepEqual(
    Array.from(plugin.inject).sort(),
    ['contextMenus', 'locale', 'sessions', 'slots', 'uiWorkspace', 'workspaces'],
  )
  assert.deepEqual(requiredModules, ['@deepseek-ai/dsh-client-ui-primitives'])
  const deny = name => () => { forbidden.push(name); throw new Error(`Forbidden: ${name}`) }

  function start() {
    const disposers = []
    let live = true
    const contextMenus = {
      register(menu) { menuRegistrations.add(menu); return () => menuRegistrations.delete(menu) },
      notify(message, success) { notices.push({ message, success }) },
    }
    const slots = {
      inject(name, callback) {
        assert.equal(name, 'contextMenu.icon')
        const dispose = callback()
        if (dispose) disposers.push(dispose)
        return () => dispose?.()
      },
      register(spec, component) {
        assert.equal(spec.name, 'contextMenu.icon')
        slotIcons.set(spec.key, component)
        return () => slotIcons.delete(spec.key)
      },
    }
    const ctx = {
      effect(fn) { const dispose = fn(); if (dispose) disposers.push(dispose) },
      sessions: { list: sessions, create: deny('create'), fork: deny('fork'), start: deny('start') },
      workspaces: { list: workspaces, connect: deny('connect'), unarchiveSession: deny('unarchiveSession') },
      uiWorkspace: {
        openSession(id) { opens.push(id); options.onOpen?.(id, sessions) },
        create: deny('uiWorkspace.create'),
        connectWorkspace: deny('connectWorkspace'),
        forkSession: deny('forkSession'),
        unarchiveSession: deny('uiWorkspace.unarchiveSession'),
      },
      layout: { beginNavigation: deny('beginNavigation') },
      permissions: { request: deny('permission') },
      locale,
      contextMenus,
      slots,
    }
    plugin.apply(ctx)
    const lifetime = {
      stop() { if (!live) return; live = false; for (const dispose of disposers.reverse()) dispose() },
    }
    lifetimes.push(lifetime)
    return lifetime
  }
  function actions(id = 'target', displayTitle = 'Not the current session') {
    assert.equal(menuRegistrations.size, 1)
    const menu = [...menuRegistrations][0]
    return menu.resolve({ sessionId: id, displayTitle }, new AbortController().signal)
  }
  function advance(ms) {
    const until = time + ms
    while (true) {
      const next = [...timers.entries()].sort((a, b) => a[1].due - b[1].due)[0]
      if (!next || next[1].due > until) break
      time = next[1].due; timers.delete(next[0]); next[1].callback()
    }
    time = until
  }
  function select(action) {
    // Mirrors DSH MenuRegistry: cancels resolver before synchronous run and discards Error.message on throw.
    try { action.run() } catch (_error) { notices.push({ message: action.failureLabel, success: false }) }
  }
  t.after(() => {
    lifetimes.forEach(lifetime => lifetime.stop())
    assert.equal(timers.size, 0)
    assert.equal(sessions.listeners, 0)
    assert.equal(workspaces.listeners, 0)
    assert.equal(locale.listeners, 0)
    assert.equal(menuRegistrations.size, 0)
    assert.equal(slotIcons.size, 0)
    assert.equal(dictionaries.size, 0)
    assert.deepEqual(forbidden, [])
  })
  return { start, actions, advance, select, sessions, workspaces, locale, browser, opens, notices, tabs,
    timers, historyCalls, menuRegistrations, slotIcons, dictionaries,
    reload() {
      vm.runInNewContext(bundle, { window: browser, URL, Date: ClockDate })
      plugin = descriptor.factory(requireModule)
    },
    setPopupMode(mode) { popupMode = mode },
    setLanguage(value) { language = value; locale.publish({ locale: value }) },
  }
}

test('native session contribution uses public services/order, native icon, and captured target ID', t => {
  const f = fixture(t)
  f.start()
  const menu = [...f.menuRegistrations][0]
  assert.equal(menu.id, 'agent-mda-session-new-tab')
  assert.equal(menu.target, 'session')
  assert.equal(menu.order, 550)
  assert.deepEqual(Array.from(menu.observe({ sessionId: 'target' })), [f.sessions, f.workspaces, f.locale])
  assert.equal(f.slotIcons.get(iconKey), MockIcon)
  const signal = new AbortController()
  const [action] = menu.resolve({ sessionId: 'target', displayTitle: 'Target' }, signal.signal)
  assert.equal(action.icon.key, iconKey)
  assert.deepEqual(Object.keys(action.icon), ['key'])
  signal.abort()
  f.select(action)
  assert.equal(f.tabs.length, 1)
  assert.equal(new URL(f.tabs[0].href).searchParams.get(parameter), 'target')
  assert.equal(f.tabs[0].target, '_blank')
  assert.deepEqual(f.opens, [], 'Source tab must not navigate its own workspace')
  assert.equal(f.notices.length, 0)
})

test('same-title different-ID sessions capture and open the exact clicked session ID', t => {
  const f = fixture(t, {
    sessions: {
      ids: ['sess-a', 'sess-b'],
      byId: {
        'sess-a': { id: 'sess-a', displayTitle: '检查当前 Shell 环境' },
        'sess-b': { id: 'sess-b', displayTitle: '检查当前 Shell 环境' },
      },
    },
  })
  f.start()
  f.select(f.actions('sess-b', '检查当前 Shell 环境')[0])
  assert.equal(f.tabs.length, 1)
  assert.equal(new URL(f.tabs[0].href).searchParams.get(parameter), 'sess-b')
  assert.deepEqual(f.opens, [])
})

test('tab URL preserves origin/path/unrelated query/hash, safely encodes ID, clears legacy and replaces duplicates', t => {
  const id = 's /?&=+#中文%'
  const f = fixture(t, { href: 'http://localhost:3082/sub/path?a=1&a=2&agentMdaSession=stale#route',
    sessions: { ids: [id], byId: { [id]: { id } } } })
  f.start()
  f.select(f.actions(id)[0])
  const url = new URL(f.tabs[0].href)
  assert.equal(url.origin, 'http://localhost:3082')
  assert.equal(url.pathname, '/sub/path')
  assert.equal(url.hash, '#route')
  assert.deepEqual(url.searchParams.getAll('a'), ['1', '2'])
  assert.deepEqual(url.searchParams.getAll(parameter), [id])
  assert.equal(url.searchParams.has('agentMdaSession'), false)
})

test('menu requires both phases ready, real own matching byId row and a non-archived target', t => {
  const f = fixture(t)
  f.start()
  for (const phase of ['pending', 'error']) {
    f.sessions.publish({ phase }); assert.equal(f.actions().length, 0)
  }
  f.sessions.publish({ phase: 'ready' })
  f.workspaces.publish({ phase: 'pending' }); assert.equal(f.actions().length, 0)
  f.workspaces.publish({ phase: 'ready', archivedSessionIds: ['target'] }); assert.equal(f.actions().length, 0)
  f.workspaces.publish({ archivedSessionIds: [] })
  f.sessions.publish({ byId: { current: { id: 'current' } } }); assert.equal(f.actions().length, 0)
  f.sessions.publish({ byId: { target: { id: 'other' } } }); assert.equal(f.actions().length, 0)
  f.sessions.publish({ byId: Object.create({ target: { id: 'target' } }) }); assert.equal(f.actions().length, 0)
  f.sessions.publish({ byId: { target: { id: 'target' } }, ids: [] }); assert.equal(f.actions().length, 1)
})

test('menu run rechecks live state and surfaces specific unavailable notice via contextMenus.notify', t => {
  const f = fixture(t)
  f.start()
  const [action] = f.actions()
  f.workspaces.publish({ archivedSessionIds: ['target'] })
  f.select(action)
  assert.match(f.notices.at(-1).message, /unavailable or archived/)
  assert.equal(f.notices.at(-1).success, false)

  f.workspaces.publish({ archivedSessionIds: [] })
  f.sessions.publish({ phase: 'pending' })
  f.select(action)
  assert.match(f.notices.at(-1).message, /unavailable or archived/)

  f.sessions.publish({ phase: 'ready', byId: {} })
  f.setLanguage('zh')
  f.select(action)
  assert.match(f.notices.at(-1).message, /暂不可用或已归档/)
  assert.equal(f.tabs.length, 0)
  assert.equal(f.notices.length, 3)
})

test('popup blocked shows actionable popup notice while opener/navigation failures close blank tab and notify failure', t => {
  const f = fixture(t)
  f.start()
  assert.equal(f.actions()[0].label, 'Open in new tab')
  f.setLanguage('zh')
  assert.equal(f.actions()[0].label, '在新标签页中打开')

  f.setPopupMode('blocked')
  f.select(f.actions()[0])
  assert.match(f.notices.at(-1).message, /弹出窗口/)
  assert.equal(f.notices.at(-1).success, false)

  f.setLanguage('en')
  f.select(f.actions()[0])
  assert.match(f.notices.at(-1).message, /Allow pop-ups/)

  for (const mode of ['throw', 'opener', 'opener-ignored', 'navigation']) {
    f.setPopupMode(mode)
    const [action] = f.actions()
    f.select(action)
    assert.equal(f.notices.at(-1).message, action.failureLabel)
    assert.equal(f.notices.at(-1).success, false)
  }
  assert.equal(f.notices.length, 6)
  assert.ok(f.tabs.every(tab => tab.closed), 'Failed navigation/opener must not leave blank tabs behind')
})

test('restore opens requested ID once, then cleans both URL parameters and preserves history/query/hash', t => {
  const id = 'target /中文?&'
  const href = `http://localhost:3082/path?keep=1&agentMdaSession=old&${parameter}=${encodeURIComponent(id)}#hash`
  const f = fixture(t, { href, sessions: { byId: { current: { id: 'current' }, [id]: { id } } },
    onOpen(_id, sessions) { sessions.publish({}) } })
  f.start()
  f.advance(0)
  assert.deepEqual(f.opens, [id], 'Reentrant source updates must not open twice')
  const url = new URL(f.browser.location.href)
  assert.equal(url.searchParams.get('keep'), '1')
  assert.equal(url.searchParams.has(parameter), false)
  assert.equal(url.searchParams.has('agentMdaSession'), false)
  assert.equal(url.pathname, '/path')
  assert.equal(url.hash, '#hash')
  assert.deepEqual(f.historyCalls[0].state, { preserve: 'history-state' })
  assert.equal(f.timers.size, 0)
  assert.equal(f.sessions.listeners, 0)
  assert.equal(f.workspaces.listeners, 0)
})

test('pending phases keep URL parameter while waiting, then open once and clean URL after success', t => {
  const f = fixture(t, { href: `http://localhost:3082/?${parameter}=target`,
    sessions: { phase: 'pending', byId: {} }, workspaces: { phase: 'pending' } })
  f.start()
  assert.deepEqual(f.opens, [])
  assert.equal(f.timers.size, 1)
  assert.equal(new URL(f.browser.location.href).searchParams.get(parameter), 'target',
    'URL parameter stays intact while waiting so manual refresh can retry')
  assert.equal(f.historyCalls.length, 0)

  f.advance(5000)
  f.sessions.publish({ phase: 'ready', byId: { current: { id: 'current' } } })
  f.workspaces.publish({ phase: 'ready' })
  assert.deepEqual(f.opens, [], 'Ready without an actual summary is not existence proof')
  assert.equal(new URL(f.browser.location.href).searchParams.get(parameter), 'target')

  f.advance(4999)
  f.sessions.publish({ byId: { target: { id: 'target' } } })
  f.advance(0)
  assert.deepEqual(f.opens, ['target'])
  assert.equal(new URL(f.browser.location.href).searchParams.has(parameter), false)
  assert.equal(f.historyCalls.length, 1)

  f.advance(10000)
  f.sessions.publish({})
  assert.deepEqual(f.opens, ['target'])
  assert.equal(f.notices.length, 0)
  assert.equal(f.timers.size, 0)
})

test('native startup restoration race: defers openSession past re-entrant replaceMain so native restore cannot overwrite target', t => {
  let activeMain = null
  const events = []
  const f = fixture(t, {
    href: `http://localhost:3082/?${parameter}=target`,
    sessions: { phase: 'pending', byId: {} },
    workspaces: { phase: 'pending' },
    onOpen(id) { activeMain = id; events.push(`plugin:open:${id}`) },
  })
  // Mirror DSH UiWorkspaceService.replaceMain: sessions.retain() synchronously
  // publishes sessions.list BEFORE outer replaceMain commits activeMain.
  let nativeRestored = false
  const nativeWatch = () => {
    if (nativeRestored) return
    const s = f.sessions.getSnapshot()
    const w = f.workspaces.getSnapshot()
    if (s.phase === 'ready' && w.phase === 'ready') {
      nativeRestored = true
      events.push('native:retain:current')
      f.sessions.publish({}) // synchronous notification mid-replaceMain
      activeMain = 'current'
      events.push('native:commit:current')
    }
  }
  const offNativeS = f.sessions.subscribe(nativeWatch)
  const offNativeW = f.workspaces.subscribe(nativeWatch)
  try {
    f.start()
    f.sessions.publish({ phase: 'ready', byId: { current: { id: 'current' }, target: { id: 'target' } } })
    f.workspaces.publish({ phase: 'ready' })
    assert.equal(activeMain, 'current', 'Native replaceMain must unwind before deferred plugin open runs')
    f.advance(0)
    assert.deepEqual(events, ['native:retain:current', 'native:commit:current', 'plugin:open:target'])
    assert.equal(activeMain, 'target', 'Deferred openSession must win after native replaceMain completes')
    assert.deepEqual(f.opens, ['target'])
    assert.equal(new URL(f.browser.location.href).searchParams.has(parameter), false)
  } finally {
    offNativeS()
    offNativeW()
  }
})

test('restore gives up at 10 seconds with neutral copy, cleans URL, and ignores late summaries', t => {
  const f = fixture(t, { href: `http://localhost:3082/?${parameter}=missing`, sessions: { byId: {} } })
  f.start()
  f.advance(9999)
  assert.equal(f.notices.length, 0)
  assert.equal(new URL(f.browser.location.href).searchParams.get(parameter), 'missing')

  f.setLanguage('zh')
  f.advance(1)
  assert.equal(f.notices.length, 1)
  assert.match(f.notices[0].message, /10 秒内未就绪/)
  assert.doesNotMatch(f.notices[0].message, /不存在|已删除/)
  assert.equal(new URL(f.browser.location.href).searchParams.has(parameter), false)

  f.sessions.publish({ byId: { missing: { id: 'missing' } } })
  assert.deepEqual(f.opens, [])
  assert.equal(f.sessions.listeners, 0)
  assert.equal(f.workspaces.listeners, 0)
})

test('archived restoration is refused immediately or after pending state arrives, and cleans URL without unarchiving', t => {
  for (const pending of [false, true]) {
    const f = fixture(t, { href: `http://localhost:3082/?${parameter}=target`,
      workspaces: { phase: pending ? 'pending' : 'ready', archivedSessionIds: ['target'] } })
    f.start()
    if (pending) f.workspaces.publish({ phase: 'ready' })
    assert.deepEqual(f.opens, [])
    assert.match(f.notices[0].message, /Archived sessions/)
    assert.equal(new URL(f.browser.location.href).searchParams.has(parameter), false)
    assert.equal(f.timers.size, 0)
    f.workspaces.publish({ archivedSessionIds: [] })
    assert.deepEqual(f.opens, [], 'Unarchiving later must not retry a consumed restore')
  }
})

test('openSession failure is notified once, cleans URL, and cannot retry through publications or HMR', t => {
  const f = fixture(t, { href: `http://localhost:3082/?${parameter}=target`,
    onOpen() { throw new Error('navigation refused') } })
  const first = f.start()
  f.advance(0)
  first.stop()
  f.start()
  f.advance(0)
  f.sessions.publish({})
  assert.deepEqual(f.opens, ['target'])
  assert.equal(f.notices.length, 1)
  assert.match(f.notices[0].message, /Could not open/)
  assert.equal(new URL(f.browser.location.href).searchParams.has(parameter), false)
})

test('HMR disposes every registration/icon/listener/timer, resumes pending deadline, and never repeats completed restore', t => {
  const f = fixture(t, { href: `http://localhost:3082/?${parameter}=target`, sessions: { phase: 'pending' } })
  let lifetime = f.start()
  assert.equal(f.slotIcons.size, 1)
  f.advance(6000)
  lifetime.stop()
  assert.equal(f.sessions.listeners, 0)
  assert.equal(f.workspaces.listeners, 0)
  assert.equal(f.timers.size, 0)
  assert.equal(f.menuRegistrations.size, 0)
  assert.equal(f.slotIcons.size, 0)
  assert.equal(f.dictionaries.size, 0)
  assert.equal(new URL(f.browser.location.href).searchParams.get(parameter), 'target')

  f.reload()
  lifetime = f.start()
  assert.equal(f.timers.size, 1)
  assert.equal(f.slotIcons.size, 1)
  f.advance(3999)
  f.sessions.publish({ phase: 'ready' })
  f.advance(0)
  assert.deepEqual(f.opens, ['target'])
  assert.equal(new URL(f.browser.location.href).searchParams.has(parameter), false)

  for (let i = 0; i < 3; i++) { lifetime.stop(); f.reload(); lifetime = f.start(); f.advance(0) }
  assert.deepEqual(f.opens, ['target'])
  assert.equal(f.historyCalls.length, 1)
  assert.equal(f.timers.size, 0)
})

test('HMR cannot restart the 10-second wait or reconsume a reinserted parameter', t => {
  const f = fixture(t, { href: `http://localhost:3082/?${parameter}=missing`, sessions: { byId: {} } })
  f.start().stop()
  f.advance(10001)
  f.start().stop()
  assert.equal(f.notices.length, 1)
  assert.equal(new URL(f.browser.location.href).search, '')
  f.browser.location.href = `http://localhost:3082/?${parameter}=target&agentMdaSession=old`
  f.start()
  assert.deepEqual(f.opens, [])
  assert.equal(f.notices.length, 1)
  assert.equal(new URL(f.browser.location.href).search, '')
})

test('malformed/whitespace/duplicate links are terminated immediately with cleanup and native failure notice', t => {
  for (const query of [`${parameter}=`, `${parameter}=%20%20`, `${parameter}=target&${parameter}=current`]) {
    const f = fixture(t, { href: `http://localhost:3082/?${query}&agentMdaSession=old&keep=yes#hash` })
    f.start()
    assert.deepEqual(f.opens, [])
    assert.match(f.notices[0].message, /invalid/)
    assert.equal(new URL(f.browser.location.href).search, '?keep=yes')
    assert.equal(f.timers.size, 0)
  }
})

test('History API failure does not block opening a ready session and still enforces one-shot consumption across HMR', t => {
  const f = fixture(t, { href: `http://localhost:3082/?${parameter}=target`, historyThrows: true })
  const first = f.start()
  f.advance(0)
  first.stop()
  f.reload()
  f.start()
  f.advance(0)
  assert.deepEqual(f.opens, ['target'])
  assert.equal(f.notices.length, 0)
  assert.equal(f.timers.size, 0)
  assert.equal(f.sessions.listeners, 0)
})

test('a plain page does not intercept the legacy Workspace parameter or allocate restoration resources', t => {
  const f = fixture(t, { href: 'http://localhost:3082/?agentMdaSession=legacy' })
  f.start().stop()
  f.start()
  assert.deepEqual(f.opens, [])
  assert.equal(f.historyCalls.length, 0)
  assert.equal(f.timers.size, 0)
  assert.equal(f.sessions.listeners, 0)
})
