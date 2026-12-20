import { AudioEngine } from './audio';
import { CanvasCurrentsGame } from './game';
import { setActiveLanguage } from './i18n';
import { PlatformStorage } from './platform';
import { GameUI } from './ui';
import { ytPlayables } from './ytPlayables';

async function bootstrap(): Promise<void> {
  ytPlayables.installHealthHooks();

  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    ytPlayables.logError();
    throw new Error('Missing #game-canvas element');
  }

  const storage = new PlatformStorage();
  const audio = new AudioEngine();
  audio.setSystemAudioEnabled(ytPlayables.isAudioEnabled());

  // Hydrate persistent records and resolve YouTube locale without blocking startup indefinitely
  const [save, langTag] = await Promise.all([
    storage.hydrate(),
    ytPlayables.getLanguage(),
  ]);
  setActiveLanguage(langTag);
  audio.setMuted(save.muted);
  storage.enableAutoSave();

  const game = new CanvasCurrentsGame(canvas, audio, storage);
  const ui = new GameUI(game, audio, storage);
  ui.applyLocalization();

  ytPlayables.onAudioEnabledChange((isAudioEnabled) => {
    audio.setSystemAudioEnabled(isAudioEnabled);
    ui.syncMuteButton();
  });

  ytPlayables.onPause(() => {
    game.handleSystemPause();
  });

  ytPlayables.onResume(() => {
    game.handleSystemResume();
    ui.syncMuteButton();
  });

  await game.init();
  ui.renderSkins();
  ui.renderLevelSelect();
  ui.applyLocalization();
  game.markBootFinished();
}

void bootstrap().catch(() => {
  ytPlayables.logError();
});
