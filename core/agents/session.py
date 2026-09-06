# core/agents/session.py
import json
import os
import sys
from datetime import datetime, timezone
from typing import Optional
from . import gemini_client


class AgentSession:
    def __init__(self, agent_key: str, system_instructions: str, project_path: str, max_history_turns: int = 4):
        self.agent_key = agent_key
        self.system_instructions = system_instructions
        self.project_path = project_path
        self.turns: list[dict] = []
        self.session_start = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        self.max_history_turns = max_history_turns

    def send(self, user_message: str, api_key: str, model_path: str,
             temperature: float = None, top_p: float = None,
             settings_snapshot: dict = None, mock_mode: bool = False,
             console=None) -> str:

        history_for_api = self.turns[-self.max_history_turns:] if self.max_history_turns else self.turns

        result_text = gemini_client.call_agent(
            self.agent_key, self.system_instructions, user_message, api_key, model_path,
            project_path=self.project_path, temperature=temperature, top_p=top_p,
            settings_snapshot=settings_snapshot, mock_mode=mock_mode, history_turns=history_for_api,
            console=console,
        )
        self.turns.append({"role": "user", "text": user_message})
        self.turns.append({"role": "model", "text": result_text})
        self._persist()
        return result_text

    def reset(self):
        self.turns = []

    def _persist(self):
        if not self.project_path: return
        session_dir = os.path.join(self.project_path, "logs", "sessions")
        os.makedirs(session_dir, exist_ok=True)
        filepath = os.path.join(session_dir, f"{self.agent_key}_{self.session_start}.jsonl")
        try:
            with open(filepath, "w", encoding="utf-8") as f:
                for turn in self.turns:
                    f.write(json.dumps(turn, ensure_ascii=False) + "\n")
        except Exception as e:
            print(f"[Warning] Failed to write session to disk: {e}", file=sys.stderr)