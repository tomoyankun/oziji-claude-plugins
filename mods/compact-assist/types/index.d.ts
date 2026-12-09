declare module 'claude-code' {
  interface PluginState {
    'compact-assist': { percent: number; pending: boolean; threshold: number; memoMtime: number; attach: boolean; ownWrite: number; buttonCompact: boolean; changes: number }
  }
}
