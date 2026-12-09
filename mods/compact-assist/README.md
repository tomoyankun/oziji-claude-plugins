# compact-assist

English | [日本語](./README.ja.md)

Shows a compact cue below the mode line when context usage reaches 60% (changeable). As context grows, the accuracy of the AI can drop. This mod tells you when to summarize (`/compact`).

## Install

```
/plugin install compact-assist --marketplace tomoyankun/oziji-claude-plugins
```

See the [root README](../../README.md#install) for the scope options, team sharing, and update steps.

## Behavior

- Usage of 60% or more (default; change it with `/compact-assist N`): Shows a red "context N%:" and a button, "Save a memo and run /compact".
- Button: Makes the model write `~/.claude/compact-memo.md`. Right after the turn that writes the memo, the mod runs `/compact` automatically. The mod adds the memo text right after the summary, so the model reads the memo in the next turn.

## Commands

| Command | Action |
| --- | --- |
| `/compact-memo` | Makes the model write the memo. Does not run compact. When you run `/compact` after the memo is written, the mod adds the memo text right after the summary. An automatic compaction, or one started by another plugin, does not add the memo. |
| `/compact-assist` | Shows the current threshold. |
| `/compact-assist 50` | Sets the threshold to 50% (an integer from 1 to 100). Saved in `~/.claude/compact-assist.json`. Applies to the current session now. Other open sessions use it from their next session start (new, `/clear`, or resume). |

The memo holds decisions, unfinished tasks, the next action, and methods that failed. An existing file is overwritten.
