# app/theme.py

ASCII_LOGO = r"""
██╗    ██╗██████╗ ██╗████████╗███████╗██████╗ ███████╗
██║    ██║██╔══██╗██║╚══██╔══╝██╔════╝██╔══██╗██╔════╝
██║ █╗ ██║██████╔╝██║   ██║   █████╗  ██████╔╝███████╗
██║███╗██║██╔══██╗██║   ██║   ██╔══╝  ██╔══██╗╚════██║
╚███╔███╔╝██║  ██║██║   ██║   ███████╗██║  ██║███████║
 ╚══╝╚══╝ ╚═╝  ╚═╝╚═╝   ╚═╝   ╚══════╝╚═╝  ╚═╝╚══════╝
                     WRITERS' ROOM
"""

# ОДНО ОКНО: убрали три разных инструмента, теперь только Единый Кабинет
MENU_OPTIONS = [
    {"label": "Enter Workspace", "action": "workspace"},
    {"label": "Agent Panels", "action": "agent_panels"},
    {"label": "Settings", "action": "settings"},
    {"label": "Quit", "action": "quit"}
]

THEME = {
    "background": "#1e1e2e",
    "text": "#cdd6f4",
    "active": "#a6e3a1",
    "muted": "#7f849c",
    "error": "#f38ba8",
    "warning": "#f9e2af",
    "success": "#a6e3a1"
}