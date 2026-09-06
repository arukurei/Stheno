# app/settings_screen.py
from textual.screen import Screen
from textual.widgets import Static, Input
from textual.containers import Vertical, Horizontal

from app.menu import SafeSelect, FocusableMenuItem, handle_input_clipboard_keys
import app.config as config

class SettingsScreen(Screen):
    default_focus = "#project_path"

    def compose(self):
        cfg = config.load_config()
        with Vertical(id="form-container"):
            yield Static("Project Folder Path:", classes="form-label")
            yield Input(value=cfg.get("project_path", ""), placeholder="/path/to/project", id="project_path")
            yield Static("Gemini API Key:", classes="form-label")
            yield Input(value=cfg.get("gemini_api_key", ""), placeholder="AIzaSy...", id="gemini_key", password=True)
            yield Static("Gemini Model:", classes="form-label")
            with Horizontal(classes="model-select-row"):
                yield SafeSelect([], id="gemini_model", prompt="Select a model...")
                yield FocusableMenuItem("Fetch", id="btn_fetch_models")

            yield Static("", id="settings_status")
            with Horizontal(classes="buttons-row"):
                yield FocusableMenuItem("Go Back", id="settings_back")
                yield FocusableMenuItem("Save", id="save_settings")

    def on_mount(self) -> None:
        self.query_one("#form-container").border_title = "Settings"
        cfg = config.load_config()
        saved_model = cfg.get("gemini_model", "")
        if saved_model:
            select_widget = self.query_one("#gemini_model", SafeSelect)
            select_widget.set_options([(saved_model, saved_model)])
            select_widget.value = saved_model

    def on_key(self, event) -> None:
        if handle_input_clipboard_keys(self, event):
            event.prevent_default()
            return
        try:
            gemini_model = self.query_one("#gemini_model", SafeSelect)
            if gemini_model.expanded: return
        except Exception: pass

        focused_id = self.focused.id if self.focused else None
        if event.key == "up":
            if focused_id == "gemini_key": self.query_one("#project_path").focus()
            elif focused_id == "gemini_model": self.query_one("#gemini_key").focus()
            elif focused_id == "btn_fetch_models": self.query_one("#gemini_key").focus()
            elif focused_id == "save_settings": self.query_one("#gemini_model").focus()
            elif focused_id == "settings_back": self.query_one("#gemini_model").focus()
            else: self.focus_previous()
            event.prevent_default()
        elif event.key == "down":
            if focused_id == "project_path": self.query_one("#gemini_key").focus()
            elif focused_id == "gemini_key": self.query_one("#gemini_model").focus()
            elif focused_id == "gemini_model": self.query_one("#save_settings").focus()
            elif focused_id == "btn_fetch_models": self.query_one("#save_settings").focus()
            else: self.focus_next()
            event.prevent_default()
        elif event.key == "left":
            if focused_id == "btn_fetch_models": self.query_one("#gemini_model").focus()
            elif focused_id == "save_settings": self.query_one("#settings_back").focus()
            event.prevent_default()
        elif event.key == "right":
            if focused_id == "gemini_model": self.query_one("#btn_fetch_models").focus()
            elif focused_id == "settings_back": self.query_one("#save_settings").focus()
            event.prevent_default()
        elif event.key == "enter":
            if focused_id == "gemini_model": pass
            elif focused_id == "save_settings": self.save_and_close()
            elif focused_id == "settings_back": self.app.pop_screen()
            elif focused_id == "btn_fetch_models": self.fetch_and_populate_models()
        elif event.key == "escape":
            self.app.pop_screen()

    def on_click(self, event) -> None:
        if isinstance(event.widget, FocusableMenuItem):
            if event.widget.id == "save_settings": self.save_and_close()
            elif event.widget.id == "settings_back": self.app.pop_screen()
            elif event.widget.id == "btn_fetch_models": self.fetch_and_populate_models()

    def fetch_and_populate_models(self):
        key = self.query_one("#gemini_key", Input).value.strip()
        status_label = self.query_one("#settings_status", Static)
        if not key:
            status_label.update("[#f38ba8]Please enter an API Key first![/#f38ba8]")
            return
        status_label.update("[#f9e2af]Fetching model list from Google...[/#f9e2af]")
        from core.agents import api
        models = api.list_gemini_models(key)
        if not models:
            status_label.update("[#f38ba8]Failed to fetch models. Check key or network.[/#f38ba8]")
            return
        select_widget = self.query_one("#gemini_model", SafeSelect)
        select_widget.set_options(models)
        if models: select_widget.value = models[0][1]
        status_label.update("[#a6e3a1]Models loaded successfully![/#a6e3a1]")

    def save_and_close(self):
        project_path = self.query_one("#project_path", Input).value.strip()
        gemini_key = self.query_one("#gemini_key", Input).value.strip()
        gemini_model = self.query_one("#gemini_model", SafeSelect).value
        status_label = self.query_one("#settings_status", Static)

        if not isinstance(gemini_model, str): gemini_model = ""
        if not project_path:
            status_label.update("[#f38ba8]Project path cannot be left empty![/#f38ba8]")
            return
        if gemini_key:
            if not gemini_key.startswith("AIzaSy"):
                status_label.update("[#f38ba8]Invalid key format (must start with AIzaSy)![/#f38ba8]")
                return

        cfg = config.load_config()
        cfg["project_path"] = project_path
        cfg["gemini_api_key"] = gemini_key
        cfg["gemini_model"] = gemini_model
        config.save_config(cfg)
        status_label.update("[#a6e3a1]Saved successfully![/#a6e3a1]")