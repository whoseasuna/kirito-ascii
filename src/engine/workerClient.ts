import { AsciiBufferPool, convertPixelsToAscii } from "./asciiCore";
import type { AsciiFrameData, AsciiSettings } from "./types";

interface WorkerResult {
  type: "result";
  requestId: number;
  cols: number;
  rows: number;
  ramp: string;
  colorMode: AsciiFrameData["colorMode"];
  foregroundColor: string;
  backgroundColor: string;
  fontSizeScale: number;
  processingMs: number;
  charIndicesBuffer: ArrayBuffer;
  colorRGBBuffer: ArrayBuffer;
  luminanceBuffer: ArrayBuffer;
}

interface WorkerError {
  type: "error";
  requestId: number;
  message: string;
}

type PendingJob = {
  resolve: (frame: AsciiFrameData | null) => void;
  reject: (err: Error) => void;
  fallbackArgs: {
    rgba: Uint8ClampedArray;
    cols: number;
    rows: number;
    settings: AsciiSettings;
  };
  timeoutId?: number;
};

/**
 * Manages a dedicated Web Worker for off-main-thread ASCII conversion with
 * automatic fallback to main-thread processing if Workers fail or are unavailable.
 */
export class AsciiWorkerClient {
  private worker: Worker | null = null;
  private fallbackPool = new AsciiBufferPool();
  private nextRequestId = 1;
  private latestRequestId = 0;
  private pending = new Map<number, PendingJob>();
  private dead = false;
  private workerConfirmed = false;

  constructor() {
    this.initWorker();
  }

  private runFallback(
    rgba: Uint8ClampedArray,
    cols: number,
    rows: number,
    settings: AsciiSettings
  ): AsciiFrameData {
    const frame = convertPixelsToAscii(rgba, cols, rows, settings, this.fallbackPool);
    return {
      ...frame,
      charIndices: new Uint16Array(frame.charIndices),
      colorRGB: new Uint8ClampedArray(frame.colorRGB),
      luminance: new Uint8Array(frame.luminance),
    };
  }

  private initWorker(): void {
    if (typeof window === "undefined" || typeof Worker === "undefined") {
      return;
    }
    try {
      // Omit `type: "module"` because Next.js Turbopack emits a classic importScripts() bootstrap.
      const worker = new Worker(new URL("./worker.ts", import.meta.url));

      worker.onmessage = (event: MessageEvent<WorkerResult | WorkerError>) => {
        this.workerConfirmed = true;
        const msg = event.data;
        const job = this.pending.get(msg.requestId);
        if (!job) return;
        if (job.timeoutId !== undefined) window.clearTimeout(job.timeoutId);
        this.pending.delete(msg.requestId);

        // Drop stale frames that finished after a newer request was queued
        if (msg.requestId < this.latestRequestId) {
          job.resolve(null);
          return;
        }

        if (msg.type === "error") {
          job.reject(new Error(msg.message));
          return;
        }

        job.resolve({
          cols: msg.cols,
          rows: msg.rows,
          ramp: msg.ramp,
          colorMode: msg.colorMode,
          foregroundColor: msg.foregroundColor,
          backgroundColor: msg.backgroundColor,
          fontSizeScale: msg.fontSizeScale,
          processingMs: msg.processingMs,
          charIndices: new Uint16Array(msg.charIndicesBuffer),
          colorRGB: new Uint8ClampedArray(msg.colorRGBBuffer),
          luminance: new Uint8Array(msg.luminanceBuffer),
        });
      };

      worker.onerror = () => {
        // Gracefully downgrade to main-thread execution and fulfill pending jobs
        this.terminateWorker();
        for (const [id, job] of this.pending) {
          if (job.timeoutId !== undefined) window.clearTimeout(job.timeoutId);
          if (id === this.latestRequestId) {
            try {
              const { rgba, cols, rows, settings } = job.fallbackArgs;
              job.resolve(this.runFallback(rgba, cols, rows, settings));
            } catch (err) {
              job.reject(err instanceof Error ? err : new Error("Processing failed"));
            }
          } else {
            job.resolve(null);
          }
        }
        this.pending.clear();
      };

      this.worker = worker;
    } catch {
      this.worker = null;
    }
  }

  get usingWorker(): boolean {
    return this.worker !== null && !this.dead;
  }

  async process(
    rgba: Uint8ClampedArray,
    cols: number,
    rows: number,
    settings: AsciiSettings
  ): Promise<AsciiFrameData | null> {
    if (this.dead) return null;

    const requestId = this.nextRequestId++;
    this.latestRequestId = requestId;

    // Resolve any older pending requests as superseded
    for (const [id, job] of this.pending) {
      if (id < requestId) {
        if (job.timeoutId !== undefined) window.clearTimeout(job.timeoutId);
        this.pending.delete(id);
        job.resolve(null);
      }
    }

    if (!this.worker) {
      return this.runFallback(rgba, cols, rows, settings);
    }

    // Transfer a clean copy of the pixel buffer to the worker while keeping a fallback ref
    const backup = !this.workerConfirmed ? new Uint8ClampedArray(rgba) : rgba;
    const copy = new Uint8ClampedArray(rgba);

    return new Promise<AsciiFrameData | null>((resolve, reject) => {
      const job: PendingJob = {
        resolve,
        reject,
        fallbackArgs: { rgba: backup, cols, rows, settings },
      };

      // Guard against a silent worker bootstrap stall on the very first job
      if (!this.workerConfirmed && typeof window !== "undefined") {
        job.timeoutId = window.setTimeout(() => {
          const activeJob = this.pending.get(requestId);
          if (!activeJob) return;
          this.pending.delete(requestId);
          this.terminateWorker();
          try {
            activeJob.resolve(this.runFallback(backup, cols, rows, settings));
          } catch (err) {
            activeJob.reject(err instanceof Error ? err : new Error("Processing failed"));
          }
        }, 1200);
      }

      this.pending.set(requestId, job);
      try {
        this.worker!.postMessage(
          {
            type: "process",
            requestId,
            cols,
            rows,
            rgbaBuffer: copy.buffer,
            settings,
          },
          [copy.buffer]
        );
      } catch (err) {
        if (job.timeoutId !== undefined) window.clearTimeout(job.timeoutId);
        this.pending.delete(requestId);
        this.terminateWorker();
        try {
          resolve(this.runFallback(backup, cols, rows, settings));
        } catch {
          reject(err instanceof Error ? err : new Error("Processing failed"));
        }
      }
    });
  }

  cancelPending(): void {
    this.latestRequestId = this.nextRequestId++;
    for (const [, job] of this.pending) {
      if (job.timeoutId !== undefined) window.clearTimeout(job.timeoutId);
      job.resolve(null);
    }
    this.pending.clear();
  }

  private terminateWorker(): void {
    if (this.worker) {
      try {
        this.worker.postMessage({ type: "dispose" });
        this.worker.terminate();
      } catch {
        // Ignore
      }
      this.worker = null;
    }
  }

  dispose(): void {
    this.dead = true;
    this.cancelPending();
    this.terminateWorker();
    this.fallbackPool.dispose();
  }
}
