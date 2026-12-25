import { TOTAL_LEVELS } from './levels';
import { BOAT_SKINS, LeaderboardEntry, PersistentSave, SUMIE_STAMPS, SumiStampId } from './types';
import { ensureWellFormedUtf16, isSaveWithinSizeLimit, ytPlayables } from './ytPlayables';

const STORAGE_KEY = 'canvas_currents_save_v1';
const PETAL_GALE_LS_KEY = 'canvas_currents_petal_gale';

const DEFAULT_SAVE: PersistentSave = {
  schemaVersion: 3,
  bestScore: 0,
  totalSaved: 0,
  currentLevel: 1,
  highestUnlockedLevel: 1,
  completedLevels: [],
  selectedSkin: 'cream',
  unlockedSkins: ['cream'],
  leaderboard: [],
  muted: false,
  petalGaleIntensity: 100,
  liliesCollected: 0,
  unlockedStamps: ['wind'],
};

const memoryFallback = new Map<string, string>();

function readLocalPetalGale(): number | null {
  if (ytPlayables.isInPlayablesEnv()) return null;
  try {
    const raw = window.localStorage.getItem(PETAL_GALE_LS_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.max(0, Math.min(200, Math.round(n)));
    }
  } catch {
    // Sandboxed iframe
  }
  return null;
}

function writeLocalPetalGale(percent: number): void {
  if (ytPlayables.isInPlayablesEnv()) return;
  try {
    window.localStorage.setItem(PETAL_GALE_LS_KEY, String(percent));
  } catch {
    // Sandboxed iframe
  }
}

function readLocalFallback(): PersistentSave | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as PersistentSave;
  } catch {
    const mem = memoryFallback.get(STORAGE_KEY);
    if (mem) {
      try {
        return JSON.parse(mem) as PersistentSave;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function writeLocalFallback(data: PersistentSave): void {
  const serialized = JSON.stringify(data);
  memoryFallback.set(STORAGE_KEY, serialized);
  try {
    window.localStorage.setItem(STORAGE_KEY, serialized);
  } catch {
    // Sandboxed iframe — memoryFallback already stores it
  }
}

export function sanitizeSave(raw: unknown): PersistentSave {
  const localPetal = readLocalPetalGale();
  if (!raw || typeof raw !== 'object') {
    const fresh = structuredClone(DEFAULT_SAVE);
    if (localPetal !== null) fresh.petalGaleIntensity = localPetal;
    return fresh;
  }
  const r = raw as Partial<PersistentSave>;
  const bestScore = Number.isFinite(r.bestScore) && (r.bestScore as number) >= 0 ? Math.floor(r.bestScore as number) : 0;
  const totalSaved = Number.isFinite(r.totalSaved) && (r.totalSaved as number) >= 0 ? Math.floor(r.totalSaved as number) : 0;
  const liliesCollected =
    Number.isFinite(r.liliesCollected) && (r.liliesCollected as number) >= 0
      ? Math.floor(r.liliesCollected as number)
      : 0;

  const petalGaleIntensity = Number.isFinite(r.petalGaleIntensity)
    ? Math.max(0, Math.min(200, Math.round(r.petalGaleIntensity as number)))
    : localPetal !== null
      ? localPetal
      : 100;

  const highestUnlockedLevel =
    Number.isFinite(r.highestUnlockedLevel)
      ? Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(r.highestUnlockedLevel as number)))
      : 1;
  const currentLevel =
    Number.isFinite(r.currentLevel)
      ? Math.max(1, Math.min(highestUnlockedLevel, Math.floor(r.currentLevel as number)))
      : highestUnlockedLevel;

  const completedSet = new Set<number>();
  if (Array.isArray(r.completedLevels)) {
    for (const lv of r.completedLevels) {
      if (Number.isFinite(lv) && lv >= 1 && lv <= TOTAL_LEVELS) {
        completedSet.add(Math.floor(lv));
      }
    }
  }

  const unlockedSet = new Set<string>(['cream']);
  if (Array.isArray(r.unlockedSkins)) {
    for (const id of r.unlockedSkins) {
      if (typeof id === 'string' && BOAT_SKINS.some((s) => s.id === id)) {
        unlockedSet.add(id);
      }
    }
  }
  for (const skin of BOAT_SKINS) {
    if (skin.unlockMode !== 'lily' && totalSaved >= skin.unlockTotal) {
      unlockedSet.add(skin.id);
    }
    if (skin.unlockMode === 'lily' && skin.lilyOrder && liliesCollected >= skin.lilyOrder) {
      unlockedSet.add(skin.id);
    }
  }

  const validStampIds = new Set<SumiStampId>(SUMIE_STAMPS.map((s) => s.id));
  const unlockedStampsSet = new Set<SumiStampId>(['wind']);
  if (Array.isArray(r.unlockedStamps)) {
    for (const st of r.unlockedStamps) {
      if (typeof st === 'string' && validStampIds.has(st as SumiStampId)) {
        unlockedStampsSet.add(st as SumiStampId);
      }
    }
  }
  for (const st of SUMIE_STAMPS) {
    if (
      (st.unlockSaved > 0 && totalSaved >= st.unlockSaved) ||
      (st.unlockLilies > 0 && liliesCollected >= st.unlockLilies) ||
      (st.unlockSaved === 0 && st.unlockLilies === 0)
    ) {
      unlockedStampsSet.add(st.id);
    }
  }

  const selectedSkin =
    typeof r.selectedSkin === 'string' && unlockedSet.has(r.selectedSkin)
      ? r.selectedSkin
      : 'cream';

  const leaderboard: LeaderboardEntry[] = Array.isArray(r.leaderboard)
    ? r.leaderboard
        .filter((e): e is LeaderboardEntry => Boolean(e && typeof e === 'object' && Number.isFinite(e.score)))
        .map((e) => ({
          score: Math.max(0, Math.floor(e.score)),
          splits: Number.isFinite(e.splits) ? Math.max(0, Math.floor(e.splits)) : 0,
          level: Number.isFinite(e.level) ? Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(e.level))) : 1,
          skinId: typeof e.skinId === 'string' ? e.skinId : 'cream',
          date: typeof e.date === 'string' ? e.date : 'Today',
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
    : [];

  return {
    schemaVersion: 3,
    bestScore,
    totalSaved,
    currentLevel,
    highestUnlockedLevel,
    completedLevels: Array.from(completedSet).sort((a, b) => a - b),
    selectedSkin,
    unlockedSkins: Array.from(unlockedSet),
    leaderboard,
    muted: Boolean(r.muted),
    petalGaleIntensity,
    liliesCollected,
    unlockedStamps: Array.from(unlockedStampsSet),
  };
}

export class PlatformStorage {
  private data: PersistentSave = structuredClone(DEFAULT_SAVE);
  private unsubscribeAutoSave: (() => void) | null = null;
  private pendingSavePromise: Promise<void> | null = null;
  private hydrated = false;

  get save(): PersistentSave {
    return this.data;
  }

  async hydrate(): Promise<PersistentSave> {
    if (ytPlayables.isInPlayablesEnv()) {
      try {
        const raw = await ytPlayables.loadData(2500);
        if (raw) {
          this.data = sanitizeSave(JSON.parse(raw));
          this.hydrated = true;
          return this.data;
        }
      } catch {
        ytPlayables.logWarning();
      }
      this.data = sanitizeSave(null);
      this.hydrated = true;
      return this.data;
    }

    const pfStorage = window.pillowfort?.storage;
    if (pfStorage) {
      try {
        const raw = await Promise.race([
          pfStorage.get<PersistentSave>(STORAGE_KEY, null as unknown as PersistentSave),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
        ]);
        if (raw) {
          this.data = sanitizeSave(raw);
          this.hydrated = true;
          return this.data;
        }
      } catch {
        // Fall through to local fallback
      }
    }
    const local = readLocalFallback();
    this.data = sanitizeSave(local);
    this.hydrated = true;
    return this.data;
  }

  enableAutoSave(): void {
    if (ytPlayables.isInPlayablesEnv()) return;
    const pfStorage = window.pillowfort?.storage;
    if (pfStorage?.onAutoSave && !this.unsubscribeAutoSave) {
      this.unsubscribeAutoSave = pfStorage.onAutoSave(
        () => ({ [STORAGE_KEY]: this.data }),
        { intervalMs: 10000 },
      );
    }
  }

  private serializeForCloud(): string {
    let payload: PersistentSave = this.data;
    let json = ensureWellFormedUtf16(JSON.stringify(payload));
    if (!isSaveWithinSizeLimit(json)) {
      payload = { ...payload, leaderboard: payload.leaderboard.slice(0, 5) };
      json = ensureWellFormedUtf16(JSON.stringify(payload));
    }
    return json;
  }

  async persist(): Promise<void> {
    if (ytPlayables.isInPlayablesEnv()) {
      if (!this.hydrated) return;
      const json = this.serializeForCloud();
      this.pendingSavePromise = ytPlayables.saveData(json).then(() => undefined);
      return this.pendingSavePromise;
    }

    writeLocalFallback(this.data);
    const pfStorage = window.pillowfort?.storage;
    if (pfStorage) {
      try {
        this.pendingSavePromise = pfStorage.set(STORAGE_KEY, this.data).then(() => undefined);
        await this.pendingSavePromise;
        return;
      } catch {
        // Already saved to local fallback
      }
    }
  }

  async flush(): Promise<void> {
    const savePromise = this.persist();
    try {
      await Promise.all([savePromise, this.pendingSavePromise].filter(Boolean));
    } catch {
      // Best-effort flush before pause eviction
    }
  }

  applyDoubleScoreBonus(
    level: number,
    oldScore: number,
    newScore: number,
  ): { newlyUnlocked: string[]; isNewBest: boolean } {
    const flooredOld = Math.max(0, Math.floor(oldScore));
    const flooredNew = Math.max(flooredOld, Math.floor(newScore));
    const delta = flooredNew - flooredOld;
    const prevUnlocked = new Set(this.data.unlockedSkins);
    const prevBest = this.data.bestScore;
    const isNewBest = flooredNew > prevBest;
    this.data.bestScore = Math.max(prevBest, flooredNew);
    this.data.totalSaved += delta;

    const newlyUnlocked: string[] = [];
    for (const skin of BOAT_SKINS) {
      if (skin.unlockMode !== 'lily' && this.data.totalSaved >= skin.unlockTotal && !prevUnlocked.has(skin.id)) {
        this.data.unlockedSkins.push(skin.id);
        newlyUnlocked.push(skin.id);
      }
    }
    this.checkStampUnlocks(0);

    let updatedRow = false;
    this.data.leaderboard = this.data.leaderboard
      .map((entry) => {
        if (!updatedRow && entry.score === flooredOld && entry.level === level) {
          updatedRow = true;
          return { ...entry, score: flooredNew };
        }
        return entry;
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    void this.persist();
    return { newlyUnlocked, isNewBest };
  }

  recordRun(
    score: number,
    convoySplits: number,
    level = 1,
  ): { newlyUnlocked: string[]; isNewBest: boolean } {
    const prevUnlocked = new Set(this.data.unlockedSkins);
    const isNewBest = score > this.data.bestScore;
    this.data.bestScore = Math.max(this.data.bestScore, score);
    this.data.totalSaved += score;

    const newlyUnlocked: string[] = [];
    for (const skin of BOAT_SKINS) {
      if (skin.unlockMode !== 'lily' && this.data.totalSaved >= skin.unlockTotal && !prevUnlocked.has(skin.id)) {
        this.data.unlockedSkins.push(skin.id);
        newlyUnlocked.push(skin.id);
      }
    }

    this.checkStampUnlocks(0);

    if (score > 0) {
      const now = new Date();
      const label = `${now.toLocaleString('en-US', { month: 'short' })} ${now.getDate()}`;
      this.data.leaderboard.push({
        score,
        splits: convoySplits,
        level,
        skinId: this.data.selectedSkin,
        date: label,
      });
      this.data.leaderboard.sort((a, b) => b.score - a.score);
      this.data.leaderboard = this.data.leaderboard.slice(0, 5);
    }

    void this.persist();
    return { newlyUnlocked, isNewBest };
  }

  recordLevelComplete(
    level: number,
    score: number,
    convoySplits: number,
  ): { newlyUnlocked: string[]; isNewBest: boolean; nextLevel: number } {
    const res = this.recordRun(score, convoySplits, level);
    if (!this.data.completedLevels.includes(level)) {
      this.data.completedLevels.push(level);
      this.data.completedLevels.sort((a, b) => a - b);
    }
    const nextLevel = Math.min(TOTAL_LEVELS, level + 1);
    this.data.highestUnlockedLevel = Math.max(this.data.highestUnlockedLevel, nextLevel);
    this.data.currentLevel = nextLevel;
    void this.persist();
    return { ...res, nextLevel };
  }

  setCurrentLevel(level: number): void {
    this.data.currentLevel = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level)));
    void this.persist();
  }

  setSelectedSkin(skinId: string): boolean {
    if (!this.data.unlockedSkins.includes(skinId)) return false;
    this.data.selectedSkin = skinId;
    void this.persist();
    return true;
  }

  setMuted(muted: boolean): void {
    this.data.muted = muted;
    void this.persist();
  }

  setPetalGaleIntensity(percent: number): number {
    const clamped = Math.max(0, Math.min(200, Math.round(percent)));
    this.data.petalGaleIntensity = clamped;
    writeLocalPetalGale(clamped);
    void this.persist();
    return clamped;
  }

  /**
   * Checks and unlocks any sumi-e stamps whose saved-boat or lily milestones are reached.
   * Returns newly unlocked stamp IDs.
   */
  checkStampUnlocks(runBoatsSaved = 0): SumiStampId[] {
    const effectiveSaved = this.data.totalSaved + Math.max(0, runBoatsSaved);
    const lilies = this.data.liliesCollected;
    const newlyUnlocked: SumiStampId[] = [];
    for (const st of SUMIE_STAMPS) {
      if (this.data.unlockedStamps.includes(st.id)) continue;
      const metSaved = st.unlockSaved > 0 && effectiveSaved >= st.unlockSaved;
      const metLily = st.unlockLilies > 0 && lilies >= st.unlockLilies;
      if (metSaved || metLily || (st.unlockSaved === 0 && st.unlockLilies === 0)) {
        this.data.unlockedStamps.push(st.id);
        newlyUnlocked.push(st.id);
      }
    }
    if (newlyUnlocked.length > 0) {
      void this.persist();
    }
    return newlyUnlocked;
  }

  /**
   * Records a floating water lily guided safely into a harbor, unlocking the next rare lily origami skin
   * and checking for any stamp unlocks.
   */
  recordWaterLilyCollected(runBoatsSaved = 0): {
    totalLilies: number;
    unlockedSkinId: string | null;
    newlyUnlockedStamps: SumiStampId[];
  } {
    this.data.liliesCollected += 1;

    // Unlock the next locked rare lily origami boat skin in order
    let unlockedSkinId: string | null = null;
    const lilySkins = BOAT_SKINS.filter((s) => s.unlockMode === 'lily').sort(
      (a, b) => (a.lilyOrder ?? 99) - (b.lilyOrder ?? 99),
    );
    for (const skin of lilySkins) {
      if (!this.data.unlockedSkins.includes(skin.id)) {
        this.data.unlockedSkins.push(skin.id);
        unlockedSkinId = skin.id;
        break;
      }
    }

    const newlyUnlockedStamps = this.checkStampUnlocks(runBoatsSaved);
    void this.persist();
    return {
      totalLilies: this.data.liliesCollected,
      unlockedSkinId,
      newlyUnlockedStamps,
    };
  }
}
