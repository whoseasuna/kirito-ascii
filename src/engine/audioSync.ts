import type { AudioAsset, AudioClip } from "./timelineTypes";

/**
 * Pure clip splitting helper: splits an audio or text clip into two contiguous clips
 * at the given timeline time. Returns null if time is too close to either edge.
 */
export function splitAudioClip(clip: AudioClip, splitTime: number): [AudioClip, AudioClip] | null {
  const minPiece = 0.15;
  const rel = splitTime - clip.startTime;
  if (rel < minPiece || rel > clip.duration - minPiece) return null;

  const first: AudioClip = {
    ...clip,
    duration: rel,
  };
  const second: AudioClip = {
    ...clip,
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    startTime: splitTime,
    duration: clip.duration - rel,
    sourceOffset: clip.sourceOffset + rel,
  };
  return [first, second];
}

/**
 * Manages live synchronized playback of local uploaded music clips and extracted video audio clips
 * alongside the video element. Runs completely independently of video-element muting so muting
 * the video never silences uploaded music tracks.
 */
export class AudioClipPlayer {
  private elements = new Map<string, HTMLAudioElement>();

  sync(
    clips: AudioClip[],
    assets: AudioAsset[],
    currentTime: number,
    isPlaying: boolean,
    playbackRate: number
  ): void {
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const activeIds = new Set<string>();

    for (const clip of clips) {
      const asset = assetMap.get(clip.assetId);
      if (!asset) continue;

      activeIds.add(clip.id);
      let el = this.elements.get(clip.id);
      if (!el || el.dataset.src !== asset.objectUrl) {
        if (el) {
          el.pause();
          el.removeAttribute("src");
          el.load();
        }
        el = document.createElement("audio");
        el.preload = "auto";
        el.src = asset.objectUrl;
        el.dataset.src = asset.objectUrl;
        this.elements.set(clip.id, el);
      }

      const clipEnd = clip.startTime + clip.duration;
      const inRange = currentTime >= clip.startTime && currentTime < clipEnd;

      el.muted = clip.muted;
      el.volume = Math.max(0, Math.min(1, clip.volume));
      el.playbackRate = playbackRate;

      if (isPlaying && inRange && !clip.muted) {
        const targetPos = Math.max(
          0,
          Math.min(asset.duration - 0.02, clip.sourceOffset + (currentTime - clip.startTime))
        );
        if (Math.abs(el.currentTime - targetPos) > 0.22) {
          try {
            el.currentTime = targetPos;
          } catch {
            // Ignore seek while loading
          }
        }
        if (el.paused) {
          el.play().catch(() => {});
        }
      } else if (!el.paused) {
        el.pause();
      }
    }

    // Dispose removed clip audio elements
    for (const [id, el] of this.elements) {
      if (!activeIds.has(id)) {
        el.pause();
        el.removeAttribute("src");
        el.load();
        this.elements.delete(id);
      }
    }
  }

  pauseAll(): void {
    for (const el of this.elements.values()) {
      if (!el.paused) el.pause();
    }
  }

  dispose(): void {
    for (const el of this.elements.values()) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    this.elements.clear();
  }
}
