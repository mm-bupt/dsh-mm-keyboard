/**
 * Browser half of `dsh-mm-keyboard`.
 *
 * It contributes:
 * - `ctx.keymap`: a registration service other plugins use to add scoped
 *   actions with optional VS Code-style chord sequences.
 * - one capture-phase keyboard engine that resolves the focused location and
 *   dispatches the pending sequence before local application handlers.
 * - a Settings page listing every shortcut the application knows, grouped by
 *   source (System or the owning plugin) and labelled with its location, where
 *   both system and plugin shortcuts can be rebound.
 * - a small floating hint while a chord prefix waits for its next key.
 *
 * The built-in `ctx.shortcuts` service remains the owner of system commands and
 * their persistence; this page only reads its catalog and calls its `edit`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-mm-keyboard',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'keyboard'
    const STORAGE_KEY = 'dsh-mm-keyboard.v1'
    const SCHEMA_VERSION = 1
    const MAX_STEPS = 3
    const TIMEOUT_CHOICES = [800, 1200, 1600, 2000]
    const MODAL_SELECTOR = '[role="dialog"][aria-modal="true"], [role="menu"]'
    const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]'
    const COMPOSER_SELECTOR = '[data-composer-card], [data-composer-seat], [data-composer-input]'
    const CHAT_SELECTOR = '[data-conversation-scroll], [data-conversation-region]'
    const RIGHTBAR_SELECTOR = '[data-sidebar-right-panel]'

    /** Command id shape shared with the built-in shortcut store. */
    const ID_PATTERN = /^[a-z][a-zA-Z0-9-]*(?:\.[a-zA-Z0-9-]+)+$/u
    /** Module ids are package-like names and need no dot. */
    const MODULE_ID_PATTERN = /^[a-z][a-zA-Z0-9.-]*$/u
    const CODE_PATTERN = /^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-9]|2[0-4]))$/u

    const KEY_NAMES = {
      Slash: '/', Comma: ',', Period: '.', Backslash: '\\', Backquote: '`', Minus: '-', Equal: '=',
      BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Enter: 'Enter',
      Escape: 'Esc', Space: 'Space', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete',
      ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    }
    const MODIFIER_ORDER = ['control', 'alt', 'shift', 'meta']
    const MAC_SYMBOLS = { control: '⌃', alt: '⌥', shift: '⇧', meta: '⌘' }
    const PC_SYMBOLS = { control: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Meta' }

    /** Locations a shortcut can be limited to. */
    const LOCATION_SCOPES = ['global', 'composer', 'chat', 'sidebar', 'sidebarRight', 'editable', 'page', 'terminal']
    /** Interface states a shortcut can additionally require (OR within the axis). */
    const STATE_SCOPES = ['main', 'dialog', 'settings', 'menu']
    const BUILTIN_SCOPES = [...LOCATION_SCOPES, ...STATE_SCOPES]

    // ---------------------------------------------------------------- copy

    const EN = {
      'module.keyboard': 'Keyboard',
      'page.title': 'Keyboard',
      'page.hint': 'All shortcuts in the app. System shortcuts are the built-in commands and save to the same store as Settings → General → Shortcuts. Plugin shortcuts are registered by plugins and stored in this browser.',
      'column.command': 'Command',
      'column.binding': 'Key binding',
      'column.when': 'When (scope)',
      'column.source': 'Source',
      'column.whenHint': 'Locations and states must both match. A system command keeps the scope owned by its feature.',
      'column.sourceHint': 'System means a built-in command; otherwise this is the plugin module that registered the action.',
      'table.count': '{count} shortcuts',
      'group.collapse': 'Collapse {name}',
      'group.expand': 'Expand {name}',
      'group.collapseAll': 'Collapse all',
      'group.expandAll': 'Expand all',
      'search.placeholder': 'Search shortcuts',
      'filter.allScopes': 'All locations & states',
      'filter.allSources': 'All sources',
      'source.system': 'System',
      'scope.global': 'Anywhere',
      'scope.main': 'No dialog open',
      'scope.composer': 'Composer',
      'scope.chat': 'Chat',
      'scope.sidebar': 'Left sidebar',
      'scope.sidebarRight': 'Right sidebar',
      'scope.editable': 'Text fields',
      'scope.page': 'Page',
      'scope.terminal': 'Terminal',
      'scope.dialog': 'Dialog open',
      'scope.settings': 'Settings open',
      'scope.menu': 'Menu open',
      'scope.owned': 'Feature-defined',
      'scope.needOne': 'Choose at least one location or state.',
      'scope.locations': 'Locations',
      'scope.states': 'Interface state',
      'scope.locationHint': 'Any selected location works; choose none for any location.',
      'scope.stateHint': 'Any selected state works; choose none for any state.',
      'badge.fixed': 'Fixed',
      'badge.fixedHint': 'Reserved by a feature; it cannot be changed here.',
      'badge.modified': 'Modified',
      'badge.blocked': 'Taken by {name}',
      'badge.blockedAria': 'Disabled: {name} was registered first and keeps this key',
      'badge.ownedHint': 'The owning feature decides where this shortcut applies.',
      'unassigned': 'Not set',
      'button.edit': 'Edit',
      'button.reset': 'Reset',
      'button.clear': 'Clear',
      'button.save': 'Save',
      'button.cancel': 'Cancel',
      'button.confirm': 'Confirm',
      'button.restore': 'Restore defaults',
      'restore.pluginConfirm': 'Reset every plugin binding on this device?',
      'restore.system': 'Restore all system shortcuts',
      'restore.systemHint': 'Resets the built-in keyboard settings. Fixed keys are never changed.',
      'record.systemPrompt': 'Click, then press a combination',
      'record.sequencePrompt': 'Click, then press a key sequence',
      'record.hintSystem': 'Click the keys to start over. One combination. Esc cancels · Backspace removes the last step',
      'record.hintSequence': 'Click the keys to start over. Press 1–3 steps in order. Esc cancels · Backspace undoes · Enter saves',
      'record.needKey': 'Press at least one combination.',
      'record.firstModifier': 'The first key needs Ctrl, Alt, Shift, or Cmd.',
      'record.unsupported': 'That key is not supported.',
      'record.saved': 'Saved.',
      'editor.unsaved': 'Unsaved',
      'editor.discard': 'Discard the unsaved changes to this shortcut?',
      'editor.discardConfirm': 'Discard',
      'editor.keepEditing': 'Keep editing',
      'save.conflict': 'Not saved: {names} already uses this combination.',
      'save.conflictGeneric': 'Not saved: this combination conflicts with another shortcut.',
      'save.stale': 'The shortcut settings changed elsewhere. Reopen the editor and try again.',
      'save.unreadable': 'Shortcut settings cannot be read; repair the stored shortcut file first.',
      'save.writeFailed': 'The change could not be written.',
      'save.notReady': 'Shortcut settings are still loading.',
      'save.failed': 'The change could not be saved.',
      'save.storageFailed': 'Applied in this window, but storing it failed.',
      'issue.reserved': 'This combination is reserved by the system.',
      'issue.unsupportedBrowser': 'This combination is not available in the browser.',
      'issue.modifierRequired': 'A shortcut needs at least one modifier.',
      'issue.unsupportedKey': 'This key is not supported.',
      'timeout.label': 'Chord wait',
      'timeout.value': '{ms} ms',
      'chord.waiting': 'Waiting for the next key',
      'chord.cancel': 'Esc to cancel',
      'empty': 'No shortcuts match these filters.',
      'crash': 'The keyboard page could not render. Close and reopen Settings.',
      'pairNote': 'This system shortcut is a two-key combination; edit it in the built-in keyboard settings.',
      'action.toggleSidebar': 'Toggle left sidebar',
      'action.toggleSidebarHint': 'Shows or hides the left navigation column.',
      'action.focusComposer': 'Focus composer',
      'action.focusComposerHint': 'Places the cursor in the message box of the current session.',
      'action.openKeyboard': 'Open keyboard settings',
      'action.openKeyboardHint': 'Opens the keyboard configuration panel directly.',
      'button.close': 'Close',
      'overlay.hint': 'Press Esc to close',
    }

    const ZH = {
      'module.keyboard': '键盘',
      'page.title': '键盘',
      'page.hint': '这里列出应用中的全部快捷键。系统快捷键就是内置命令，修改后与「设置 → 通用设置 → 快捷键」写入同一份存储。插件快捷键由插件注册，绑定保存在当前浏览器中。',
      'column.command': '命令',
      'column.binding': '键绑定',
      'column.when': '当（生效位置）',
      'column.source': '源',
      'column.whenHint': '位置与状态需同时满足；系统命令的生效范围由所属功能决定。',
      'column.sourceHint': '系统 = 内置命令；其他为注册该动作的插件模块。',
      'table.count': '{count} 条',
      'group.collapse': '收起 {name}',
      'group.expand': '展开 {name}',
      'group.collapseAll': '全部收起',
      'group.expandAll': '全部展开',
      'search.placeholder': '搜索快捷键',
      'filter.allScopes': '全部位置与状态',
      'filter.allSources': '全部来源',
      'source.system': '系统',
      'scope.global': '任意位置',
      'scope.main': '未打开对话框',
      'scope.composer': '输入框',
      'scope.chat': '对话区',
      'scope.sidebar': '左侧导航栏',
      'scope.sidebarRight': '右侧栏',
      'scope.editable': '文本输入',
      'scope.page': '页面',
      'scope.terminal': '终端',
      'scope.dialog': '已打开对话框',
      'scope.settings': '已打开设置',
      'scope.menu': '已打开菜单',
      'scope.owned': '由功能决定',
      'scope.needOne': '至少保留一个生效位置或界面状态。',
      'scope.locations': '生效位置',
      'scope.states': '界面状态',
      'scope.locationHint': '所选位置之间为「或」；都不选表示任意位置。',
      'scope.stateHint': '所选状态之间为「或」；都不选表示不限状态。',
      'badge.fixed': '固定',
      'badge.fixedHint': '由所属功能保留，不能在此修改。',
      'badge.modified': '已修改',
      'badge.blocked': '已被 {name} 占用',
      'badge.blockedAria': '已停用：{name} 先注册并占用了这个按键',
      'badge.ownedHint': '生效范围由所属功能管理。',
      'unassigned': '未设置',
      'button.edit': '编辑',
      'button.reset': '恢复',
      'button.clear': '清除',
      'button.save': '保存',
      'button.cancel': '取消',
      'button.confirm': '确认',
      'button.restore': '恢复默认',
      'restore.pluginConfirm': '要重置本设备上的全部插件绑定吗？',
      'restore.system': '恢复全部系统快捷键',
      'restore.systemHint': '会重置内置键盘设置；固定按键不会被修改。',
      'record.systemPrompt': '点击后按下组合键',
      'record.sequencePrompt': '点击后按下组合键序列',
      'record.hintSystem': '点击按键可重新录制。一个组合键。Esc 取消 · Backspace 删除上一步',
      'record.hintSequence': '点击按键可重新录制。按顺序按下 1–3 步。Esc 取消 · Backspace 删除上一步 · Enter 保存',
      'record.needKey': '请至少按下一个组合键。',
      'record.firstModifier': '第一步需要 Ctrl、Alt、Shift 或 Cmd。',
      'record.unsupported': '不支持这个按键。',
      'record.saved': '已保存。',
      'editor.unsaved': '未保存',
      'editor.discard': '要放弃这个快捷键尚未保存的修改吗？',
      'editor.discardConfirm': '放弃修改',
      'editor.keepEditing': '继续编辑',
      'save.conflict': '未保存：{names} 已使用这个组合。',
      'save.conflictGeneric': '未保存：该组合与其他快捷键冲突。',
      'save.stale': '快捷键设置已在别处变化，请重新打开编辑器再试。',
      'save.unreadable': '无法读取快捷键设置，请先修复已存储的快捷键文件。',
      'save.writeFailed': '写入失败。',
      'save.notReady': '快捷键设置仍在加载。',
      'save.failed': '保存失败。',
      'save.storageFailed': '已在本窗口生效，但写入本地存储失败。',
      'issue.reserved': '该系统组合已被保留。',
      'issue.unsupportedBrowser': '该组合在浏览器中不可用。',
      'issue.modifierRequired': '快捷键至少需要一个修饰键。',
      'issue.unsupportedKey': '不支持这个按键。',
      'timeout.label': '组合等待',
      'timeout.value': '{ms} 毫秒',
      'chord.waiting': '等待下一个按键',
      'chord.cancel': 'Esc 取消',
      'empty': '没有符合筛选条件的快捷键。',
      'crash': '键盘页面渲染失败，请关闭并重新打开设置。',
      'pairNote': '该系统快捷键是双键组合，请在内置键盘设置中编辑。',
      'action.toggleSidebar': '切换左侧导航栏',
      'action.toggleSidebarHint': '显示或隐藏左侧导航栏。',
      'action.focusComposer': '聚焦输入框',
      'action.focusComposerHint': '把光标放到当前会话的消息输入框。',
      'action.openKeyboard': '打开键盘设置',
      'action.openKeyboardHint': '直接打开键盘配置面板。',
      'button.close': '关闭',
      'overlay.hint': '按 Esc 关闭',
    }

    // -------------------------------------------------------- key protocol

    /** @returns the canonical physical code, or null for modifiers and unknown keys. */
    function canonicalCode(code) {
      if (typeof code !== 'string') return null
      if (CODE_PATTERN.test(code) || Object.hasOwn(KEY_NAMES, code)) return code
      return null
    }

    function expandModifiers(input, platform) {
      const set = new Set()
      for (const modifier of Array.isArray(input) ? input : []) {
        if (typeof modifier !== 'string') continue
        const value = modifier === 'primary' ? (platform === 'macos' ? 'meta' : 'control') : modifier
        if (MODIFIER_ORDER.includes(value)) set.add(value)
      }
      return MODIFIER_ORDER.filter(value => set.has(value))
    }

    function normalizeStep(input, platform) {
      if (input === null || typeof input !== 'object') throw new Error('Invalid shortcut step')
      const code = canonicalCode(input.code)
      if (code === null) throw new Error('Unsupported shortcut code: ' + String(input.code))
      return { code, modifiers: expandModifiers(input.modifiers, platform) }
    }

    /** @returns normalized steps, or null for an explicitly unbound action. */
    function normalizeSteps(input, platform) {
      if (!Array.isArray(input) || input.length === 0) return null
      if (input.length > MAX_STEPS) throw new Error('A shortcut sequence has at most ' + MAX_STEPS + ' steps')
      return input.map(step => normalizeStep(step, platform))
    }

    function stepKey(step) {
      return [...step.modifiers, step.code].join('+')
    }

    function sequenceKey(steps) {
      return steps.map(step => stepKey(step)).join(' ')
    }

    function sameStep(left, right) {
      return left.code === right.code && left.modifiers.join('+') === right.modifiers.join('+')
    }

    /**
     * Match one sequence step against a live key press.
     *
     * Exact modifier equality always wins. A later step also matches while the
     * user keeps holding the modifiers of the chord's prefix: after `Alt+L`,
     * pressing `C` with Alt still down completes `Alt+L → C` instead of being
     * read as an unrelated `Alt+C`. Only prefix modifiers are tolerated, so a
     * stray Ctrl or Shift still breaks the sequence.
     * @param step - the declared step.
     * @param pressed - the live press.
     * @param heldPrefix - modifiers held by the prefix steps already matched.
     */
    function stepMatches(step, pressed, heldPrefix) {
      if (step.code !== pressed.code) return false
      if (sameStep(step, pressed)) return true
      const declared = new Set(step.modifiers)
      const held = new Set(heldPrefix)
      // Every declared modifier must be down, and every extra one must be a
      // prefix modifier the user has not released yet.
      return step.modifiers.every(modifier => pressed.modifiers.includes(modifier))
        && pressed.modifiers.every(modifier => declared.has(modifier) || held.has(modifier))
    }

    /** Modifiers held by the first `count` steps of a sequence. */
    function prefixModifiers(steps, count) {
      const held = new Set()
      for (const step of steps.slice(0, count)) for (const modifier of step.modifiers) held.add(modifier)
      return [...held]
    }

    /**
     * Whether two key sequences contend for the same key press.
     *
     * A shorter sequence that is a strict prefix of a longer one wins the first
     * step, so the two cannot coexist (`Alt+L` vs `Alt+L → B`). Two sequences
     * that merely share a prefix but diverge later do not collide (`Alt+L → B`
     * vs `Alt+L → C`): the second key tells them apart.
     * @param left - one normalized sequence.
     * @param right - the other normalized sequence.
     */
    function sequencesCollide(left, right) {
      const shorter = Math.min(left.length, right.length)
      for (let index = 0; index < shorter; index += 1) {
        if (!sameStep(left[index], right[index])) return false
      }
      return left.length === shorter || right.length === shorter
    }

    /** @returns the exact modifier set of a live keyboard event. */
    function eventModifiers(event) {
      const modifiers = []
      if (event.ctrlKey) modifiers.push('control')
      if (event.altKey) modifiers.push('alt')
      if (event.shiftKey) modifiers.push('shift')
      if (event.metaKey) modifiers.push('meta')
      return modifiers
    }

    function keyLabel(code) {
      return KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/u, '')
    }

    function symbolFor(modifier, platform) {
      return platform === 'macos' ? MAC_SYMBOLS[modifier] : PC_SYMBOLS[modifier]
    }

    function capsForStep(step, platform) {
      const caps = step.modifiers.map((modifier, index) => ({
        text: symbolFor(modifier, platform),
        join: platform === 'windows' && index > 0,
      }))
      caps.push({ text: keyLabel(step.code), join: platform === 'windows' && caps.length > 0 })
      return caps
    }

    /** Rebuild keycaps from the owner's presented tokens (`['Ctrl', '+', 'K']`). */
    function capsForTokens(tokens) {
      const caps = []
      let join = false
      for (const token of Array.isArray(tokens) ? tokens : []) {
        if (token === '+') {
          join = true
          continue
        }
        caps.push({ text: String(token), join })
        join = false
      }
      return caps
    }

    function capsText(caps) {
      return caps.map(cap => (cap.join ? '+' : '') + cap.text).join(' ')
    }

    // ------------------------------------------------------------- storage

    function defaultPreferences() {
      return { version: SCHEMA_VERSION, timeoutMs: 1200, bindings: {}, scopes: {}, collapsed: {} }
    }

    function sanitizeSequence(value, platform) {
      if (value === null) return null
      try {
        const steps = normalizeSteps(value, platform)
        return steps === null ? null : steps
      } catch (_error) {
        return undefined
      }
    }

    function loadPreferences(platform) {
      const fallback = defaultPreferences()
      let parsed
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (raw === null) return fallback
        parsed = JSON.parse(raw)
      } catch (_error) {
        return fallback
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback
      const preferences = fallback
      if (Number.isFinite(parsed.timeoutMs)) {
        preferences.timeoutMs = Math.min(4000, Math.max(300, Math.round(parsed.timeoutMs)))
      }
      if (parsed.bindings !== null && typeof parsed.bindings === 'object' && !Array.isArray(parsed.bindings)) {
        for (const [id, value] of Object.entries(parsed.bindings)) {
          if (typeof id !== 'string') continue
          const steps = sanitizeSequence(value, platform)
          if (steps !== undefined) preferences.bindings[id] = steps
        }
      }
      if (parsed.scopes !== null && typeof parsed.scopes === 'object' && !Array.isArray(parsed.scopes)) {
        for (const [id, value] of Object.entries(parsed.scopes)) {
          if (typeof id !== 'string' || !Array.isArray(value)) continue
          const scopes = value.filter(scope => typeof scope === 'string')
          if (scopes.length > 0) preferences.scopes[id] = scopes
        }
      }
      // Collapsed source groups are view state: remember only explicit `true`.
      if (parsed.collapsed !== null && typeof parsed.collapsed === 'object' && !Array.isArray(parsed.collapsed)) {
        for (const [id, value] of Object.entries(parsed.collapsed)) {
          if (typeof id === 'string' && value === true) preferences.collapsed[id] = true
        }
      }
      return preferences
    }

    // --------------------------------------------------------------- store

    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          state = next
          for (const listener of [...listeners]) {
            try { listener() } catch (error) { console.error('dsh-mm-keyboard: store listener failed', error) }
          }
        },
      }
    }

    // -------------------------------------------------------------- service

    function createKeymapService(ctx, t, platform) {
      let preferences = loadPreferences(platform)
      let disposed = false
      let recordingActive = false
      let overlayOpen = false
      let pending = null
      let pendingTimer
      let index = new Map()
      let systemEntries = []
      let sidebarCache = null
      const actions = new Map()
      const modules = new Map()
      const customScopes = new Map()
      const unsubscribers = []
      const store = createStore({ actions: [], pending: null, recording: false, timeoutMs: preferences.timeoutMs, overlayOpen: false, collapsed: {} })

      /** A registrant-provided thunk must never break dispatch or the page. */
      function safeText(read, fallback) {
        try {
          const value = read()
          return typeof value === 'string' ? value : String(value ?? fallback)
        } catch (error) {
          console.error('dsh-mm-keyboard: plugin text failed', error)
          return fallback
        }
      }

      function scopeLabel(id) {
        const custom = customScopes.get(id)
        if (custom !== undefined) return safeText(custom.label, id)
        return BUILTIN_SCOPES.includes(id) ? t('scope.' + id) : id
      }

      function scopeOptions() {
        const options = BUILTIN_SCOPES.map(id => ({ id, label: t('scope.' + id) }))
        for (const scope of customScopes.values()) options.push({ id: scope.id, label: safeText(scope.label, scope.id) })
        return options
      }

      function scopeExists(id) {
        return BUILTIN_SCOPES.includes(id) || customScopes.has(id)
      }

      function moduleOf(id, fallbackTitle) {
        const existing = modules.get(id)
        if (existing !== undefined) return existing
        const record = { id, title: fallbackTitle ?? (() => id) }
        modules.set(id, record)
        return record
      }

      function normalizeModule(input) {
        if (typeof input === 'string') return { id: input, title: () => input }
        if (input === null || typeof input !== 'object') throw new Error('A keymap module needs an id')
        const id = String(input.id ?? '')
        if (!MODULE_ID_PATTERN.test(id)) throw new Error('Invalid keymap module id: ' + id)
        const title = typeof input.title === 'function' ? input.title : () => String(input.title ?? id)
        return { id, title }
      }

      function normalizeAction(input, moduleRecord) {
        if (input === null || typeof input !== 'object') throw new Error('Invalid keymap action')
        const id = String(input.id ?? '')
        if (!ID_PATTERN.test(id)) throw new Error('Invalid keymap action id: ' + id)
        if (actions.has(id)) throw new Error('Duplicate keymap action: ' + id)
        if (typeof input.run !== 'function') throw new Error('Keymap action ' + id + ' needs a run function')
        const label = typeof input.label === 'function' ? input.label : () => String(input.label ?? id)
        const description = typeof input.description === 'function' ? input.description : () => String(input.description ?? '')
        const scopes = Array.isArray(input.scopes) && input.scopes.length > 0
          ? input.scopes.map(String)
          : ['global']
        const defaultSteps = normalizeSteps(input.defaultSequence, platform)
        if (defaultSteps !== null && defaultSteps[0].modifiers.length === 0) {
          throw new Error('Keymap action ' + id + ' must start with a modifier')
        }
        return {
          id,
          moduleId: moduleRecord.id,
          label,
          description,
          scopes: scopes.length > 0 ? scopes : ['global'],          defaultSteps,
          order: Number.isFinite(input.order) ? input.order : 0,
          run: input.run,
          when: typeof input.when === 'function' ? input.when : null,
        }
      }

      function topModal() {
        const nodes = document.querySelectorAll(MODAL_SELECTOR)
        return nodes.length === 0 ? null : nodes[nodes.length - 1]
      }

      function leftSidebarColumn() {
        if (sidebarCache !== null && sidebarCache.isConnected) return sidebarCache
        const frame = document.querySelector('[data-shell-bottom]')?.parentElement
        const scrollport = document.querySelector('[data-sidebar-scrollport]')
        if (!frame || !scrollport) {
          sidebarCache = null
          return null
        }
        sidebarCache = Array.from(frame.children).find(child => child.contains(scrollport)) ?? null
        return sidebarCache
      }

      /**
       * Resolve the focused element into a set of active location ids.
       * @returns the active scopes, the top dialog id, and the DOM target.
       */
      function resolveContext(target) {
        const element = target instanceof Element ? target : document.activeElement
        const active = new Set(['global'])
        let region = 'page'
        if (element instanceof Element) {
          if (element.closest('.xterm')) region = 'terminal'
          else if (element.closest(EDITABLE_SELECTOR)) region = 'editable'
          active.add(region)
          if (element.closest(COMPOSER_SELECTOR)) active.add('composer')
          if (element.closest(CHAT_SELECTOR)) active.add('chat')
          if (element.closest(RIGHTBAR_SELECTOR)) active.add('sidebarRight')
          const sidebar = leftSidebarColumn()
          if (sidebar !== null && sidebar.contains(element)) active.add('sidebar')
        } else {
          active.add('page')
        }
        const modalNode = topModal()
        let modal = null
        if (modalNode !== null) {
          modal = modalNode.getAttribute('data-shortcut-modal')
            ?? (modalNode.matches('[role="menu"]') ? 'menu' : 'dialog')
          active.add('dialog')
          if (modal === 'settings') active.add('settings')
          if (modalNode.matches('[role="menu"]')) active.add('menu')
        } else {
          active.add('main')
        }
        for (const scope of customScopes.values()) {
          try {
            if (scope.match(element, modalNode)) active.add(scope.id)
          } catch (error) {
            console.error('dsh-mm-keyboard: scope "' + scope.id + '" failed', error)
          }
        }
        return { active, modal, region, element: element instanceof Element ? element : null }
      }

      function scopesPass(scopeIds, active) {
        const locations = scopeIds.filter(id => !STATE_SCOPES.includes(id))
        const states = scopeIds.filter(id => STATE_SCOPES.includes(id))
        if (locations.length > 0 && !locations.some(id => active.has(id))) return false
        if (states.length > 0 && !states.some(id => active.has(id))) return false
        return true
      }

      function activeFor(row, context) {
        if (!scopesPass(row.scopeIds, context.active)) return false
        if (row.action.when === null) return true
        try {
          return row.action.when({
            scopes: [...context.active],
            modal: context.modal,
            region: context.region,
            target: context.element,
          }) !== false
        } catch (error) {
          console.error('dsh-mm-keyboard: action "' + row.action.id + '" rejected by its guard', error)
          return false
        }
      }

      function cancelPending() {
        window.clearTimeout(pendingTimer)
        pendingTimer = undefined
        if (pending === null) return
        pending = null
        publish()
      }

      function armTimer() {
        window.clearTimeout(pendingTimer)
        pendingTimer = window.setTimeout(() => {
          pending = null
          pendingTimer = undefined
          publish()
        }, preferences.timeoutMs)
      }

      function pendingView() {
        if (pending === null) return null
        const prefix = pending.candidates[0].steps.slice(0, pending.nextIndex)
        return {
          prefix: prefix.map(step => capsForStep(step, platform)),
          options: pending.candidates
            .filter(candidate => candidate.steps.length > pending.nextIndex)
            .map(candidate => ({
              id: candidate.action.id,
              label: safeText(candidate.action.label, candidate.action.id),
              caps: capsForStep(candidate.steps[pending.nextIndex], platform),
            })),
        }
      }

      function publish() {
        if (disposed) return
        store.set({
          actions: currentViews,
          pending: pendingView(),
          recording: recordingActive,
          timeoutMs: preferences.timeoutMs,
          overlayOpen,
          collapsed: { ...preferences.collapsed },
          revision: revisionCounter,
        })
      }

      let revisionCounter = 0
      let currentViews = []

      function refresh() {
        if (disposed) return
        const catalog = ctx.shortcuts.catalog.getSnapshot()
        const fixed = ctx.shortcuts.fixedCatalog.getSnapshot()
        systemEntries = []
        for (const row of catalog) {
          if (row.binding !== null) {
            systemEntries.push({ code: row.binding.code, secondCode: row.binding.secondCode,
              modifiers: row.binding.modifiers.join('+'), label: row.label, kind: 'system' })
          }
        }
        for (const row of fixed) {
          for (const binding of row.bindings) {
            systemEntries.push({ code: binding.code, secondCode: binding.secondCode,
              modifiers: binding.modifiers.join('+'), label: row.label, kind: 'fixed' })
          }
        }
        const rows = [...actions.values()].map((action) => {
          const hasBindingOverride = Object.hasOwn(preferences.bindings, action.id)
          const steps = hasBindingOverride ? preferences.bindings[action.id] : action.defaultSteps
          const hasScopeOverride = Object.hasOwn(preferences.scopes, action.id)
          const scopeIds = (hasScopeOverride ? preferences.scopes[action.id] : action.scopes).filter(scopeExists)
          return {
            action,
            steps,
            scopeIds: scopeIds.length > 0 ? scopeIds : action.scopes,
            modified: hasBindingOverride || hasScopeOverride,
            // `blockedBy` names the earlier owner that keeps this key; null when usable.
            blockedBy: null,
            signature: steps === null ? null : sequenceKey(steps),
          }
        })
        // First registered, first served: `actions` is a Map, so iteration order is
        // registration order. Built-in shortcuts are ahead of every plugin action.
        // A later action whose sequence collides with an earlier owner yields and is
        // disabled until its binding changes. See `sequencesCollide` for the rule;
        // a system entry is a single key, so it collides when the action's first
        // step is that key (or either key of a system two-key chord).
        const taken = systemEntries.map(entry => ({
          modifiers: entry.modifiers,
          code: entry.code,
          secondCode: entry.secondCode,
          steps: null,
          owner: { kind: entry.kind, label: entry.label },
        }))
        for (const row of rows) {
          if (row.signature === null) continue
          const first = row.steps[0]
          const modifiers = first.modifiers.join('+')
          const hit = taken.find(entry => {
            if (entry.modifiers !== modifiers) return false
            if (entry.steps !== null) return sequencesCollide(entry.steps, row.steps)
            return entry.code === first.code || entry.secondCode === first.code
          })
          if (hit !== undefined) {
            row.blockedBy = hit.owner
            continue
          }
          taken.push({ modifiers, code: first.code, secondCode: undefined, steps: row.steps,
            owner: { kind: 'action', label: safeText(row.action.label, row.action.id) } })
        }
        currentViews = rows.map(row => ({
          id: row.action.id,
          moduleId: row.action.moduleId,
          moduleTitle: safeText(modules.get(row.action.moduleId).title, row.action.moduleId),
          label: safeText(row.action.label, row.action.id),
          description: safeText(row.action.description, ''),
          scopes: row.scopeIds,
          steps: row.steps,
          defaultSteps: row.action.defaultSteps,
          modified: row.modified,
          blocked: row.blockedBy !== null,
          blockedBy: row.blockedBy,
          order: row.action.order,
        }))
        index = new Map()
        for (const row of rows) {
          if (row.blockedBy !== null || row.steps === null || row.steps.length === 0) continue
          const key = stepKey(row.steps[0])
          const bucket = index.get(key)
          if (bucket === undefined) index.set(key, [row])
          else bucket.push(row)
        }
        // A catalog or locale refresh must not swallow a chord the user is typing;
        // only a candidate that disappeared or became conflicted cancels it.
        if (pending !== null) {
          const alive = new Set(currentViews.filter(view => !view.blocked).map(view => view.id))
          if (!pending.candidates.every(candidate => alive.has(candidate.action.id))) {
            pending = null
            window.clearTimeout(pendingTimer)
            pendingTimer = undefined
          }
        }
        revisionCounter += 1
        publish()
      }

      /**
       * Names of earlier owners a candidate binding would collide with.
       * System shortcuts always win; among plugin actions only those registered
       * before `excludeId` block it, so re-binding may displace later arrivals.
       * @param steps - candidate sequence, or null to unbind.
       * @param excludeId - the action being edited.
       * @returns labels of blocking owners; empty when the binding is acceptable.
       */
      function describeConflicts(steps, excludeId) {
        const names = []
        if (steps === null || steps.length === 0) return names
        const first = steps[0]
        const modifiers = first.modifiers.join('+')
        for (const entry of systemEntries) {
          if (entry.modifiers !== modifiers) continue
          if (entry.code === first.code || entry.secondCode === first.code) names.push(entry.label)
        }
        let passedEdited = false
        for (const action of actions.values()) {
          if (action.id === excludeId) { passedEdited = true; continue }
          // Only actions registered earlier than the edited one can block it;
          // later arrivals yield to a re-binding of an earlier action.
          if (passedEdited) continue
          const hasOverride = Object.hasOwn(preferences.bindings, action.id)
          const other = hasOverride ? preferences.bindings[action.id] : action.defaultSteps
          if (other === null || other === undefined) continue
          if (sequencesCollide(steps, other)) {
            names.push(safeText(action.label, action.id))
          }
        }
        return [...new Set(names)]
      }

      function persist() {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
          return true
        } catch (error) {
          console.error('dsh-mm-keyboard: storing bindings failed', error)
          return false
        }
      }

      function reloadPreferences() {
        const next = loadPreferences(platform)
        preferences.timeoutMs = next.timeoutMs
        preferences.bindings = next.bindings
        preferences.scopes = next.scopes
        preferences.collapsed = next.collapsed
        refresh()
      }

      function run(row, event, context) {
        const payload = {
          source: 'keyboard',
          scopes: [...context.active],
          modal: context.modal,
          region: context.region,
          target: context.element,
          event,
        }
        try {
          const result = row.action.run(payload)
          if (result !== null && typeof result === 'object' && typeof result.then === 'function') {
            result.catch(error => { console.error('dsh-mm-keyboard: action "' + row.action.id + '" failed', error) })
          }
        } catch (error) {
          console.error('dsh-mm-keyboard: action "' + row.action.id + '" failed', error)
        }
      }

      function consume(event) {
        event.preventDefault()
        event.stopPropagation()
      }

      function handleKeyDown(event) {
        if (disposed || recordingActive) return
        if (event.defaultPrevented || event.isComposing || event.key === 'Dead') return
        if (typeof event.getModifierState === 'function' && event.getModifierState('AltGraph')) return
        if (event.repeat) return
        const code = canonicalCode(event.code)
        if (code === null) return
        const step = { code, modifiers: eventModifiers(event) }
        const path = typeof event.composedPath === 'function' ? event.composedPath() : []
        const target = path.find(node => node instanceof Element) ?? document.activeElement
        let context = null
        const ensureContext = () => {
          if (context === null) context = resolveContext(target)
          return context
        }
        if (pending !== null) {
          if (code === 'Escape' && step.modifiers.length === 0) {
            consume(event)
            cancelPending()
            return
          }
          const at = pending.nextIndex
          // Exact matches win; a press that still holds the prefix modifiers
          // (Alt kept down after Alt+L) completes the chord as a fallback.
          const eligible = pending.candidates.filter(candidate => candidate.steps[at] !== undefined)
          const exact = eligible.filter(candidate => sameStep(candidate.steps[at], step))
          const loose = exact.length > 0 ? [] : eligible.filter(candidate => stepMatches(
            candidate.steps[at], step, prefixModifiers(candidate.steps, at)))
          const matched = [...exact, ...loose]
          if (matched.length === 0) {
            cancelPending()
          } else {
            consume(event)
            const completed = matched.filter(candidate => candidate.steps.length === pending.nextIndex + 1)
            if (completed.length === 1) {
              const decided = ensureContext()
              pending = null
              window.clearTimeout(pendingTimer)
              pendingTimer = undefined
              publish()
              run(completed[0], event, decided)
              return
            }
            if (completed.length > 1) {
              cancelPending()
              return
            }
            pending = { candidates: matched, nextIndex: pending.nextIndex + 1 }
            armTimer()
            publish()
            return
          }
        }
        const candidates = (index.get(stepKey(step)) ?? []).filter(row => activeFor(row, ensureContext()))
        if (candidates.length === 0) return
        consume(event)
        if (candidates.length === 1 && candidates[0].steps.length === 1) {
          run(candidates[0], event, ensureContext())
          return
        }
        pending = { candidates, nextIndex: 1 }
        armTimer()
        publish()
      }

      function resetPending() {
        if (pending === null) return
        cancelPending()
      }

      function install() {
        const onStorage = (event) => {
          if (event.key === null || event.key === STORAGE_KEY) reloadPreferences()
        }
        window.addEventListener('keydown', handleKeyDown, true)
        window.addEventListener('blur', resetPending)
        document.addEventListener('focusin', resetPending, true)
        document.addEventListener('pointerdown', resetPending, true)
        document.addEventListener('compositionstart', resetPending, true)
        window.addEventListener('storage', onStorage)
        unsubscribers.push(ctx.shortcuts.catalog.subscribe(() => { refresh() }))
        unsubscribers.push(ctx.shortcuts.fixedCatalog.subscribe(() => { refresh() }))
        unsubscribers.push(ctx.locale.subscribe(() => { refresh() }))
        return () => {
          window.removeEventListener('keydown', handleKeyDown, true)
          window.removeEventListener('blur', resetPending)
          document.removeEventListener('focusin', resetPending, true)
          document.removeEventListener('pointerdown', resetPending, true)
          document.removeEventListener('compositionstart', resetPending, true)
          window.removeEventListener('storage', onStorage)
          while (unsubscribers.length > 0) {
            const off = unsubscribers.pop()
            try { off() } catch (_error) { /* already disposed with its owner */ }
          }
          window.clearTimeout(pendingTimer)
          pending = null
        }
      }

      function setRecording(active) {
        const next = !!active
        if (recordingActive === next) return
        recordingActive = next
        if (next) {
          window.clearTimeout(pendingTimer)
          pending = null
        }
        publish()
      }

      function openOverlay() {
        if (disposed || overlayOpen) return
        overlayOpen = true
        publish()
      }

      function closeOverlay() {
        if (!overlayOpen) return
        overlayOpen = false
        publish()
      }

      /** Collapse or expand one source group; the choice survives reloads. */
      function toggleCollapsed(sourceId) {
        if (disposed || typeof sourceId !== 'string' || sourceId === '') return
        if (preferences.collapsed[sourceId] === true) delete preferences.collapsed[sourceId]
        else preferences.collapsed[sourceId] = true
        persist()
        publish()
      }

      function collapseAll(sourceIds) {
        for (const id of sourceIds) preferences.collapsed[id] = true
        persist()
        publish()
      }

      function expandAll() {
        preferences.collapsed = {}
        persist()
        publish()
      }

      function registerAction(input, moduleInput) {
        const moduleRecord = moduleInput === undefined
          ? moduleOf(String(input?.moduleId ?? String(input?.id ?? '').split('.')[0]), null)
          : normalizeModule(moduleInput)
        const module = modules.get(moduleRecord.id) ?? moduleRecord
        if (!modules.has(moduleRecord.id)) modules.set(moduleRecord.id, moduleRecord)
        const action = normalizeAction(input, module)
        actions.set(action.id, action)
        refresh()
        return () => {
          if (actions.get(action.id) !== action) return
          actions.delete(action.id)
          refresh()
        }
      }

      function registerModule(input) {
        if (input === null || typeof input !== 'object') throw new Error('A keymap module needs a definition')
        const moduleRecord = normalizeModule(input)
        const disposers = []
        modules.set(moduleRecord.id, moduleRecord)
        try {
          for (const action of Array.isArray(input.actions) ? input.actions : []) {
            disposers.push(registerAction(action, moduleRecord))
          }
        } catch (error) {
          for (const dispose of disposers) dispose()
          throw error
        }
        refresh()
        return () => {
          for (const dispose of disposers) dispose()
          if (modules.get(moduleRecord.id) === moduleRecord && ![...actions.values()].some(action => action.moduleId === moduleRecord.id)) {
            modules.delete(moduleRecord.id)
          }
          refresh()
        }
      }

      function registerScope(input) {
        if (input === null || typeof input !== 'object') throw new Error('Invalid keymap scope')
        const id = String(input.id ?? '')
        if (id === '' || BUILTIN_SCOPES.includes(id)) throw new Error('Invalid keymap scope id: ' + id)
        if (customScopes.has(id)) throw new Error('Duplicate keymap scope: ' + id)
        if (typeof input.match !== 'function') throw new Error('Keymap scope ' + id + ' needs a match function')
        const scope = {
          id,
          label: typeof input.label === 'function' ? input.label : () => String(input.label ?? id),
          match: input.match,
        }
        customScopes.set(id, scope)
        refresh()
        return () => {
          if (customScopes.get(id) !== scope) return
          customScopes.delete(id)
          refresh()
        }
      }

      function saveAction(id, patch) {
        const action = actions.get(id)
        if (action === undefined) return { status: 'missing' }
        let steps
        try {
          steps = normalizeSteps(patch?.steps, platform)
        } catch (_error) {
          return { status: 'invalid' }
        }
        if (steps !== null && steps[0].modifiers.length === 0) return { status: 'invalid' }
        let scopes
        if (Array.isArray(patch?.scopes)) {
          scopes = patch.scopes.map(String).filter(scopeExists)
          if (scopes.length === 0) return { status: 'invalid' }
        }
        const conflicts = describeConflicts(steps, id)
        if (conflicts.length > 0) return { status: 'conflict', names: conflicts }
        preferences.bindings[id] = steps
        if (scopes !== undefined) preferences.scopes[id] = scopes
        const stored = persist()
        refresh()
        return { status: stored ? 'saved' : 'storage-failed' }
      }

      function resetAction(id) {
        const removed = Object.hasOwn(preferences.bindings, id) || Object.hasOwn(preferences.scopes, id)
        delete preferences.bindings[id]
        delete preferences.scopes[id]
        if (!removed) return 'saved'
        const stored = persist()
        refresh()
        return stored ? 'saved' : 'storage-failed'
      }

      function clearAction(id) {
        if (!actions.has(id)) return 'missing'
        preferences.bindings[id] = null
        const stored = persist()
        refresh()
        return stored ? 'saved' : 'storage-failed'
      }

      function resetAll() {
        preferences.bindings = {}
        preferences.scopes = {}
        const stored = persist()
        refresh()
        return stored ? 'saved' : 'storage-failed'
      }

      function setTimeoutMs(ms) {
        const value = Math.min(4000, Math.max(300, Math.round(Number(ms))))
        if (!Number.isFinite(value)) return 'invalid'
        preferences.timeoutMs = value
        const stored = persist()
        refresh()
        return stored ? 'saved' : 'storage-failed'
      }

      function dispose() {
        disposed = true
        window.clearTimeout(pendingTimer)
        pending = null
      }

      // Seed the observable before the first paint.
      refresh()

      return {
        getSnapshot: store.getSnapshot,
        subscribe: store.subscribe,
        registerAction,
        registerModule,
        registerScope,
        getAction(id) {
          return currentViews.find(view => view.id === id)
        },
        saveAction,
        resetAction,
        clearAction,
        resetAll,
        setTimeoutMs,
        setRecording,
        openOverlay,
        closeOverlay,
        toggleCollapsed,
        collapseAll,
        expandAll,
        scopeOptions,
        scopeLabel,
        resolveContext,
        install,
        dispose,
      }    }

    // ------------------------------------------------------------- artwork

    function KeyboardIcon(props) {
      const size = Number.isFinite(props?.size) ? props.size : 18
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true',
      },
        h('rect', { x: 2.4, y: 6, width: 19.2, height: 12, rx: 3, stroke: 'currentColor', strokeWidth: 1.5 }),
        h('path', {
          d: 'M6 9.8h.6M9.3 9.8h.6M12.6 9.8h.6M15.9 9.8h.6M19.2 9.8h.6M6 13h.6M9.3 13h.6M12.6 13h.6M15.9 13h.6M19.2 13h.6M7.2 15.9h9.6',
          stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round',
        }))
    }

    // ------------------------------------------------------------------ css

    const KEYCAP_CSS = `
.mmk-keys { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.mmk-step { display: inline-flex; align-items: center; gap: 2px; }
.mmk-cap { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; padding: 0 5px; border-radius: 5px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 600; line-height: 1; }
.mmk-plus { color: var(--dsw-alias-label-tertiary); font-size: 10px; padding: 0 1px; }
.mmk-seqArrow { color: var(--dsw-alias-label-tertiary); font-size: 11px; padding: 0 1px; }
.mmk-unset { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
`

    const PAGE_CSS = `
.mmk-page { display: flex; flex-direction: column; gap: 16px; color: var(--dsw-alias-label-primary); }
.mmk-head { display: flex; flex-direction: column; gap: 6px; }
.mmk-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
.mmk-hint { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.mmk-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mmk-search { flex: 1 1 180px; min-width: 140px; height: 32px; padding: 0 10px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 13px; }
.mmk-select { height: 32px; padding: 0 8px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 13px; }
.mmk-search:focus-visible, .mmk-select:focus-visible, .mmk-action:focus-visible, .mmk-chip:focus-visible, .mmk-recorder:focus-visible, .mmk-primary:focus-visible, .mmk-secondary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.mmk-timeout { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.mmk-notice { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.mmk-notice[data-tone="error"] { color: var(--dsw-alias-state-error-primary); }
.mmk-notice[data-tone="success"] { color: var(--dsw-alias-state-success-primary); }
.mmk-notice[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary); }
.mmk-toolbarActions { display: inline-flex; align-items: center; gap: 2px; margin-left: auto; }
.mmk-tableMeta { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.mmk-groups { display: flex; flex-direction: column; gap: 18px; }
.mmk-group { display: flex; flex-direction: column; gap: 6px; }
.mmk-groupHead { display: flex; align-items: center; gap: 6px; width: 100%; margin: 0; padding: 4px 6px 4px 2px; border: none; border-radius: 8px; background: transparent; text-align: left; cursor: pointer; color: inherit; }
.mmk-groupHead:hover { background: var(--dsw-alias-interactive-bg-hover); }
.mmk-groupHead:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.mmk-groupChevron { flex: none; width: 0; height: 0; border-left: 5px solid var(--dsw-alias-label-tertiary); border-top: 4px solid transparent; border-bottom: 4px solid transparent; transition: transform 120ms ease; }
.mmk-groupHead[aria-expanded="true"] .mmk-groupChevron { transform: rotate(90deg); }
.mmk-groupTitle { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.mmk-groupCount { margin-left: 8px; font-size: 11px; font-weight: 500; color: var(--dsw-alias-label-tertiary); }
.mmk-tableMetaActions { display: inline-flex; align-items: center; gap: 2px; }
.mmk-tableWrap { border: 0.5px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; }
.mmk-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.mmk-table th { padding: 8px 10px; text-align: left; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border-bottom: 0.5px solid var(--dsw-alias-border-l2); white-space: nowrap; }
.mmk-table td { padding: 9px 10px; border-bottom: 0.5px solid var(--dsw-alias-border-l1); vertical-align: top; }
.mmk-table tbody tr:last-child td { border-bottom: none; }
.mmk-tr:hover td { background: var(--dsw-alias-interactive-bg-hover); }
.mmk-cellCommand { min-width: 0; }
.mmk-cellSource { font-size: 12px; line-height: 20px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.mmk-commandHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 6px; }
.mmk-commandTitle { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.mmk-editorRow .mmk-editorCell { padding: 0 10px 10px; border-bottom: 0.5px solid var(--dsw-alias-border-l1); }
.mmk-editorRow:last-child .mmk-editorCell { border-bottom: none; }
.mmk-editorRow .mmk-editor { margin: 0; }
.mmk-rowLabel { font-size: 14px; line-height: 20px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.mmk-rowDescription { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.mmk-rowStatus { font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-state-success-primary); }
.mmk-rowStatus[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary); }
.mmk-rowStatus[data-tone="error"] { color: var(--dsw-alias-state-error-primary); }
.mmk-dirty { font-size: 11px; font-weight: 500; color: var(--dsw-alias-state-warn-primary); }
.mmk-badges { display: flex; flex-wrap: wrap; gap: 4px; }
.mmk-badge { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px; font-size: 11px; line-height: 1; border: 0.5px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
.mmk-badgeScope { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.mmk-badgeState { border-style: dashed; color: var(--dsw-alias-label-secondary); }
.mmk-badgeFixed { color: var(--dsw-alias-label-tertiary); }
.mmk-badgeModified { color: var(--dsw-alias-state-business-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 30%, transparent); }
.mmk-badgeWarn { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 35%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent); }
.mmk-badgeError { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 35%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); }
.mmk-actionDanger { color: var(--dsw-alias-state-error-primary); }
.mmk-rowActions { display: inline-flex; align-items: center; gap: 2px; }
.mmk-action { border: none; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 20px; padding: 3px 7px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
@media (hover: hover) { .mmk-action:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); } }
.mmk-action:disabled { opacity: 0.45; cursor: default; }
.mmk-editor { margin: 4px 0 10px; padding: 12px; border-radius: 10px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 10px; }
.mmk-editorHead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.mmk-editorHeadMeta { display: inline-flex; align-items: baseline; gap: 8px; }
.mmk-editorTitle { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.mmk-editorTop { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mmk-recorder { min-height: 34px; min-width: 220px; display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 8px; border: 0.5px dashed var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; }
.mmk-recorder:focus { border-style: solid; border-color: var(--dsw-alias-brand-primary); }
.mmk-editorHint { font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.mmk-scopeBlock { display: flex; flex-direction: column; gap: 6px; }
.mmk-scopeHead { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.mmk-scopeHint { font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.mmk-scopes { display: flex; flex-wrap: wrap; gap: 6px; }
.mmk-chip { height: 26px; padding: 0 9px; border-radius: 999px; border: 0.5px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); font-size: 11.5px; cursor: pointer; }
.mmk-chip[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }
.mmk-editorFooter { display: flex; align-items: center; gap: 8px; }
.mmk-primary { height: 30px; padding: 0 14px; border-radius: 8px; border: none; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); font-size: 12px; font-weight: 500; cursor: pointer; }
.mmk-primary:disabled { opacity: 0.5; cursor: default; }
.mmk-secondary { height: 30px; padding: 0 12px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; cursor: pointer; }
.mmk-empty { padding: 28px 8px; text-align: center; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.mmk-srOnly { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
` + KEYCAP_CSS

    const HINT_CSS = `
.mmk-hintLayer { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 30; display: flex; align-items: center; gap: 10px; max-width: min(760px, calc(100vw - 64px)); padding: 8px 12px; border-radius: 10px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-overlay); box-shadow: 0 8px 24px color-mix(in srgb, #000 22%, transparent); color: var(--dsw-alias-label-primary); pointer-events: none; }
.mmk-hintLabel { flex: none; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.mmk-hintKeys { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.mmk-hintEllipsis { color: var(--dsw-alias-label-tertiary); font-size: 13px; flex: none; }
.mmk-hintOptions { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 10px; min-width: 0; }
.mmk-hintOption { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.mmk-hintCancel { flex: none; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
` + KEYCAP_CSS

    const OVERLAY_CSS = `
.mmk-overlayBackdrop { position: absolute; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; padding: 32px; background: var(--dsw-alias-bg-mask-1); pointer-events: auto; }
.mmk-overlayPanel { display: flex; flex-direction: column; width: min(920px, 100%); max-height: 100%; border-radius: 14px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); box-shadow: 0 16px 48px color-mix(in srgb, #000 28%, transparent); color: var(--dsw-alias-label-primary); overflow: hidden; }
.mmk-overlayPanel:focus { outline: none; }
.mmk-overlayHead { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px 10px; border-bottom: 0.5px solid var(--dsw-alias-border-l1); }
.mmk-overlayTitle { display: inline-flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; }
.mmk-overlayHint { font-size: 11.5px; font-weight: 400; color: var(--dsw-alias-label-tertiary); margin-left: 6px; }
.mmk-overlayBody { padding: 14px 18px 18px; overflow: auto; }
@media (max-width: 640px) { .mmk-overlayBackdrop { padding: 12px; } }
` + PAGE_CSS

    // ------------------------------------------------------- shared pieces

    function Keycaps(props) {
      const groups = props.groups
      if (groups === null || groups === undefined || groups.length === 0) {
        return h('span', { className: 'mmk-unset' }, props.empty)
      }
      return h('span', { className: 'mmk-keys', 'aria-label': groups.map(capsText).join(', ') },
        groups.map((caps, index) => h(React.Fragment, { key: index },
          index > 0 ? h('span', { className: 'mmk-seqArrow', 'aria-hidden': 'true' }, '›') : null,
          h('span', { className: 'mmk-step', 'aria-hidden': 'true' },
            caps.map((cap, capIndex) => h(React.Fragment, { key: capIndex },
              cap.join ? h('span', { className: 'mmk-plus', 'aria-hidden': 'true' }, '+') : null,
              h('span', { className: 'mmk-cap' }, cap.text)))))))
    }

    // ---------------------------------------------------------- plugin apply
    return {
      inject: ['slots', 'locale', 'shortcuts', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'dsh-mm-keyboard: dictionaries')
        const t = ctx.locale.bind(NS)
        const service = createKeymapService(ctx, t, ctx.shortcuts.platform)
        const platform = ctx.shortcuts.platform

        function issueText(issue) {
          switch (issue) {
            case 'reserved': return t('issue.reserved')
            case 'unsupported-browser': return t('issue.unsupportedBrowser')
            case 'modifier-required': return t('issue.modifierRequired')
            case 'unsupported-key': return t('issue.unsupportedKey')
            default: return t('save.failed')
          }
        }

        function systemFailure(result) {
          switch (result.status) {
            case 'conflict': {
              if (result.issue !== undefined && result.issue !== null) return issueText(result.issue)
              const names = (result.conflicts ?? []).map((id) => {
                const row = [...ctx.shortcuts.catalog.getSnapshot(), ...ctx.shortcuts.fixedCatalog.getSnapshot()]
                  .find(entry => entry.id === id)
                return row === undefined ? String(id) : row.label
              })
              return names.length > 0
                ? t('save.conflict', { names: names.join(', ') })
                : t('save.conflictGeneric')
            }
            case 'stale': return t('save.stale')
            case 'unreadable': return t('save.unreadable')
            case 'write-failed': return t('save.writeFailed')
            case 'not-ready': return t('save.notReady')
            default: return t('save.failed')
          }
        }

        class Boundary extends React.Component {
          constructor(props) {
            super(props)
            this.state = { failed: false }
          }
          static getDerivedStateFromError() {
            return { failed: true }
          }
          componentDidCatch(error) {
            console.error('dsh-mm-keyboard: settings page crashed', error)
          }
          render() {
            if (this.state.failed) {
              return h('div', { className: 'mmk-page' },
                h('style', null, PAGE_CSS),
                h('div', { className: 'mmk-empty' }, t('crash')))
            }
            return this.props.children
          }
        }

        function KeyboardRowEditor(props) {
          const row = props.row
          const initialSteps = row.kind === 'action'
            ? (row.steps ?? [])
            : (row.initialStep === null || row.initialStep === undefined ? [] : [row.initialStep])
          const [steps, setSteps] = React.useState(initialSteps)
          const [scopes, setScopes] = React.useState(row.scopeIds ?? [])
          const [message, setMessage] = React.useState('')
          const [tone, setTone] = React.useState('info')
          const [saving, setSaving] = React.useState(false)
          const [confirmDiscard, setConfirmDiscard] = React.useState(false)
          const recorderRef = React.useRef(null)
          const rootRef = React.useRef(null)
          const closeRef = React.useRef(() => {})
          const requestCloseRef = React.useRef(() => {})
          const noticeRef = React.useRef(() => {})
          const saveRef = React.useRef(() => {})
          const draftStarted = React.useRef(false)
          const latest = React.useRef({ steps, scopes })
          latest.current = { steps, scopes }
          closeRef.current = () => props.onClose()
          noticeRef.current = notice => props.onNotice(notice)
          const initialSignature = JSON.stringify(initialSteps) + '|' + JSON.stringify(row.scopeIds ?? [])
          const dirty = JSON.stringify(steps) + '|' + JSON.stringify(scopes) !== initialSignature
          function requestClose() {
            if (dirty) {
              setConfirmDiscard(true)
              return
            }
            closeRef.current()
          }
          requestCloseRef.current = requestClose

          function updateSteps(next) {
            const resolved = typeof next === 'function' ? next(latest.current.steps) : next
            latest.current = { ...latest.current, steps: resolved }
            setSteps(resolved)
          }

          function updateScopes(next) {
            latest.current = { ...latest.current, scopes: next }
            setScopes(next)
          }

          async function save() {
            if (saving) return
            const current = latest.current
            if (current.steps.length === 0) {
              setTone('error')
              setMessage(t('record.needKey'))
              return
            }
            if (current.steps[0].modifiers.length === 0) {
              setTone('error')
              setMessage(t('record.firstModifier'))
              return
            }
            setSaving(true)
            try {
              if (row.kind === 'system') {
                const binding = { code: current.steps[0].code, modifiers: current.steps[0].modifiers.slice() }
                const revision = ctx.shortcuts.config.getSnapshot().revision
                const result = await ctx.shortcuts.edit({ type: 'set', id: row.id, binding }, revision)
                if (result.status === 'saved') {
                  noticeRef.current({ tone: 'success', text: t('record.saved') })
                  closeRef.current()
                } else {
                  setTone('error')
                  setMessage(systemFailure(result))
                }
              } else {
                const result = service.saveAction(row.id, { steps: current.steps, scopes: current.scopes })
                if (result.status === 'saved') {
                  noticeRef.current({ tone: 'success', text: t('record.saved') })
                  closeRef.current()
                } else if (result.status === 'conflict') {
                  setTone('error')
                  setMessage(t('save.conflict', { names: result.names.join(', ') }))
                } else if (result.status === 'storage-failed') {
                  setTone('warn')
                  setMessage(t('save.storageFailed'))
                } else {
                  setTone('error')
                  setMessage(t('save.failed'))
                }
              }
            } catch (error) {
              console.error('dsh-mm-keyboard: saving shortcut failed', error)
              setTone('error')
              setMessage(t('save.failed'))
            } finally {
              setSaving(false)
            }
          }
          saveRef.current = save

          React.useLayoutEffect(() => {
            service.setRecording(true)
            try {
              const request = ctx.shortcuts.recording(true)
              if (request !== null && typeof request === 'object' && typeof request.catch === 'function') request.catch(() => {})
            } catch (_error) { /* Web has no native keyboard bridge. */ }
            const recorder = recorderRef.current
            if (recorder !== null && typeof recorder.focus === 'function') recorder.focus()
            const down = (event) => {
              const root = rootRef.current
              const active = document.activeElement
              if (root === null || !(active instanceof Node) || !root.contains(active)) return
              if (event.isComposing || event.key === 'Dead') return
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                if (!event.repeat) requestCloseRef.current()
                return
              }
              if (active !== recorderRef.current) return
              // Tab must keep moving focus so the editor stays keyboard-reachable.
              if (event.key === 'Tab') return
              if (typeof event.getModifierState === 'function' && event.getModifierState('AltGraph')) return
              if (event.repeat) {
                event.preventDefault()
                event.stopPropagation()
                return
              }
              const noModifiers = !event.ctrlKey && !event.altKey && !event.metaKey
              if (event.code === 'Backspace' && noModifiers) {
                event.preventDefault()
                event.stopPropagation()
                updateSteps(previous => previous.slice(0, -1))
                return
              }
              if (event.key === 'Enter' && noModifiers) {
                event.preventDefault()
                event.stopPropagation()
                saveRef.current()
                return
              }
              const code = canonicalCode(event.code)
              if (code === null) {
                if (!/^(Control|Alt|Shift|Meta)(Left|Right)$/u.test(event.code)) {
                  setTone('error')
                  setMessage(t('record.unsupported'))
                }
                return
              }
              const step = { code, modifiers: eventModifiers(event) }
              event.preventDefault()
              event.stopPropagation()
              if (row.kind === 'system') updateSteps([step])
              else if (!draftStarted.current) {
                // The shown binding is the starting point; the first recorded key
                // replaces it so editing always begins a fresh sequence.
                draftStarted.current = true
                updateSteps([step])
              } else updateSteps(previous => (previous.length >= MAX_STEPS ? [step] : [...previous, step]))
            }
            document.addEventListener('keydown', down, true)
            return () => {
              document.removeEventListener('keydown', down, true)
              service.setRecording(false)
              try {
                const request = ctx.shortcuts.recording(false)
                if (request !== null && typeof request === 'object' && typeof request.catch === 'function') request.catch(() => {})
              } catch (_error) { /* Web has no native keyboard bridge. */ }
            }
          }, [])

          function toggleScope(id) {
            const current = latest.current.scopes
            if (current.includes(id)) {
              const next = current.filter(scope => scope !== id)
              if (next.length === 0) {
                setTone('error')
                setMessage(t('scope.needOne'))
                return
              }
              updateScopes(next)
            } else {
              // A concrete location replaces "anywhere"; "anywhere" replaces locations.
              const state = STATE_SCOPES.includes(id)
              let next = current
              if (!state) next = id === 'global'
                ? next.filter(scope => STATE_SCOPES.includes(scope))
                : next.filter(scope => scope !== 'global')
              updateScopes([...next, id])
            }
          }

          const scopeChoices = service.scopeOptions()
          const locationChoices = scopeChoices.filter(choice => !STATE_SCOPES.includes(choice.id))
          const stateChoices = scopeChoices.filter(choice => STATE_SCOPES.includes(choice.id))
          const kindHint = row.kind === 'system' ? t('record.hintSystem') : t('record.hintSequence')
          const prompt = row.kind === 'system' ? t('record.systemPrompt') : t('record.sequencePrompt')
          const recorderLabel = steps.length === 0
            ? prompt
            : steps.map(step => capsText(capsForStep(step, platform))).join(' then ')

          function chips(choices, label) {
            return h('div', { className: 'mmk-scopes', role: 'group', 'aria-label': label },
              choices.map(choice => h('button', {
                key: choice.id,
                type: 'button',
                className: 'mmk-chip',
                'aria-pressed': scopes.includes(choice.id),
                disabled: saving,
                onClick: () => toggleScope(choice.id),
              }, choice.label)))
          }

          return h('div', { className: 'mmk-editor', ref: rootRef, role: 'group', 'aria-label': row.label },
            h('div', { className: 'mmk-editorHead' },
              h('span', { className: 'mmk-editorTitle' }, row.label),
              h('span', { className: 'mmk-editorHeadMeta' },
                dirty ? h('span', { className: 'mmk-dirty' }, t('editor.unsaved')) : null,
                row.kind === 'system' && row.pair === true ? h('span', { className: 'mmk-editorHint' }, t('pairNote')) : null)),
            h('div', { className: 'mmk-editorTop' },
              h('button', {
                ref: recorderRef,
                type: 'button',
                className: 'mmk-recorder',
                'aria-label': row.label + ': ' + recorderLabel,
                onClick: () => {
                  setMessage('')
                  draftStarted.current = false
                  updateSteps([])
                  if (recorderRef.current !== null) recorderRef.current.focus()
                },
              }, steps.length === 0
                ? prompt
                : h(Keycaps, { groups: steps.map(step => capsForStep(step, platform)), empty: prompt }))),
            h('div', { className: 'mmk-editorHint' }, kindHint),
            row.kind === 'action'
              ? h(React.Fragment, null,
                h('div', { className: 'mmk-scopeBlock' },
                  h('span', { className: 'mmk-scopeHead' }, t('scope.locations')),
                  chips(locationChoices, t('scope.locations')),
                  h('div', { className: 'mmk-scopeHint' }, t('scope.locationHint'))),
                h('div', { className: 'mmk-scopeBlock' },
                  h('span', { className: 'mmk-scopeHead' }, t('scope.states')),
                  chips(stateChoices, t('scope.states')),
                  h('div', { className: 'mmk-scopeHint' }, t('scope.stateHint'))))
              : null,
            message === '' ? null : h('div', { className: 'mmk-notice', 'data-tone': tone, role: 'status' }, message),
            confirmDiscard
              ? h(React.Fragment, null,
                h('div', { className: 'mmk-notice', 'data-tone': 'warn', role: 'status' }, t('editor.discard')),
                h('div', { className: 'mmk-editorFooter' },
                  h('button', { type: 'button', className: 'mmk-primary mmk-actionDanger', disabled: saving, onClick: () => { closeRef.current() } }, t('editor.discardConfirm')),
                  h('button', { type: 'button', className: 'mmk-secondary', disabled: saving, onClick: () => setConfirmDiscard(false) }, t('editor.keepEditing'))))
              : h('div', { className: 'mmk-editorFooter' },
                h('button', { type: 'button', className: 'mmk-primary', disabled: saving, onClick: () => { saveRef.current() } }, t('button.save')),
                h('button', { type: 'button', className: 'mmk-secondary', disabled: saving, onClick: () => { requestCloseRef.current() } }, t('button.cancel'))))
        }

        function KeyboardPageBody(props) {
          const snapshot = useObservable(service)
          const catalog = useObservable(ctx.shortcuts.catalog)
          const fixedCatalog = useObservable(ctx.shortcuts.fixedCatalog)
          const config = useObservable(ctx.shortcuts.config)
          const [query, setQuery] = React.useState('')
          const [scopeFilter, setScopeFilter] = React.useState('all')
          const [sourceFilter, setSourceFilter] = React.useState('all')
          const [editorKey, setEditorKey] = React.useState(null)
          const [notice, setNotice] = React.useState(null)
          const [confirmRestore, setConfirmRestore] = React.useState(false)
          const [confirmSystemRestore, setConfirmSystemRestore] = React.useState(false)
          const [rowStatus, setRowStatus] = React.useState(null)
          const [clearKey, setClearKey] = React.useState(null)
          React.useEffect(() => {
            if (rowStatus === null) return undefined
            const timer = window.setTimeout(() => setRowStatus(null), 2800)
            return () => window.clearTimeout(timer)
          }, [rowStatus])

          const actions = snapshot.actions

          const systemRows = catalog.map(entry => ({
            key: 'system:' + entry.id,
            kind: 'system',
            id: entry.id,
            label: entry.label,
            aliases: entry.aliases ?? [],
            description: '',
            sourceId: 'system',
            scopeIds: null,
            groups: entry.binding === null ? [] : [capsForTokens(entry.keys)],
            steps: null,
            initialStep: entry.binding === null ? null : { code: entry.binding.code, modifiers: [...entry.binding.modifiers] },
            pair: entry.binding !== null && entry.binding.secondCode !== undefined,
            assigned: entry.binding !== null,
            modified: entry.modified === true,
            fixed: false,
            issue: entry.issue ?? null,
            // Built-in conflicts come from the app's own resolver and list every rival.
            blockedBy: (entry.conflicts ?? []).length > 0
              ? { kind: 'system', label: entry.conflicts.map((id) => {
                const row = [...catalog, ...fixedCatalog].find(item => item.id === id)
                return row === undefined ? String(id) : row.label
              }).join(', ') }
              : null,
          }))
          const fixedRows = fixedCatalog.map(entry => ({
            key: 'fixed:' + entry.id,
            kind: 'fixed',
            id: entry.id,
            label: entry.label,
            aliases: [],
            description: '',
            sourceId: 'system',
            scopeIds: null,
            groups: entry.bindings.length === 0 ? [] : [capsForTokens(entry.keys)],
            steps: null,
            initialStep: null,
            pair: false,
            assigned: entry.bindings.length > 0,
            modified: false,
            fixed: true,
            issue: null,
            blockedBy: null,
          }))

          const moduleTitles = new Map()
          const actionRows = actions.map(view => {
            moduleTitles.set(view.moduleId, view.moduleTitle)
            return {
              key: 'action:' + view.id,
              kind: 'action',
              id: view.id,
              label: view.label,
              aliases: [],
              description: view.description,
              sourceId: view.moduleId,
              scopeIds: view.scopes,
              groups: view.steps === null ? [] : view.steps.map(step => capsForStep(step, platform)),
              steps: view.steps,
              initialStep: null,
              pair: false,
              assigned: view.steps !== null,
              modified: view.modified,
              fixed: false,
              issue: null,
              order: view.order,
              blockedBy: view.blockedBy,
            }
          })

          const sourceOptions = [{ id: 'system', title: t('source.system') }]
          for (const [id, title] of moduleTitles) sourceOptions.push({ id, title })

          const needle = query.trim().toLowerCase()
          const matches = (row) => {
            if (scopeFilter !== 'all') {
              if (row.scopeIds === null || !row.scopeIds.includes(scopeFilter)) return false
            }
            if (needle === '') return true
            const haystack = [row.label, row.description, row.id, ...row.aliases,
              ...(row.groups ?? []).map(capsText)]
            return haystack.some(value => typeof value === 'string' && value.toLowerCase().includes(needle))
          }

          const sourceTitleOf = row => row.sourceId === 'system'
            ? t('source.system')
            : (moduleTitles.get(row.sourceId) ?? row.sourceId)
          const sourceRank = new Map([['system', 0]])
          let rank = 1
          for (const id of moduleTitles.keys()) sourceRank.set(id, rank++)
          const candidates = []
          if (sourceFilter === 'all' || sourceFilter === 'system') candidates.push(...systemRows, ...fixedRows)
          for (const row of actionRows) {
            if (sourceFilter !== 'all' && sourceFilter !== row.sourceId) continue
            candidates.push(row)
          }
          const rows = candidates.filter(matches).sort((a, b) => {
            const rankA = sourceRank.get(a.sourceId) ?? 99
            const rankB = sourceRank.get(b.sourceId) ?? 99
            if (rankA !== rankB) return rankA - rankB
            return (a.order ?? 0) - (b.order ?? 0) || a.label.localeCompare(b.label)
          })

          const scopeChoices = service.scopeOptions()
          const filterLocations = scopeChoices.filter(choice => !STATE_SCOPES.includes(choice.id))
          const filterStates = scopeChoices.filter(choice => STATE_SCOPES.includes(choice.id))
          const modifiedPlugin = actions.some(view => view.modified)

          function openEditor(row) {
            setEditorKey(row.key)
            setConfirmRestore(false)
            setClearKey(null)
          }

          async function restoreSystem() {
            setConfirmSystemRestore(false)
            const revision = ctx.shortcuts.config.getSnapshot().revision
            try {
              const result = await ctx.shortcuts.edit({ type: 'reset-all' }, revision)
              if (result.status === 'saved') setNotice({ tone: 'success', text: t('record.saved') })
              else setNotice({ tone: 'error', text: systemFailure(result) })
            } catch (error) {
              console.error('dsh-mm-keyboard: restoring system shortcuts failed', error)
              setNotice({ tone: 'error', text: t('save.failed') })
            }
          }

          function restorePlugin() {
            setConfirmRestore(false)
            const status = service.resetAll()
            setNotice(status === 'saved'
              ? { tone: 'success', text: t('record.saved') }
              : { tone: 'warn', text: t('save.storageFailed') })
          }

          function rowActions(row) {
            if (row.kind === 'fixed') return []
            const buttons = []
            const ready = row.kind === 'system' ? config.status === 'ready' : true
            buttons.push(h('button', {
              key: 'edit',
              type: 'button',
              className: 'mmk-action',
              disabled: !ready || editorKey === row.key,
              onClick: () => { setClearKey(null); openEditor(row) },
            }, t('button.edit')))
            if (row.modified) {
              buttons.push(h('button', {
                key: 'reset',
                type: 'button',
                className: 'mmk-action',
                disabled: row.kind === 'system' && config.status !== 'ready',
                onClick: async () => {
                  setNotice(null)
                  setClearKey(null)
                  if (row.kind === 'system') {
                    try {
                      const revision = ctx.shortcuts.config.getSnapshot().revision
                      const result = await ctx.shortcuts.edit({ type: 'reset', id: row.id }, revision)
                      if (result.status === 'saved') setRowStatus({ key: row.key, text: t('record.saved'), tone: 'success' })
                      else setNotice({ tone: 'error', text: systemFailure(result) })
                    } catch (error) {
                      console.error('dsh-mm-keyboard: resetting a system shortcut failed', error)
                      setNotice({ tone: 'error', text: t('save.failed') })
                    }
                  } else {
                    const status = service.resetAction(row.id)
                    if (status !== 'saved') setNotice({ tone: 'warn', text: t('save.storageFailed') })
                    else setRowStatus({ key: row.key, text: t('record.saved'), tone: 'success' })
                  }
                },
              }, t('button.reset')))
            }
            if (row.assigned) {
              if (clearKey === row.key) {
                buttons.push(h('button', {
                  key: 'clear-confirm',
                  type: 'button',
                  className: 'mmk-action mmk-actionDanger',
                  disabled: row.kind === 'system' && config.status !== 'ready',
                  onClick: async () => {
                    setNotice(null)
                    setClearKey(null)
                    if (row.kind === 'system') {
                      try {
                        const revision = ctx.shortcuts.config.getSnapshot().revision
                        const result = await ctx.shortcuts.edit({ type: 'set', id: row.id, binding: null }, revision)
                        if (result.status === 'saved') setRowStatus({ key: row.key, text: t('record.saved'), tone: 'success' })
                        else setNotice({ tone: 'error', text: systemFailure(result) })
                      } catch (error) {
                        console.error('dsh-mm-keyboard: clearing a system shortcut failed', error)
                        setNotice({ tone: 'error', text: t('save.failed') })
                      }
                    } else {
                      const status = service.clearAction(row.id)
                      if (status !== 'saved') setNotice({ tone: 'warn', text: t('save.storageFailed') })
                      else setRowStatus({ key: row.key, text: t('record.saved'), tone: 'success' })
                    }
                  },
                }, t('button.confirm')))
                buttons.push(h('button', {
                  key: 'clear-cancel',
                  type: 'button',
                  className: 'mmk-action',
                  onClick: () => setClearKey(null),
                }, t('button.cancel')))
              } else {
                buttons.push(h('button', {
                  key: 'clear',
                  type: 'button',
                  className: 'mmk-action mmk-actionDanger',
                  disabled: row.kind === 'system' && config.status !== 'ready',
                  onClick: () => setClearKey(row.key),
                }, t('button.clear')))
              }
            }
            return buttons
          }

          function rowStatusBadges(row) {
            const items = []
            if (row.kind === 'fixed') items.push(h('span', { key: 'fixed', className: 'mmk-badge mmk-badgeFixed', title: t('badge.fixedHint') }, t('badge.fixed')))
            if (row.modified) items.push(h('span', { key: 'modified', className: 'mmk-badge mmk-badgeModified' }, t('badge.modified')))
            if (row.issue !== null) {
              items.push(h('span', { key: 'issue', className: 'mmk-badge mmk-badgeError' }, issueText(row.issue)))
            }
            if (row.blockedBy !== null) {
              const owner = row.blockedBy.label
              items.push(h('span', {
                key: 'blocked',
                className: 'mmk-badge mmk-badgeWarn',
                tabIndex: 0,
                title: owner,
                'aria-label': t('badge.blockedAria', { name: owner }),
              }, t('badge.blocked', { name: owner })))
            }
            return items
          }

          function rowScopeBadges(row) {
            if (row.scopeIds === null) {
              return [h('span', { key: 'owned', className: 'mmk-badge', title: t('badge.ownedHint') }, t('scope.owned'))]
            }
            return row.scopeIds.map(scope => h('span', {
              key: 'scope:' + scope,
              className: 'mmk-badge ' + (STATE_SCOPES.includes(scope) ? 'mmk-badgeState' : 'mmk-badgeScope'),
            }, service.scopeLabel(scope)))
          }

          function renderRow(row) {
            const status = rowStatus !== null && rowStatus.key === row.key ? rowStatus : null
            const statusBadges = rowStatusBadges(row)
            const editorRow = editorKey === row.key
              ? h('tr', { key: row.key + ':editor', className: 'mmk-editorRow' },
                h('td', { colSpan: 4, className: 'mmk-editorCell' },
                  h(KeyboardRowEditor, {
                    row,
                    onClose: () => setEditorKey(null),
                    onNotice: (next) => {
                      if (next.tone === 'success') setRowStatus({ key: row.key, ...next })
                      else setNotice(next)
                    },
                  })))
              : null
            return h(React.Fragment, { key: row.key },
              h('tr', { className: 'mmk-tr' },
                h('td', { className: 'mmk-cellCommand' },
                  h('div', { className: 'mmk-commandHead' },
                    h('div', { className: 'mmk-commandTitle' },
                      h('span', { className: 'mmk-rowLabel' }, row.label),
                      statusBadges),
                    h('div', { className: 'mmk-rowActions' }, rowActions(row))),
                  row.description === '' ? null : h('div', { className: 'mmk-rowDescription' }, row.description),
                  status === null ? null : h('div', {
                    className: 'mmk-rowStatus',
                    'data-tone': status.tone ?? 'success',
                    role: 'status',
                  }, status.text)),
                h('td', { className: 'mmk-cellBinding' },
                  h(Keycaps, { groups: row.groups, empty: t('unassigned') })),
                h('td', { className: 'mmk-cellWhen' },
                  h('div', { className: 'mmk-badges' }, rowScopeBadges(row))),
                h('td', { className: 'mmk-cellSource' }, sourceTitleOf(row))),
              editorRow)
          }

          const searchInput = h('input', {
            className: 'mmk-search',
            type: 'search',
            value: query,
            placeholder: t('search.placeholder'),
            'aria-label': t('search.placeholder'),
            onChange: event => setQuery(event.target.value),
          })
          const scopeSelect = h('select', {
            className: 'mmk-select',
            value: scopeFilter,
            'aria-label': t('filter.allScopes'),
            onChange: event => setScopeFilter(event.target.value),
          },
            h('option', { value: 'all' }, t('filter.allScopes')),
            h('optgroup', { label: t('scope.locations') },
              filterLocations.map(choice => h('option', { key: choice.id, value: choice.id }, choice.label))),
            h('optgroup', { label: t('scope.states') },
              filterStates.map(choice => h('option', { key: choice.id, value: choice.id }, choice.label))))
          const sourceSelect = h('select', {
            className: 'mmk-select',
            value: sourceFilter,
            'aria-label': t('filter.allSources'),
            onChange: event => setSourceFilter(event.target.value),
          },
            h('option', { value: 'all' }, t('filter.allSources')),
            sourceOptions.map(source => h('option', { key: source.id, value: source.id }, source.title)))
          const timeoutSelect = h('label', { className: 'mmk-timeout' },
            h('span', null, t('timeout.label')),
            h('select', {
              className: 'mmk-select',
              value: String(snapshot.timeoutMs),
              'aria-label': t('timeout.label'),
              onChange: event => { service.setTimeoutMs(Number(event.target.value)) },
            }, TIMEOUT_CHOICES.map(choice => h('option', { key: choice, value: String(choice) }, t('timeout.value', { ms: choice })))))
          const pluginRestore = modifiedPlugin
            ? (confirmRestore
              ? h(React.Fragment, null,
                h('button', { type: 'button', className: 'mmk-action mmk-actionDanger', onClick: restorePlugin }, t('button.confirm')),
                h('button', { type: 'button', className: 'mmk-action', onClick: () => setConfirmRestore(false) }, t('button.cancel')))
              : h('button', { type: 'button', className: 'mmk-action', title: t('restore.pluginConfirm'), onClick: () => setConfirmRestore(true) }, t('button.restore')))
            : null
          const systemRestore = h('div', { className: 'mmk-toolbarActions' },
            confirmSystemRestore
              ? h(React.Fragment, null,
                h('button', { type: 'button', className: 'mmk-action mmk-actionDanger', onClick: () => { void restoreSystem() } }, t('button.confirm')),
                h('button', { type: 'button', className: 'mmk-action', onClick: () => setConfirmSystemRestore(false) }, t('button.cancel')))
              : h('button', {
                type: 'button',
                className: 'mmk-action',
                title: t('restore.systemHint'),
                disabled: config.status !== 'ready',
                onClick: () => setConfirmSystemRestore(true),
              }, t('restore.system')))
          const toolbar = h('div', { className: 'mmk-toolbar' },
            searchInput, scopeSelect, sourceSelect, timeoutSelect, pluginRestore, systemRestore)

          // Rows are grouped by source: the system first, then each plugin module
          // in registration order. Each group is its own collapsible table so a
          // module reads as one block while the four columns stay aligned.
          const groups = []
          for (const row of rows) {
            const last = groups[groups.length - 1]
            if (last !== undefined && last.id === row.sourceId) last.rows.push(row)
            else groups.push({ id: row.sourceId, title: sourceTitleOf(row), rows: [row] })
          }
          const collapsed = snapshot.collapsed ?? {}
          const meta = h('div', { className: 'mmk-tableMeta' },
            h('span', null, t('table.count', { count: rows.length })),
            rows.length === 0 ? null : h('span', { className: 'mmk-tableMetaActions' },
              h('button', {
                type: 'button',
                className: 'mmk-action',
                onClick: () => {
                  setEditorKey(null)
                  setClearKey(null)
                  service.collapseAll(groups.map(group => group.id))
                },
              }, t('group.collapseAll')),
              h('button', { type: 'button', className: 'mmk-action', onClick: () => service.expandAll() }, t('group.expandAll'))))
          const columns = h('colgroup', null,
            h('col', { style: { width: '32%' } }),
            h('col', { style: { width: '27%' } }),
            h('col', { style: { width: '27%' } }),
            h('col', { style: { width: '14%' } }))
          const header = h('thead', null,
            h('tr', null,
              h('th', { scope: 'col', className: 'mmk-colCommand' }, t('column.command')),
              h('th', { scope: 'col', className: 'mmk-colBinding' }, t('column.binding')),
              h('th', { scope: 'col', className: 'mmk-colWhen', title: t('column.whenHint') }, t('column.when')),
              h('th', { scope: 'col', className: 'mmk-colSource', title: t('column.sourceHint') }, t('column.source'))))
          const body = rows.length === 0
            ? h('div', { className: 'mmk-empty' }, t('empty'))
            : h('div', { className: 'mmk-groups' },
              groups.map(group => {
                const isCollapsed = collapsed[group.id] === true
                return h('section', {
                  key: group.id,
                  className: 'mmk-group' + (isCollapsed ? ' mmk-groupCollapsed' : ''),
                  'aria-label': group.title,
                },
                  h('button', {
                    type: 'button',
                    className: 'mmk-groupHead',
                    'aria-expanded': !isCollapsed,
                    title: isCollapsed ? t('group.expand', { name: group.title }) : t('group.collapse', { name: group.title }),
                    onClick: () => {
                      if (!isCollapsed && group.rows.some(row => row.key === editorKey)) {
                        // Collapsing a group hides its rows; drop the open editor with it.
                        setEditorKey(null)
                        setClearKey(null)
                      }
                      service.toggleCollapsed(group.id)
                    },
                  },
                    h('span', { className: 'mmk-groupChevron', 'aria-hidden': 'true' }),
                    h('span', { className: 'mmk-groupTitle' }, group.title),
                    h('span', { className: 'mmk-groupCount' }, t('table.count', { count: group.rows.length }))),
                  isCollapsed ? null : h('div', { className: 'mmk-tableWrap' },
                    h('table', { className: 'mmk-table' },
                      columns,
                      header,
                      h('tbody', null, group.rows.map(renderRow)))))
              }))
          return h('div', { className: 'mmk-page' },
            h('style', null, PAGE_CSS),
            props.showHeader === false ? null : h('div', { className: 'mmk-head' },
              h('h2', { className: 'mmk-title' }, t('page.title')),
              h('p', { className: 'mmk-hint' }, t('page.hint'))),
            notice === null ? null : h('div', { className: 'mmk-notice', 'data-tone': notice.tone, role: 'status' }, notice.text),
            toolbar,
            meta,
            body)
        }

        function KeyboardPage() {
          return h(Boundary, null, h(KeyboardPageBody, { showHeader: true }))
        }

        /** Modal keyboard configuration opened directly through the keymap (Alt+C). */
        function KeyboardOverlay() {
          const snapshot = useObservable(service)
          React.useEffect(() => {
            if (!snapshot.overlayOpen) return undefined
            const onKey = (event) => {
              if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return
              // The inline editor handles its own Escape; only a bare overlay closes here.
              if (document.querySelector('.mmk-editor') !== null) return
              event.preventDefault()
              service.closeOverlay()
            }
            window.addEventListener('keydown', onKey)
            return () => window.removeEventListener('keydown', onKey)
          }, [snapshot.overlayOpen])
          if (!snapshot.overlayOpen) return null
          return h('div', {
            className: 'mmk-overlayBackdrop',
            role: 'presentation',
            onPointerDown: (event) => { if (event.target === event.currentTarget) service.closeOverlay() },
          },
            h('div', {
              className: 'mmk-overlayPanel',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': t('page.title'),
              'data-shortcut-modal': 'settings',
              tabIndex: -1,
            },
              h('div', { className: 'mmk-overlayHead' },
                h('div', { className: 'mmk-overlayTitle' },
                  h(KeyboardIcon, { size: 18 }),
                  h('span', null, t('page.title')),
                  h('span', { className: 'mmk-overlayHint' }, t('overlay.hint'))),
                h('button', {
                  type: 'button',
                  className: 'mmk-action',
                  'aria-label': t('button.close'),
                  onClick: () => service.closeOverlay(),
                }, t('button.close'))),
              h('div', { className: 'mmk-overlayBody' },
                h(Boundary, null, h(KeyboardPageBody, { showHeader: false, embedded: true }))),
              h('style', null, OVERLAY_CSS)))
        }

        /** Subscribe with the stable observable API; survives remounts with current value. */
        function useObservable(observable) {
          const [value, setValue] = React.useState(() => observable.getSnapshot())
          React.useEffect(() => {
            setValue(observable.getSnapshot())
            return observable.subscribe(() => { setValue(observable.getSnapshot()) })
          }, [observable])
          return value
        }

        function ChordHint() {
          const snapshot = useObservable(service)
          const current = snapshot.pending
          if (current === null) return null
          return h('div', { className: 'mmk-hintLayer', role: 'status', 'aria-live': 'polite', 'aria-label': t('chord.waiting') },
            h('style', null, HINT_CSS),
            h('span', { className: 'mmk-hintLabel' }, t('chord.waiting')),
            h('span', { className: 'mmk-hintKeys' },
              h(Keycaps, { groups: current.prefix, empty: '' })),
            h('span', { className: 'mmk-hintEllipsis', 'aria-hidden': 'true' }, '…'),
            h('span', { className: 'mmk-hintOptions' },
              current.options.map(option => h('span', { key: option.id, className: 'mmk-hintOption' },
                h('span', { className: 'mmk-hintKeys' }, h(Keycaps, { groups: [option.caps], empty: '' })),
                h('span', null, option.label)))),
            h('span', { className: 'mmk-hintCancel' }, t('chord.cancel')))
        }

        // The service is provided for other plugins; its disposer runs with the fiber.
        ctx.effect(() => {
          const disposeService = ctx.provide('keymap', service)
          return () => {
            try {
              if (typeof disposeService === 'function') disposeService()
            } catch (_error) { /* the providing fiber is already unloading */ }
            service.dispose()
          }
        }, 'dsh-mm-keyboard: keymap service')

        ctx.effect(() => service.install(), 'dsh-mm-keyboard: keyboard input')

        // The plugin's own module exercises the public registration path.
        ctx.effect(() => service.registerModule({
          id: 'dsh-mm-keyboard',
          title: () => t('module.keyboard'),
          actions: [
            {
              id: 'dsh-mm-keyboard.open',
              label: () => t('action.openKeyboard'),
              description: () => t('action.openKeyboardHint'),
              scopes: ['main'],
              defaultSequence: [
                { code: 'KeyL', modifiers: ['alt'] },
                { code: 'KeyC', modifiers: [] },
              ],
              order: 0,
              run: () => service.openOverlay(),
            },
            {
              id: 'dsh-mm-keyboard.toggle-sidebar',
              label: () => t('action.toggleSidebar'),
              description: () => t('action.toggleSidebarHint'),
              scopes: ['main'],
              defaultSequence: [
                { code: 'KeyL', modifiers: ['alt'] },
                { code: 'KeyB', modifiers: [] },
              ],
              order: 1,
              run: () => {
                if (typeof ctx.layout.toggleSidebar === 'function') ctx.layout.toggleSidebar()
              },
            },
            {
              id: 'dsh-mm-keyboard.focus-composer',
              label: () => t('action.focusComposer'),
              description: () => t('action.focusComposerHint'),
              scopes: ['main'],
              defaultSequence: [{ code: 'KeyC', modifiers: ['alt'] }],
              order: 2,
              run: () => {
                const input = document.querySelector('[data-composer-input]')
                  ?? document.querySelector('[data-composer-card] textarea')
                if (input !== null && typeof input.focus === 'function') input.focus()
              },
            },
          ],
        }), 'dsh-mm-keyboard: built-in module')

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'keyboard',
          order: 7,
          label: () => t('page.title'),
          locale: NS,
        }, KeyboardPage))

        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'keyboard',
          order: 7,
        }, KeyboardIcon))

        ctx.slots.inject('shell.overlay', () => {
          const disposeHint = ctx.slots.register({
            name: 'shell.overlay',
            id: 'keyboard-chord',
            locale: NS,
          }, ChordHint)
          const disposeOverlay = ctx.slots.register({
            name: 'shell.overlay',
            id: 'keyboard-panel',
            locale: NS,
          }, KeyboardOverlay)
          return () => { disposeHint(); disposeOverlay() }
        })
      },
    }
  },
})
