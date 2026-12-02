# Ground Zero для команд

[Русская версия](https://samandarmansurkhodjaev2713.github.io/ground-zero-teams/) · [Oʻzbekcha](https://samandarmansurkhodjaev2713.github.io/ground-zero-teams/uz/)

Двуязычный лендинг для корпоративной аренды в Kitob Olami, Minor и Sharq. GitHub Pages публикует каталог `docs` из ветки `main`. Фотографии, фирменный знак и информация о филиалах взяты с [официального сайта Ground Zero](https://groundzero.uz/). Шрифт Onest и его лицензия лежат в `docs/assets`.

## Разработка

Редактируйте `docs/index.html`, стили и общий клиентский код в `docs/`. Для узбекского текста обновите словарь в `scripts/build-uz.mjs` и динамические сообщения в `docs/uz/strings.js`. Выполните `node scripts/build-uz.mjs` и включите пересобранную страницу в коммит.

Для предпросмотра запустите статический HTTP-сервер из каталога `docs`. Обе версии работают с относительными путями и поддерживают размещение в подкаталоге Pages.

## Заявки и аналитика

Пустой `window.GROUND_ZERO_LEADS_URL` в `docs/config.js` оставляет онлайн-приём выключенным. Посетителю доступен номер менеджера. Для подключения приёмника укажите публичный HTTPS-адрес после настройки и проверки канала доставки. Токены и идентификаторы получателей хранятся на стороне сервера.

Клиент отправляет все поля формы методом POST. Meta Pixel регистрирует `PageView` при загрузке страницы. После подтверждения заявки сервером форма отправляет `Contact` из всплывающего окна или `Lead` из блока заявки на странице. При повторной попытке с неизменёнными полями используется прежний идентификатор.

Основной обработчик для отдельного Telegram-бота Ground Zero находится в [integrations/telegram](integrations/telegram/README.md). Cloudflare Worker сохраняет заявку в SQLite и отправляет уведомление менеджерам через Telegram Bot API. Проверки запускаются командой `node --test integrations/telegram/worker.test.mjs` на Node.js 24.

Дополнительный вариант приёма через закрытый лист описан в [инструкции Google Sheets](integrations/google-sheets/README.md).
