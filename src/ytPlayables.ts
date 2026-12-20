/**
 * YouTube Playables SDK (v1) integration wrapper for Canvas Currents.
 * Wraps all required and recommended ytgame APIs safely without ever
 * assigning to or overriding the global window.ytgame namespace.
 */

const MAX_SAVE_BYTES = 3 * 1024 * 1024; // 3 MiB hard limit for ytgame.game.saveData

export const REWARD_IDS = {
  SECOND_WIND: 'canvas-currents-second-wind-v1',
  DOUBLE_SCORE: 'canvas-currents-double-score-v1',
} as const;

type WellFormedString = string & {
  isWellFormed?: () => boolean;
  toWellFormed?: () => string;
};

/**
 * Ensures a serialized string is well-formed UTF-16 per ytgame.game.saveData requirements.
 */
export function ensureWellFormedUtf16(input: string): string {
  const s = input as WellFormedString;
  if (typeof s.isWellFormed === 'function') {
    if (s.isWellFormed()) return input;
    if (typeof s.toWellFormed === 'function') {
      return s.toWellFormed();
    }
  }
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i] + input[i + 1];
        i++;
      } else {
        out += '\uFFFD';
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += '\uFFFD';
    } else {
      out += input[i];
    }
  }
  return out;
}

export function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

export function isSaveWithinSizeLimit(str: string): boolean {
  return getUtf8ByteLength(str) <= MAX_SAVE_BYTES && str.length * 2 <= MAX_SAVE_BYTES;
}

class YouTubePlayablesBridge {
  private firstFrameSent = false;
  private gameReadySent = false;
  private healthHooksInstalled = false;
  private errorReportCount = 0;
  private lastErrorReportMs = 0;
  private warningReportCount = 0;
  private lastWarningReportMs = 0;
  private activeLanguage = 'en';

  public isSdkPresent(): boolean {
    return typeof ytgame !== 'undefined';
  }

  public isInPlayablesEnv(): boolean {
    return typeof ytgame !== 'undefined' && Boolean(ytgame.IN_PLAYABLES_ENV);
  }

  public getSdkVersion(): string {
    return typeof ytgame !== 'undefined' && typeof ytgame.SDK_VERSION === 'string'
      ? ytgame.SDK_VERSION
      : 'local-noop';
  }

  public getActiveLanguage(): string {
    return this.activeLanguage;
  }

  public installHealthHooks(): void {
    if (this.healthHooksInstalled) return;
    this.healthHooksInstalled = true;

    window.addEventListener('error', () => {
      this.logError();
    });
    window.addEventListener('unhandledrejection', () => {
      this.logError();
    });
  }

  public notifyFirstFrameReady(): void {
    if (this.firstFrameSent) return;
    this.firstFrameSent = true;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.game?.firstFrameReady === 'function') {
        ytgame.game.firstFrameReady();
      }
    } catch {
      this.logWarning();
    }
  }

  public notifyGameReady(): void {
    if (this.gameReadySent) return;
    if (!this.firstFrameSent) {
      this.notifyFirstFrameReady();
    }
    this.gameReadySent = true;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.game?.gameReady === 'function') {
        ytgame.game.gameReady();
      }
    } catch {
      this.logWarning();
    }
  }

  public isAudioEnabled(): boolean {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.isAudioEnabled === 'function') {
        return Boolean(ytgame.system.isAudioEnabled());
      }
    } catch {
      this.logWarning();
    }
    return true;
  }

  public onAudioEnabledChange(callback: (isAudioEnabled: boolean) => void): () => void {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.onAudioEnabledChange === 'function') {
        return ytgame.system.onAudioEnabledChange((enabled) => {
          callback(Boolean(enabled));
        });
      }
    } catch {
      this.logWarning();
    }
    return () => {};
  }

  public onPause(callback: () => void): () => void {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.onPause === 'function') {
        return ytgame.system.onPause(() => {
          callback();
        });
      }
    } catch {
      this.logWarning();
    }
    return () => {};
  }

  public onResume(callback: () => void): () => void {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.onResume === 'function') {
        return ytgame.system.onResume(() => {
          callback();
        });
      }
    } catch {
      this.logWarning();
    }
    return () => {};
  }

  /**
   * Retrieves the user's BCP-47 language tag from YouTube settings (never navigator.language).
   * Must never be persisted to cloud save.
   */
  public async getLanguage(timeoutMs = 1500): Promise<string> {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.system?.getLanguage === 'function') {
        const tag = await Promise.race([
          ytgame.system.getLanguage(),
          new Promise<string>((resolve) => setTimeout(() => resolve('en'), timeoutMs)),
        ]);
        if (typeof tag === 'string' && tag.trim().length > 0) {
          this.activeLanguage = tag.trim();
          if (typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.lang = this.activeLanguage;
          }
          return this.activeLanguage;
        }
      }
    } catch {
      this.logWarning();
    }
    return this.activeLanguage;
  }

  public async loadData(timeoutMs = 2500): Promise<string | null> {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.game?.loadData === 'function') {
        const raw = await Promise.race([
          ytgame.game.loadData(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
        ]);
        if (typeof raw === 'string' && raw.trim().length > 0) {
          return raw;
        }
      }
    } catch {
      this.logWarning();
    }
    return null;
  }

  public async saveData(serialized: string): Promise<boolean> {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.game?.saveData === 'function') {
        const wellFormed = ensureWellFormedUtf16(serialized);
        if (!isSaveWithinSizeLimit(wellFormed)) {
          this.logWarning();
          return false;
        }
        await ytgame.game.saveData(wellFormed);
        return true;
      }
    } catch {
      this.logWarning();
    }
    return false;
  }

  /**
   * Sends an integer score (0..Number.MAX_SAFE_INTEGER) to YouTube engagement API.
   */
  public async sendScore(rawScore: number): Promise<boolean> {
    const safeInt = Number.isFinite(rawScore)
      ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(rawScore)))
      : 0;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.engagement?.sendScore === 'function') {
        await ytgame.engagement.sendScore({ value: safeInt });
        return true;
      }
    } catch {
      this.logWarning();
    }
    return false;
  }

  public async openYTContent(
    id: string,
    contentType: 'VIDEO' | 'PLAYABLE' = 'VIDEO',
  ): Promise<boolean> {
    const trimmed = id.trim();
    if (!trimmed) return false;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.engagement?.openYTContent === 'function') {
        const resolvedType =
          contentType === 'PLAYABLE'
            ? (ytgame.engagement.ContentType?.PLAYABLE ?? ('PLAYABLE' as ytgame.engagement.ContentType))
            : (ytgame.engagement.ContentType?.VIDEO ?? ('VIDEO' as ytgame.engagement.ContentType));
        await ytgame.engagement.openYTContent({
          id: trimmed,
          contentType: resolvedType,
        });
        return true;
      }
    } catch {
      this.logWarning();
    }
    return false;
  }

  public async requestInterstitialAd(timeoutMs = 15000): Promise<boolean> {
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.ads?.requestInterstitialAd === 'function') {
        await Promise.race([
          ytgame.ads.requestInterstitialAd(),
          new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
        ]);
        return true;
      }
    } catch {
      this.logWarning();
    }
    return false;
  }

  public async requestRewardedAd(rewardId: string, timeoutMs = 60000): Promise<boolean> {
    const cleanId = rewardId.trim();
    if (!cleanId) return false;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.ads?.requestRewardedAd === 'function') {
        const earned = await Promise.race([
          ytgame.ads.requestRewardedAd(cleanId),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
        ]);
        return Boolean(earned);
      }
    } catch {
      this.logWarning();
    }
    return false;
  }

  public logError(): void {
    const now = Date.now();
    if (now - this.lastErrorReportMs < 2000 && this.errorReportCount >= 5) {
      return;
    }
    if (now - this.lastErrorReportMs >= 2000) {
      this.errorReportCount = 0;
      this.lastErrorReportMs = now;
    }
    this.errorReportCount++;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.health?.logError === 'function') {
        ytgame.health.logError();
      }
    } catch {
      // Best-effort health reporting
    }
  }

  public logWarning(): void {
    const now = Date.now();
    if (now - this.lastWarningReportMs < 2000 && this.warningReportCount >= 5) {
      return;
    }
    if (now - this.lastWarningReportMs >= 2000) {
      this.warningReportCount = 0;
      this.lastWarningReportMs = now;
    }
    this.warningReportCount++;
    try {
      if (typeof ytgame !== 'undefined' && typeof ytgame.health?.logWarning === 'function') {
        ytgame.health.logWarning();
      }
    } catch {
      // Best-effort health reporting
    }
  }
}

export const ytPlayables = new YouTubePlayablesBridge();
