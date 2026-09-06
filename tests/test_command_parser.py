# tests/test_command_parser.py
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.commands import parser


def test_command_parsing():
    # Тест парсинга команды с позиционными аргументами и именованными параметрами
    cmd = '/write "Новая глава про Марту" tone="dark"'
    p = parser.parse(cmd)

    assert p.name == "write"
    assert "Новая глава про Марту" in p.positional
    assert p.kwargs["tone"] == "dark"

    # Тест парсинга параметров с кириллическими ключами
    cmd_cyrillic = '/lore улика="старое письмо" автор="Марта"'
    p_cyr = parser.parse(cmd_cyrillic)

    assert p_cyr.name == "lore"
    assert p_cyr.kwargs["улика"] == "старое письмо"
    assert p_cyr.kwargs["автор"] == "Марта"


if __name__ == "__main__":
    test_command_parsing()
    print("test_command_parser.py: PASSED")