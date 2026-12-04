import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

const percentAtom = atom({ plugin: 'compact-assist', key: 'percent' } as const, 0)
// A flag: run compact after the button's memo turn ends.
const pendingAtom = atom({ plugin: 'compact-assist', key: 'pending' } as const, false)

export const DEFAULT_THRESHOLD = 60
const thresholdAtom = atom({ plugin: 'compact-assist', key: 'threshold' } as const, DEFAULT_THRESHOLD)
export const SETTINGS_FILE = '.claude/compact-assist.json'
export const COMPACT_INSTRUCTIONS = (path: string): string =>
  `Keep the decisions and the open tasks. Tell the model to read ${path} first when the session resumes.`
export const MEMO_PATH = '~/.claude/compact-memo.md'

export const noticeOf = (percent: number, threshold: number = DEFAULT_THRESHOLD): string | undefined =>
  percent >= threshold ? `context ${percent}%:` : undefined

// Returns an integer from 1 to 100. Returns undefined for any other input.
export const parseThreshold = (args: string): number | undefined => {
  const word = args.normalize('NFKC').trim().replace(/\s*%$/, '')

  if (!/^\d+$/.test(word)) {
    return undefined
  }

  const value = Number(word)

  return value >= 1 && value <= 100 ? value : undefined
}

const readSettings = async ($: EngineInterface): Promise<Record<string, unknown>> => {
  try {
    const home = await $.env.get('HOME')
    const saved = JSON.parse(await $.fs.read(`${home}/${SETTINGS_FILE}`))

    return typeof saved === 'object' && saved !== null ? saved : {}
  } catch {
    return {}
  }
}

const readThreshold = async ($: EngineInterface): Promise<number> => {
  const saved = await readSettings($)

  return parseThreshold(String(saved.threshold)) ?? DEFAULT_THRESHOLD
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
    // Read the saved threshold first, so the cue never compares against the default.
    const threshold = await readThreshold($)
    await update($, thresholdAtom, () => threshold)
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
  on('session.compact', async ($, e, next) => {
    const result = await next(e)

    $.clock.after(500, () => refreshPercent($))

    return result
  })

  on('command.run', { command: 'compact-assist' }, async ($, e) => {
    if (e.args.trim() === '') {
      return { text: `The cue appears at ${await read($, thresholdAtom)}% context usage or more.` }
    }

    const value = parseThreshold(e.args)

    if (value === undefined) {
      return { text: 'Give an integer from 1 to 100. Example: /compact-assist 50' }
    }

    await update($, thresholdAtom, () => value)
    const home = await $.env.get('HOME')
    const current = await readSettings($)
    const saved = await $.fs.write(`${home}/${SETTINGS_FILE}`, JSON.stringify({ ...current, threshold: value })).then(
      () => true,
      () => false,
    )

    return {
      text: saved
        ? `The cue now appears at ${value}% or more. Saved. Other open sessions use it from their next session start (new, /clear, or resume).`
        : `The cue now appears at ${value}% or more in this session. Saving failed.`,
    }
  })

  on('command.run', { command: 'compact-memo' }, async $ => {
    const home = await $.env.get('HOME')

    // Passed as a hidden message. The model reads it at the start of the next turn.
    return {
      text: `Ready to write the memo to ${MEMO_PATH}. Send any message, and the model starts writing. When it finishes, run /compact.`,
      context: [memoPrompt(`${home}/.claude/compact-memo.md`)],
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
      return result
    }

    const home = await $.env.get('HOME')
    const path = `${home}/.claude/compact-memo.md`
    const hasMemo = await $.fs.read(path).then(text => text.trim().length > 0).catch(() => false)

    if (!hasMemo) {
      void $.ui.toast('compact-memo: The memo was not written, so compact was cancelled')

      return result
    }

    // Run after the turn has fully ended. compact is refused while a turn is running.
    $.clock.after(500, () =>
      $.session
        .compact({ instructions: COMPACT_INSTRUCTIONS(path) })
        .then(() => refreshPercent($))
        .then(() => $.ui.toast('compact-memo: compact finished'))
        .catch(error => $.ui.toast(`compact-memo: compact failed: ${String(error)}`)),
    )

    return result
  })

  // Add one compact cue line below the mode line (PromptHint).
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const notice = noticeOf(await read($, percentAtom), await read($, thresholdAtom))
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
              void update($, pendingAtom, () => true)
              void $.env
                .get('HOME')
                .then(home => $.prompt.submit({ text: memoPrompt(`${home}/.claude/compact-memo.md`), asUser: true }))
                .catch(error => $.ui.toast(`compact-memo: send failed: ${String(error)}`))
            }}
          />
        </Box>
      </Box>
    )
  })
}
