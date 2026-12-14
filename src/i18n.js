// Strings of the app itself (menu bar, tray menu, dialogs, notifications). The
// pages are the site's own and come in the language chosen there.

const STRINGS = {
  open: { ru: 'Открыть FiRe', en: 'Open FiRe', es: 'Abrir FiRe', fr: 'Ouvrir FiRe' },
  newWindow: { ru: 'Новое окно графика', en: 'New chart window', es: 'Nueva ventana de gráfico', fr: 'Nouvelle fenêtre de graphique' },
  mirror: { ru: 'Адрес сайта', en: 'Site address', es: 'Dirección del sitio', fr: 'Adresse du site' },
  autostart: { ru: 'Запускать при входе в систему', en: 'Start at login', es: 'Iniciar al iniciar sesión', fr: 'Lancer à l’ouverture de session' },
  checkUpdates: { ru: 'Проверить обновления', en: 'Check for updates', es: 'Buscar actualizaciones', fr: 'Rechercher des mises à jour' },
  version: { ru: 'Версия {v}', en: 'Version {v}', es: 'Versión {v}', fr: 'Version {v}' },
  quit: { ru: 'Выйти', en: 'Quit', es: 'Salir', fr: 'Quitter' },
  tooltip: { ru: 'FiRe Trading', en: 'FiRe Trading', es: 'FiRe Trading', fr: 'FiRe Trading' },
  tooltipUnread: {
    ru: 'FiRe Trading — новых оповещений: {n}',
    en: 'FiRe Trading — new alerts: {n}',
    es: 'FiRe Trading — alertas nuevas: {n}',
    fr: 'FiRe Trading — nouvelles alertes : {n}',
  },
  inTray: {
    ru: 'FiRe работает в фоне: оповещения придут уведомлениями. Окно — значок в трее, выйти совсем — «Выйти» в его меню.',
    en: 'FiRe keeps running in the background and will show alerts as notifications. Open it from the tray icon; to quit, use “Quit” in its menu.',
    es: 'FiRe sigue funcionando en segundo plano y mostrará las alertas como notificaciones. Ábrelo desde el icono de la bandeja; para salir, usa «Salir» en su menú.',
    fr: 'FiRe continue de tourner en arrière-plan et affichera les alertes en notifications. Rouvrez-le depuis l’icône de la barre ; pour quitter, utilisez « Quitter » dans son menu.',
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
  updateTo: { ru: 'Перезапустить и обновить до {v}', en: 'Restart and update to {v}', es: 'Reiniciar y actualizar a {v}', fr: 'Redémarrer et mettre à jour vers {v}' },
  downloadVersion: { ru: 'Скачать версию {v}', en: 'Download version {v}', es: 'Descargar la versión {v}', fr: 'Télécharger la version {v}' },
  // The button at the bottom of the section rail (update-button.js): a short word, the version under it
  updateShort: { ru: 'Обновить', en: 'Update', es: 'Actualizar', fr: 'Mettre à jour' },
  downloadShort: { ru: 'Скачать', en: 'Download', es: 'Descargar', fr: 'Télécharger' },
  updateDownloading: {
    ru: 'Скачиваем версию {v}. Когда она будет готова, внизу полосы разделов появится кнопка «Обновить».',
    en: 'Downloading version {v}. When it is ready, an “Update” button appears at the bottom of the section bar.',
    es: 'Descargando la versión {v}. Cuando esté lista, aparecerá el botón «Actualizar» abajo en la barra de secciones.',
    fr: 'Téléchargement de la version {v}. Une fois prête, un bouton « Mettre à jour » apparaîtra en bas de la barre des sections.',
  },
  updateNoWrite: {
    ru: 'Обновиться само приложение не может: оно запущено с образа диска, из «Загрузок» или из папки без права записи. Перетащите FiRe Trading в «Программы», запустите оттуда — и дальше обновления будут ставиться одной кнопкой. Новую версию можно скачать и со страницы выпусков.',
    en: 'The app cannot update itself: it runs from the disk image, from Downloads or from a folder it cannot write to. Drag FiRe Trading into Applications and start it from there — after that updates install with one button. You can also download the new version from the releases page.',
    es: 'La aplicación no puede actualizarse sola: se ejecuta desde la imagen de disco, desde Descargas o desde una carpeta sin permiso de escritura. Arrastra FiRe Trading a Aplicaciones y ábrela desde allí: a partir de entonces las actualizaciones se instalan con un botón. También puedes descargar la nueva versión desde la página de versiones.',
    fr: 'L’application ne peut pas se mettre à jour seule : elle tourne depuis l’image disque, depuis Téléchargements ou depuis un dossier sans droit d’écriture. Glissez FiRe Trading dans Applications et lancez-la de là — ensuite, les mises à jour s’installent d’un clic. Vous pouvez aussi télécharger la nouvelle version depuis la page des versions.',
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
  // View menu: the public address of the page in front (publicUrlFor, nav-rules.js)
  copyPageLink: { ru: 'Скопировать ссылку', en: 'Copy link', es: 'Copiar enlace', fr: 'Copier le lien' },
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
  // Menu bar
  menuFile: { ru: 'Файл', en: 'File', es: 'Archivo', fr: 'Fichier' },
  menuView: { ru: 'Вид', en: 'View', es: 'Ver', fr: 'Affichage' },
  // «Аккаунт», not «Счёт»: «Счёт на бирже» of the terminal is the broker account (full audit 12.12.2026, D19)
  menuAccount: { ru: 'Аккаунт', en: 'Account', es: 'Cuenta', fr: 'Compte' },
  // View → Language: the name of each language in itself (t(<lang>, 'langName'))
  language: { ru: 'Язык', en: 'Language', es: 'Idioma', fr: 'Langue' },
  langName: { ru: 'Русский', en: 'English', es: 'Español', fr: 'Français' },
  menuHelp: { ru: 'Помощь', en: 'Help', es: 'Ayuda', fr: 'Aide' },
  newTab: { ru: 'Новая вкладка графика', en: 'New chart tab', es: 'Nueva pestaña de gráfico', fr: 'Nouvel onglet de graphique' },
  closeWindow: { ru: 'Закрыть окно', en: 'Close window', es: 'Cerrar ventana', fr: 'Fermer la fenêtre' },
  railNarrow: { ru: 'Узкая боковая панель', en: 'Narrow sidebar', es: 'Barra lateral estrecha', fr: 'Barre latérale étroite' },
  fullscreen: { ru: 'Во весь экран', en: 'Full screen', es: 'Pantalla completa', fr: 'Plein écran' },
  theme: { ru: 'Тема', en: 'Theme', es: 'Tema', fr: 'Thème' },
  zoom: { ru: 'Масштаб', en: 'Zoom', es: 'Zoom', fr: 'Zoom' },
  signIn: { ru: 'Войти фразой…', en: 'Sign in with the phrase…', es: 'Entrar con la frase…', fr: 'Se connecter avec la phrase…' },
  signOut: { ru: 'Выйти из аккаунта', en: 'Sign out', es: 'Cerrar sesión', fr: 'Se déconnecter' },
  openSite: { ru: 'Открыть сайт в браузере', en: 'Open the site in browser', es: 'Abrir el sitio en el navegador', fr: 'Ouvrir le site dans le navigateur' },
  howTo: { ru: 'Как пользоваться', en: 'How to use', es: 'Cómo usarlo', fr: 'Mode d’emploi' },
  scriptsHelp: { ru: 'Свои индикаторы и стратегии', en: 'Custom indicators and strategies', es: 'Indicadores y estrategias propios', fr: 'Indicateurs et stratégies personnalisés' },
  feedback: { ru: 'Написать нам', en: 'Contact us', es: 'Escríbenos', fr: 'Nous écrire' },
  privacy: { ru: 'Политика конфиденциальности', en: 'Privacy policy', es: 'Política de privacidad', fr: 'Politique de confidentialité' },
  sendStats: { ru: 'Отправлять анонимную статистику', en: 'Send anonymous usage statistics', es: 'Enviar estadísticas anónimas de uso', fr: 'Envoyer des statistiques d’utilisation anonymes' },
  about: { ru: 'О программе', en: 'About', es: 'Acerca de', fr: 'À propos' },
  aboutText: {
    ru: 'FiRe Trading {v} — терминал для компьютера.\nfire.bothub.chat · fire.bothub.ru',
    en: 'FiRe Trading {v} — the trading terminal for your computer.\nfire.bothub.chat · fire.bothub.ru',
    es: 'FiRe Trading {v}: el terminal para tu ordenador.\nfire.bothub.chat · fire.bothub.ru',
    fr: 'FiRe Trading {v} — le terminal pour ordinateur.\nfire.bothub.chat · fire.bothub.ru',
  },
  // Sections of the window (View menu; the rail on the left is the site's)
  secTrading: { ru: 'FiRe Trading', en: 'FiRe Trading', es: 'FiRe Trading', fr: 'FiRe Trading' },
  secNews: { ru: 'Новости', en: 'News', es: 'Noticias', fr: 'Actualités' },
  secFavorites: { ru: 'Избранное', en: 'Favorites', es: 'Favoritos', fr: 'Favoris' },
  secAlerts: { ru: 'Оповещения', en: 'Alerts', es: 'Alertas', fr: 'Alertes' },
  secPortfolio: { ru: 'Портфель', en: 'Portfolio', es: 'Cartera', fr: 'Portefeuille' },
  secMe: { ru: 'Я', en: 'Me', es: 'Yo', fr: 'Moi' },
  // Sign-in through the system browser (browser-login.js)
  signInBrowser: { ru: 'Войти через браузер…', en: 'Sign in with the browser…', es: 'Entrar con el navegador…', fr: 'Se connecter via le navigateur…' },
  loginDone: { ru: 'Вход выполнен', en: 'Signed in', es: 'Sesión iniciada', fr: 'Connecté' },
  loginFailed: { ru: 'Войти не получилось', en: 'Could not sign in', es: 'No se pudo iniciar sesión', fr: 'Connexion impossible' },
  loginBackText: {
    ru: 'Можно вернуться в приложение FiRe Trading и закрыть эту вкладку.',
    en: 'You can go back to the FiRe Trading app and close this tab.',
    es: 'Puedes volver a la aplicación FiRe Trading y cerrar esta pestaña.',
    fr: 'Vous pouvez revenir dans l’application FiRe Trading et fermer cet onglet.',
  },
  loginRetryText: {
    ru: 'Ссылка устарела или вход отменён. Вернитесь в приложение и нажмите «Войти через браузер» ещё раз.',
    en: 'The link has expired or the sign-in was cancelled. Go back to the app and choose “Sign in with the browser” again.',
    es: 'El enlace ha caducado o se canceló el acceso. Vuelve a la aplicación y elige «Entrar con el navegador» de nuevo.',
    fr: 'Le lien a expiré ou la connexion a été annulée. Revenez dans l’application et choisissez à nouveau « Se connecter via le navigateur ».',
  },
  loginWaiting: {
    ru: 'Продолжите вход в открывшемся браузере. Приложение получит вход само.',
    en: 'Continue signing in in the browser that just opened. The app will be signed in by itself.',
    es: 'Continúa el acceso en el navegador que se acaba de abrir. La aplicación iniciará sesión sola.',
    fr: 'Poursuivez la connexion dans le navigateur qui vient de s’ouvrir. L’application sera connectée d’elle-même.',
  },
  // The loopback page that picks the host the browser can open (host-pick.js)
  pickChecking: { ru: 'Открываем FiRe…', en: 'Opening FiRe…', es: 'Abriendo FiRe…', fr: 'Ouverture de FiRe…' },
  pickNone: { ru: 'Сайт FiRe не открывается', en: 'The FiRe site does not open', es: 'El sitio de FiRe no se abre', fr: 'Le site FiRe ne s’ouvre pas' },
  pickNoneText: {
    ru: 'Из этого браузера не отвечает ни один адрес сайта. Проверьте интернет или VPN и попробуйте ссылку ниже.',
    en: 'Neither address of the site answers from this browser. Check the connection or the VPN and try a link below.',
    es: 'Ninguna dirección del sitio responde desde este navegador. Revisa la conexión o la VPN y prueba un enlace de abajo.',
    fr: 'Aucune adresse du site ne répond depuis ce navigateur. Vérifiez la connexion ou le VPN et essayez un lien ci-dessous.',
  },
  loginAs: { ru: 'Вы вошли как {nick}', en: 'Signed in as {nick}', es: 'Sesión iniciada como {nick}', fr: 'Connecté en tant que {nick}' },
  // After 0.1.1 → 0.1.2 on macOS: the keychain is not used any more, the old session cookie cannot be read
  relogin: {
    ru: 'Войдите ещё раз — один раз после обновления',
    en: 'Please sign in once more — once after the update',
    es: 'Inicia sesión una vez más, solo tras esta actualización',
    fr: 'Reconnectez-vous une fois — seulement après cette mise à jour',
  },
  reloginText: {
    ru: 'Приложение больше не спрашивает пароль связки ключей macOS. Из-за этого прежний вход не перенёсся. Войдите через браузер — если вы уже вошли на сайте, это одно нажатие.',
    en: 'The app no longer asks for your macOS keychain password. Because of that the previous sign-in could not be carried over. Sign in with the browser — if you are signed in on the site already, it takes one click.',
    es: 'La aplicación ya no pide la contraseña del llavero de macOS. Por eso no se pudo conservar la sesión anterior. Entra con el navegador: si ya has iniciado sesión en el sitio, es un clic.',
    fr: 'L’application ne demande plus le mot de passe du trousseau macOS. De ce fait, la connexion précédente n’a pas pu être conservée. Connectez-vous via le navigateur — si vous êtes déjà connecté au site, c’est un clic.',
  },
  later: { ru: 'Позже', en: 'Later', es: 'Más tarde', fr: 'Plus tard' },
  // Themes of the site
  'theme:aurora': { ru: 'Аврора', en: 'Aurora', es: 'Aurora', fr: 'Aurore' },
  'theme:aurora-light': { ru: 'Аврора светлая', en: 'Aurora Light', es: 'Aurora clara', fr: 'Aurore claire' },
  'theme:portfolio': { ru: 'Портфель', en: 'Portfolio', es: 'Cartera', fr: 'Portefeuille' },
  'theme:space': { ru: 'Космос', en: 'Space', es: 'Espacio', fr: 'Espace' },
  'theme:beach': { ru: 'Пляж', en: 'Beach', es: 'Playa', fr: 'Plage' },
  'theme:forest': { ru: 'Лес', en: 'Forest', es: 'Bosque', fr: 'Bois' },
  'theme:city': { ru: 'Небоскрёбы', en: 'Skyscrapers', es: 'Rascacielos', fr: 'Gratte-ciel' },
  'theme:bunker': { ru: 'Бункер', en: 'Bunker', es: 'Búnker', fr: 'Bunker' },
  'theme:excel': { ru: 'Excel', en: 'Excel', es: 'Excel', fr: 'Excel' },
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
