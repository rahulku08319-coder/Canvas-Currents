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

  // Hydrate cloud save & initialize 3D world concurrently without blocking on language lookup
  const storagePromise = storage.hydrate().then((save) => {
    audio.setMuted(save.muted);
    storage.enableAutoSave();
    ui.syncMuteButton();
    return save;
  });

  void ytPlayables.getLanguage(1200).then((langTag) => {
    setActiveLanguage(langTag);
    ui.applyLocalization();
  });

  await game.init(storagePromise);
  ui.renderSkins();
  ui.renderLevelSelect();
  ui.applyLocalization();
  game.markBootFinished();
}

void bootstrap().catch(() => {
  ytPlayables.logError();
});
