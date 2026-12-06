import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import * as hotkeys from '../src/index.js'
import * as adapter from '../src/adapter/index.js'
import * as react from '../src/react/index.js'
import * as terminal from '../src/terminal/index.js'

const coreSource = readFileSync(resolve(import.meta.dirname, '../src/index.ts'), 'utf8')
const adapterSource = readFileSync(resolve(import.meta.dirname, '../src/adapter/index.ts'), 'utf8')
const reactSource = readFileSync(resolve(import.meta.dirname, '../src/react/index.ts'), 'utf8')
const terminalSource = readFileSync(
  resolve(import.meta.dirname, '../src/terminal/index.ts'),
  'utf8',
)

it.each([
  [
    'index',
    hotkeys,
    coreSource,
    [
      'HotkeyRecorder',
      'HotkeySequenceRecorder',
      'KeyStateTracker',
      'areHotkeysEqual',
      'compileKeymap',
      'createBrowserDispatcher',
      'createDispatcher',
      'createHotkeyRegistry',
      'createKeyContext',
      'createKeyInput',
      'detectPlatform',
      'explainKeymap',
      'findHotkeyConflicts',
      'formatForDisplay',
      'getHotkeyRegistry',
      'getKeyStateTracker',
      'isModifierKey',
      'keyInputFromKeyboardEvent',
      'matchesHeldModifiers',
      'matchesKeyInput',
      'matchesKeyboardEvent',
      'normalizeHotkey',
      'normalizeKeyName',
      'parseContextPredicate',
      'parseHotkey',
      'parseKeyContext',
      'parseShortcut',
      'registerHotkey',
    ],
  ],
  [
    'react/index',
    react,
    reactSource,
    [
      'createHotkeysContext',
      'HotkeysProvider',
      'FocusScope',
      'useFocusNode',
      'useHotkeysDispatcher',
      'usePendingChord',
      'useHotkey',
      'useHotkeySequence',
      'useHotkeys',
      'useHotkeyRegistrations',
      'useHeldKeys',
      'useHeldKeyCodes',
      'useKeyHold',
      'useHotkeyHint',
      'useHotkeyRecorder',
      'useHotkeySequenceRecorder',
    ],
  ],
  [
    'adapter/index',
    adapter,
    adapterSource,
    [
      'attachKeyListeners',
      'browserKeyEffects',
      'buildKeymapTrie',
      'createChordRuntime',
      'evaluatePredicate',
      'predicateDepth',
      'replayTextInput',
      'resolveKeymapNode',
      'trieStep',
    ],
  ],
  [
    'terminal/index',
    terminal,
    terminalSource,
    ['createTerminalDispatcher', 'keyInputFromTerminalKey', 'terminalKeyEffects'],
  ],
] as const)('curates the %s exports', (_path, exports, source, expected) => {
  expect(Object.keys(exports).sort()).toEqual(expected.toSorted())
  expect(source).not.toMatch(/export\s*\*/)
})
