# dsh-mm-keyboard

为 DeepSeek Harness 提供的键盘绑定层：把应用里所有快捷键集中到 **设置 → 键盘** 一页，支持按来源分组、按焦点位置生效、插件注册，以及 VS Code 风格的多步组合键（先按 `Ctrl+K`，再按 `Y`）。

- 页面：设置 → 键盘（左侧导航栏出现「键盘」）
- 服务：`ctx.keymap`（其他插件用它注册功能模块）
- 引擎：一个 capture 阶段的键盘分发器，识别组合键序列和焦点位置
- 提示：等待第二键时，底部浮层显示已按下的前缀和可选的下一步按键

## 它做了什么

### 1. 收录现有设置里的全部快捷键

页面读取内置快捷键服务 `ctx.shortcuts` 的实时目录，因此列出的就是应用当前注册的全部系统命令（例如「打开设置」「搜索会话」「新会话」），并额外列出各功能保留的**固定按键**（如 `Enter`、`Esc`、`↑ ↓`）。

- 系统命令：可在本页直接重新绑定、清除或恢复默认。写入仍走应用自带的快捷键存储（浏览器为 `dsh.keybindings.v1`），与内置页共享同一份状态。
- 固定按键：只读，不可改写，显示「固定」标记。

### 2. 插件注册

其他插件可以向 `ctx.keymap` 注册模块、动作和自定义焦点作用域。注册的动作会出现在同一页中，按插件来源分组。

### 3. 焦点位置（生效范围）

每个插件动作声明若干「生效位置」和「界面状态」；页面里也可以逐个动作勾选。运行时分发器同时计算两类条件：

**生效位置**（同一动作内为「或」；都不选表示任意位置）

| 位置 id | 页面显示 | 何时成立 |
| --- | --- | --- |
| `global` | 任意位置 | 始终成立（与其他位置互斥） |
| `composer` | 输入框 | 焦点在消息输入区（`[data-composer-*]`） |
| `chat` | 对话区 | 焦点在对话滚动区 |
| `sidebar` | 左侧导航栏 | 焦点在左侧栏（含设置入口与面板列表） |
| `sidebarRight` | 右侧栏 | 焦点在右侧面板 |
| `editable` | 文本输入 | 焦点在 `input/textarea/select/contenteditable` |
| `page` | 页面 | 焦点不在上述输入控件中 |
| `terminal` | 终端 | 焦点在 `.xterm` |

**界面状态**（同一动作内为「或」；都不选表示不限状态）

| 状态 id | 页面显示 | 何时成立 |
| --- | --- | --- |
| `main` | 未打开对话框 | 没有打开的对话框或菜单 |
| `dialog` | 已打开对话框 | 有打开的 `role="dialog"` 或 `role="menu"` |
| `settings` | 已打开设置 | 打开的对话框是设置面板 |
| `menu` | 已打开菜单 | 打开的浮层是菜单 |

位置与状态之间是「与」：先满足任一选中位置，再满足任一选中状态。例如「输入框 + 未打开对话框」只在主窗口的输入框里生效；「输入框」而不选状态则在任何界面的输入框里都生效。

### 4. 来源与位置展示

页面按**来源分组**：先显示「系统」组（内置命令 + 固定按键），随后每个注册了动作的插件模块各成一组（如本插件的「键盘」），组标题带条数。每组是一张四列表格：

| 列 | 内容 |
| --- | --- |
| **命令** | 动作名称、状态徽标（固定 / 已修改 / 冲突 · 已停用）、说明文字、保存状态，以及「编辑 / 恢复 / 清除」操作 |
| **键绑定** | 当前生效的按键序列（键帽）；未绑定显示「未设置」 |
| **当（生效位置）** | 位置徽标（实线）与状态徽标（虚线）；系统命令显示「由功能决定」（其范围由所属功能管理） |
| **源** | `系统` = 内置命令；其他为注册该动作的插件模块 |

搜索会匹配名称、说明、id 和键帽；位置/来源筛选与「共 N 条」计数随筛选更新。

#### 按组折叠

每个组头都是一个按钮：点击（或聚焦后按 Enter / Space）切换该组的折叠/展开，箭头指示状态，`aria-expanded` 同步给辅助技术。表格上方还有「全部收起 / 全部展开」。

- 默认全部展开；折叠状态保存在本地存储的 `collapsed` 字段里，刷新和重开设置后保持，设置页与 `Alt+L → C` 浮层共享同一状态。
- 折叠某个正在编辑的组时，会一并关闭该组的行内编辑器。
- 折叠只影响显示，不影响快捷键的生效。

### 直接打开键盘配置：Alt+L 然后 C

本插件注册了一个动作 **「打开键盘设置」**，默认 `Alt+L → C`（与「切换左侧导航栏」共享 `Alt+L` 前缀），在「未打开对话框」状态下生效。按下后直接弹出键盘配置浮层（与设置页同一张分组表格，可搜索、筛选、改键），无需先打开设置再点「键盘」。

- `Esc` 或点击遮罩关闭；浮层内正在编辑某行时，`Esc` 先交给编辑器（取消 / 确认放弃）。
- 浮层是模态的：打开期间其他「未打开对话框」作用域的动作不会穿透触发。
- 这个绑定本身也出现在「键盘」组里，可以像其他动作一样改键或清除。

### 5. 组合键（VS Code 风格）

- 序列为 1–3 步，按物理键位（`event.code`）匹配。
- 第一步必须带修饰键（Ctrl / Alt / Shift / Cmd），避免劫持普通输入。
- 前缀可以共享：`Alt+L → B` 与 `Alt+L → C` 可以并存。
- **按住前缀修饰键不松开也能完成序列**：按 `Alt+L` 后继续按住 `Alt` 再按 `C`，仍判定为 `Alt+L → C`，不会被拆成单独的 `Alt+C`。只容忍前缀里已按下的修饰键；若多按了别键（如 Ctrl），序列会被取消。
- 等待第二键期间，底部浮层显示已按下的前缀、可选的下一步按键与「等待下一个按键」；`Esc` 取消，等待时长可在页面调整（800–2000 ms，默认 1200 ms）。
- 录制：点击键帽区域即可重新录制；`Tab` 保持焦点移动，`Backspace` 撤销一步，`Enter` 保存，`Esc` 取消；有未保存修改时先确认再放弃。

#### 冲突仲裁：先注册者占用

插件携带默认快捷键注册时，若与其他动作撞键，按**先来后到**决定归属：

1. **系统快捷键最优先**。任何插件动作撞上内置命令或固定按键，都会被停用并标记「已被 X 占用」。
2. **插件动作之间按注册顺序**。同一按键先注册的动作占用，后注册的停用并标记「已被 X 占用」，直到它的绑定改变或占用者被卸载。
3. **占用者卸载后自动接管**。先注册的插件卸载后，被挤掉的动作立即恢复生效，无需手动操作。
4. **改键时同样遵循顺序**。给某动作改键：
   - 新键已被**更早注册**的动作或系统快捷键占用 → 拒绝保存，提示「未保存：X 已使用这个组合」。
   - 新键只被**更晚注册**的动作占用 → 允许保存，后注册者转为被占用。

「冲突」的判定：两个序列中较短的一个是较长一个的**前缀**（含完全相同）。例如单步 `Alt+J` 与 `Alt+J → K` 冲突（单步会先吞掉第一步），而 `Alt+J → K` 与 `Alt+J → M` 不冲突（第二步能区分）。系统快捷键视为单步，撞上插件动作第一步（含系统双键和弦的任一键）即冲突。

## 插件 API

客户端插件声明依赖后即可使用：

```js
export const inject = ['keymap']

export function apply(ctx) {
  ctx.effect(() => ctx.keymap.registerModule({
    id: 'my-plugin',                 // 包名式 id
    title: () => '我的插件',          // 来源分组标题（可为多语言 thunk）
    actions: [{
      id: 'my-plugin.focus-search',  // 动作 id，必须包含一个点
      label: () => '聚焦搜索框',
      description: () => '把光标放到左侧会话搜索框',
      scopes: ['main', 'sidebar'],   // 位置 + 状态；省略时为 ['global']
      defaultSequence: [             // 可选默认序列；first step 必须带修饰键
        { code: 'KeyK', modifiers: ['primary', 'alt'] },
        { code: 'KeyF', modifiers: [] },
      ],
      run: ({ source, scopes, modal, region, target, event }) => {
        document.querySelector('input[type="search"]')?.focus()
      },
    }],
  }), 'my-plugin: keymap actions')
}
```

动作对象的可选字段：

- `when(context)`：额外的同步守卫，返回 `false` 时不匹配该动作。
- `order`：同一模块内的排序。
- `description`：行内说明文字。

如果 `scopes` 使用了尚未注册的自定义位置 id，该动作会保持注册但不会命中，直到对应的 `registerScope` 出现；不会退化成全局生效。

也可以单独注册动作：

```js
ctx.keymap.registerAction(action, { id: 'my-plugin', title: () => '我的插件' })
```

### 自定义焦点作用域

```js
ctx.effect(() => ctx.keymap.registerScope({
  id: 'my-plugin.panel',             // 自定义位置 id（不能与内置 id 重复）
  label: () => '我的面板',
  match: (element, modal) => {
    if (!(element instanceof Element)) return false
    return element.closest('[data-my-plugin-panel]') !== null
  },
}), 'my-plugin: keymap scope')
```

`match` 在每次键盘事件时同步调用，必须快速且不抛错（抛错会记录到控制台并视为不匹配）。

### 运行时可用的属性和方法

```ts
interface KeymapService {
  getSnapshot(): KeymapSnapshot       // { actions, pending, recording, timeoutMs, revision }
  subscribe(listener: () => void): () => void

  registerModule(module): () => void
  registerAction(action, module?): () => void
  registerScope(scope): () => void

  saveAction(id, { steps, scopes }): { status: 'saved' | 'conflict' | 'invalid' | 'storage-failed' | 'missing', names? }
  resetAction(id): 'saved' | 'storage-failed'
  clearAction(id): 'saved' | 'storage-failed' | 'missing'
  resetAll(): 'saved' | 'storage-failed'
  setTimeoutMs(ms): 'saved' | 'storage-failed' | 'invalid'
  setRecording(active): void
}
```

动作的绑定在页面中修改后立即持久化；其他插件无需自己保存。

## 数据与存储

- 插件动作的绑定与作用域覆盖：浏览器 `localStorage` 键 `dsh-mm-keyboard.v1`（按设备/来源隔离）。
- 系统快捷键：沿用应用自带的快捷键存储（浏览器为 `localStorage` 的 `dsh.keybindings.v1`；桌面端为用户数据目录中的 `keybindings.json`）。
- 存储结构：

```json
{
  "version": 1,
  "timeoutMs": 1200,
  "bindings": {
    "my-plugin.focus-search": [
      { "code": "KeyK", "modifiers": ["control", "alt"] },
      { "code": "KeyF", "modifiers": [] }
    ]
  },
  "scopes": {
    "my-plugin.focus-search": ["main", "sidebar"]
  },
  "collapsed": {
    "system": true
  }
}
```

`bindings` 中值为 `null` 表示显式解绑；键不存在表示继承动作的默认序列。

## 自带示例

插件用自己的公开注册路径注册了一个「键盘」模块：

- `Alt+L` 然后 `C`：打开键盘设置（直接弹出配置浮层）
- `Alt+L` 然后 `B`：切换左侧导航栏
- `Alt+C`：聚焦输入框

它们用来演示单步/多步组合键、共享前缀和来源分组，可在页面里修改或重置。

## 多语言

页面文案跟随 **DeepSeek 设置 → 通用设置 → 语言** 实时切换，无需刷新：

- 支持应用自带的全部 8 种语言：中文、English、日本語、Español、Français、Deutsch、Русский、Português。
- 文案通过 `ctx.locale.register` 注册到 `keyboard` 命名空间；`t` 在渲染时读取当前语言，插件同时订阅 `ctx.locale`，语言切换后设置页、`Alt+L → C` 浮层和组合键提示会立即重绘。
- 术语与应用内置快捷键页保持一致（如日语「ショートカット／メッセージ入力／デフォルトに戻す」、德语 „Tastenkürzel“、俄语 «сочетание клавиш»）。
- 某个键缺少译文时按 DSH 的回退链回退到英文，不会显示键名。
- 其他插件通过 `ctx.keymap` 注册的 `label`/`description`/`title` thunk 也会在语言切换后重新求值，来源分组标题与动作名称同样多语言。

## 已知限制

- 本插件只处理 DOM 键盘事件；在 Windows/macOS 桌面端，内置的可配置快捷键由原生键盘桥优先拦截，本插件的序列在这些平台上仍依赖 DOM 事件是否送达（实测 Web 端完整可用）。与内置命令同名的第一步组合会被判为冲突并禁用。
- 序列不会在等待第二键时“囤积”第一步：第一步在匹配后立即被消费，因此不会插入字符；若等待超时，第一步不会重放。
- 固定按键只读：它们由所属功能保留，不能在本页改写。
- 系统命令的“生效位置”由所属功能决定，本页不提供修改。
- 绑定按浏览器/设备保存，不做跨设备同步。
- Linux Web 的浏览器保留组合仍受浏览器限制（与内置快捷键规则一致）。
