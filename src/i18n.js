// Strings of the app itself (tray menu, dialogs, notifications). The pages are
// the site's own and come in the language chosen there.

const STRINGS = {
  open: { ru: 'Открыть FiRe', en: 'Open FiRe', es: 'Abrir FiRe', fr: 'Ouvrir FiRe' },
  newWindow: { ru: 'Новое окно графика', en: 'New chart window', es: 'Nueva ventana de gráfico', fr: 'Nouvelle fenêtre de graphique' },
  mirror: { ru: 'Адрес сайта', en: 'Site address', es: 'Dirección del sitio', fr: 'Adresse du site' },
  autostart: { ru: 'Запускать при входе в систему', en: 'Start at login', es: 'Iniciar al iniciar sesión', fr: 'Lancer à l’ouverture de session' },
  checkUpdates: { ru: 'Проверить обновления', en: 'Check for updates', es: 'Buscar actualizaciones', fr: 'Rechercher des mises à jour' },
  version: { ru: 'Версия {v}', en: 'Version {v}', es: 'Versión {v}', fr: 'Version {v}' },
  quit: { ru: 'Выйти', en: 'Quit', es: 'Salir', fr: 'Quitter' },
  tooltip: { ru: 'BotHub FiRe', en: 'BotHub FiRe', es: 'BotHub FiRe', fr: 'BotHub FiRe' },
  tooltipUnread: {
    ru: 'BotHub FiRe — новых оповещений: {n}',
    en: 'BotHub FiRe — new alerts: {n}',
    es: 'BotHub FiRe — alertas nuevas: {n}',
    fr: 'BotHub FiRe — nouvelles alertes : {n}',
  },
  inTray: {
    ru: 'FiRe работает в фоне: оповещения придут уведомлениями. Окно — значок в трее, выйти совсем — «Выйти» в его меню.',
    en: 'FiRe keeps running in the background and will show alerts as notifications. Open it from the tray icon; to quit, use “Quit” in its menu.',
    es: 'FiRe sigue funcionando en segundo plano y mostrará las alertas como notificaciones. Ábrelo desde el icono de la bandeja; para salir, usa «Salir» en su menú.',
    fr: 'FiRe continue de tourner en arrière-plan et affichera les alertes en notifications. Rouvrez-le depuis l’icône de la barre ; pour quitter, utilisez « Quitter » dans son menu.',
  },
  googleTitle: { ru: 'Вход через Google', en: 'Sign in with Google', es: 'Iniciar sesión con Google', fr: 'Connexion avec Google' },
  googleText: {
    ru: 'Google не разрешает входить через встроенные окна приложений. Войдите в приложении другим способом (Telegram, Яндекс, VK или фраза) или откройте сайт в браузере.',
    en: 'Google does not allow signing in from windows embedded in apps. Sign in to the app another way (Telegram, Yandex, VK or your phrase) or open the site in your browser.',
    es: 'Google no permite iniciar sesión desde ventanas integradas en aplicaciones. Entra en la aplicación de otra forma (Telegram, Yandex, VK o tu frase) o abre el sitio en el navegador.',
    fr: 'Google n’autorise pas la connexion depuis les fenêtres intégrées aux applications. Connectez-vous autrement dans l’application (Telegram, Yandex, VK ou votre phrase) ou ouvrez le site dans votre navigateur.',
  },
  openInBrowser: { ru: 'Открыть в браузере', en: 'Open in browser', es: 'Abrir en el navegador', fr: 'Ouvrir dans le navigateur' },
  ok: { ru: 'Понятно', en: 'OK', es: 'Entendido', fr: 'OK' },
  updateReady: {
    ru: 'Обновление {v} скачано и установится при перезапуске. Нажмите, чтобы перезапустить сейчас.',
    en: 'Update {v} is downloaded and will be installed on restart. Click to restart now.',
    es: 'La actualización {v} se ha descargado y se instalará al reiniciar. Haz clic para reiniciar ahora.',
    fr: 'La mise à jour {v} est téléchargée et sera installée au redémarrage. Cliquez pour redémarrer maintenant.',
  },
  updateManual: {
    ru: 'Вышла версия {v}. Нажмите, чтобы скачать её со страницы выпусков.',
    en: 'Version {v} is out. Click to download it from the releases page.',
    es: 'Ya está disponible la versión {v}. Haz clic para descargarla desde la página de versiones.',
    fr: 'La version {v} est disponible. Cliquez pour la télécharger depuis la page des versions.',
  },
  upToDate: { ru: 'У вас последняя версия ({v}).', en: 'You have the latest version ({v}).', es: 'Tienes la última versión ({v}).', fr: 'Vous avez la dernière version ({v}).' },
  updateError: {
    ru: 'Не удалось проверить обновления. Попробуйте позже.',
    en: 'Could not check for updates. Please try again later.',
    es: 'No se pudieron buscar actualizaciones. Inténtalo más tarde.',
    fr: 'Impossible de rechercher les mises à jour. Réessayez plus tard.',
  },
  alerts: { ru: 'Оповещения', en: 'Alerts', es: 'Alertas', fr: 'Alertes' },
  portfolio: { ru: 'Портфель', en: 'Portfolio', es: 'Cartera', fr: 'Portefeuille' },
  zoomIn: { ru: 'Крупнее', en: 'Zoom in', es: 'Ampliar', fr: 'Zoom avant' },
  zoomOut: { ru: 'Мельче', en: 'Zoom out', es: 'Reducir', fr: 'Zoom arrière' },
  zoomReset: { ru: 'Обычный размер', en: 'Actual size', es: 'Tamaño real', fr: 'Taille réelle' },
  // Context menu
  cut: { ru: 'Вырезать', en: 'Cut', es: 'Cortar', fr: 'Couper' },
  copy: { ru: 'Копировать', en: 'Copy', es: 'Copiar', fr: 'Copier' },
  paste: { ru: 'Вставить', en: 'Paste', es: 'Pegar', fr: 'Coller' },
  selectAll: { ru: 'Выделить всё', en: 'Select all', es: 'Seleccionar todo', fr: 'Tout sélectionner' },
  copyLink: { ru: 'Копировать адрес ссылки', en: 'Copy link address', es: 'Copiar dirección del enlace', fr: 'Copier l’adresse du lien' },
  openLinkNewWindow: { ru: 'Открыть в новом окне', en: 'Open in new window', es: 'Abrir en una ventana nueva', fr: 'Ouvrir dans une nouvelle fenêtre' },
  back: { ru: 'Назад', en: 'Back', es: 'Atrás', fr: 'Précédent' },
  forward: { ru: 'Вперёд', en: 'Forward', es: 'Adelante', fr: 'Suivant' },
  reload: { ru: 'Обновить', en: 'Reload', es: 'Recargar', fr: 'Actualiser' },
  // Offline page
  offlineTitle: { ru: 'Нет связи с сайтом', en: 'Cannot reach the site', es: 'No se puede conectar con el sitio', fr: 'Impossible de joindre le site' },
  offlineText: {
    ru: 'Проверьте интернет. Приложение повторит попытку само через полминуты.',
    en: 'Check your internet connection. The app will try again in half a minute.',
    es: 'Comprueba tu conexión a internet. La aplicación lo volverá a intentar en medio minuto.',
    fr: 'Vérifiez votre connexion Internet. L’application réessaiera dans une demi-minute.',
  },
  retry: { ru: 'Повторить', en: 'Try again', es: 'Reintentar', fr: 'Réessayer' },
};

export const KEYS = Object.keys(STRINGS);

export function t(lang, key, vars = {}) {
  const row = STRINGS[key];
  if (!row) return key;
  const s = row[lang] || row.en;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export function rowOf(key) {
  return STRINGS[key];
}
