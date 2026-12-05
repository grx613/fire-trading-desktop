# BotHub FiRe для компьютера

Приложение BotHub FiRe для Windows, macOS и Linux: терминал **FiRe Trading** (https://fire.bothub.chat) в своём окне, значок в трее, несколько окон графиков, горячие клавиши и оповещения системными уведомлениями — даже когда окно спрятано.

Это оболочка на Electron над сайтом: графики, индикаторы, вход, оповещения — те же, что в браузере, и обновляются вместе с сайтом. Само приложение — только окно, трей и уведомления.

## Как устроено

- **Что открывается.** `https://fire.bothub.chat/<язык>/trading`. Язык при первом запуске — по языку системы (ru, en, es, fr, иначе en); дальше — тот, что выбран на сайте (язык адреса последнего открытого окна). Зеркало `fire.bothub.ru` выбирается в меню трея «Адрес сайта».
- **Окна.** Закрытие окна прячет его в трей; выход — «Выйти» в трее или Ctrl+Q (Cmd+Q). Второй запуск приложения показывает уже открытое окно. Размер и место главного окна запоминаются.
- **Оповещения.** Сайт присылает сработавшие оповещения своим путём (сокет сразу, опрос раз в две минуты — запасной). На странице сайта есть мост `window.fireDesktop` (`src/preload.cjs`): `notify({ body, href, tag })` показывает системное уведомление, `unread(n)` ставит число на значке (Dock, панель задач Windows, трей). Одно оповещение из нескольких окон показывается один раз (по `tag`). Нажатие на уведомление открывает окно на нужной странице. Окно, спрятанное в трей, продолжает работать — уведомления приходят. Без входа на сайт оповещений нет.
- **Как сайт узнаёт приложение.** Только по мосту `window.fireDesktop` в скрипте страницы. В User-Agent добавляется `FiReDesktop/<версия>` (для статистики), но разметка сайта от User-Agent не зависит и не должна.
- **Автозапуск** выключен по умолчанию; включается галочкой в трее. При автозапуске окно стартует спрятанным в трей.
- **Обновления** — `electron-updater` из GitHub Releases этого репозитория: проверка при запуске и раз в 6 часов, «Проверить обновления» в трее. Windows и Linux (AppImage) скачивают обновление сами и ставят по нажатию на уведомление. **macOS без подписи Developer ID обновиться сам не может** (Squirrel.Mac проверяет подпись) — приложение только сообщает о новой версии и открывает страницу выпусков. Пакеты .deb и .rpm обновляет менеджер пакетов системы (или повторная установка).

## Безопасность

- В окне — только `https://fire.bothub.chat` и `https://fire.bothub.ru`. Всё остальное открывается в системном браузере, и только `https:` (`shell.openExternal`). Переходы и новые окна на чужие адреса запрещены.
- `contextIsolation`, `sandbox`, `nodeIntegration: false`, без `remote`; `webSecurity` включена. Electron Fuses: запрещены `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `--inspect`; код читается только из `app.asar` с проверкой целостности (где её поддерживает платформа).
- Мост — три поля (`version`, `notify`, `unread`) и только на страницах наших доменов по https. Вызовы из чужого кадра главный процесс отбрасывает.
- Разрешения: уведомления, полный экран и запись в буфер обмена — да; чтение буфера, камера, микрофон, геолокация и всё прочее — нет.
- **Вход через поставщиков** (Telegram, Яндекс, VK): их страницы открываются в окне только по https, только если переход начат со страницы входа сайта (`/login`, `/register`, `/me`, `/auth/…`) и только пока вход идёт — после возврата на наш домен снова разрешены лишь наши адреса. На страницах поставщиков — та же песочница и без моста. **Google** не пускает вход во встроенных окнах — приложение показывает пояснение и предлагает другой способ входа (или войти в браузере).
- Все решения «куда можно» — чистые функции `src/nav-rules.js` с тестами (`test/nav-rules.test.mjs`).

## Горячие клавиши

Mod — Ctrl (Windows, Linux) или Cmd (macOS). Клавиши самого графика (рисование, интервалы, стрелки) — как на сайте.

| Клавиши | Что делает |
|---|---|
| Mod+N | новое окно |
| Mod+W | закрыть окно (в трей, если последнее) |
| Mod+Q | выйти |
| Mod+R, F5 | обновить страницу |
| Mod+1 / 2 / 3 / 4 | FiRe Trading / Оповещения / FiRe News / Портфель |
| Mod+[ , Mod+] | назад, вперёд |
| Mod+= , Mod+- , Mod+0 | крупнее, мельче, обычный размер |
| F11 | полный экран |
| Mod+Shift+L | скопировать адрес страницы |

## Разработка и сборка

```sh
npm ci
npm test                 # правила окна, строки, шаблоны менеджеров пакетов (без Electron)
npm start                # запуск из исходников
npm run dist:linux       # AppImage, .deb, .rpm (для .rpm нужен rpmbuild)
npm run dist:win         # NSIS (на Windows; на Linux — только с wine)
npm run dist:mac         # dmg + zip, arm64 и x64, подпись ad-hoc (только на macOS)
```

Иконки — `assets/` (те же, что в манифесте сайта); `npm run prepare-assets` кладёт `build-res/icon.png` для сборщика.

**Проверка сборки Linux на сервере без экрана:**

```sh
node test/smoke-linux.mjs dist/BotHub-FiRe-<версия>-linux-x86_64.AppImage --lang en --out /tmp/fire-smoke
```

Скрипт поднимает свой временный Xvfb на свободном дисплее (с :90), распаковывает AppImage, запускает его в режиме самопроверки (`FIRE_DESKTOP_SELFTEST`) и проверяет: открылся терминал на `/<язык>/trading`, мост на месте, Node в странице нет, User-Agent с `FiReDesktop/`. Снимок окна — `selftest.png` рядом с отчётом. Свои запуски не считаются посетителями: запросы к сайту идут с заголовком `X-Bothub-Check: 1`, счётчики аналитики отменяются. Переменные: `XVFB`, `XVFB_LD`, `XVFB_CWD` (Xvfb не из системы), `APP_LD` (библиотеки GTK/CUPS, если их нет на сервере).

## Выпуск

Сборки всех трёх систем делает GitHub Actions (`.github/workflows/release.yml`) по тегу версии:

1. Поднять `version` в `package.json`, закоммитить.
2. `git tag v0.1.1 && git push origin main v0.1.1`.
3. Workflow проверяет, что тег совпадает с версией, гоняет тесты и собирает: macOS (Apple Silicon и Intel: dmg, zip), Windows (NSIS, x64), Linux (AppImage, deb, rpm). Файлы и `latest*.yml` для обновлений уходят в **черновик** выпуска GitHub.
4. Отдельный шаг кладёт в черновик `SHA256SUMS.txt` и собирает заполненные манифесты менеджеров пакетов (артефакт workflow `packaging-v…`).
5. Проверить черновик и нажать **Publish release**. До публикации выпуск не видят ни люди, ни обновление в приложениях.

Образы GitHub Actions: `ubuntu-24.04`, `windows-2022`, `macos-15` (Apple Silicon; на нём же собирается и x64 для Intel). GitHub держит только две последние версии macOS — когда снимут `macos-15`, заменить на `macos-26` (`macos-14` уже снят, на нём упала сборка v0.1.0). Действия — `actions/checkout`, `setup-node`, `upload-artifact` версии 7 (Node 24). Переводы строк в репозитории — LF на всех системах (`.gitattributes`).

Подпись выключена, пока нет сертификатов. Когда появятся — секреты репозитория (только имена, значения в репозиторий не кладутся):

- macOS: `CSC_LINK` (base64 .p12 «Developer ID Application»), `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` — с ними сборка подписывается и нотаризуется, а обновления на Mac начинают ставиться сами.
- Windows: `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` — тогда SmartScreen перестаёт пугать (у EV-сертификата сразу, у обычного — по мере набора репутации).

## Как открыть неподписанную сборку

**macOS.** Сборка подписана только ad-hoc, без нотаризации, поэтому система пишет «приложение повреждено» или «не удаётся проверить разработчика». После перетаскивания в «Программы»:

```sh
xattr -dr com.apple.quarantine "/Applications/BotHub FiRe.app"
```

или: правой кнопкой по приложению → «Открыть» → «Открыть»; на macOS 15 — «Системные настройки» → «Конфиденциальность и безопасность» → «Всё равно открыть». Через Homebrew (ниже) флажок снимается сам.

**Windows.** SmartScreen: «Windows защитила ваш компьютер» → «Подробнее» → «Выполнить в любом случае». Установка — в профиль пользователя, без прав администратора.

**Linux.** AppImage: `chmod +x BotHub-FiRe-*.AppImage` и запуск; на Ubuntu 24.04+ без установленного пакета (ограничение пространств имён) — с `--no-sandbox` или из .deb. Пакеты: `sudo apt install ./BotHub-FiRe-*-linux-amd64.deb`, `sudo dnf install ./BotHub-FiRe-*-linux-x86_64.rpm`. Значок в трее на GNOME виден только с расширением AppIndicator (в Ubuntu оно стоит по умолчанию); без него значка не видно, а спрятанное окно возвращает повторный запуск приложения.

## Менеджеры пакетов

Шаблоны — `packaging/`, заполняет их `node scripts/manifests.mjs --dir <папка с файлами выпуска> --out <папка>` (версия, дата, SHA-256; без `--partial` пропуск — ошибка). Workflow выпуска делает это сам — артефакт `packaging-v…`. Отправка в каталоги — вручную, по шагам ниже.

**Homebrew (свой tap)** — `packaging/homebrew/bothub-fire.rb`. В основной `homebrew/cask` неподписанные приложения не принимают.
1. Создать репозиторий `homebrew-tap` у того же владельца.
2. Положить заполненный файл в `Casks/bothub-fire.rb`, закоммитить.
3. Установка: `brew install --cask grx613/tap/bothub-fire` (флажок карантина снимает `postflight`). Новая версия — обновить файл в tap.

**winget** — `packaging/winget/` (три файла манифеста 1.6).
1. Проверка: `winget validate --manifest <папка>` и `winget install --manifest <папка>` на Windows.
2. Форк `microsoft/winget-pkgs`, файлы — в `manifests/b/BotHubFiRe/FiRe/<версия>/`, pull request. Неподписанный установщик проходит, но SmartScreen предупреждает.

**AUR** — `packaging/aur/PKGBUILD`, `.SRCINFO` (пакет `bothub-fire-bin` из .deb).
1. Учётная запись на aur.archlinux.org с SSH-ключом.
2. `git clone ssh://aur@aur.archlinux.org/bothub-fire-bin.git`, положить оба файла, `makepkg -si` для проверки, commit, push.

**Flathub** — `packaging/flathub/` (манифест, .desktop, metainfo; id `chat.bothub.fire`).
1. Добавить в этот репозиторий снимок `screenshots/trading.png` (на него ссылается metainfo).
2. Проверка: `flatpak-builder --user --install build chat.bothub.fire.yml`, `flatpak run --command=flathub-build org.flatpak.Builder --install chat.bothub.fire.yml` и линтер.
3. Pull request в `flathub/flathub` (ветка `new-pr`). Риск: Flathub может отклонить «обёртку над сайтом». Подтверждение домена для id `chat.bothub.fire` — файл на `bothub.chat`. Автозапуск внутри Flatpak — только через портал Background.

**Snap** — `packaging/snap/snapcraft.yaml` (core24, strict, из .deb; песочница — сам snap, поэтому Chromium с `--no-sandbox`).
1. `snapcraft login`, `snapcraft register bothub-fire`.
2. В папке с заполненным файлом и `bothub-fire.png`: `snapcraft`, потом `snapcraft upload --release=stable bothub-fire_*.snap`.

Лицензия приложения в манифестах — `LicenseRef-proprietary` / «Proprietary», пока владелец не выбрал другую.
