// ==========================================
// STHENO I18N ENGINE : ЄДИНА ТОЧКА ВХОДА ЛОКАЛІЗАЦІЇ
// ==========================================
(() => {
  const STHENO_LANGUAGES = {
    en: {
      name: 'English',
      enabled: true,
      dict: {
        // ---------------------------------------------------------------------
        // 1. COMMON & NAV
        // ---------------------------------------------------------------------
        'nav.back': 'Back',
        'common.save': 'Save',
        'common.close': 'Close',
        'common.delete': 'Delete',
        'common.help': 'Help',
        'theme.dark': 'Theme: Dark',
        'theme.light': 'Theme: Light',
        'nav.main_menu': 'Main Menu',
        'nav.login': 'Login',
        'nav.register': 'Register',
        'nav.settings': 'Settings',
        'nav.logout': 'Log out',
        'nav.exit_vault': 'Exit vault',
        'nav.export': 'Export',
        'nav.explorer': 'Explorer navigation',
        'nav.tools': 'Workspace tools',

        // ---------------------------------------------------------------------
        // 2. LOGIN & REGISTER
        // ---------------------------------------------------------------------
        'login.title': 'Login',
        'login.submit': 'Login',
        'login.identity_ph': 'email/username',
        'login.identity_aria': 'Email or username',
        'login.password_ph': 'password',
        'login.password_aria': 'Password',

        'register.title': 'Registration',
        'register.submit': 'Register',
        'register.username_ph': 'username',
        'register.email_ph': 'email',
        'register.password_ph': 'password',
        'register.password_repeat_ph': 'repeat password',

        // ---------------------------------------------------------------------
        // 3. SETTINGS & DELETE
        // ---------------------------------------------------------------------
        'settings.title': 'Settings',
        'settings.change_password': 'change password',
        'settings.change_email': 'change email',
        'settings.change_username': 'change username',
        'settings.section_account': 'Account',
        'settings.section_password': 'Password',
        'settings.new_password_ph': 'new password',
        'settings.repeat_password_ph': 'repeat new password',
        'settings.delete_account': 'Delete Account',

        'account.delete_title': 'Delete Account',
        'account.delete_hint': 'Type "delete" to confirm account deletion',
        'account.delete_placeholder': 'Type "delete"',
        'account.confirm': 'Confirm',
        'account.rule_1': 'All chapters, lore files, and chat history will be permanently wiped.',
        'account.rule_2': 'Access to all local vaults and custom configurations will be revoked.',
        'account.rule_3': 'This action is irreversible and cannot be recovered.',

        // ---------------------------------------------------------------------
        // 4. VAULTS & STORAGE
        // ---------------------------------------------------------------------
        'vaults.create_title': 'Create new vault',
        'vaults.create_desc': 'Create a new Stheno vault inside a local folder.',
        'vaults.create_btn': 'Create',
        'vaults.open_title': 'Open folder as vault',
        'vaults.open_desc': 'Choose an existing folder containing Markdown files.',
        'vaults.open_btn': 'Open',

        'storage.disk_tooltip': 'View storage breakdown',
        'storage.title': 'Storage Breakdown',
        'storage.th_vault': 'Vault',
        'storage.th_files': 'Files',
        'storage.th_size': 'Size',
        'storage.th_modified': 'Modified',

        // ---------------------------------------------------------------------
        // 5. WORKSPACE & TOOLS
        // ---------------------------------------------------------------------
        'lore.new_file': 'Create new lore file',
        'lore.new_folder': 'Create new folder',
        'lore.toggle_all': 'Collapse / expand',
        'tree.add_chapter': 'Create new chapter',
        'tree.add_chapter_file': 'Create chapter file',
        'tree.deselect': 'Close document',

        'param.model': 'Model',
        'param.lang': 'Language',
        'param.style': 'Style',
        'param.tone': 'Tone',
        'param.view': 'View',
        'param.temperature': 'Temperature',
        'param.thinking': 'Thinking',

        'stheno.new_chat': 'New',
        'stheno.history_title': 'History',
        'stheno.history_aria': 'Chat history',

        'empty.chapters_title': 'Create New File',
        'empty.chapters_btn': 'Create new file',
        'empty.lore_btn': 'Create manually',
        'empty.lore_text': 'Create Manually',

        'prompt.placeholder': 'Start typing a prompt...',
        'params.apikey_placeholder': 'API key',
        'params.agenda_placeholder': 'Agenda',

        'ctx.rename': 'Rename',
        'ctx.canonize': 'Canonize',
        'ctx.uncanonize': 'Remove from canon',
        'ctx.copy': 'Copy',
        'ctx.delete': 'Delete',
        'ctx.edit': 'Edit',
        'ctx.regenerate': 'Regenerate',
        'chat.you': 'You',
        'chat.thinking': 'Thinking',
        'chat.send': 'Send',
        'status.generating': 'Generating...',
        'status.loading': 'Loading Stheno Core...',
        'status.stop': 'Stop',
        'common.cancel': 'Cancel',
        'modal.sure': 'Are you sure?',

        // ---------------------------------------------------------------------
        // 6. TOASTS & MODALS
        // ---------------------------------------------------------------------
        'toast.error': 'Error',
        'toast.success': 'Success',
        'toast.warning': 'Warning',
        'toast.info': 'Information',
        'toast.gen_complete': 'Generation completed successfully.',
        'toast.file_updated': 'File updated successfully.',
        'val.pwd_mismatch': 'Passwords do not match. Please check and try again.',
        'modal.rename_title': 'Rename item',
        'modal.new_folder_title': 'Create folder',
        'modal.name_placeholder': 'Enter name...',
        'toast.vault_deleted': 'Vault deleted.',
        'toast.renamed': 'Item renamed.',
        'toast.copied': 'File duplicated.',
        'toast.deleted': 'Item deleted.',
        'toast.canonized': 'Canon status updated.',
        'toast.created': 'Created successfully.',
        'toast.settings_saved': 'Settings saved.',
        'toast.vault_created': 'Vault created.',
        'toast.vault_renamed': 'Vault renamed.',
        'toast.vault_imported': 'Vault imported.',
        'toast.gen_stopped': 'Generation stopped.',
        'vaults.empty': 'No vaults yet. Create one!',
        'modal.new_vault_title': 'Create new vault',
        'params.remember_key': 'Remember API key',

        // ---------------------------------------------------------------------
        // 7. ERROR IDS
        // ---------------------------------------------------------------------
        'err.generation_failed': 'Generation failed.',
        'err.1001': 'Prompt cannot be empty.',
        'err.1002': 'Please select a target file first.',
        'err.1003': 'Focus markers (==...== or > [!FOCUS]) were not found.',
        'err.1004': 'API key is missing or invalid. Check the key in the right panel.',
        'err.1005': 'Resource is busy with an active generation.',
        'err.1006': 'An item with this name already exists.',
        'err.1007': 'Name cannot be empty.',
        'err.1008': 'Storage limit exceeded.',
        'err.1009': 'Gemini service is unavailable or timed out. Please try again.',
        'err.1010': 'Item not found.',
        'err.1011': 'Cannot move item to this location.',
        'err.1012': 'This action is supported only for files.',
        'err.1013': 'Invalid mode or file metadata.',
        'err.1014': 'Access to this path is forbidden.',
        'err.1015': 'Gemini API rate limit or quota exceeded. Wait a moment and try again.',
        'err.1016': 'Generation was blocked by the model safety filter.',
        'err.1017': 'Selected model is unavailable. Please choose another model.',
        'err.1018': 'Generation failed. Check server logs for details.',
        'err.1019': 'Generation model is not selected.',
        'err.1020': 'Username must be at least 2 characters.',
        'err.1021': 'Invalid email address.',
        'err.1022': 'Password must be at least 4 characters.',
        'err.1023': 'Please enter login/email and password.',
        'err.1024': 'Invalid login or password.',
        'err.1025': 'Type "delete" to confirm.',
        'err.1026': 'Authentication required.',
        'err.1027': 'Access to this vault is denied.',
        'err.1028': 'Username cannot contain "@".'
      }
    },

    ua: {
      name: 'Українська',
      enabled: true,
      dict: {
        // ---------------------------------------------------------------------
        // 1. COMMON & NAV
        // ---------------------------------------------------------------------
        'nav.back': 'Назад',
        'common.save': 'Зберегти',
        'common.close': 'Закрити',
        'common.delete': 'Видалити',
        'common.help': 'Допомога',
        'theme.dark': 'Тема: Темна',
        'theme.light': 'Тема: Світла',
        'nav.main_menu': 'Головне меню',
        'nav.login': 'Вхід',
        'nav.register': 'Реєстрація',
        'nav.settings': 'Налаштування',
        'nav.logout': 'Вийти з профілю',
        'nav.exit_vault': 'Вийти з vault',
        'nav.export': 'Експорт',
        'nav.explorer': 'Навігація по сховищу',
        'nav.tools': 'Інструменти панелі',

        // ---------------------------------------------------------------------
        // 2. LOGIN & REGISTER
        // ---------------------------------------------------------------------
        'login.title': 'Вхід',
        'login.submit': 'Увійти',
        'login.identity_ph': 'email/username',
        'login.identity_aria': 'Email або username',
        'login.password_ph': 'пароль',
        'login.password_aria': 'Пароль',

        'register.title': 'Реєстрація',
        'register.submit': 'Зареєструватися',
        'register.username_ph': 'username',
        'register.email_ph': 'email',
        'register.password_ph': 'пароль',
        'register.password_repeat_ph': 'повторіть пароль',

        // ---------------------------------------------------------------------
        // 3. SETTINGS & DELETE
        // ---------------------------------------------------------------------
        'settings.title': 'Налаштування',
        'settings.change_password': 'змінити пароль',
        'settings.change_email': 'змінити email',
        'settings.change_username': 'змінити username',
        'settings.section_account': 'Акаунт',
        'settings.section_password': 'Пароль',
        'settings.new_password_ph': 'новий пароль',
        'settings.repeat_password_ph': 'повторіть новий пароль',
        'settings.delete_account': 'Видалити Акаунт',

        'account.delete_title': 'Видалити Акаунт',
        'account.delete_hint': 'Введіть "delete" для підтвердження видалення',
        'account.delete_placeholder': 'Введіть "delete"',
        'account.confirm': 'Підтвердити',
        'account.rule_1': 'Усі глави, файли лору та історія чатів будуть видалені назавжди.',
        'account.rule_2': 'Доступ до локальних сховищ та налаштувань буде анульовано.',
        'account.rule_3': 'Ця дія незворотна і не може бути скасована.',

        // ---------------------------------------------------------------------
        // 4. VAULTS & STORAGE
        // ---------------------------------------------------------------------
        'vaults.create_title': 'Створити нове сховище',
        'vaults.create_desc': 'Створити новий Stheno vault у локальній папці.',
        'vaults.create_btn': 'Створити',
        'vaults.open_title': 'Відкрити папку як vault',
        'vaults.open_desc': 'Обрати існуючу папку з Markdown-файлами.',
        'vaults.open_btn': 'Відкрити',

        'storage.disk_tooltip': 'Переглянути статистику диска',
        'storage.title': 'Статистика сховищ',
        'storage.th_vault': 'Сховище',
        'storage.th_files': 'Файлів',
        'storage.th_size': 'Розмір',
        'storage.th_modified': 'Змінено',

        // ---------------------------------------------------------------------
        // 5. WORKSPACE & TOOLS
        // ---------------------------------------------------------------------
        'lore.new_file': 'Створити новий файл лору',
        'lore.new_folder': 'Створити нову папку',
        'lore.toggle_all': 'Згорнути / розгорнути',
        'tree.add_chapter': 'Створити нову главу',
        'tree.add_chapter_file': 'Створити файл глави',
        'tree.deselect': 'Закрити документ',

        'param.model': 'Модель',
        'param.lang': 'Мова генерації',
        'param.style': 'Стиль',
        'param.tone': 'Тон',
        'param.view': 'Ракурс',
        'param.temperature': 'Температура',
        'param.thinking': 'Мислення',

        'stheno.new_chat': 'Новий',
        'stheno.history_title': 'Історія',
        'stheno.history_aria': 'Історія чатів',

        'empty.chapters_title': 'Створіть Новий Файл',
        'empty.chapters_btn': 'Створити новий файл',
        'empty.lore_btn': 'Створити власноруч',
        'empty.lore_text': 'Створити Власноруч',

        'prompt.placeholder': 'Почніть вводити промпт...',
        'params.apikey_placeholder': 'API ключ',
        'params.agenda_placeholder': 'Agenda',

        'ctx.rename': 'Перейменувати',
        'ctx.canonize': 'До канону',
        'ctx.uncanonize': 'Прибрати з канону',
        'ctx.copy': 'Копіювати',
        'ctx.delete': 'Видалити',
        'ctx.edit': 'Редагувати',
        'ctx.regenerate': 'Перегенерувати',
        'chat.you': 'Ви',
        'chat.thinking': 'Думає',
        'chat.send': 'Надіслати',
        'status.generating': 'Генерація...',
        'status.loading': 'Завантаження Stheno Core...',
        'status.stop': 'Зупинити',
        'common.cancel': 'Скасувати',
        'modal.sure': 'Ви впевнені?',

        // ---------------------------------------------------------------------
        // 6. TOASTS & MODALS
        // ---------------------------------------------------------------------
        'toast.error': 'Помилка',
        'toast.success': 'Успіх',
        'toast.warning': 'Увага',
        'toast.info': 'Інформація',
        'toast.gen_complete': 'Генерацію успішно завершено.',
        'toast.file_updated': 'Файл успішно оновлено.',
        'val.pwd_mismatch': 'Паролі не збігаються. Будь ласка, перевірте ввід.',
        'modal.rename_title': 'Перейменувати',
        'modal.new_folder_title': 'Створити папку',
        'modal.name_placeholder': 'Введіть назву...',
        'toast.vault_deleted': 'Сховище видалено.',
        'toast.renamed': 'Успішно перейменовано.',
        'toast.copied': 'Копію файлу створено.',
        'toast.deleted': 'Елемент видалено.',
        'toast.canonized': 'Статус канону змінено.',
        'toast.created': 'Успішно створено.',
        'toast.settings_saved': 'Налаштування збережено.',
        'toast.vault_created': 'Сховище створено.',
        'toast.vault_renamed': 'Сховище перейменовано.',
        'toast.vault_imported': 'Сховище імпортовано.',
        'toast.gen_stopped': 'Генерацію зупинено.',
        'vaults.empty': 'Сховищ ще немає. Створіть перше!',
        'modal.new_vault_title': 'Створити сховище',
        'params.remember_key': 'Запам’ятати API ключ',

        // ---------------------------------------------------------------------
        // 7. ERROR IDS
        // ---------------------------------------------------------------------
        'err.generation_failed': 'Помилка генерації.',
        'err.1001': 'Поле запиту не може бути порожнім.',
        'err.1002': 'Спочатку оберіть цільовий файл.',
        'err.1003': 'У файлі не знайдено маркерів фокуса (==...== або > [!FOCUS]).',
        'err.1004': 'API ключ відсутній або недійсний. Перевірте ключ на правій панелі.',
        'err.1005': 'Ресурс зайнятий активною генерацією.',
        'err.1006': 'Елемент із такою назвою вже існує.',
        'err.1007': 'Назва не може бути порожньою.',
        'err.1008': 'Перевищено ліміт дискового простору.',
        'err.1009': 'Сервіс Gemini тимчасово недоступний або вийшов час очікування.',
        'err.1010': 'Об’єкт не знайдено.',
        'err.1011': 'Неможливо перемістити сюди.',
        'err.1012': 'Ця дія підтримується лише для файлів.',
        'err.1013': 'Некоректний режим або метадані файлу.',
        'err.1014': 'Доступ до цього шляху заборонено.',
        'err.1015': 'Перевищено ліміт запитів Gemini API. Зачекайте трохи та спробуйте знову.',
        'err.1016': 'Генерацію заблоковано фільтром безпеки моделі.',
        'err.1017': 'Обрана модель недоступна. Оберіть іншу модель праворуч.',
        'err.1018': 'Помилка генерації. Деталі у логах сервера.',
        'err.1019': 'Не обрано модель для генерації.',
        'err.1020': 'Ім’я користувача має містити щонайменше 2 символи.',
        'err.1021': 'Некоректний email.',
        'err.1022': 'Пароль має містити щонайменше 4 символи.',
        'err.1023': 'Введіть логін/email та пароль.',
        'err.1024': 'Невірний логін або пароль.',
        'err.1025': 'Введіть "delete" для підтвердження.',
        'err.1026': 'Потрібна авторизація.',
        'err.1027': 'Доступ до цього сховища заборонено.',
        'err.1028': 'Ім’я користувача не повинно містити "@".'
      }
    },

    ru: {
      name: 'Русский',
      enabled: true,
      dict: {
        // ---------------------------------------------------------------------
        // 1. COMMON & NAV
        // ---------------------------------------------------------------------
        'nav.back': 'Назад',
        'common.save': 'Сохранить',
        'common.close': 'Закрыть',
        'common.delete': 'Удалить',
        'common.help': 'Помощь',
        'theme.dark': 'Тема: Тёмная',
        'theme.light': 'Тема: Светлая',
        'nav.main_menu': 'Главное меню',
        'nav.login': 'Вход',
        'nav.register': 'Регистрация',
        'nav.settings': 'Настройки',
        'nav.logout': 'Выйти из профиля',
        'nav.exit_vault': 'Выйти из vault',
        'nav.export': 'Экспорт',
        'nav.explorer': 'Навигация по хранилищу',
        'nav.tools': 'Инструменты панели',

        // ---------------------------------------------------------------------
        // 2. LOGIN & REGISTER
        // ---------------------------------------------------------------------
        'login.title': 'Вход',
        'login.submit': 'Войти',
        'login.identity_ph': 'email/username',
        'login.identity_aria': 'Email или username',
        'login.password_ph': 'пароль',
        'login.password_aria': 'Пароль',

        'register.title': 'Регистрация',
        'register.submit': 'Зарегистрироваться',
        'register.username_ph': 'username',
        'register.email_ph': 'email',
        'register.password_ph': 'пароль',
        'register.password_repeat_ph': 'повторите пароль',

        // ---------------------------------------------------------------------
        // 3. SETTINGS & DELETE
        // ---------------------------------------------------------------------
        'settings.title': 'Настройки',
        'settings.change_password': 'изменить пароль',
        'settings.change_email': 'изменить email',
        'settings.change_username': 'изменить username',
        'settings.section_account': 'Аккаунт',
        'settings.section_password': 'Пароль',
        'settings.new_password_ph': 'новый пароль',
        'settings.repeat_password_ph': 'повторите новый пароль',
        'settings.delete_account': 'Удалить Аккаунт',

        'account.delete_title': 'Удалить Аккаунт',
        'account.delete_hint': 'Введите "delete" для подтверждения удаления',
        'account.delete_placeholder': 'Введите "delete"',
        'account.confirm': 'Подтвердить',
        'account.rule_1': 'Все главы, файлы лора и история чатов будут удалены навсегда.',
        'account.rule_2': 'Доступ к локальным хранилищам и настройкам будет аннулирован.',
        'account.rule_3': 'Это действие необратимо и не может быть отменено.',

        // ---------------------------------------------------------------------
        // 4. VAULTS & STORAGE
        // ---------------------------------------------------------------------
        'vaults.create_title': 'Создать новое хранилище',
        'vaults.create_desc': 'Создать новый Stheno vault в локальной папке.',
        'vaults.create_btn': 'Создать',
        'vaults.open_title': 'Открыть папку как vault',
        'vaults.open_desc': 'Выбрать существующую папку с Markdown-файлами.',
        'vaults.open_btn': 'Открыть',

        'storage.disk_tooltip': 'Посмотреть статистику диска',
        'storage.title': 'Статистика хранилищ',
        'storage.th_vault': 'Хранилище',
        'storage.th_files': 'Файлов',
        'storage.th_size': 'Размер',
        'storage.th_modified': 'Изменено',

        // ---------------------------------------------------------------------
        // 5. WORKSPACE & TOOLS
        // ---------------------------------------------------------------------
        'lore.new_file': 'Создать новый файл лора',
        'lore.new_folder': 'Создать новую папку',
        'lore.toggle_all': 'Свернуть / развернуть',
        'tree.add_chapter': 'Создать новую главу',
        'tree.add_chapter_file': 'Создать файл главы',
        'tree.deselect': 'Закрыть документ',

        'param.model': 'Модель',
        'param.lang': 'Язык генерации',
        'param.style': 'Стиль',
        'param.tone': 'Тон',
        'param.view': 'Ракурс',
        'param.temperature': 'Температура',
        'param.thinking': 'Мышление',

        'stheno.new_chat': 'Новый',
        'stheno.history_title': 'История',
        'stheno.history_aria': 'История чатов',

        'empty.chapters_title': 'Создайте Новый Файл',
        'empty.chapters_btn': 'Создать новый файл',
        'empty.lore_btn': 'Создать вручную',
        'empty.lore_text': 'Создать Вручную',

        'prompt.placeholder': 'Начните вводить промпт...',
        'params.apikey_placeholder': 'API ключ',
        'params.agenda_placeholder': 'Agenda',

        'ctx.rename': 'Переименовать',
        'ctx.canonize': 'В канон',
        'ctx.uncanonize': 'Убрать из канона',
        'ctx.copy': 'Копировать',
        'ctx.delete': 'Удалить',
        'ctx.edit': 'Редактировать',
        'ctx.regenerate': 'Перегенерировать',
        'chat.you': 'Вы',
        'chat.thinking': 'Думает',
        'chat.send': 'Отправить',
        'status.generating': 'Генерация...',
        'status.loading': 'Загрузка Stheno Core...',
        'status.stop': 'Остановить',
        'common.cancel': 'Отмена',
        'modal.sure': 'Вы уверены?',

        // ---------------------------------------------------------------------
        // 6. TOASTS & MODALS
        // ---------------------------------------------------------------------
        'toast.error': 'Ошибка',
        'toast.success': 'Успех',
        'toast.warning': 'Внимание',
        'toast.info': 'Информация',
        'toast.gen_complete': 'Генерация успешно завершена.',
        'toast.file_updated': 'Файл успешно обновлён.',
        'val.pwd_mismatch': 'Пароли не совпадают. Пожалуйста, проверьте ввод.',
        'modal.rename_title': 'Переименовать',
        'modal.new_folder_title': 'Создать папку',
        'modal.name_placeholder': 'Введите название...',
        'toast.vault_deleted': 'Хранилище удалено.',
        'toast.renamed': 'Успешно переименовано.',
        'toast.copied': 'Копия файла создана.',
        'toast.deleted': 'Элемент удалён.',
        'toast.canonized': 'Статус канона изменён.',
        'toast.created': 'Успешно создано.',
        'toast.settings_saved': 'Настройки сохранены.',
        'toast.vault_created': 'Хранилище создано.',
        'toast.vault_renamed': 'Хранилище переименовано.',
        'toast.vault_imported': 'Хранилище импортировано.',
        'toast.gen_stopped': 'Генерация остановлена.',
        'vaults.empty': 'Хранилищ пока нет. Создайте первое!',
        'modal.new_vault_title': 'Создать хранилище',
        'params.remember_key': 'Запомнить API ключ',

        // ---------------------------------------------------------------------
        // 7. ERROR IDS
        // ---------------------------------------------------------------------
        'err.generation_failed': 'Ошибка генерации.',
        'err.1001': 'Поле запроса не может быть пустым.',
        'err.1002': 'Сначала выберите целевой файл.',
        'err.1003': 'В файле не найдены маркеры фокуса (==...== или > [!FOCUS]).',
        'err.1004': 'API ключ отсутствует или недействителен. Проверьте ключ на правой панели.',
        'err.1005': 'Ресурс занят активной генерацией.',
        'err.1006': 'Элемент с таким названием уже существует.',
        'err.1007': 'Название не может быть пустым.',
        'err.1008': 'Превышен лимит дискового пространства.',
        'err.1009': 'Сервис Gemini временно недоступен или истекло время ожидания.',
        'err.1010': 'Объект не найден.',
        'err.1011': 'Невозможно переместить элемент сюда.',
        'err.1012': 'Это действие поддерживается только для файлов.',
        'err.1013': 'Некорректный режим или метаданные файла.',
        'err.1014': 'Доступ к этому пути запрещён.',
        'err.1015': 'Превышен лимит запросов Gemini API. Подождите немного и попробуйте снова.',
        'err.1016': 'Генерация заблокирована фильтром безопасности модели.',
        'err.1017': 'Выбранная модель недоступна. Выберите другую модель справа.',
        'err.1018': 'Ошибка генерации. Подробности в логах сервера.',
        'err.1019': 'Не выбрана модель для генерации.',
        'err.1020': 'Имя пользователя должно содержать минимум 2 символа.',
        'err.1021': 'Некорректный email.',
        'err.1022': 'Пароль должен содержать минимум 4 символа.',
        'err.1023': 'Введите логин/email и пароль.',
        'err.1024': 'Неверный логин или пароль.',
        'err.1025': 'Введите "delete" для подтверждения.',
        'err.1026': 'Требуется авторизация.',
        'err.1027': 'Доступ к этому хранилищу запрещён.',
        'err.1028': 'Имя пользователя не должно содержать "@".'
      }
    }
  };

  /** Returns an array of all active languages available in the app */
  window.getAvailableLanguages = () => {
    return Object.entries(STHENO_LANGUAGES)
      .filter(([_, lang]) => lang.enabled)
      .map(([code, lang]) => ({ code, name: lang.name }));
  };

  /** A utility for obtaining translations on the fly within JS scripts */
  window.t = (key) => { // тости створюються у пам'яті тому атрибути юзати не вийде
    const langCode = localStorage.getItem('stheno_lang') || 'en';
    const activeEntry = STHENO_LANGUAGES[langCode] || STHENO_LANGUAGES.en;
    return activeEntry.dict[key] || key;
  };

  /** Applies the specified language to all elements with data-i18n attributes and saves it to localStorage */
  window.setAppLanguage = (langCode) => {
    const activeEntry = STHENO_LANGUAGES[langCode] || STHENO_LANGUAGES.en;
    const currentCode = STHENO_LANGUAGES[langCode] && STHENO_LANGUAGES[langCode].enabled ? langCode : 'en';
    const dict = activeEntry.dict;

    try { localStorage.setItem('stheno_lang', currentCode); } catch (_) {}

    // 1. Text content
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      if (dict[key]) el.textContent = dict[key];
    });

    // 2. Placeholders
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (dict[key]) el.setAttribute('placeholder', dict[key]);
    });

    // 3. ARIA Acces
    document.querySelectorAll('[data-i18n-aria]').forEach(el => {
      const key = el.getAttribute('data-i18n-aria');
      if (dict[key]) el.setAttribute('aria-label', dict[key]);
    });

    // 4. Title tooltip
    document.querySelectorAll('[data-i18n-title]').forEach(el => {
      const key = el.getAttribute('data-i18n-title');
      if (dict[key]) el.setAttribute('title', dict[key]);
    });

    /** Dispatches an event to notify subscribers (e. footer) about the language change */
    document.dispatchEvent(new CustomEvent('stheno:lang-changed', { detail: { code: currentCode, name: activeEntry.name }}));
  };

  /** Initializes and applies the saved or default language when the DOM is fully loaded */
  document.addEventListener('DOMContentLoaded', () => {
    const saved = localStorage.getItem('stheno_lang') || 'en';
    window.setAppLanguage(saved);
  });
})();