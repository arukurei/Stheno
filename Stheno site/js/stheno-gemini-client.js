/**
 * STHENO GEMINI API CLIENT (BYOK Engine)
 */
(() => {
  const GEMINI_API_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
  const STORAGE_KEY = 'stheno_gemini_api_key';

  /** Читає збережений користувачем API-ключ */
  const getApiKey = () => sessionStorage.getItem(STORAGE_KEY) || '';

  /** Зберігає API-ключ у сесії поточної вкладки */
  const setApiKey = (key) => {
    const trimmed = (key || '').trim();
    if (trimmed) { sessionStorage.setItem(STORAGE_KEY, trimmed); }
    else { sessionStorage.removeItem(STORAGE_KEY); }
  };

  /**
   * Виконує асинхронний POST-запит до Google Gemini REST API
   * @param {Object} options
   * @param {string} options.model - Ідентифікатор моделі (напр. gemini-1.5-flash)
   * @param {string} options.prompt - Текст активного завдання/репліки
   * @param {string} [options.systemInstruction] - Системний промпт режиму
   * @param {Array} [options.history] - Масив історії чату в форматі Gemini
   * @param {number} [options.temperature=1.0] - Температура генерації
   * @returns {Promise<string>}
   */
  const callGemini = async ({
    model = 'gemini-1.5-flash',
    prompt,
    systemInstruction = '',
    history = [],
    temperature = 1.0
  }) => {
    const key = getApiKey();
    if (!key) {
      const err = new Error('API key is missing. Please provide Gemini API key in the right panel.');
      err.code = 'NO_API_KEY';
      throw err;
    }

    // Нормалізація назви моделі: відсікаємо префікс 'models/' якщо присутній
    const cleanModel = model.replace(/^models\//, '');
    const url = `${GEMINI_API_ENDPOINT}/${cleanModel}:generateContent?key=${encodeURIComponent(key)}`;

    // Формування діалогових ходів для Gemini REST API
    const contents = [];

    // Додаємо історію попередніх реплік (якщо це чат)
    if (Array.isArray(history) && history.length > 0) {
      history.forEach(item => {
        contents.push({ role: item.role === 'user' ? 'user' : 'model', parts: [{ text: item.text }] });
      });
    }

    // Додаємо активний промпт
    contents.push({ role: 'user', parts: [{ text: prompt }] });

    const bodyPayload = { contents, generationConfig: { temperature: Number(temperature) || 1.0 } };

    if (systemInstruction) { bodyPayload.systemInstruction = { parts: [{ text: systemInstruction }] }; }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120000); // 120 секунд таймаут

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(bodyPayload),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      const data = await response.json();

      if (!response.ok) {
        const errorMsg = data?.error?.message || `HTTP ${response.status}: Failed to communicate with Gemini API`;
        const err = new Error(errorMsg);
        err.code = response.status === 400 || response.status === 403 ? 'INVALID_KEY' : 'API_ERROR';
        throw err;
      }

      const generatedText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!generatedText) { throw new Error('Model returned an empty response. Check safety filters or prompt size.'); }

      return generatedText;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        const timeoutErr = new Error('Request timed out after 120 seconds. Please try again.');
        timeoutErr.code = 'TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    }
  };

  // Експорт у глобальну область видимості
  window.SthenoGemini = {
    getApiKey,
    setApiKey,
    generate: callGemini
  };
})();