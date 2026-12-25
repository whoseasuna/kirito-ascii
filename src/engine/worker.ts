/// <reference lib="webworker" />

import { AsciiBufferPool, convertPixelsToAscii } from "./asciiCore";
import type { AsciiSettings } from "./types";

interface ProcessRequest {
  type: "process";
  requestId: number;
  cols: number;
  rows: number;
  rgbaBuffer: ArrayBuffer;
  settings: AsciiSettings;
}

interface DisposeRequest {
  type: "dispose";
}

type WorkerInbound = ProcessRequest | DisposeRequest;

const pool = new AsciiBufferPool();

self.onmessage = (event: MessageEvent<WorkerInbound>) => {
  const msg = event.data;
  if (msg.type === "dispose") {
    pool.dispose();
    return;
  }

  if (msg.type === "process") {
    try {
      const rgba = new Uint8ClampedArray(msg.rgbaBuffer);
      const frame = convertPixelsToAscii(rgba, msg.cols, msg.rows, msg.settings, pool);

      // Copy out fresh tight buffers for safe zero-copy Transferable return
      const charIndices = new Uint16Array(frame.charIndices);
      const colorRGB = new Uint8ClampedArray(frame.colorRGB);
      const luminance = new Uint8Array(frame.luminance);

      self.postMessage(
        {
          type: "result",
          requestId: msg.requestId,
          cols: frame.cols,
          rows: frame.rows,
          ramp: frame.ramp,
          colorMode: frame.colorMode,
          foregroundColor: frame.foregroundColor,
          backgroundColor: frame.backgroundColor,
          fontSizeScale: frame.fontSizeScale,
          processingMs: frame.processingMs,
          charIndicesBuffer: charIndices.buffer,
          colorRGBBuffer: colorRGB.buffer,
          luminanceBuffer: luminance.buffer,
        },
        [charIndices.buffer, colorRGB.buffer, luminance.buffer]
      );
    } catch (err) {
      self.postMessage({
        type: "error",
        requestId: msg.requestId,
        message: err instanceof Error ? err.message : "Worker frame processing failed",
      });
    }
  }
};
