import { AudioEngine } from './audio';
import { CanvasCurrentsGame } from './game';
import { getUiStrings } from './i18n';
import { CHAPTERS, TOTAL_LEVELS, getLevelConfig } from './levels';
import { PlatformStorage } from './platform';
import { BOAT_SKINS, GameStateSnapshot, SUMIE_STAMPS, SumiStampId, TIDE_PHASES } from './types';
import { ytPlayables } from './ytPlayables';

function formatPetalGaleLabel(percent: number): string {
  if (percent <= 0) return '0% · Calm';
  if (percent <= 55) return `${percent}% · Gentle Breeze`;
  if (percent <= 125) return `${percent}% · Sakura Gale`;
  if (percent <= 175) return `${percent}% · Blustery Drift`;
  return `${percent}% · Tempest`;
}

export class GameUI {
  private titleOverlay: HTMLElement;
  private hudLayer: HTMLElement;
  private levelCompleteOverlay: HTMLElement;
  private gameoverOverlay: HTMLElement;
  private skinDrawer: HTMLElement;
  private levelSelectOverlay: HTMLElement;
  private settingsOverlay: HTMLElement;
  private pauseOverlay: HTMLElement;
  private pauseTitleEl: HTMLElement;
  private pauseSubtitleEl: HTMLElement;
  private resumeBtn: HTMLButtonElement;
  private pauseBtn: HTMLButtonElement | null;

  private startBtn: HTMLButtonElement;
  private levelBadgeEl: HTMLElement;
  private goalEl: HTMLElement;
  private livesEl: HTMLElement;
  private scoreEl: HTMLElement;
  private inkFillEl: HTMLElement;
  private inkValueEl: HTMLElement;
  private inkSurgeBadgeEl: HTMLElement;
  private tokenCountEl: HTMLElement;
  private foldBarEl: HTMLElement;
  private foldSurgeBadgeEl: HTMLElement;
  private foldPlaneBtn: HTMLButtonElement;
  private foldShieldBtn: HTMLButtonElement;
  private planeCostEl: HTMLElement;
  private shieldCostEl: HTMLElement;
  private planeCdEl: HTMLElement;
  private shieldCdEl: HTMLElement;
  private planeCdBarEl: HTMLElement;
  private shieldCdBarEl: HTMLElement;
  private stampButtons: Record<SumiStampId, HTMLButtonElement>;
  private stampMetaEls: Record<SumiStampId, HTMLElement>;
  private stampCdBars: Record<SumiStampId, HTMLElement>;
  private tidePlateEl: HTMLElement;
  private tideLabelEl: HTMLElement;
  private tideCountEl: HTMLElement;
  private tideArrowEl: HTMLElement;
  private stormPillEl: HTMLElement;
  private petalPillEl: HTMLElement;
  private krakenPillEl: HTMLElement;
  private calloutEl: HTMLElement;
  private muteBtn: HTMLButtonElement;
  private settingsMuteBtn: HTMLButtonElement;
  private petalSliderEl: HTMLInputElement;
  private petalValueEl: HTMLElement;
  private skinGridTitle: HTMLElement;
  private skinGridDrawer: HTMLElement;
  private lilyCountTitleEl: HTMLElement | null;
  private lilyCountDrawerEl: HTMLElement | null;
  private levelChaptersEl: HTMLElement;

  private lcHeadingEl: HTMLElement;
  private lcSubtitleEl: HTMLElement;
  private lcSavedEl: HTMLElement;
  private lcScoreEl: HTMLElement;
  private lcStarsEl: HTMLElement;
  private lcUnlockEl: HTMLElement;
  private lcNextBtn: HTMLButtonElement;
  private lcReplayBtn: HTMLButtonElement;
  private lcDoubleAdBtn: HTMLButtonElement;

  private goScoreEl: HTMLElement;
  private goSplitsEl: HTMLElement;
  private goBestEl: HTMLElement;
  private goLeaderboardEl: HTMLElement;
  private goUnlockEl: HTMLElement;
  private goRestartBtn: HTMLButtonElement;
  private goReviveAdBtn: HTMLButtonElement;

  private calloutTimer: number | null = null;

  constructor(
    private readonly game: CanvasCurrentsGame,
    private readonly audio: AudioEngine,
    private readonly storage: PlatformStorage,
  ) {
    this.titleOverlay = document.getElementById('title-overlay')!;
    this.hudLayer = document.getElementById('hud-layer')!;
    this.levelCompleteOverlay = document.getElementById('levelcomplete-overlay')!;
    this.gameoverOverlay = document.getElementById('gameover-overlay')!;
    this.skinDrawer = document.getElementById('skin-drawer')!;
    this.levelSelectOverlay = document.getElementById('level-select-overlay')!;
    this.settingsOverlay = document.getElementById('settings-overlay')!;
    this.pauseOverlay = document.getElementById('pause-overlay')!;
    this.pauseTitleEl = document.getElementById('pause-title')!;
    this.pauseSubtitleEl = document.getElementById('pause-subtitle')!;
    this.resumeBtn = document.getElementById('btn-resume') as HTMLButtonElement;
    this.pauseBtn = document.getElementById('btn-pause') as HTMLButtonElement | null;

    this.startBtn = document.getElementById('btn-start') as HTMLButtonElement;
    this.levelBadgeEl = document.getElementById('hud-level')!;
    this.goalEl = document.getElementById('hud-goal')!;
    this.livesEl = document.getElementById('hud-lives')!;
    this.scoreEl = document.getElementById('hud-score')!;
    this.inkFillEl = document.getElementById('ink-fill')!;
    this.inkValueEl = document.getElementById('ink-value')!;
    this.inkSurgeBadgeEl = document.getElementById('ink-surge-badge')!;
    this.tokenCountEl = document.getElementById('hud-tokens')!;
    this.foldBarEl = document.getElementById('fold-bar')!;
    this.foldSurgeBadgeEl = document.getElementById('fold-surge-badge')!;
    this.foldPlaneBtn = document.getElementById('btn-fold-plane') as HTMLButtonElement;
    this.foldShieldBtn = document.getElementById('btn-fold-shield') as HTMLButtonElement;
    this.planeCostEl = document.getElementById('plane-cost')!;
    this.shieldCostEl = document.getElementById('shield-cost')!;
    this.planeCdEl = document.getElementById('plane-cd')!;
    this.shieldCdEl = document.getElementById('shield-cd')!;
    this.planeCdBarEl = document.getElementById('plane-cd-bar')!;
    this.shieldCdBarEl = document.getElementById('shield-cd-bar')!;

    this.stampButtons = {
      wind: document.getElementById('btn-stamp-wind') as HTMLButtonElement,
      tortoise: document.getElementById('btn-stamp-tortoise') as HTMLButtonElement,
      lotus: document.getElementById('btn-stamp-lotus') as HTMLButtonElement,
    };
    this.stampMetaEls = {
      wind: document.getElementById('stamp-meta-wind')!,
      tortoise: document.getElementById('stamp-meta-tortoise')!,
      lotus: document.getElementById('stamp-meta-lotus')!,
    };
    this.stampCdBars = {
      wind: document.getElementById('stamp-cd-wind')!,
      tortoise: document.getElementById('stamp-cd-tortoise')!,
      lotus: document.getElementById('stamp-cd-lotus')!,
    };

    this.tidePlateEl = document.getElementById('hud-tide')!;
    this.tideLabelEl = document.getElementById('tide-label')!;
    this.tideCountEl = document.getElementById('tide-count')!;
    this.tideArrowEl = document.getElementById('tide-arrow')!;
    this.stormPillEl = document.getElementById('storm-pill')!;
    this.petalPillEl = document.getElementById('petal-pill')!;
    this.krakenPillEl = document.getElementById('kraken-pill')!;
    this.calloutEl = document.getElementById('callout-banner')!;
    this.muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
    this.settingsMuteBtn = document.getElementById('btn-settings-mute') as HTMLButtonElement;
    this.petalSliderEl = document.getElementById('slider-petal-gale') as HTMLInputElement;
    this.petalValueEl = document.getElementById('petal-gale-value')!;
    this.skinGridTitle = document.getElementById('title-skins')!;
    this.skinGridDrawer = document.getElementById('drawer-skins')!;
    this.lilyCountTitleEl = document.getElementById('title-lily-count');
    this.lilyCountDrawerEl = document.getElementById('drawer-lily-count');
    this.levelChaptersEl = document.getElementById('level-chapters')!;

    this.lcHeadingEl = document.getElementById('lc-heading')!;
    this.lcSubtitleEl = document.getElementById('lc-subtitle')!;
    this.lcSavedEl = document.getElementById('lc-saved')!;
    this.lcScoreEl = document.getElementById('lc-score')!;
    this.lcStarsEl = document.getElementById('lc-stars')!;
    this.lcUnlockEl = document.getElementById('lc-unlock')!;
    this.lcNextBtn = document.getElementById('btn-next-level') as HTMLButtonElement;
    this.lcReplayBtn = document.getElementById('btn-lc-replay') as HTMLButtonElement;
    this.lcDoubleAdBtn = document.getElementById('btn-ad-double') as HTMLButtonElement;

    this.goScoreEl = document.getElementById('go-score')!;
    this.goSplitsEl = document.getElementById('go-splits')!;
    this.goBestEl = document.getElementById('go-best')!;
    this.goLeaderboardEl = document.getElementById('go-leaderboard')!;
    this.goUnlockEl = document.getElementById('go-unlock')!;
    this.goRestartBtn = document.getElementById('btn-restart') as HTMLButtonElement;
    this.goReviveAdBtn = document.getElementById('btn-ad-revive') as HTMLButtonElement;

    this.bindControls();
    this.bindGameEvents();
    if (ytPlayables.isInPlayablesEnv()) {
      // YouTube Playables provides its own global mute button in the host UI
      this.muteBtn.classList.add('hidden');
      document.getElementById('settings-audio-card')?.classList.add('hidden');
    }
    this.renderSkins();
    this.renderLevelSelect();
    this.applyLocalization();
    this.syncMuteButton();
    this.syncPetalSlider(this.storage.save.petalGaleIntensity ?? 100);
    this.syncStartButtonCopy();
  }

  public applyLocalization(): void {
    const t = getUiStrings();
    this.syncStartButtonCopy();
    this.syncMuteButton();
    const titleLevels = document.getElementById('btn-title-levels');
    if (titleLevels) titleLevels.textContent = t.levelsCount;
    const titleSettings = document.getElementById('btn-title-settings');
    if (titleSettings) titleSettings.textContent = t.settings;
    const hudLevels = document.getElementById('btn-hud-levels');
    if (hudLevels) hudLevels.textContent = t.levels;
    const hudSettings = document.getElementById('btn-hud-settings');
    if (hudSettings) hudSettings.textContent = t.settings;
    const hudSkins = document.getElementById('btn-skins-toggle');
    if (hudSkins) hudSkins.textContent = t.skins;
    const lcLevels = document.getElementById('btn-lc-levels');
    if (lcLevels) lcLevels.textContent = t.levels;
    const goLevels = document.getElementById('btn-go-levels');
    if (goLevels) goLevels.textContent = t.levels;
    this.lcReplayBtn.textContent = t.replay;
    this.goRestartBtn.textContent = t.retryLevel;
    this.lcDoubleAdBtn.textContent = t.doubleScoreAd;
    this.goReviveAdBtn.textContent = t.secondWindAd;
    this.pauseTitleEl.textContent = t.pausedTitle;
    this.pauseSubtitleEl.textContent = t.pausedSubtitle;
    this.resumeBtn.textContent = t.resume;
  }

  private syncStartButtonCopy(): void {
    const t = getUiStrings();
    const lv = this.storage.save.currentLevel || 1;
    this.startBtn.textContent = lv > 1 ? t.continueLevel(lv) : t.setSail;
  }

  private openLevelSelect(): void {
    this.audio.unlock();
    this.audio.play('ui_click', 0.45);
    this.skinDrawer.classList.add('hidden');
    this.settingsOverlay.classList.add('hidden');
    this.titleOverlay.classList.add('hidden');
    this.renderLevelSelect();
    this.levelSelectOverlay.classList.remove('hidden');
  }

  private closeLevelSelect(): void {
    this.levelSelectOverlay.classList.add('hidden');
    if (this.game.getStateSnapshot().screen === 'title') {
      this.titleOverlay.classList.remove('hidden');
    }
  }

  private openSettings(): void {
    this.audio.unlock();
    this.audio.play('ui_click', 0.45);
    this.skinDrawer.classList.add('hidden');
    this.levelSelectOverlay.classList.add('hidden');
    this.titleOverlay.classList.add('hidden');
    this.syncPetalSlider(this.storage.save.petalGaleIntensity ?? 100);
    this.syncMuteButton();
    this.settingsOverlay.classList.remove('hidden');
  }

  private closeSettings(): void {
    this.settingsOverlay.classList.add('hidden');
    if (this.game.getStateSnapshot().screen === 'title') {
      this.titleOverlay.classList.remove('hidden');
    }
  }

  private syncPetalSlider(percent: number): void {
    const clamped = Math.max(0, Math.min(200, Math.round(percent)));
    this.petalSliderEl.value = String(clamped);
    this.petalValueEl.textContent = formatPetalGaleLabel(clamped);
  }

  private bindControls(): void {
    this.startBtn.addEventListener('click', () => {
      this.skinDrawer.classList.add('hidden');
      this.closeLevelSelect();
      this.closeSettings();
      this.game.startGame();
    });

    document.getElementById('btn-title-levels')?.addEventListener('click', () => {
      this.openLevelSelect();
    });

    document.getElementById('btn-title-settings')?.addEventListener('click', () => {
      this.openSettings();
    });

    document.getElementById('btn-hud-levels')?.addEventListener('click', () => {
      this.openLevelSelect();
    });

    document.getElementById('btn-hud-settings')?.addEventListener('click', () => {
      this.openSettings();
    });

    document.getElementById('btn-settings-close')?.addEventListener('click', () => {
      this.audio.play('ui_click', 0.45);
      this.closeSettings();
    });

    this.settingsOverlay.addEventListener('click', (e) => {
      if (e.target === this.settingsOverlay) {
        this.audio.play('ui_click', 0.45);
        this.closeSettings();
      }
    });

    this.petalSliderEl.addEventListener('input', () => {
      const val = Number(this.petalSliderEl.value);
      const saved = this.game.setPetalGaleSetting(val);
      this.syncPetalSlider(saved);
    });

    document.getElementById('btn-levels-close')?.addEventListener('click', () => {
      this.audio.play('ui_click', 0.45);
      this.closeLevelSelect();
    });

    this.lcNextBtn.addEventListener('click', () => {
      if (this.game.isAdInProgress()) return;
      void (async () => {
        await this.game.requestInterstitialBreakpoint();
        this.closeLevelSelect();
        this.game.nextLevel();
      })();
    });

    this.lcReplayBtn.addEventListener('click', () => {
      if (this.game.isAdInProgress()) return;
      void (async () => {
        await this.game.requestInterstitialBreakpoint();
        this.game.startLevel(this.game.getCurrentLevel());
      })();
    });

    document.getElementById('btn-lc-levels')?.addEventListener('click', () => {
      this.openLevelSelect();
    });

    this.lcDoubleAdBtn.addEventListener('click', () => {
      if (this.game.isAdInProgress()) return;
      this.lcDoubleAdBtn.disabled = true;
      void (async () => {
        try {
          const res = await this.game.doubleScoreWithRewardedAd();
          if (res.earned) {
            this.lcScoreEl.textContent = String(res.newScore);
            this.lcDoubleAdBtn.classList.add('hidden');
            if (res.newlyUnlocked.length > 0) {
              const names = res.newlyUnlocked
                .map((id) => BOAT_SKINS.find((s) => s.id === id)?.name ?? id)
                .join(', ');
              this.lcUnlockEl.textContent = `Unlocked Paper Skin: ${names}`;
              this.lcUnlockEl.classList.remove('hidden');
            }
            this.renderSkins();
          } else {
            this.game.events.emit('callout', {
              title: getUiStrings().adUnavailable,
              tone: 'warn',
            });
          }
        } finally {
          this.lcDoubleAdBtn.disabled = false;
        }
      })();
    });

    this.goRestartBtn.addEventListener('click', () => {
      if (this.game.isAdInProgress()) return;
      void (async () => {
        await this.game.requestInterstitialBreakpoint();
        this.game.startLevel(this.game.getCurrentLevel());
      })();
    });

    this.goReviveAdBtn.addEventListener('click', () => {
      if (this.game.isAdInProgress()) return;
      this.goReviveAdBtn.disabled = true;
      void (async () => {
        try {
          const revived = await this.game.reviveWithRewardedAd();
          if (revived) {
            this.goReviveAdBtn.classList.add('hidden');
          } else {
            this.game.events.emit('callout', {
              title: getUiStrings().adUnavailable,
              tone: 'warn',
            });
          }
        } finally {
          this.goReviveAdBtn.disabled = false;
        }
      })();
    });

    document.getElementById('btn-go-levels')?.addEventListener('click', () => {
      this.openLevelSelect();
    });

    this.pauseBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.play('ui_click', 0.45);
      this.game.pause();
    });

    this.resumeBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.play('ui_click', 0.45);
      this.game.resume();
    });

    const skinsToggleBtn = document.getElementById('btn-skins-toggle');
    skinsToggleBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.play('ui_click', 0.45);
      this.closeSettings();
      skinsToggleBtn.classList.remove('has-new');
      this.skinDrawer.classList.toggle('hidden');
      this.renderSkins();
    });

    document.getElementById('btn-skins-close')?.addEventListener('click', () => {
      this.audio.play('ui_click', 0.45);
      this.skinDrawer.classList.add('hidden');
    });

    const toggleMute = (): void => {
      this.audio.unlock();
      const next = !this.audio.isUserMuted();
      this.audio.setMuted(next);
      this.storage.setMuted(next);
      this.syncMuteButton();
      if (!next && this.audio.isSystemAudioEnabled()) {
        this.audio.play('ui_click', 0.45);
      }
    };
    this.muteBtn.addEventListener('click', toggleMute);
    this.settingsMuteBtn.addEventListener('click', toggleMute);

    this.foldPlaneBtn.addEventListener('click', () => {
      const snap = this.game.getStateSnapshot();
      this.game.setArmedPower(snap.armedPower === 'plane' ? 'none' : 'plane');
    });

    this.foldShieldBtn.addEventListener('click', () => {
      const snap = this.game.getStateSnapshot();
      this.game.setArmedPower(snap.armedPower === 'shield' ? 'none' : 'shield');
    });

    for (const st of SUMIE_STAMPS) {
      this.stampButtons[st.id].addEventListener('click', () => {
        const snap = this.game.getStateSnapshot();
        this.game.setArmedStamp(snap.armedStamp === st.id ? null : st.id);
      });
    }
  }

  public syncMuteButton(): void {
    const t = getUiStrings();
    const muted = this.audio.isMuted();
    this.muteBtn.textContent = muted ? t.soundOff : t.soundOn;
    this.muteBtn.setAttribute('aria-pressed', String(muted));
    this.settingsMuteBtn.textContent = muted ? t.soundOff : t.soundOn;
    this.settingsMuteBtn.setAttribute('aria-pressed', String(muted));
  }

  private bindGameEvents(): void {
    this.game.events.on('stateChange', (snap) => this.renderState(snap));
    this.game.events.on('pauseChange', ({ paused }) => {
      const screen = this.game.getStateSnapshot().screen;
      const shouldShow = paused && screen === 'playing' && !this.game.isAdInProgress();
      this.pauseOverlay.classList.toggle('hidden', !shouldShow);
    });
    this.game.events.on('skinUnlocked', () => {
      this.renderSkins();
      document.getElementById('btn-skins-toggle')?.classList.add('has-new');
    });
    this.game.events.on('stampUnlocked', ({ stampId }) => {
      const btn = this.stampButtons[stampId];
      if (btn) {
        btn.classList.remove('just-unlocked');
        void btn.offsetWidth;
        btn.classList.add('just-unlocked');
        window.setTimeout(() => btn.classList.remove('just-unlocked'), 2400);
      }
    });

    this.game.events.on('callout', ({ title, subtitle, tone }) => {
      this.calloutEl.innerHTML = subtitle
        ? `<strong>${title}</strong><span>${subtitle}</span>`
        : `<strong>${title}</strong>`;
      this.calloutEl.className = `callout visible tone-${tone ?? 'ink'}`;
      if (this.calloutTimer !== null) {
        window.clearTimeout(this.calloutTimer);
      }
      this.calloutTimer = window.setTimeout(() => {
        this.calloutEl.classList.remove('visible');
      }, 2600);
    });

    this.game.events.on(
      'levelComplete',
      ({
        level,
        nextLevel,
        levelName,
        boatsSaved,
        score,
        livesRemaining,
        maxLost,
        newlyUnlocked,
        isFinalLevel,
        canDoubleScore,
      }) => {
        this.calloutEl.classList.remove('visible');
        this.lcHeadingEl.textContent = isFinalLevel ? 'All 60 Levels Mastered!' : `Level ${level} Complete`;
        this.lcSubtitleEl.textContent = levelName;
        this.lcSavedEl.textContent = String(boatsSaved);
        this.lcScoreEl.textContent = String(score);

        const stars = livesRemaining >= maxLost ? 3 : livesRemaining >= Math.ceil(maxLost / 2) ? 2 : 1;
        this.lcStarsEl.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);

        if (newlyUnlocked.length > 0) {
          const names = newlyUnlocked
            .map((id) => BOAT_SKINS.find((s) => s.id === id)?.name ?? id)
            .join(', ');
          this.lcUnlockEl.textContent = `Unlocked Paper Skin: ${names}`;
          this.lcUnlockEl.classList.remove('hidden');
        } else {
          this.lcUnlockEl.classList.add('hidden');
        }

        const t = getUiStrings();
        this.lcNextBtn.textContent = isFinalLevel ? t.replayFinal : t.nextLevel(nextLevel);
        this.lcDoubleAdBtn.classList.toggle('hidden', !canDoubleScore);
        this.lcDoubleAdBtn.disabled = false;
        this.renderSkins();
        this.renderLevelSelect();
        this.syncStartButtonCopy();
      },
    );

    this.game.events.on('gameOver', ({ score, convoySplits, isNewBest, newlyUnlocked, canRevive }) => {
      this.calloutEl.classList.remove('visible');
      this.goScoreEl.textContent = String(score);
      this.goSplitsEl.textContent = String(convoySplits);
      this.goBestEl.textContent = isNewBest
        ? `${this.storage.save.bestScore} (New Best!)`
        : String(this.storage.save.bestScore);

      if (newlyUnlocked.length > 0) {
        const names = newlyUnlocked
          .map((id) => BOAT_SKINS.find((s) => s.id === id)?.name ?? id)
          .join(', ');
        this.goUnlockEl.textContent = `Unlocked Paper Skin: ${names}`;
        this.goUnlockEl.classList.remove('hidden');
      } else {
        this.goUnlockEl.classList.add('hidden');
      }

      this.goReviveAdBtn.classList.toggle('hidden', !canRevive);
      this.goReviveAdBtn.disabled = false;

      const entries = this.storage.save.leaderboard;
      if (entries.length === 0) {
        this.goLeaderboardEl.innerHTML = `<div class="lb-empty">Steer boats into East or West Harbor to record your first voyage.</div>`;
      } else {
        this.goLeaderboardEl.innerHTML = entries
          .map(
            (e, idx) => `
              <div class="lb-row">
                <span class="lb-rank">#${idx + 1}</span>
                <span class="lb-score">${e.score} pts · Lv.${e.level}</span>
                <span class="lb-meta">${e.splits} Splits · ${e.date}</span>
              </div>
            `,
          )
          .join('');
      }
      this.renderSkins();
    });
  }

  private renderState(snap: GameStateSnapshot): void {
    this.titleOverlay.classList.toggle('hidden', snap.screen !== 'title');
    this.hudLayer.classList.toggle('hidden', snap.screen !== 'playing');
    this.levelCompleteOverlay.classList.toggle('hidden', snap.screen !== 'levelcomplete');
    this.gameoverOverlay.classList.toggle('hidden', snap.screen !== 'gameover');

    this.levelBadgeEl.textContent = `${snap.level}/${snap.totalLevels}`;
    this.goalEl.textContent = `${snap.boatsSaved}/${snap.levelTarget}`;
    this.scoreEl.textContent = String(snap.score);

    let pips = '';
    for (let i = 0; i < snap.maxLost; i++) {
      const intact = i < snap.lives;
      pips += `<span class="life-pip ${intact ? 'intact' : 'lost'}" aria-hidden="true"></span>`;
    }
    this.livesEl.innerHTML = pips;

    const inkPct = Math.max(0, Math.min(100, (snap.ink / snap.maxInk) * 100));
    this.inkFillEl.style.width = `${inkPct}%`;
    this.inkValueEl.textContent = `${snap.ink}/${snap.maxInk}`;
    const hasLanternBuff = snap.lanternInkBuffRemaining > 0.05;
    this.inkFillEl.classList.toggle('boss-surge', snap.bossInkSurge);
    this.inkFillEl.classList.toggle('lantern-boost', hasLanternBuff && !snap.bossInkSurge);
    this.inkSurgeBadgeEl.classList.toggle('hidden', !snap.bossInkSurge && !hasLanternBuff);
    if (snap.bossInkSurge && hasLanternBuff) {
      this.inkSurgeBadgeEl.textContent = `⚡ Surge+ ${Math.ceil(snap.lanternInkBuffRemaining)}s`;
    } else if (snap.bossInkSurge) {
      this.inkSurgeBadgeEl.textContent = '⚡ Surge';
    } else if (hasLanternBuff) {
      this.inkSurgeBadgeEl.textContent = `✦ Lantern ${Math.ceil(snap.lanternInkBuffRemaining)}s`;
    }

    this.tokenCountEl.textContent = String(snap.inkTokens);
    this.foldBarEl.classList.toggle('surge-active', snap.foldSurgeActive);
    this.foldBarEl.classList.toggle('surge-tide', snap.foldSurgeTier === 'tide');
    this.foldBarEl.classList.toggle('surge-tempest', snap.foldSurgeTier === 'tempest');
    this.foldSurgeBadgeEl.classList.toggle('hidden', !snap.foldSurgeActive);
    if (snap.foldSurgeTier === 'tempest') {
      this.foldSurgeBadgeEl.textContent = '⚡ Storm Surge';
      this.foldSurgeBadgeEl.title = 'Tempest Storm: Plane 1 token (2.2s CD), Free Shield (2.0s CD), 1.6× recharge';
    } else if (snap.foldSurgeTier === 'tide') {
      this.foldSurgeBadgeEl.textContent = '✦ Tide Surge';
      this.foldSurgeBadgeEl.title = 'Intense Tide Shift: Plane 1 token (2.8s CD), Rapid Shield (1.8s CD), 1.4× recharge';
    }

    const planeOnCd = snap.planeCooldown > 0.05;
    const shieldOnCd = snap.shieldCooldown > 0.05;
    const canPlane = snap.inkTokens >= snap.planeCost && !planeOnCd;
    const canShield = snap.inkTokens >= snap.shieldCost && !shieldOnCd;

    this.foldPlaneBtn.disabled = !canPlane && snap.armedPower !== 'plane';
    this.foldShieldBtn.disabled = !canShield && snap.armedPower !== 'shield';
    this.foldPlaneBtn.classList.toggle('armed', snap.armedPower === 'plane');
    this.foldShieldBtn.classList.toggle('armed', snap.armedPower === 'shield');
    this.foldPlaneBtn.setAttribute('aria-pressed', String(snap.armedPower === 'plane'));
    this.foldShieldBtn.setAttribute('aria-pressed', String(snap.armedPower === 'shield'));

    const planeDiscounted = snap.planeCost < snap.planeBaseCost;
    this.planeCostEl.innerHTML = planeDiscounted
      ? `(<span class="cost-old">${snap.planeBaseCost}</span>${snap.planeCost})`
      : `(${snap.planeCost})`;
    this.planeCostEl.classList.toggle('discounted', planeDiscounted);

    const shieldFree = snap.shieldCost === 0;
    const shieldDiscounted = snap.shieldCost < snap.shieldBaseCost;
    this.shieldCostEl.innerHTML = shieldFree
      ? `(<span class="cost-old">${snap.shieldBaseCost}</span>Free!)`
      : snap.foldSurgeTier === 'tide'
        ? `(${snap.shieldCost}⚡)`
        : `(${snap.shieldCost})`;
    this.shieldCostEl.classList.toggle('free-cost', shieldFree);
    this.shieldCostEl.classList.toggle('discounted', !shieldFree && (shieldDiscounted || snap.foldSurgeTier === 'tide'));

    this.planeCdEl.classList.toggle('hidden', !planeOnCd);
    this.planeCostEl.classList.toggle('hidden', planeOnCd);
    if (planeOnCd) {
      this.planeCdEl.textContent = `${snap.planeCooldown.toFixed(1)}s`;
      const pct = Math.min(100, Math.max(0, (snap.planeCooldown / Math.max(0.1, snap.planeMaxCooldown)) * 100));
      this.planeCdBarEl.style.width = `${pct}%`;
    } else {
      this.planeCdBarEl.style.width = '0%';
    }

    this.shieldCdEl.classList.toggle('hidden', !shieldOnCd);
    this.shieldCostEl.classList.toggle('hidden', shieldOnCd);
    if (shieldOnCd) {
      this.shieldCdEl.textContent = `${snap.shieldCooldown.toFixed(1)}s`;
      const pct = Math.min(100, Math.max(0, (snap.shieldCooldown / Math.max(0.1, snap.shieldMaxCooldown)) * 100));
      this.shieldCdBarEl.style.width = `${pct}%`;
    } else {
      this.shieldCdBarEl.style.width = '0%';
    }

    // Update Sumi-e Calligraphy Brush Stamp buttons
    for (const st of SUMIE_STAMPS) {
      const btn = this.stampButtons[st.id];
      const metaEl = this.stampMetaEls[st.id];
      const cdBar = this.stampCdBars[st.id];
      const unlocked = snap.unlockedStamps.includes(st.id);
      const cd = snap.stampCooldowns[st.id] ?? 0;
      const onCd = cd > 0.05;
      const isArmed = snap.armedStamp === st.id;
      const canUse = unlocked && !onCd && snap.ink >= st.inkCost;

      btn.classList.toggle('locked', !unlocked);
      btn.classList.toggle('armed', isArmed);
      btn.disabled = unlocked ? !canUse && !isArmed : false;
      btn.setAttribute('aria-pressed', String(isArmed));

      if (!unlocked) {
        metaEl.textContent = '🔒';
        btn.title = `${st.name} (Locked — Save ${st.unlockSaved} boats or guide ${st.unlockLilies} Water ${st.unlockLilies === 1 ? 'Lily' : 'Lilies'})`;
        cdBar.style.width = '0%';
      } else if (onCd) {
        metaEl.textContent = `${cd.toFixed(1)}s`;
        btn.title = `${st.name} — Recharging (${cd.toFixed(1)}s)`;
        const pct = Math.min(100, Math.max(0, (cd / Math.max(0.1, st.cooldown)) * 100));
        cdBar.style.width = `${pct}%`;
      } else {
        metaEl.textContent = `${st.inkCost}`;
        btn.title = `${st.name} (${st.inkCost} Ink, Key ${st.keyHint}): ${st.description}`;
        cdBar.style.width = '0%';
      }
    }

    const tideCfg = TIDE_PHASES.find((t) => t.id === snap.tidePhase) ?? TIDE_PHASES[0];
    this.tidePlateEl.classList.toggle(
      'tide-warning',
      snap.tideWarning && !snap.tempestActive && !snap.krakenActive && !snap.petalGaleActive,
    );
    this.tidePlateEl.classList.toggle('storm-active', snap.tempestActive && !snap.krakenActive);
    this.tidePlateEl.classList.toggle('kraken-active', snap.krakenActive);
    this.tidePlateEl.classList.toggle(
      'petal-active',
      snap.petalGaleActive && !snap.tempestActive && !snap.krakenActive,
    );
    this.stormPillEl.classList.toggle('hidden', !snap.tempestActive);
    if (snap.tempestActive) {
      this.stormPillEl.textContent = `⚡ Tempest ${snap.tempestRemaining}s`;
    }
    this.petalPillEl.classList.toggle('hidden', !snap.petalGaleActive);
    if (snap.petalGaleActive) {
      this.petalPillEl.textContent = `❀ Petal Gale ${snap.petalGaleRemaining}s`;
    }
    this.krakenPillEl.classList.toggle('hidden', !snap.krakenActive);
    if (snap.krakenActive) {
      this.krakenPillEl.textContent =
        snap.krakenPhase === 'warning'
          ? '🐙 Kraken Rising!'
          : `🐙 Kraken ${snap.krakenRemaining}s`;
    }
    this.tideLabelEl.textContent = snap.tempestActive
      ? `${tideCfg.label} · Gusts!`
      : snap.tideWarning
        ? `Next: ${snap.nextTideLabel}`
        : tideCfg.label;
    this.tideCountEl.textContent = snap.tideScrambled
      ? `⚡~${snap.tideCountdown}s`
      : `${snap.tideCountdown}s`;
    this.tideArrowEl.style.transform = `rotate(${tideCfg.compassDeg}deg)`;
  }

  public renderLevelSelect(): void {
    const save = this.storage.save;
    const highest = Math.max(1, save.highestUnlockedLevel);
    const completed = new Set(save.completedLevels);
    const activeLevel = this.game.getCurrentLevel();

    const html = CHAPTERS.map((chap) => {
      const cells: string[] = [];
      for (let lv = chap.startLevel; lv <= chap.endLevel && lv <= TOTAL_LEVELS; lv++) {
        const isUnlocked = lv <= highest;
        const isDone = completed.has(lv);
        const isCurrent = lv === activeLevel;
        const cfg = getLevelConfig(lv);
        cells.push(`
          <button
            type="button"
            class="lvl-cell ${isCurrent ? 'current' : ''} ${isDone ? 'done' : ''} ${isUnlocked ? '' : 'locked'}"
            data-level="${lv}"
            title="${cfg.name} (Save ${cfg.targetSaved})"
            ${isUnlocked ? '' : 'disabled'}
          >
            <span class="lvl-num">${lv}</span>
            <span class="lvl-mark">${isDone ? '★' : isUnlocked ? '·' : '×'}</span>
          </button>
        `);
      }
      return `
        <div class="chapter-block">
          <div class="chapter-head">
            <strong>${chap.name}</strong>
            <span>Levels ${chap.startLevel}–${chap.endLevel}</span>
          </div>
          <div class="lvl-grid">${cells.join('')}</div>
        </div>
      `;
    }).join('');

    this.levelChaptersEl.innerHTML = html;
    this.levelChaptersEl.querySelectorAll<HTMLButtonElement>('.lvl-cell:not(.locked)').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lv = Number(btn.dataset.level);
        if (Number.isFinite(lv) && lv >= 1 && lv <= TOTAL_LEVELS) {
          this.closeLevelSelect();
          this.skinDrawer.classList.add('hidden');
          this.game.startLevel(lv);
        }
      });
    });
  }

  public renderSkins(): void {
    const save = this.storage.save;
    const totalLilySkins = BOAT_SKINS.filter((s) => s.unlockMode === 'lily').length;
    const unlockedLilySkins = BOAT_SKINS.filter(
      (s) => s.unlockMode === 'lily' && save.unlockedSkins.includes(s.id),
    ).length;

    const lilyBadgeText = `❀ Lilies ${unlockedLilySkins}/${totalLilySkins}`;
    if (this.lilyCountTitleEl) this.lilyCountTitleEl.textContent = lilyBadgeText;
    if (this.lilyCountDrawerEl) this.lilyCountDrawerEl.textContent = lilyBadgeText;

    const html = BOAT_SKINS.map((skin) => {
      const unlocked = save.unlockedSkins.includes(skin.id);
      const selected = save.selectedSkin === skin.id;
      const isRareLily = skin.unlockMode === 'lily';
      const reqText = unlocked
        ? selected
          ? 'Equipped'
          : 'Unlocked'
        : isRareLily
          ? 'Guide Water Lily'
          : `Save ${skin.unlockTotal} total`;
      return `
        <button
          type="button"
          class="skin-chip ${selected ? 'selected' : ''} ${unlocked ? '' : 'locked'} ${isRareLily ? 'rare-lily' : ''}"
          data-skin-id="${skin.id}"
          ${unlocked ? '' : 'disabled'}
        >
          <span class="skin-swatch" style="background: ${skin.swatchCss};"></span>
          <span class="skin-info">
            <span class="skin-name">${skin.name}${isRareLily ? '<span class="skin-rare-tag">❀</span>' : ''}</span>
            <span class="skin-req">${reqText}</span>
          </span>
        </button>
      `;
    }).join('');

    for (const container of [this.skinGridTitle, this.skinGridDrawer]) {
      container.innerHTML = html;
      container.querySelectorAll<HTMLButtonElement>('.skin-chip:not(.locked)').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.skinId;
          if (id) {
            this.audio.unlock();
            this.game.selectSkin(id);
            this.renderSkins();
          }
        });
      });
    }
  }
}
