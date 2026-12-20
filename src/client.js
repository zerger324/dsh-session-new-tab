const NS = 'agent-mda-session-new-tab'
const ICON_KEY = `${NS}.open`
const PARAM = 'agentMdaSessionTab'
const LEGACY_PARAM = 'agentMdaSession'
const PAGE_STATE = Symbol.for('@gagent-mda/session-new-tab/page-state')
const WAIT_MS = 10_000
const { IconRightUpOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives')
const dictionaries = {
  en: {
    open: 'Open in new tab',
    failure: 'Could not open the session in a new tab.',
    unavailable: 'The target session is unavailable or archived. Wait for the session list and try again.',
    blocked: 'The browser blocked the new tab. Allow pop-ups for this site and try again.',
    timeout: 'The target session did not become available within 10 seconds. Wait for the session list to finish loading and try again.',
    archived: 'Archived sessions cannot be opened in a new tab. Unarchive the session first.',
    invalid: 'The new-tab session link is invalid.',
  },
  zh: {
    open: '在新标签页中打开',
    failure: '无法在新标签页中打开会话。',
    unavailable: '目标会话暂不可用或已归档，请等待会话列表加载后重试。',
    blocked: '浏览器拦截了新标签页，请允许此站点弹出窗口后重试。',
    timeout: '目标会话在 10 秒内未就绪，请等待会话列表同步后重试或手动选择会话。',
    archived: '已归档会话不能在新标签页中打开，请先取消归档。',
    invalid: '新标签页会话链接无效。',
  },
}

export const inject = ['contextMenus', 'sessions', 'workspaces', 'uiWorkspace', 'locale', 'slots']

function targetState(ctx, sessionId) {
  const sessions = ctx.sessions.list.getSnapshot()
  const workspaces = ctx.workspaces.list.getSnapshot()
  if (sessions.phase !== 'ready' || workspaces.phase !== 'ready') return 'waiting'
  if (workspaces.archivedSessionIds.includes(sessionId)) return 'archived'
  // Never use the current selection, workspace membership, or a stale display row as existence evidence.
  return Object.hasOwn(sessions.byId, sessionId) && sessions.byId[sessionId]?.id === sessionId
    ? 'ready' : 'waiting'
}

function tabUrl(href, sessionId) {
  const url = new URL(href)
  url.searchParams.delete(LEGACY_PARAM)
  url.searchParams.set(PARAM, sessionId)
  return url.href
}

function cleanTabParams(browser) {
  try {
    const url = new URL(browser.location.href)
    if (!url.searchParams.has(PARAM) && !url.searchParams.has(LEGACY_PARAM)) return
    url.searchParams.delete(PARAM)
    url.searchParams.delete(LEGACY_PARAM)
    browser.history.replaceState(browser.history.state, '', url.href)
  } catch (_error) {
    // Keep session opening resilient if address bar replacement is restricted;
    // in-memory page state still guarantees one-shot consumption.
  }
}

function openTab(browser, href) {
  // Stay in the menu's synchronous user gesture. Disconnect before navigating;
  // using the noopener feature would also return null for a successful open.
  let tab
  try {
    tab = browser.open('about:blank', '_blank')
  } catch (_error) {
    return 'failure'
  }
  if (tab === null) return 'blocked'
  try {
    tab.opener = null
    if (tab.opener !== null) {
      tab.close()
      return 'failure'
    }
    tab.location.replace(href)
    return 'ok'
  } catch (_error) {
    try { tab.close() } catch (_closeError) { /* ignore close error */ }
    return 'failure'
  }
}

function restore(ctx, browser, page, t) {
  const request = page.request
  if (request === undefined) return () => {}
  let active = true
  let timer
  let openTimer
  const subscriptions = []
  const stop = () => {
    if (!active) return
    active = false
    if (timer !== undefined) {
      browser.clearTimeout(timer)
      timer = undefined
    }
    if (openTimer !== undefined) {
      browser.clearTimeout(openTimer)
      openTimer = undefined
    }
    for (const unsubscribe of subscriptions) unsubscribe()
  }
  const finish = (failure) => {
    if (!active) return
    page.request = undefined
    stop()
    cleanTabParams(browser)
    if (failure !== undefined) ctx.contextMenus.notify(t(failure), false)
  }
  const commitOpen = () => {
    openTimer = undefined
    if (!active) return
    if (Date.now() >= request.deadline) return finish('timeout')
    const state = targetState(ctx, request.sessionId)
    if (state === 'waiting') return
    if (state === 'archived') return finish('archived')
    // Consume before opening: publications caused by openSession cannot re-enter.
    page.request = undefined
    stop()
    try {
      ctx.uiWorkspace.openSession(request.sessionId)
    } catch (_error) {
      ctx.contextMenus.notify(t('failure'), false)
    } finally {
      cleanTabParams(browser)
    }
  }
  const reconcile = () => {
    if (!active) return
    if (Date.now() >= request.deadline) return finish('timeout')
    const state = targetState(ctx, request.sessionId)
    if (state === 'waiting') return
    if (state === 'archived') return finish('archived')
    // Defer outside synchronous sessions.list/workspaces.list notifications so
    // an in-progress native UiWorkspaceService.replaceMain() unwinds first
    // instead of overwriting our openSession() call on return.
    if (openTimer === undefined) {
      openTimer = browser.setTimeout(commitOpen, 0)
    }
  }
  subscriptions.push(ctx.sessions.list.subscribe(reconcile), ctx.workspaces.list.subscribe(reconcile))
  timer = browser.setTimeout(() => finish('timeout'), Math.max(0, request.deadline - Date.now()))
  reconcile()
  // Pending requests survive HMR, but old listeners/timers never do; the next
  // apply resumes the same deadline. Successful/failed requests stay consumed.
  return stop
}

export function apply(ctx) {
  const browser = window
  const page = browser[PAGE_STATE] ??= { consumed: false, request: undefined }
  ctx.effect(() => ctx.locale.register(NS, dictionaries), `${NS}: dictionaries`)
  const t = ctx.locale.bind(NS)

  ctx.slots.inject('contextMenu.icon', () => ctx.slots.register(
    { name: 'contextMenu.icon', key: ICON_KEY },
    IconRightUpOutlineRegular,
  ))

  ctx.effect(() => {
    const url = new URL(browser.location.href)
    if (url.searchParams.has(PARAM)) {
      if (!page.consumed) {
        page.consumed = true
        const ids = url.searchParams.getAll(PARAM)
        if (ids.length === 1 && ids[0].trim() !== '') {
          page.request = { sessionId: ids[0], deadline: Date.now() + WAIT_MS }
        } else {
          cleanTabParams(browser)
          ctx.contextMenus.notify(t('invalid'), false)
        }
      } else if (page.request === undefined) {
        // Already consumed earlier in this tab lifetime: strip any leftover or reinserted parameter.
        cleanTabParams(browser)
      }
    }
    return restore(ctx, browser, page, t)
  }, `${NS}: one-shot restoration`)

  ctx.effect(() => ctx.contextMenus.register({
    id: NS,
    target: 'session',
    order: 550,
    observe: () => [ctx.sessions.list, ctx.workspaces.list, ctx.locale],
    resolve: ({ sessionId }) => {
      if (targetState(ctx, sessionId) !== 'ready') return []
      return [{
        id: 'open',
        label: t('open'),
        icon: { key: ICON_KEY },
        failureLabel: t('failure'),
        run: () => {
          // The resolver's AbortSignal is already cancelled when run executes.
          // Recheck the captured target against live state instead of using it.
          if (targetState(ctx, sessionId) !== 'ready') {
            ctx.contextMenus.notify(t('unavailable'), false)
            return
          }
          const outcome = openTab(browser, tabUrl(browser.location.href, sessionId))
          if (outcome === 'blocked') ctx.contextMenus.notify(t('blocked'), false)
          else if (outcome === 'failure') ctx.contextMenus.notify(t('failure'), false)
        },
      }]
    },
  }), `${NS}: session menu`)
}
