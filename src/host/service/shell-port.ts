/**
 * Structural view of the Host shell executor.
 *
 * Loom reaches the sandboxed shell through `ctx.get('shell')`; keeping a local
 * shape avoids importing the DSH runtime package into host modules while the
 * actual service still owns sandbox policy, timeouts and output caps.
 */

/** One execution result the evidence collector reads. */
export interface ShellRunResultPort {
  readonly exitCode: number | null
  readonly timedOut: boolean
  /** Effective timeout the executor applied. */
  readonly timeoutMs?: number | undefined
  readonly aborted: boolean
  readonly stdout: { readonly text: string }
  readonly stderr: { readonly text: string }
  readonly sandbox?: {
    readonly mode: string
    readonly denied: boolean
  } | undefined
}

/** A resolved execution handle. */
export interface ShellExecutionPort {
  result(): Promise<ShellRunResultPort>
}

/** Fully resolved execution spec; the shell executor owns its defaults. */
export interface ShellSpecPort {
  readonly command: string
  readonly workdir: string
  readonly timeoutMs: number
  readonly onExpiry: 'kill' | 'none'
}

/** Caller request before the executor fills defaults. */
export interface ShellRequestPort {
  readonly command: string
  readonly workdir?: string | undefined
  readonly timeoutMs?: number | undefined
  readonly onExpiry?: 'kill' | 'none' | undefined
}

/** The sandboxed shell seam Loom uses for stage evidence. */
export interface ShellExecutorPort {
  resolve(request: ShellRequestPort): ShellSpecPort
  execute(spec: ShellSpecPort): Promise<ShellExecutionPort>
}
