/**
 * Default-budget integration over the shipping tool registry and timeout
 * policy. The subprocess boundary is deterministic so the test can cross the
 * old 30-second deadline under a virtual clock without making CI wait.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as TimeoutPolicy from '@deepseek-ai/dsh-tool-call-timeout-policy'
import { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type {
  SubprocessCollectedOutputs,
  SubprocessHandle,
  SubprocessOutcome,
  SubprocessOutputRead,
  SubprocessOutputReader,
  SubprocessSpawnSpec,
} from '@deepseek-ai/dsh-subprocess'
import * as ToolFsSearch from '@deepseek-ai/dsh-tool-fs-search'

class FixedReader implements SubprocessOutputReader {
  constructor(private readonly value: string) {}

  readFrom(_fromByte: number): SubprocessOutputRead {
    return { text: this.value, nextOffset: Buffer.byteLength(this.value), lossy: false }
  }
}

class DelayedHandle implements SubprocessHandle {
  readonly pid = 4242
  readonly stdin = undefined
  readonly stdout = undefined
  readonly stderr = undefined
  readonly collected: SubprocessCollectedOutputs
  readonly done: Promise<SubprocessOutcome>

  constructor(spec: SubprocessSpawnSpec) {
    const match = `${JSON.stringify({
      type: 'match',
      data: {
        path: { text: 'slow.txt' },
        lines: { text: 'needle\n' },
        line_number: 1,
        absolute_offset: 0,
        submatches: [],
      },
    })}\n`
    this.collected = { stdout: new FixedReader(match), stderr: new FixedReader('') }
    this.done = new Promise((resolve) => {
      const completed = setTimeout(() => { resolve({ exitCode: 0, signal: null }) }, 40_000)
      spec.signal?.addEventListener('abort', () => {
        clearTimeout(completed)
        resolve({ exitCode: null, signal: 'SIGTERM' })
      }, { once: true })
    })
  }

  terminate(): void {}
  waitForExit(_signal?: AbortSignal): Promise<boolean> { return Promise.resolve(true) }
}

class DelayedSubprocess extends SubprocessRuntime {
  spawns = 0
  override resolveExecutable(command: string): Promise<string> { return Promise.resolve(command) }
  override spawn(spec: SubprocessSpawnSpec): SubprocessHandle {
    this.spawns += 1
    return new DelayedHandle(spec)
  }
  override spawnTerminal(): Promise<never> { throw new Error('fs-search uses collect-mode subprocesses') }
}

afterEach(() => { vi.useRealTimers() })

describe('grep default timeout through the assembled execution path', () => {
  it('allows a finite search that completes between 30 and 60 seconds', async () => {
    // Resolve the real platform package before virtualizing timers; the test
    // boundary starts at the already-resolved subprocess execution path.
    await ToolFsSearch.resolveRgPath()
    vi.useFakeTimers()
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(DelayedSubprocess)
    const subprocess = ctx.subprocess as DelayedSubprocess
    await ctx.plugin(TimeoutPolicy)
    await ctx.plugin(ToolFsSearch, { sampleOverCapGlobResults: true })

    const resultPromise = ctx.tools.execute({
      signal: new AbortController().signal,
      callId: CallId('slow-default-grep'),
      name: 'grep',
      arguments: { pattern: 'needle' },
    })
    await vi.advanceTimersByTimeAsync(40_000)

    const result = await resultPromise
    expect(subprocess.spawns).toBe(1)
    expect(result.isError).toBe(false)
    expect(result.content).toEqual([{ type: 'text', text: 'Found 1 match\n\nslow.txt\nLine 1: needle' }])
  }, 10_000)
})
