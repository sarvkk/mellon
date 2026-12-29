import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import readline from "node:readline";
import { AcpRpcError } from "./errors";
import type { JsonRpcRequest, JsonRpcResponse } from "./protocol";

type PendingRequest = {
  resolve: (msg: JsonRpcResponse) => void;
  reject: (err: Error) => void;
  method: string;
};

export interface AcpTransportHandlers {
  onWire?: (direction: "out" | "in", payload: unknown) => void;
  onNotification: (msg: JsonRpcResponse) => void;
  onServerRequest: (msg: JsonRpcResponse) => void;
  onProcessClosed: (reason: string) => void;
  onStderr?: (text: string) => void;
}

export interface AcpSpawnOptions {
  bin: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

/**
 * Owns a single ACP stdio child process and JSON-RPC line framing: request
 * correlation, notifications, server-request dispatch, and lifecycle events.
 */
export class AcpStdioTransport {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly handlers: AcpTransportHandlers;

  constructor(handlers: AcpTransportHandlers) {
    this.handlers = handlers;
  }

  isAlive(): boolean {
    return this.child !== null && this.child.exitCode === null && !this.child.killed;
  }

  pid(): number | null {
    if (!this.isAlive() || !this.child) return null;
    return typeof this.child.pid === "number" ? this.child.pid : null;
  }

  start(options: AcpSpawnOptions): void {
    if (this.isAlive()) return;
    const child = spawn(options.bin, options.args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
    this.child = child;

    child.stdin.on("error", () => { /* close rejects all pending requests */ });
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8").trim();
      if (!text) return;
      this.handlers.onStderr?.(text.slice(0, 4000));
      this.emitWire("in", { stderr: text.slice(0, 4000) });
    });

    const rl = readline.createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      if (this.child !== child) return;
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg: JsonRpcResponse;
      try {
        msg = JSON.parse(trimmed) as JsonRpcResponse;
      } catch {
        this.emitWire("in", { raw: trimmed.slice(0, 4000) });
        return;
      }

      this.emitWire("in", msg);

      if (msg.method && msg.id !== undefined) {
        this.handlers.onServerRequest(msg);
        return;
      }

      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(
            new AcpRpcError(
              entry.method,
              msg.error.message || `ACP ${entry.method} failed`,
              msg.error.code,
              msg.error.data,
            ),
          );
        } else {
          entry.resolve(msg);
        }
        return;
      }

      if (msg.method) {
        this.handlers.onNotification(msg);
      }
    });

    child.on("close", () => {
      if (this.child !== child) return;
      this.child = null;
      const reason = `ACP process exited`;
      this.rejectAllPending(reason);
      this.handlers.onProcessClosed(reason);
    });

    child.on("error", (err) => {
      if (this.child !== child) return;
      this.child = null;
      const reason = `Failed to spawn ${options.bin}: ${err.message}`;
      this.rejectAllPending(reason);
      this.handlers.onProcessClosed(reason);
    });
  }

  private emitWire(direction: "out" | "in", payload: unknown): void {
    this.handlers.onWire?.(direction, payload);
  }

  private writeRaw(payload: unknown): void {
    if (!this.isAlive() || !this.child) return;
    try {
      this.child.stdin.write(JSON.stringify(payload) + "\n");
    } catch {
      // process already gone
    }
  }

  notify(method: string, params?: Record<string, unknown>): void {
    const msg = { jsonrpc: "2.0" as const, method, params };
    this.emitWire("out", msg);
    this.writeRaw(msg);
  }

  request(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 30_000,
  ): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    const req: JsonRpcRequest = { jsonrpc: "2.0", id, method, params };
    this.emitWire("out", req);
    this.writeRaw(req);
    if (!this.isAlive()) {
      return Promise.reject(new AcpRpcError(method, `ACP process is not running for ${method}`));
    }
    return new Promise<JsonRpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new AcpRpcError(method, `ACP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
  }

  sendResponse(id: number | string, body: { result: Record<string, unknown> } | { error: { code: number; message: string } }): void {
    const resp = { jsonrpc: "2.0", id, ...body };
    this.emitWire("out", resp);
    this.writeRaw(resp);
  }

  rejectAllPending(reason: string): void {
    for (const [, entry] of this.pending) {
      entry.reject(new AcpRpcError(entry.method, reason));
    }
    this.pending.clear();
  }

  /** Terminates the child process and clears pending requests. */
  dispose(reason = "ACP runtime disposed"): void {
    const child = this.child;
    this.child = null;
    this.rejectAllPending(reason);
    if (child && child.exitCode === null && !child.killed) {
      try {
        child.stdin.end();
      } catch {
        // ignore
      }
      const signal = (name: NodeJS.Signals) => {
        try {
          if (process.platform !== "win32" && child.pid) process.kill(-child.pid, name);
          else child.kill(name);
        } catch {
          // The process group may already have exited.
        }
      };
      signal("SIGTERM");
      if (process.platform !== "win32") setTimeout(() => signal("SIGKILL"), 1500).unref();
    }
  }
}
