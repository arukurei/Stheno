"""
Иерархия типизированных исключений Stheno.
Короткие числовые error_id (1001+) используются на фронтенде для перевода
частых ошибок и лаконичных технических кодов без дублирования текстов на сервере.
"""

from typing import Any


class SthenoError(Exception):
    """Базовое исключение для всех ошибок бизнес-логики Stheno."""

    def __init__(
        self,
        message: str,
        status_code: int = 500,
        details: dict[str, Any] | None = None,
        code: int | None = None
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.details = details or {}
        self.code = code

    def to_dict(self) -> dict[str, Any]:
        """Сериализует ошибку в JSON-совместимый словарь для API и CLI."""
        return {
            "error_type": self.__class__.__name__,
            "error_id": self.code,
            "message": self.message,
            "status_code": self.status_code,
            "details": self.details,
        }


#region red ОШИБКИ ВХОДНЫХ ДАННЫХ И ВАЛИДАЦИИ (400)

class ValidationError(SthenoError):
    """Базовый класс для ошибок синтаксической и семантической валидации."""
    def __init__(
        self,
        message: str,
        details: dict[str, Any] | None = None,
        code: int | None = None
    ) -> None:
        super().__init__(message=message, status_code=400, details=details, code=code)


class EmptyUserTextError(ValidationError):
    """Поле пользовательского запроса (тело input-файла) пустое."""
    def __init__(self, message: str = "Поле задачи не может быть пустым.") -> None:
        super().__init__(message=message, code=1001)


class UnknownModeError(ValidationError):
    """Запрошенный режим отсутствует в реестре prompts.yaml."""
    def __init__(self, mode: str) -> None:
        super().__init__(
            message=f"Режим '{mode}' не зарегистрирован в системе.",
            details={"mode": mode},
            code=1013
        )


class CurrentRequiredError(ValidationError):
    """Режим требует обязательного указания существующего файла в current."""
    def __init__(self, mode: str) -> None:
        super().__init__(
            message=f"Режим '{mode}' требует обязательного указания целевого файла в поле 'current'.",
            details={"mode": mode},
            code=1002
        )


class FocusMarkersNotFoundError(ValidationError):
    """В целевом файле не найдены ожидаемые маркеры фокуса."""
    def __init__(self, file_path: str, expected_marker: str) -> None:
        super().__init__(
            message=f"В файле '{file_path}' не найдены маркеры фокуса: {expected_marker}",
            details={"file_path": file_path, "expected_marker": expected_marker},
            code=1003
        )


class InvalidFrontmatterError(ValidationError):
    """Ошибка синтаксиса YAML-разметки во frontmatter."""
    def __init__(self, file_path: str, yaml_error: str) -> None:
        super().__init__(
            message=f"Ошибка разметки YAML во frontmatter файла '{file_path}': {yaml_error}",
            details={"file_path": file_path, "yaml_error": yaml_error},
            code=1013
        )


class PathTraversalSecurityError(ValidationError):
    """Попытка обращения к файлу за пределами рабочей директории хранилища."""
    def __init__(self, requested_path: str) -> None:
        super().__init__(
            message=f"Запрещен доступ к пути вне хранилища: '{requested_path}'",
            details={"requested_path": requested_path},
            code=1014
        )

#endregion red


#region mauve ОШИБКИ СОСТОЯНИЯ И РЕСУРСОВ (404, 409, 413)

class ResourceStateError(SthenoError):
    """Базовый класс для конфликтов состояния файловой системы и блокировок."""
    pass


class ResourceLockedError(ResourceStateError):
    """Целевой ресурс (файл, папка или чат) занят параллельной генерацией."""
    def __init__(self, target_key: str, lock_type: str) -> None:
        super().__init__(
            message="Ресурс в данный момент заблокирован активной задачей генерации.",
            status_code=409,
            details={"target_key": target_key, "lock_type": lock_type},
            code=1005
        )


class NameCollisionError(ResourceStateError):
    """Сущность с таким именем уже существует (защита перезаписи)."""
    def __init__(self, entity_name: str, existing_path: str) -> None:
        super().__init__(
            message=f"Сущность с именем '{entity_name}' уже существует.",
            status_code=409,
            details={"entity_name": entity_name, "existing_path": existing_path},
            code=1006
        )


class DraftNotFoundError(ResourceStateError):
    """Запрошенный черновик не найден по переданному ID."""
    def __init__(self, draft_id: int) -> None:
        super().__init__(
            message=f"Черновик с ID {draft_id} не найден в хранилище.",
            status_code=404,
            details={"draft_id": draft_id},
            code=1010
        )


class StorageLimitExceededError(ResourceStateError):
    """Превышена квота дискового пространства аккаунта (10 МБ)."""
    def __init__(self, current_size_bytes: int, limit_bytes: int) -> None:
        super().__init__(
            message="Превышен лимит дискового пространства аккаунта (10 МБ).",
            status_code=413,
            details={"current_size_bytes": current_size_bytes, "limit_bytes": limit_bytes},
            code=1008
        )

#endregion mauve


#region green ОШИБКИ АВТОРИЗАЦИИ И ДОСТУПА (400, 401, 403)

class AuthError(SthenoError):
    """Базовый класс для ошибок аутентификации и проверки прав."""
    pass


class ApiKeyMissingError(AuthError):
    """Ключ Gemini API не настроен для данного vault'а."""
    def __init__(self) -> None:
        super().__init__(
            message="Gemini API-ключ не задан. Настройте ключ через /key или окружение.",
            status_code=400,
            code=1004
        )


class ApiKeyInvalidError(AuthError):
    """Ключ Gemini API не прошел авторизацию на сервере Google."""
    def __init__(self, provider_message: str) -> None:
        super().__init__(
            message=f"Gemini API-ключ недействителен: {provider_message}",
            status_code=401,
            details={"provider_message": provider_message},
            code=1004
        )


class NotAuthenticatedError(AuthError):
    """Пользователь не выполнил вход в систему (для будущего веб-API)."""
    def __init__(self) -> None:
        super().__init__(message="Требуется авторизация.", status_code=401)


class VaultAccessDeniedError(AuthError):
    """У пользователя нет прав на доступ к указанному vault'у."""
    def __init__(self, vault_id: str) -> None:
        super().__init__(
            message="Доступ к данному хранилищу запрещен.",
            status_code=403,
            details={"vault_id": vault_id}
        )

#endregion green


#region blue ОШИБКИ ПРОВАЙДЕРА И СЕТИ (502, 503, 504)

class ProviderGatewayError(SthenoError):
    """Базовый класс для ошибок взаимодействия с внешним AI API (Google Gemini)."""
    pass


class GeminiRetryableError(ProviderGatewayError):
    """Сервис Google перегружен (503/UNAVAILABLE) после исчерпания всех ретраев."""
    def __init__(self, attempts: int, last_error: str) -> None:
        super().__init__(
            message=f"Сервис Gemini временно недоступен после {attempts} попыток.",
            status_code=503,
            details={"attempts": attempts, "last_error": last_error},
            code=1009
        )


class GeminiFatalError(ProviderGatewayError):
    """Невосстановимая ошибка запроса к Gemini (неверные параметры, лимит токенов)."""
    def __init__(self, error_message: str) -> None:
        super().__init__(
            message=f"Ошибка генерации Gemini: {error_message}",
            status_code=502,
            details={"error_message": error_message},
            code=1018
        )


class GeminiTimeoutError(ProviderGatewayError):
    """Превышено максимальное время ожидания ответа от модели."""
    def __init__(self, timeout_seconds: int = 300) -> None:
        super().__init__(
            message=f"Превышен таймаут ответа от Gemini ({timeout_seconds} сек / 5 мин).",
            status_code=504,
            details={"timeout_seconds": timeout_seconds},
            code=1009
        )


class GeminiQuotaError(ProviderGatewayError):
    """Превышен лимит запросов или квота Gemini API (429 RESOURCE_EXHAUSTED)."""
    def __init__(self, provider_message: str) -> None:
        super().__init__(
            message=f"Превышен лимит запросов Gemini API: {provider_message}",
            status_code=429,
            details={"provider_message": provider_message},
            code=1015
        )


class GeminiSafetyBlockedError(ProviderGatewayError):
    """Ответ модели заблокирован фильтром безопасности или вернулся пустым."""
    def __init__(self, reason: str = "") -> None:
        super().__init__(
            message=f"Генерация заблокирована фильтром безопасности модели ({reason or 'empty response'}).",
            status_code=422,
            details={"reason": reason},
            code=1016
        )


class GeminiModelNotFoundError(ProviderGatewayError):
    """Выбранная модель недоступна или устарела для данного API-ключа (404 NOT_FOUND)."""
    def __init__(self, provider_message: str) -> None:
        super().__init__(
            message=f"Выбранная модель Gemini недоступна: {provider_message}",
            status_code=404,
            details={"provider_message": provider_message},
            code=1017
        )

#endregion blue