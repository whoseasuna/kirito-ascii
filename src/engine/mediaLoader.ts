import type { LoadedMedia, MediaKind } from "./types";

const MAX_IMAGE_BYTES = 80 * 1024 * 1024; // 80 MB
const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB local file guard

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif", "svg"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "ogg", "mkv"]);

export function inferMediaKind(file: File): MediaKind | null {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00.0";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const wholeSecs = Math.floor(secs);
  const tenths = Math.floor((secs - wholeSecs) * 10);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(wholeSecs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(wholeSecs).padStart(2, "0")}.${tenths}`;
}

export async function loadLocalMediaFile(file: File): Promise<LoadedMedia> {
  if (!file || file.size === 0) {
    throw new Error("The selected file is empty.");
  }

  const kind = inferMediaKind(file);
  if (!kind) {
    throw new Error(
      `Unsupported file format (${file.type || file.name}). Please select an image (JPG, PNG, WebP) or video (MP4, WebM).`
    );
  }

  if (kind === "image" && file.size > MAX_IMAGE_BYTES) {
    throw new Error(
      `Image file is too large (${formatBytes(file.size)}). Please choose an image under 80 MB.`
    );
  }

  if (kind === "video" && file.size > MAX_VIDEO_BYTES) {
    throw new Error(
      `Video file is very large (${formatBytes(file.size)}). Please choose a file under 2 GB to avoid browser memory limits.`
    );
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    if (kind === "image") {
      const dims = await probeImageDimensions(objectUrl);
      return {
        kind: "image",
        name: file.name,
        mimeType: file.type || "image/*",
        sizeBytes: file.size,
        objectUrl,
        width: dims.width,
        height: dims.height,
        file,
      };
    } else {
      const meta = await probeVideoMetadata(objectUrl);
      return {
        kind: "video",
        name: file.name,
        mimeType: file.type || "video/*",
        sizeBytes: file.size,
        objectUrl,
        width: meta.width,
        height: meta.height,
        duration: meta.duration,
        file,
      };
    }
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function probeImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    const timeout = window.setTimeout(() => {
      img.src = "";
      reject(new Error("Timed out while decoding the selected image."));
    }, 15000);

    img.onload = () => {
      window.clearTimeout(timeout);
      if (img.naturalWidth === 0 || img.naturalHeight === 0) {
        reject(new Error("Image decoded with zero dimensions. The file may be corrupt."));
        return;
      }
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      window.clearTimeout(timeout);
      reject(
        new Error(
          "Could not decode this image. The file may be corrupt or in a format unsupported by your browser."
        )
      );
    };
    img.src = url;
  });
}

function probeVideoMetadata(
  url: string
): Promise<{ width: number; height: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
    };

    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("Timed out reading video metadata. The codec may not be supported."));
    }, 15000);

    video.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      const width = video.videoWidth;
      const height = video.videoHeight;
      const duration = video.duration;
      cleanup();

      if (width === 0 || height === 0) {
        reject(
          new Error(
            "This video has no decodable video stream. The codec may be unsupported by your browser (try H.264 MP4 or VP8/VP9 WebM)."
          )
        );
        return;
      }
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error("Could not determine video duration. The file may be incomplete."));
        return;
      }
      resolve({ width, height, duration });
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      cleanup();
      reject(
        new Error(
          "Could not play or decode this video. The file may be corrupt or use an unsupported codec."
        )
      );
    };

    video.src = url;
  });
}
