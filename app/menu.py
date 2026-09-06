# app/menu.py
from textual.app import App, ComposeResult
from textual.screen import Screen
from textual.widgets import Static, Input, Select
from textual.containers import Vertical, Horizontal
from textual.reactive import reactive

try:
    import copykitten
except ImportError:
    copykitten = None


def handle_input_clipboard_keys(screen: Screen, event) -> bool:
    if not isinstance(screen.focused, Input):
        return False
    if event.key == "ctrl+v":
        if copykitten:
            try:
                text = copykitten.paste().strip()
                if text:
                    inp = screen.focused
                    pos = inp.cursor_position
                    inp.value = inp.value[:pos] + text + inp.value[pos:]
                    inp.cursor_position = pos + len(text)
                return True
            except Exception:
                pass
        return True
    elif event.key == "ctrl+a":
        if screen.focused:
            screen.focused.value = ""
            return True
    return False


class SafeSelect(Select):
    BINDINGS = [
        ("enter", "show_overlay", "Show Overlay"),
        ("space", "show_overlay", "Show Overlay"),
        ("down", "dummy_action", "Dummy"),
        ("up", "dummy_action", "Dummy"),
        ("left", "dummy_action", "Dummy"),
        ("right", "dummy_action", "Dummy"),
    ]
    def action_dummy_action(self):
        pass


class MenuItem(Static):
    active = reactive(False)
    def __init__(self, label: str, **kwargs):
        super().__init__(**kwargs)
        self.label_text = label
    def render(self) -> str:
        if self.active:
            return f"▶  {self.label_text}  ◀"
        return f"   {self.label_text}   "
    def watch_active(self, active: bool) -> None:
        if active:
            self.add_class("active")
        else:
            self.remove_class("active")


class FocusableMenuItem(MenuItem):
    can_focus = True
    def on_focus(self) -> None:
        self.active = True
    def on_blur(self) -> None:
        self.active = False


class MainMenuScreen(Screen):
    def __init__(self, logo: str, options: list, version: str, on_select):
        super().__init__()
        self.logo_text = logo
        self.options = options
        self.version_text = version
        self.on_select_callback = on_select
        self.active_index = 0

    def compose(self) -> ComposeResult:
        with Vertical(id="app-container"):
            yield Static(self.logo_text, id="logo")
            with Vertical(id="menu-container"):
                for idx, opt in enumerate(self.options):
                    yield MenuItem(opt["label"], id=f"item_{idx}")
        yield Static(self.version_text, id="version-label")

    def on_mount(self) -> None:
        self.update_selection()

    def update_selection(self) -> None:
        for i in range(len(self.options)):
            try:
                self.query_one(f"#item_{i}", MenuItem).active = (i == self.active_index)
            except Exception:
                pass
        try:
            widget_y = 16 + (self.active_index * 3) + 1
            height = self.size.height
            target_scroll_y = max(0, widget_y - (height // 2))
            self.scroll_to(y=target_scroll_y, animate=False)
        except Exception:
            pass

    def on_key(self, event) -> None:
        if event.key == "up":
            if self.active_index > 0:
                self.active_index -= 1
                self.update_selection()
        elif event.key == "down":
            if self.active_index < len(self.options) - 1:
                self.active_index += 1
                self.update_selection()
        elif event.key == "enter":
            self.select_option()

    def on_click(self, event) -> None:
        if isinstance(event.widget, MenuItem):
            idx = int(event.widget.id.split("_")[1])
            self.active_index = idx
            self.update_selection()
            self.select_option()

    def select_option(self) -> None:
        selected_option = self.options[self.active_index]
        self.on_select_callback(selected_option)


class UniversalApp(App):
    def __init__(self, logo: str, options: list, version: str, theme: dict, on_select):
        super().__init__()
        self.logo_text = logo
        self.options = options
        self.version_text = version
        self.custom_theme = theme
        self.on_select_callback = on_select

        self.CSS = f"""
        * {{ scrollbar-size: 0 0 !important; }}
        Screen {{ background: {theme['background']}; align: center middle; overflow-y: auto !important; }}
        #app-container {{ align: center middle; width: 72; height: auto; overflow: hidden; }}
        #logo {{ background: {theme['background']}; color: {theme['text']}; width: 72; height: 16; content-align: center middle; margin-bottom: 1; }}
        #menu-container {{ align: center middle; width: 100%; height: auto; overflow: hidden; }}
        MenuItem {{ text-align: center; color: {theme['text']}; background: {theme['background']}; border: solid {theme['text']}; height: 3; margin-bottom: 0; width: 32; content-align: center middle; }}
        MenuItem:focus, MenuItem.active {{ color: {theme['active']}; background: {theme['background']}; border: solid {theme['active']}; }}
        MenuItem:hover {{ color: {theme['active']}; background: {theme['background']}; border: solid {theme['active']}; }}
        #version-label {{ dock: bottom; width: auto; margin-left: 3; margin-bottom: 1; color: {theme['muted']}; }}
        #form-container {{ width: 76; height: auto; background: {theme['background']}; border: solid {theme['muted']}; padding: 1 2; margin: 0; align: center middle; border-title-align: center; border-title-color: {theme['active']}; }}
        .form-label {{ color: {theme['text']}; margin-top: 0; text-style: bold; }}
        Input {{ background: {theme['background']}; color: {theme['text']}; border: solid {theme['muted']}; margin-top: 0; margin-bottom: 0; width: 100%; height: 3; }}
        Input:focus {{ border: solid {theme['active']}; }}
        .model-select-row {{ height: 3; width: 100%; margin-top: 0; margin-bottom: 1; align: center middle; }}
        #gemini_model {{ width: 51; margin: 0; background: {theme['background']}; color: {theme['text']}; border: solid {theme['muted']}; height: 3; }}
        #gemini_model:focus {{ border: solid {theme['active']}; }}
        SelectCurrent {{ background: {theme['background']}; color: {theme['text']}; border: none; }}
        SelectCurrent:focus {{ color: {theme['active']}; }}
        #btn_fetch_models {{ width: 17; height: 3; margin-left: 2; margin-top: 0; margin-bottom: 0; }}
        .buttons-row {{ height: 3; width: 100%; align: center middle; margin-top: 1; }}
        .buttons-row MenuItem {{ width: 22; margin: 0; }}
        .buttons-row MenuItem:first-child {{ margin-right: 11; }}
        """

    def on_mount(self) -> None:
        screen = MainMenuScreen(self.logo_text, self.options, self.version_text, lambda opt: self.on_select_callback(self, opt))
        self.push_screen(screen)