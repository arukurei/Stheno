# core/agents/api.py
import requests

def list_gemini_models(api_key: str):
    if not api_key: return []
    for version in ("v1", "v1beta"):
        url = f"https://generativelanguage.googleapis.com/{version}/models?key={api_key}"
        try:
            resp = requests.get(url, timeout=5)
            if resp.status_code == 200:
                data = resp.json()
                models = []
                for m in data.get("models", []):
                    if "generateContent" in m.get("supportedGenerationMethods", []):
                        short_name = m["name"].split("/")[-1]
                        models.append((f"{m.get('displayName', short_name)} ({version})", m["name"]))
                if models: return models
        except Exception: pass
    # Возвращаем пустой список вместо захардкоженных устаревших моделей
    return []