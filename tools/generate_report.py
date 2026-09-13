import argparse
import json
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="Генерация читаемого отчета из логов Stheno")
    parser.add_argument("vault", nargs="?", default="",
                        help="Путь к хранилищу (опционально, иначе берется из настроек)")
    parser.add_argument("--version", help="Фильтровать логи по версии промпта (например, edit-v2)")
    args = parser.parse_args()

    # Попытка найти хранилище
    vault_path = Path(args.vault).expanduser().resolve() if args.vault else None

    # Если не передан явно, попробуем импортировать settings из соседней папки
    if not vault_path:
        try:
            sys.path.insert(0, str(Path(__file__).parent.parent / "code"))
            import settings
            vault_path = Path(settings.DEFAULT_VAULT_PATH).expanduser().resolve()
        except ImportError:
            vault_path = Path.cwd()

    log_file = vault_path / "logs" / "generation_log.jsonl"
    if not log_file.exists():
        print(f"Файл логов не найден: {log_file}")
        sys.exit(1)

    records = []
    with open(log_file, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                records.append(json.loads(line))
            except json.JSONDecodeError:
                pass

    if args.version:
        records = [r for r in records if r.get("prompt_version") == args.version]

    if not records:
        print("Нет подходящих записей для формирования отчета.")
        sys.exit(0)

    # Разворачиваем, чтобы новые генерации были сверху
    records.reverse()

    out_file = vault_path / "logs" / "report.md"

    with open(out_file, "w", encoding="utf-8") as f:
        f.write("# Отчет по генерациям\n\n")
        f.write(f"Сгенерирован: {records[0].get('timestamp', 'unknown')} | Всего записей: {len(records)}\n\n")

        for i, r in enumerate(records, 1):
            f.write(f"## [{i}] {r.get('timestamp')} | {r.get('mode')} ({r.get('prompt_version')})\n")
            f.write(
                f"- **Модель:** `{r.get('model')}` | **Температура:** `{r.get('temperature')}` | **Latency:** `{r.get('latency_ms')} ms`\n")
            if r.get("output_path"):
                f.write(f"- **Результат:** `{r.get('output_path')}`\n")
            f.write("\n")

            f.write("### User Request\n")
            f.write(f"```text\n{r.get('user_text', '')}\n```\n\n")

            if r.get("error"):
                f.write("### Error\n")
                f.write(f"```text\n{r.get('error')}\n```\n\n")
            else:
                f.write("### Response\n")
                f.write(f"```text\n{r.get('raw_response_text', '')}\n```\n\n")

            f.write("---\n\n")

    print(f"Отчет успешно сгенерирован: {out_file}")


if __name__ == "__main__":
    main()