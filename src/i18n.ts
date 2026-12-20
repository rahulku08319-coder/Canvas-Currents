/**
 * Lightweight BCP-47 localization driven exclusively by ytgame.system.getLanguage().
 * Never reads navigator.language and never persists locale in cloud save.
 */

export type SupportedLang = 'en' | 'es' | 'fr' | 'de' | 'pt' | 'ja' | 'ko' | 'zh';

export interface UiStrings {
  setSail: string;
  continueLevel: (lv: number) => string;
  levelsCount: string;
  levels: string;
  settings: string;
  skins: string;
  soundOn: string;
  soundOff: string;
  replay: string;
  nextLevel: (lv: number) => string;
  replayFinal: string;
  retryLevel: string;
  secondWindAd: string;
  doubleScoreAd: string;
  adUnavailable: string;
  secondWindTitle: string;
  secondWindSubtitle: string;
  doubleScoreTitle: string;
  doubleScoreSubtitle: (score: number) => string;
  pausedTitle: string;
  pausedSubtitle: string;
  resume: string;
}

const STRINGS: Record<SupportedLang, UiStrings> = {
  en: {
    setSail: 'Set Sail',
    continueLevel: (lv) => `Continue · Lv. ${lv}`,
    levelsCount: 'Levels (60)',
    levels: 'Levels',
    settings: 'Settings',
    skins: 'Skins',
    soundOn: 'Sound On',
    soundOff: 'Sound Off',
    replay: 'Replay',
    nextLevel: (lv) => `Next · Level ${lv}`,
    replayFinal: 'Replay Lv. 60',
    retryLevel: 'Retry Level',
    secondWindAd: 'Second Wind (Ad)',
    doubleScoreAd: '2× Score (Ad)',
    adUnavailable: 'Ad unavailable right now',
    secondWindTitle: 'Second Wind!',
    secondWindSubtitle: '+2 Lives Restored — Guide the Fleet!',
    doubleScoreTitle: 'Voyage Doubled!',
    doubleScoreSubtitle: (s) => `Score boosted to ${s}`,
    pausedTitle: 'Voyage Paused',
    pausedSubtitle: 'Tides and vessels are held steady.',
    resume: 'Resume',
  },
  es: {
    setSail: 'Zarpar',
    continueLevel: (lv) => `Continuar · Nv. ${lv}`,
    levelsCount: 'Niveles (60)',
    levels: 'Niveles',
    settings: 'Ajustes',
    skins: 'Aspectos',
    soundOn: 'Sonido: Sí',
    soundOff: 'Sonido: No',
    replay: 'Repetir',
    nextLevel: (lv) => `Siguiente · Nivel ${lv}`,
    replayFinal: 'Repetir Nv. 60',
    retryLevel: 'Reintentar',
    secondWindAd: 'Segunda Oportunidad (Anuncio)',
    doubleScoreAd: 'Puntuación ×2 (Anuncio)',
    adUnavailable: 'Anuncio no disponible ahora',
    secondWindTitle: '¡Segundo Aliento!',
    secondWindSubtitle: '+2 Vidas restauradas',
    doubleScoreTitle: '¡Puntuación Duplicada!',
    doubleScoreSubtitle: (s) => `Puntuación: ${s}`,
    pausedTitle: 'Viaje en Pausa',
    pausedSubtitle: 'Las mareas esperan tu regreso.',
    resume: 'Reanudar',
  },
  fr: {
    setSail: 'Prendre le large',
    continueLevel: (lv) => `Continuer · Nv. ${lv}`,
    levelsCount: 'Niveaux (60)',
    levels: 'Niveaux',
    settings: 'Paramètres',
    skins: 'Modèles',
    soundOn: 'Son: Activé',
    soundOff: 'Son: Coupé',
    replay: 'Rejouer',
    nextLevel: (lv) => `Suivant · Niveau ${lv}`,
    replayFinal: 'Rejouer Nv. 60',
    retryLevel: 'Réessayer',
    secondWindAd: 'Second Souffle (Pub)',
    doubleScoreAd: 'Score ×2 (Pub)',
    adUnavailable: 'Publicité indisponible',
    secondWindTitle: 'Second Souffle !',
    secondWindSubtitle: '+2 Vies restaurées',
    doubleScoreTitle: 'Score Doublé !',
    doubleScoreSubtitle: (s) => `Score porté à ${s}`,
    pausedTitle: 'Voyage en Pause',
    pausedSubtitle: 'Les flots sont suspendus.',
    resume: 'Reprendre',
  },
  de: {
    setSail: 'Segel setzen',
    continueLevel: (lv) => `Weiter · Lv. ${lv}`,
    levelsCount: 'Level (60)',
    levels: 'Level',
    settings: 'Einstellungen',
    skins: 'Boote',
    soundOn: 'Ton: An',
    soundOff: 'Ton: Aus',
    replay: 'Nochmal',
    nextLevel: (lv) => `Weiter · Level ${lv}`,
    replayFinal: 'Lv. 60 Nochmal',
    retryLevel: 'Erneut versuchen',
    secondWindAd: 'Zweite Chance (Werbung)',
    doubleScoreAd: '2× Punkte (Werbung)',
    adUnavailable: 'Werbung derzeit nicht verfügbar',
    secondWindTitle: 'Zweite Chance!',
    secondWindSubtitle: '+2 Leben wiederhergestellt',
    doubleScoreTitle: 'Punkte Verdoppelt!',
    doubleScoreSubtitle: (s) => `Punktestand: ${s}`,
    pausedTitle: 'Reise Pausiert',
    pausedSubtitle: 'Strömung und Flotte ruhen.',
    resume: 'Fortsetzen',
  },
  pt: {
    setSail: 'Zarpar',
    continueLevel: (lv) => `Continuar · Nv. ${lv}`,
    levelsCount: 'Níveis (60)',
    levels: 'Níveis',
    settings: 'Ajustes',
    skins: 'Visuais',
    soundOn: 'Som: Ligado',
    soundOff: 'Som: Mudo',
    replay: 'Repetir',
    nextLevel: (lv) => `Próximo · Nível ${lv}`,
    replayFinal: 'Repetir Nv. 60',
    retryLevel: 'Tentar Novamente',
    secondWindAd: 'Segunda Chance (Anúncio)',
    doubleScoreAd: '2× Pontos (Anúncio)',
    adUnavailable: 'Anúncio indisponível agora',
    secondWindTitle: 'Fôlego Extra!',
    secondWindSubtitle: '+2 Vidas restauradas',
    doubleScoreTitle: 'Pontuação Dobrada!',
    doubleScoreSubtitle: (s) => `Pontuação: ${s}`,
    pausedTitle: 'Viagem Pausada',
    pausedSubtitle: 'Marés e barcos em espera.',
    resume: 'Retomar',
  },
  ja: {
    setSail: '出航する',
    continueLevel: (lv) => `続ける · Lv. ${lv}`,
    levelsCount: 'ステージ (60)',
    levels: 'ステージ',
    settings: '設定',
    skins: 'スキン',
    soundOn: '音: オン',
    soundOff: '音: オフ',
    replay: 'もう一度',
    nextLevel: (lv) => `次へ · ステージ ${lv}`,
    replayFinal: 'Lv. 60 をもう一度',
    retryLevel: 'リトライ',
    secondWindAd: '復活する (広告)',
    doubleScoreAd: 'スコア2倍 (広告)',
    adUnavailable: '現在広告を利用できません',
    secondWindTitle: '再出航！',
    secondWindSubtitle: 'ライフ +2 回復',
    doubleScoreTitle: 'スコア2倍！',
    doubleScoreSubtitle: (s) => `スコア: ${s}`,
    pausedTitle: '一時停止中',
    pausedSubtitle: '川の流れが静かに止まっています。',
    resume: '再開する',
  },
  ko: {
    setSail: '출항하기',
    continueLevel: (lv) => `계속하기 · Lv. ${lv}`,
    levelsCount: '레벨 (60)',
    levels: '레벨',
    settings: '설정',
    skins: '스킨',
    soundOn: '소리 켜짐',
    soundOff: '소리 꺼짐',
    replay: '다시하기',
    nextLevel: (lv) => `다음 · 레벨 ${lv}`,
    replayFinal: 'Lv. 60 다시하기',
    retryLevel: '재시도',
    secondWindAd: '이어하기 (광고)',
    doubleScoreAd: '점수 2배 (광고)',
    adUnavailable: '현재 광고를 이용할 수 없습니다',
    secondWindTitle: '재출항!',
    secondWindSubtitle: '생명 +2 회복',
    doubleScoreTitle: '점수 2배!',
    doubleScoreSubtitle: (s) => `점수: ${s}`,
    pausedTitle: '일시정지',
    pausedSubtitle: '물결과 배가 잠시 멈췄습니다.',
    resume: '계속하기',
  },
  zh: {
    setSail: '启航',
    continueLevel: (lv) => `继续 · 第 ${lv} 关`,
    levelsCount: '关卡 (60)',
    levels: '关卡',
    settings: '设置',
    skins: '外观',
    soundOn: '声音: 开',
    soundOff: '声音: 关',
    replay: '重玩',
    nextLevel: (lv) => `下一关 · 第 ${lv} 关`,
    replayFinal: '重玩第 60 关',
    retryLevel: '重试本关',
    secondWindAd: '再航一次 (广告)',
    doubleScoreAd: '双倍得分 (广告)',
    adUnavailable: '暂无可用广告',
    secondWindTitle: '重振旗鼓！',
    secondWindSubtitle: '恢复 +2 生命',
    doubleScoreTitle: '得分翻倍！',
    doubleScoreSubtitle: (s) => `当前得分: ${s}`,
    pausedTitle: '航程暂停',
    pausedSubtitle: '江水与纸船静待归来。',
    resume: '继续航行',
  },
};

let activeLang: SupportedLang = 'en';

export function resolveSupportedLang(bcp47Tag: string): SupportedLang {
  const lower = bcp47Tag.trim().toLowerCase();
  if (!lower) return 'en';
  const primary = lower.split(/[-_]/)[0];
  if (primary in STRINGS) {
    return primary as SupportedLang;
  }
  return 'en';
}

export function setActiveLanguage(bcp47Tag: string): SupportedLang {
  activeLang = resolveSupportedLang(bcp47Tag);
  return activeLang;
}

export function getUiStrings(): UiStrings {
  return STRINGS[activeLang];
}
