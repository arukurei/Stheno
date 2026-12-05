![title.png](frontend/site/resources/title.png)
# Stheno
![Version](https://img.shields.io/badge/v1.0-2563eb?style=for-the-badge)
![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-1e1b4b?style=for-the-badge&logo=vite&logoColor=646CFF)
![JavaScript](https://img.shields.io/badge/JavaScript-1f2937?style=for-the-badge&logo=javascript&logoColor=F7DF1E)
![Python](https://img.shields.io/badge/Python-172554?style=for-the-badge&logo=python&logoColor=3776AB)
![FastAPI](https://img.shields.io/badge/FastAPI-042f2e?style=for-the-badge&logo=fastapi&logoColor=009688)

---

## Лабораторна робота 2 : Семантична розмітка HTML, CSS, таблична та сіткова верстка, Box Model
- **Сторінки та навігація (`<a>`)**: `index.html`, `login.html`, `register.html`, `settings.html`, `delete-account.html`, `app.html` (`stheno-nav.js`, `LeftSidebar.jsx`, `VaultProfileCard.jsx`).
- **Таблиця (`<table>`)**: `frontend/site/js/stheno-disk.js` (`.storage-table`), `ChatMarkdown.jsx` (`.cm-chat-table`), `livePreviewPlugin.js` (`.cm-md-table`)
- **Форми (`<form>`)**: `login.html`, `register.html`, `settings.html`, `delete-account.html`, `NameModal.jsx`.
- **3+ типів елементів вводу**:
  - `<input type="text|email|password|range|checkbox|file">` (`login.html`, `register.html`, `RightSidebar.jsx`, `VaultActionsCard.jsx`);
  - `<textarea>` (`PromptDock.jsx`, `ChatThread.jsx`);
  - нативний `<select>` відсутній (замінений кастомними dropdown у `stheno-footer.js`, `DropdownField.jsx`).
- **2+ різних списків**: `<ol>` (`delete-account.html`, `ChatMarkdown.jsx`), `<ul>` (`VaultList.jsx`, `ChatHistoryList.jsx`, `ChatMarkdown.jsx`).
- **3+ плаваючих елементів із різним позиціонуванням**:
  - `position: fixed`: `#toast-container`, `.modal-overlay`, `#stheno-shimmer-canvas`, `.ws-drag-ghost`, `DropdownField.jsx`;
  - `position: absolute`: `.lang-dropdown-menu`, `.context-menu`, `.chat-bubble-actions`, `.ws-context-widget`;
  - `position: relative`: `.action-panel`, `.ws-col-center`, `.chat-bubble`, `.ws-prompt-bar`;
  - CSS-властивість `float`: не використовується.
- **5+ графічних елементів та карта посилань**: `logo_*.png`, `workspace_logo_*.png`, `favicon.svg`, SVG-іконки (`stheno-ui.js`), `<canvas>` (`stheno-shimmer.js`), карта `<img useMap="#ws-logo-map">` + `<map><area .../></map>` у `LeftSidebar.jsx`.
- **Зовнішній CSS без фреймворків**: `stheno-core.css`, `stheno-vaults.css`, `stheno-workspace.css`:
  - селектори класу (`.stheno-btn`), ID (`#toast-container`), псевдоелементи (`::before`, `::after`, `::placeholder`, `::marker`), псевдокласи (`:hover`, `:focus`, `:checked`, `:not()`);
  - комбінатори (`.danger-rules-list li`, `.ws-params-group > .ws-field-group`);
  - атрибутні селектори (`html[data-theme="light"]`, `[data-i18n]` у `stheno-i18n.js`);
  - Flexbox (`display: flex`) та CSS Grid (`display: grid` у `.actions-row`, `.vault-app-layout`, `.workspace-layout`);
  - ARIA-атрибути (`role`, `aria-label`, `aria-modal`, `aria-expanded`, `aria-pressed`), `@media (max-width: ...)`, `@keyframes`.

---

## Лабораторна робота 3 : Клієнтський JavaScript, DOM та події
- **Сторінки взаємодії**: `login.html`, `register.html`, `settings.html`, `delete-account.html`.
- **Зовнішні скрипти без перезавантаження сторінки**: `stheno-auth.js`, `stheno-i18n.js`, `stheno-theme.js`, `stheno-toast.js`, `stheno-footer.js`, `stheno-disk.js`, `stheno-parallax.js`.
- **Обробка даних і модифікація DOM**:
  - валідація паролів та `@` у `username`, додавання класу `stheno-input-danger` та тостів (`stheno-auth.js`, `stheno-toast.js`);
  - динамічна локалізація `[data-i18n*]` (`stheno-i18n.js`), зміна теми (`stheno-theme.js`), побудова таблиці диска (`stheno-disk.js`).
- **2+ подій користувача**: `submit` (форми в `stheno-auth.js`), `blur` та `input` (`bindPasswordMatch` у `stheno-auth.js`), `click` (`stheno-footer.js`, `stheno-disk.js`), `mousemove`/`mouseenter`/`mouseleave` (`stheno-parallax.js`).

---

## Лабораторна робота 4 : React, віртуальна DOM, AJAX, асинхронність
- **React-сторінки та компоненти**: `App.jsx`, `VaultsPage.jsx`, `WorkspacePage.jsx`, `LeftSidebar.jsx`, `CenterViewport.jsx`, `RightSidebar.jsx`, `PromptDock.jsx`, `ChatThread.jsx`, `MarkdownContentEditor.jsx`.
- **AJAX (`fetch`)**: `frontend/site/js/stheno-nav.js` (`apiRequest`), `frontend/src/api/client.js`, `frontend/src/hooks/useWorkspaceSync.js`.
  - *Примітка*: тематика змінена на AI-воркспейс; до зовнішнього API (Google Gemini) звертається бекенд (`backend/gemini.py`), а клієнт звертається до локального проксі `/api/*`.
- **Блокування UI під час запиту**:
  - блокування/приховування поля вводу та лоадер `.ws-inline-loader` у `PromptDock.jsx`;
  - режим `readOnly` у `MarkdownContentEditor.jsx`;
  - оптимістичний бабл з індикатором `.chat-bubble-loader` у `ChatThread.jsx`;
  - серверні блокування `backend/locks.py` (`HTTP 409`).
- **Обробка помилок**: `backend/errors.py`, `backend/gemini.py` (`_raise_provider_error`), `stheno-nav.js` (`formatApiError`, `showErrorToast`), `useWorkspaceSync.js` (`handleApiError`).

---

## Лабораторна робота 5 : Взаємодія клієнта і сервера. Локальний сервер для React
- **Мова бекенду**: Python (`FastAPI` у `backend/server.py`, запуск через `uvicorn`, `StaticFiles` на `/`).
- **Реєстрація та авторизація**: `backend/auth.py` + `backend/server.py` (`/api/register`, `/api/login`, `/api/logout`, `/api/me`, `/api/settings`, `/api/account/delete`).
  - хешування паролів: PBKDF2-HMAC-SHA256 із сіллю (`hash_password`, `verify_password`);
  - БД: SQLite (`stheno.db`, таблиці `users`, `sessions`, `vault_settings`).
- **Динамічний контент від зовнішніх факторів**:
  - cookies `stheno_session` (`_require_user`), тема/мова (`localStorage`), параметри запитів.
  - *Примітка*: SSR для React не використовується (реалізовано CSR + API-генерацію даних на сервері).
- **Дані з файлової системи та БД**: `.md`-файли, чати, `sequence.json` (`vault.py`, `web_vault.py`), `prompts.yaml` (`prompts.py`), `stheno.db` (`auth.py`).
- **Обробка GET/POST (та PUT/PATCH/DELETE) запитів**: усі маршрути у `backend/server.py`.

---

## Лабораторна робота 6 : REST API, роутинг та обмін даними
- **Серверні модулі формування даних (JSON / ZIP)**:
  - `backend/server.py` — HTTP-ендпоїнти REST API (`/api/config`, `/api/models`, `/api/vaults`, `/api/vault/tree`, `/api/vault/context-tokens`, `/api/vault/file`, `/api/generate`, `/api/status` тощо);
  - `backend/web_vault.py`, `backend/context_engine.py`, `backend/pipeline.py`, `backend/auth.py` — генерація структур даних і файлів без рендерингу HTML-сторінок.
- **Роутинг засобами React**: `frontend/src/App.jsx` (`HashRouter`, `Routes`, `Route` для `/vaults`, `/workspace/:vaultName`, `/workspace/:vaultName/:section`).
- **AJAX-клієнт до REST API**: `frontend/src/api/client.js`, `VaultsPage.jsx`, `useWorkspaceSync.js`.
- **Swagger-документація**: автоматично доступна в FastAPI за маршрутом `/docs` та `/openapi.json` (`backend/server.py`).