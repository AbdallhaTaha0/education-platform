import type { useTranslate } from '../../../../i18n';

type Translate = ReturnType<typeof useTranslate>;

export function playerLabels(t: Translate, lang: 'ar' | 'en'): {
  loading: string;
  ready: string;
  playing: string;
  paused: string;
  ended: string;
  error: string;
  expired: string;
  play: string;
  pause: string;
  resume: string;
  retry: string;
  playerLabel: string;
  unsupported: string;
  fullscreen: string;
  exitFullscreen: string;
  needsGesture: string;
  unsupportedDetail: string;
  unsupportedMediaDetail: string;
  networkDetail: string;
  expiredDetail: string;
  deviceDetail: string;
  revokedDetail: string;
  streamDetail: string;
} {
  return {
    loading: t('playerLoading'),
    ready: t('playerReady'),
    playing: t('playerPlaying'),
    paused: t('playerPaused'),
    ended: t('playerEnded'),
    error: t('playerError'),
    expired: t('playerExpired'),
    play: t('playerPlay'),
    pause: t('playerPause'),
    resume: t('playerResume'),
    retry: lang === 'ar' ? 'إعادة المحاولة' : t('retry'),
    playerLabel: t('playerLabel'),
    unsupported: t('playerUnsupported'),
    fullscreen: t('playerFullscreen'),
    exitFullscreen: t('playerExitFullscreen'),
    needsGesture: t('playerNeedsGesture'),
    unsupportedDetail: t('playerUnsupportedDetail'),
    unsupportedMediaDetail: t('playerUnsupportedMediaDetail'),
    networkDetail: t('playerNetworkDetail'),
    expiredDetail: t('playerExpiredDetail'),
    deviceDetail: t('playerDeviceDetail'),
    revokedDetail: t('playerRevokedDetail'),
    streamDetail: t('playerStreamDetail'),
  };
}
