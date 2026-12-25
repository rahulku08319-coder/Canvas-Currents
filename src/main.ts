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

  const game = new CanvasCurrentsGame(canvas, audio, storage);
  const ui = new GameUI(game, audio, storage);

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

  // Hydrate save data, fetch YouTube locale, and initialize 3D world concurrently
  const storagePromise = storage.hydrate().then((save) => {
    audio.setMuted(save.muted);
    storage.enableAutoSave();
    ui.syncMuteButton();
    return save;
  });

  const langPromise = ytPlayables.getLanguage(600).then((langTag) => {
    setActiveLanguage(langTag);
    ui.applyLocalization();
    return langTag;
  });

  await Promise.all([game.init(storagePromise), langPromise]);
  ui.renderSkins();
  ui.renderLevelSelect();
  ui.applyLocalization();
  game.markBootFinished();
}

void bootstrap().catch(() => {
  ytPlayables.logError();
});
