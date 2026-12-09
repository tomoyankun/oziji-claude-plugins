import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionMessage } from 'claude-code'

const percentAtom = atom({ plugin: 'compact-assist', key: 'percent' } as const, 0)
// A flag: run compact after the button's memo turn ends.
const pendingAtom = atom({ plugin: 'compact-assist', key: 'pending' } as const, false)
// The memo file's mtime when the button was pressed or /compact-memo ran. 0: the file did not exist.
const memoMtimeAtom = atom({ plugin: 'compact-assist', key: 'memoMtime' } as const, 0)
// A flag: attach the memo to the next /compact or button compaction of the main conversation.
const attachAtom = atom({ plugin: 'compact-assist', key: 'attach' } as const, false)
// The memo file's mtime right after this session's Write or Edit tool wrote it. 0: not written by this session.
const ownWriteAtom = atom({ plugin: 'compact-assist', key: 'ownWrite' } as const, 0)
// Counts the threshold changes made by /compact-assist N in this session.
// session.start applies the value it read only when no change happened during the read.
const changesAtom = atom({ plugin: 'compact-assist', key: 'changes' } as const, 0)

export const DEFAULT_THRESHOLD = 60
// 0 means "not loaded yet", -1 "loading". The cue stays hidden until the saved value is read.
const thresholdAtom = atom({ plugin: 'compact-assist', key: 'threshold' } as const, 0)
export const SETTINGS_FILE = '.claude/compact-assist.json'
export const COMPACT_INSTRUCTIONS = (path: string): string =>
  `Keep the decisions and the open tasks. A memo from ${path} may be added after the summary.`
export const MEMO_PATH = '~/.claude/compact-memo.md'

export const noticeOf = (percent: number, threshold: number = DEFAULT_THRESHOLD): string | undefined =>
  threshold >= 1 && percent >= threshold ? `context ${percent}%:` : undefined

// Returns an integer from 1 to 100. Returns undefined for any other input.
export const parseThreshold = (args: string): number | undefined => {
  const word = args.normalize('NFKC').trim().replace(/\s*%$/, '')

  if (!/^\d+$/.test(word)) {
    return undefined
  }

  const value = Number(word)

  return value >= 1 && value <= 100 ? value : undefined
}

// undefined: HOME is not set.
// Falls back to USERPROFILE for native Windows, where HOME is usually not set.
const homeOf = async ($: EngineInterface): Promise<string | undefined> =>
  (await $.env.get('HOME').catch(() => undefined)) ||
  (await $.env.get('USERPROFILE').catch(() => undefined)) ||
  undefined

const settingsPath = async ($: EngineInterface): Promise<string | undefined> => {
  const home = await homeOf($)

  return home === undefined ? undefined : `${home}/${SETTINGS_FILE}`
}

const memoPathOf = async ($: EngineInterface): Promise<string | undefined> => {
  const home = await homeOf($)

  return home === undefined ? undefined : `${home}/.claude/compact-memo.md`
}

export const isSettings = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// undefined: the file exists but cannot be read or is not a JSON object. A missing file is {}.
const readSettings = async ($: EngineInterface, path: string): Promise<Record<string, unknown> | undefined> => {
  const exists = await $.fs.exists(path).catch(() => undefined)

  if (exists === false) {
    return {}
  }

  if (exists === undefined) {
    return undefined
  }

  try {
    const saved: unknown = JSON.parse(await $.fs.read(path))

    return isSettings(saved) ? saved : undefined
  } catch {
    return undefined
  }
}

// problem: why the saved value could not be used. undefined when there is no problem.
type Loaded = { threshold: number; problem: string | undefined }

const readThreshold = async ($: EngineInterface): Promise<Loaded> => {
  const path = await settingsPath($)

  if (path === undefined) {
    return { threshold: DEFAULT_THRESHOLD, problem: 'HOME is not set' }
  }

  const saved = await readSettings($, path)

  if (saved === undefined) {
    return { threshold: DEFAULT_THRESHOLD, problem: `${path} is not a valid JSON object. Fix or delete it` }
  }

  const threshold = saved.threshold === undefined ? undefined : parseThreshold(String(saved.threshold))

  if (saved.threshold !== undefined && threshold === undefined) {
    return { threshold: DEFAULT_THRESHOLD, problem: `threshold in ${path} is not an integer from 1 to 100` }
  }

  return { threshold: threshold ?? DEFAULT_THRESHOLD, problem: undefined }
}

const problemToast = ($: EngineInterface, problem: string): void => {
  void $.ui.toast(`compact-assist: using ${DEFAULT_THRESHOLD}%: ${problem}`)
}

// Loads the threshold once when it is still unloaded (0). Another caller that sees -1 does nothing.
const loadThresholdIfUnset = async ($: EngineInterface): Promise<void> => {
  let isMine = false
  await update($, thresholdAtom, current => {
    isMine = current === 0

    return isMine ? -1 : current
  })

  if (!isMine) {
    return
  }

  const loaded = await readThreshold($).catch(() => ({ threshold: DEFAULT_THRESHOLD, problem: undefined }))
  let isApplied = false
  await update($, thresholdAtom, current => {
    isApplied = current === -1

    return isApplied ? loaded.threshold : current
  })

  if (isApplied && loaded.problem !== undefined) {
    problemToast($, loaded.problem)
  }
}

// Returns an error message, or undefined when saved.
const saveThreshold = async ($: EngineInterface, value: number): Promise<string | undefined> => {
  const path = await settingsPath($)

  if (path === undefined) {
    return 'HOME is not set'
  }

  // Write only while the file is at the version that was read. Retry when another session wrote in between.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const stat = await $.fs.stat(path).catch(() => undefined)
    const version = stat?.version ?? 0
    const current = await readSettings($, path)

    if (current === undefined) {
      return `${path} is not a valid JSON object. Fix or delete it`
    }

    const written = await $.fs
      .write(path, JSON.stringify({ ...current, threshold: value }), { ifVersion: version })
      .catch((error: unknown) => String(error))

    if (typeof written === 'string') {
      return written
    }

    // An engine before ifVersion answers nothing: the plain write has landed.
    if (written === undefined || written.isSet) {
      return undefined
    }
  }

  return 'another session kept changing the file'
}

// The most characters of the memo that are attached. A longer memo is cut.
export const MEMO_LIMIT = 20000

// The message added after the summary. The model reads it in the next turn.
export const memoMessage = (path: string, memo: string): SessionMessage => {
  const text = memo.trim()
  const body = text.length > MEMO_LIMIT ? `${text.slice(0, MEMO_LIMIT)}\n\n(The memo was cut at ${MEMO_LIMIT} characters.)` : text

  return {
    role: 'user',
    text: `The memo written before the compaction (${path}). It was written before the summary above. Where the memo and the summary or the later messages differ, the summary and the later messages are correct.\n\n${body}`,
    toolUses: [],
  }
}

// Puts the memo right after the summary, the first message. Kept messages come after the memo.
export const withMemo = (messages: readonly SessionMessage[], memo: SessionMessage): SessionMessage[] =>
  messages.length === 0 ? [memo] : [messages[0]!, memo, ...messages.slice(1)]

// true: the memo has text, changed after the request, and is the file this session's Write or Edit tool wrote.
export const isFreshMemo = (memo: string, before: number, after: number, ownWrite: number): boolean =>
  memo.trim().length > 0 && after > before && after === ownWrite

// Compares two spellings of a path. Windows paths mix separators and ignore case.
export const samePath = (a: string, b: string): boolean => {
  const norm = (path: string): string => {
    const slashed = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/')

    return /^[A-Za-z]:\//.test(slashed) ? slashed.toLowerCase() : slashed
  }

  return norm(a) === norm(b)
}

// After this session's Write or Edit tool wrote the memo, records the memo's mtime.
const recordOwnWrite = async ($: EngineInterface, filePath: string): Promise<void> => {
  if (!(await read($, attachAtom))) {
    return
  }

  const path = await memoPathOf($)

  if (path !== undefined && samePath(filePath, path)) {
    const mtime = await $.fs.stat(path).then(stat => stat.mtimeMs).catch(() => undefined)

    if (mtime !== undefined) {
      await update($, ownWriteAtom, () => mtime)
    }
  }
}

// After the button's compaction, adds the memo as a row the model reads in the next turn.
const appendMemo = async ($: EngineInterface, path: string): Promise<void> => {
  const memo = await freshMemo($, path).catch(() => undefined)

  if (memo === undefined) {
    void $.ui.toast('compact-memo: no new memo, so the memo was not attached')

    return
  }

  const appended = await $.session.append({
    message: { type: 'user', content: [{ type: 'text', text: memoMessage(path, memo).text }] },
  })

  if ('deny' in appended && appended.deny !== undefined) {
    void $.ui.toast(`compact-memo: the memo was not attached: ${appended.deny}`)
  }
}

// Records the memo's mtime and asks the next compaction to attach the memo.
const requestMemo = async ($: EngineInterface, path: string): Promise<void> => {
  const mtime = await $.fs.stat(path).then(stat => stat.mtimeMs).catch(() => 0)
  await update($, memoMtimeAtom, () => mtime)
  await update($, ownWriteAtom, () => 0)
  await update($, attachAtom, () => true)
}

// Reads the memo when it changed after the request. undefined: no fresh memo.
const freshMemo = async ($: EngineInterface, path: string): Promise<string | undefined> => {
  const before = await read($, memoMtimeAtom)
  const after = await $.fs.stat(path).then(stat => stat.mtimeMs).catch(() => 0)
  const memo = await $.fs.read(path).catch(() => '')

  return isFreshMemo(memo, before, after, await read($, ownWriteAtom)) ? memo : undefined
}

export const memoPrompt = (path: string): string => `Write the content of this session to the file ${path}. Use the Write tool and give the absolute path. Overwrite the file if it exists. Use these four headings, with bullet points under each.

## Decisions
What was decided, and why.

## Open tasks
Work that is not finished.

## Next action
The one action to take next.

## Failed approaches
Approaches that were tried and failed, and why they failed.

Do not write what the code or the git history already shows. When done, report only the file path.`

const refreshPercent = async ($: EngineInterface): Promise<void> => {
  const usage = await $.session.usage()

  await update($, percentAtom, () => usage.context.percent ?? 0)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // Also runs again on /clear, resume, /reload-plugins and hot reload. Until the first read ends, the threshold is 0 and the cue is hidden.
    const changesBefore = await read($, changesAtom)
    const loaded = await readThreshold($)

    if ((await read($, changesAtom)) === changesBefore) {
      await update($, thresholdAtom, () => loaded.threshold)

      if (loaded.problem !== undefined) {
        problemToast($, loaded.problem)
      }
    }
    await $.command.register({
      name: 'compact-memo',
      description: `Writes decisions and open tasks to ${MEMO_PATH}. Run it before /compact`,
    })
    await $.command.register({
      name: 'compact-assist',
      description: `Sets the context usage (%) at which the cue appears (default ${DEFAULT_THRESHOLD}; no args shows the current value)`,
    })
    const usage = await $.session.usage()
    await update($, percentAtom, () => usage.context.percent ?? 0)

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await update($, percentAtom, () => e.context.percent ?? 0)

    return next(e)
  })

  // session.measure does not fire after a compaction. Read the usage again after it.
  // After a requested memo was written, add the memo after the summary, so the model reads it.
  on('session.compact', async ($, e, next) => {
    const result = await next(e)

    if (e.trigger === 'precompute' || e.agentId !== undefined || result.messages === undefined) {
      return result
    }

    $.clock.after(500, () => refreshPercent($))

    // Attach only to the person's /compact. Keep the request for it.
    // The button's own $.session.compact does not reach this hook (the engine skips a plugin's re-entry).
    if (e.trigger !== 'manual' || !(await read($, attachAtom))) {
      return result
    }

    await update($, attachAtom, () => false)

    const path = await memoPathOf($)
    const memo = path === undefined ? undefined : await freshMemo($, path).catch(() => undefined)

    if (path === undefined || memo === undefined) {
      void $.ui.toast('compact-memo: no new memo, so the memo was not attached')

      return result
    }

    return { ...result, messages: withMemo(result.messages, memoMessage(path, memo)) }
  })

  // The memo file is shared by all sessions. Record the mtime of this session's own write.
  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const result = await next(e)

    if (e.agentId === undefined && result.deny === undefined && !result.isError) {
      await recordOwnWrite($, e.file_path)
    }

    return result
  })

  on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
    const result = await next(e)

    if (e.agentId === undefined && result.deny === undefined && !result.isError) {
      await recordOwnWrite($, e.file_path)
    }

    return result
  })

  // A memo request belongs to one conversation. /clear, resume, branch and rewind cancel it.
  on('session.load', async ($, e, next) => {
    const result = await next(e)

    if (result.skip === undefined) {
      await update($, attachAtom, () => false)
      await update($, pendingAtom, () => false)
    }

    return result
  })

  on('command.run', { command: 'compact-assist' }, async ($, e) => {
    if (e.args.trim() === '') {
      const loaded = await readThreshold($)
      const stored = await read($, thresholdAtom)
      const current = stored >= 1 ? stored : loaded.threshold
      const note = loaded.problem === undefined ? '' : ` The saved value is not used: ${loaded.problem}.`

      return { text: `The cue appears at ${current}% context usage or more.${note}` }
    }

    const value = parseThreshold(e.args)

    if (value === undefined) {
      return { text: 'Give an integer from 1 to 100. Example: /compact-assist 50' }
    }

    await update($, changesAtom, n => n + 1)
    await update($, thresholdAtom, () => value)
    const error = await saveThreshold($, value)

    return {
      text:
        error === undefined
          ? `The cue now appears at ${value}% or more. Saved. Other open sessions use it from their next session start (new, /clear, or resume).`
          : `The cue now appears at ${value}% or more until the next session start (/clear or resume) or plugin reload. Not saved: ${error}.`,
    }
  })

  on('command.run', { command: 'compact-memo' }, async $ => {
    const path = await memoPathOf($)

    if (path === undefined) {
      return { text: 'Cannot write the memo: HOME is not set.' }
    }

    await requestMemo($, path)

    // Passed as a hidden message. The model reads it at the start of the next turn.
    return {
      text: `Ready to write the memo to ${MEMO_PATH}. Send any message, and the model starts writing. When it finishes, run /compact. The memo is attached after the summary.`,
      context: [memoPrompt(path)],
    }
  })

  // When the memo turn started by the button ends, check that the memo exists, then run compact.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    if (e.agentId !== undefined || !(await read($, pendingAtom))) {
      return result
    }

    await update($, pendingAtom, () => false)

    if (e.reason !== 'answer') {
      await update($, attachAtom, () => false)

      return result
    }

    const path = await memoPathOf($)

    if (path === undefined) {
      await update($, attachAtom, () => false)
      void $.ui.toast('compact-memo: HOME is not set, so compact was cancelled')

      return result
    }

    // An old memo from an earlier run does not count. The file must have changed in this turn.
    if ((await freshMemo($, path).catch(() => undefined)) === undefined) {
      await update($, attachAtom, () => false)
      void $.ui.toast('compact-memo: The memo was not written, so compact was cancelled')

      return result
    }

    // Run after the turn has fully ended. compact is refused while a turn is running.
    $.clock.after(500, async () => {
      try {
        const compacted = await $.session.compact({ instructions: COMPACT_INSTRUCTIONS(path) })

        if (compacted.skip !== undefined) {
          void $.ui.toast(`compact-memo: compact was skipped: ${compacted.skip}`)

          return
        }

        await refreshPercent($)
        await appendMemo($, path)
        void $.ui.toast('compact-memo: compact finished')
      } catch (error) {
        void $.ui.toast(`compact-memo: compact failed: ${String(error)}`)
      } finally {
        // A skipped or failed compaction must not leave the request for a later /compact.
        await update($, attachAtom, () => false)
      }
    })

    return result
  })

  // Add one compact cue line below the mode line (PromptHint).
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const threshold = await read($, thresholdAtom)

    // A load path that skipped session.start leaves 0. Load it here so the cue still works.
    if (threshold === 0) {
      void loadThresholdIfUnset($).catch(() => undefined)
    }

    const notice = noticeOf(await read($, percentAtom), threshold)
    const original = await next(e)

    if (notice === undefined) {
      return original
    }

    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {original}
        <Box key="notice">
          <Text color="error">{notice} </Text>
          <Button
            key="memo"
            label="Save a memo and run /compact"
            onPress={() => {
              void memoPathOf($)
                .then(async path => {
                  if (path === undefined) {
                    void $.ui.toast('compact-memo: HOME is not set, so the memo cannot be written')

                    return
                  }

                  await requestMemo($, path)
                  await update($, pendingAtom, () => true)
                  await $.prompt.submit({ text: memoPrompt(path), asUser: true })
                })
                .catch(error => {
                  // A failed send must not leave the flag set, or the next ordinary turn would run compact.
                  void update($, pendingAtom, () => false)
                  void update($, attachAtom, () => false)
                  void $.ui.toast(`compact-memo: send failed: ${String(error)}`)
                })
            }}
          />
        </Box>
      </Box>
    )
  })
}
