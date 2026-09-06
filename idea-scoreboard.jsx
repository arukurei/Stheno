import { useState, useMemo } from "react";
import { ChevronDown, ArrowUpDown, Filter } from "lucide-react";

const IDEAS = [
  {
    id: "few-shot-voice",
    name: "Показывать модели примеры вашего текста вместо описания стиля словами",
    score: 90,
    cost: "дёшево",
    verdict: "Брать первым",
    tone: "good",
    why: "У вас уже есть готовые куски текста ваших глав. Вместо того чтобы описывать модели стиль словами ('мрачный', 'сдержанный' — это работает плохо), можно просто дать ей 2-5 отрывков вашего же текста и сказать 'пиши похоже'. Показать пример почти всегда работает сильно лучше, чем описать его словами. Это подтвердили сразу три разных, независимых друг от друга источника.",
    source: "проект autonovel, научная статья про имитацию стиля, найденная карта другого агента",
  },
  {
    id: "voice-discovery",
    name: "Ваша идея: сначала анализ, потом диалог, потом примеры на выбор",
    score: 88,
    cost: "дёшево",
    verdict: "Брать первым",
    tone: "good",
    why: "ИИ сначала читает то, что вы уже написали (если есть), потом спрашивает вас, чего вы хотите, потом сам предлагает несколько вариантов стиля на выбор — и только после этого пишет. Ни один из проектов, что я нашёл в поиске, так не делает: все они начинают с абсолютно пустого места, а не с уже начатого черновика без чёткого стиля. Это реально ваша собственная находка, не позаимствованная ниоткуда.",
    source: "придумано вами в этом разговоре",
  },
  {
    id: "style-audit",
    name: "Не запрещать штампы в промпте, а вычищать их отдельным проходом после",
    score: 82,
    cost: "дёшево",
    verdict: "Брать вторым",
    tone: "good",
    why: "Если написать модели прямо в промпте 'не используй слово тапестри' — это работает ненадёжно, и чем крупнее модель, тем хуже она слушается таких запретов. Лучше делать иначе: пусть модель пишет свободно, а отдельный проход после уже ищет и убирает штампы в готовом тексте. У вас уже есть похожий механизм для проверки лора на ошибки (lore_audit) — нужен точно такой же, только для стиля.",
    source: "проект InkOS, несколько исследований про запреты в промптах",
  },
  {
    id: "discussion-memory",
    name: "Чтобы ИИ помнил вчерашние разговоры при повторном открытии главы",
    score: 78,
    cost: "дёшево-средне",
    verdict: "Брать вторым",
    tone: "good",
    why: "Сейчас если вы вчера долго обсуждали с Сценаристом идею поворота сюжета, а сегодня снова открыли ту же главу — этот разговор физически сохранён на диске, но модель его не видит заново. Нужно просто подгружать последние реплики обсуждения обратно, когда вы открываете документ. Без этого нет ощущения одного постоянного соавтора на весь проект — ровно то, что делает Trixie у Мо Гавдата: она помнит всю книгу целиком, а не только последний час разговора.",
    source: "переписка Мо Гавдата с Trixie, ваш собственный код (session.py)",
  },
  {
    id: "anti-sycophancy",
    name: "Прописать со-автору, когда молчать, а когда обязательно спорить",
    score: 75,
    cost: "средне",
    verdict: "Хорошо, но не сейчас",
    tone: "good",
    why: "Сейчас в вашем приложении некому спорить с вами по сюжету — только править уже написанный текст. Нужно явно задать правила: когда со-автор молчит и соглашается (мелкая техническая правка, вы явно уверены), а когда обязан возразить (дыра в сюжете, персонаж ведёт себя не в своём характере, штамп). Без этих правил получится либо подхалим, который со всем соглашается, либо зануда, спорящий из-за каждой запятой — оба одинаково бесполезны.",
    source: "карта другого агента (примеры формулировок от практиков)",
  },
  {
    id: "paired-critics",
    name: "Два критика с разными взглядами вместо одного",
    score: 65,
    cost: "средне",
    verdict: "Хорошо, но не сейчас",
    tone: "mid",
    why: "Не один критик, а два с разными углами зрения — например, 'въедливый эксперт' и 'обычный читатель'. Так критика получается более разнообразной, а не одной усреднённой позицией. Работает по-настоящему только вместе с предыдущим пунктом про споры — сама по себе, без права возражать, эта идея мало что даёт.",
    source: "научные статьи про парных критиков, финальное ревью в autonovel",
  },
  {
    id: "generate-rank",
    name: "Писать сразу несколько вариантов сцены и выбирать лучший",
    score: 60,
    cost: "дорого",
    verdict: "Спорно",
    tone: "mid",
    why: "Вместо одного варианта сцены — сгенерировать 3-5 и дать вам выбрать лучший. Техническая возможность у вас уже есть (DraftStack умеет хранить несколько черновиков одновременно). Минус: это в 3-5 раз больше вызовов к ИИ, то есть дороже — и прямо противоречит вашей же идее не разгонять систему без необходимости.",
    source: "исследования про параметры генерации (temperature/семплинг)",
  },
  {
    id: "author-intent-layer",
    name: "Отдельный файл с общими пожеланиями по всему проекту",
    score: 50,
    cost: "средне",
    verdict: "Спорно",
    tone: "mid",
    why: "Идея: держать отдельный файл 'чем эта книга хочет стать в итоге'. Но если сделать 'память обсуждений' (пункт выше), этот файл во многом дублирует то же самое. Я лично не проверял репозиторий, откуда взята эта идея — знаю о нём только со слов другого агента.",
    source: "проект Narcooo/inkos (не проверено мной лично)",
  },
  {
    id: "recurrent-memory",
    name: "Модель сама переписывает короткую памятку 'что важно помнить' после каждой главы",
    score: 45,
    cost: "дорого переделывать",
    verdict: "Спорно",
    tone: "mid",
    why: "Вместо того чтобы просто накапливать весь лор в одном большом куске текста, модель после каждой главы сама коротко переписывает заметку 'что важно помнить дальше' — и именно эту заметку показывает себе в следующий раз, а не всё подряд. Звучит красиво и архитектурно самая интересная находка всего поиска, но переделать под это придётся заметную часть вашего кода, а реальная польза при вашем нынешнем размере лора не очевидна. Не сейчас, но стоит иметь в виду на будущее.",
    source: "научная статья RecurrentGPT",
  },
  {
    id: "positive-reframe",
    name: "Заменить часть запретов в промптах на прямые указания, что делать",
    score: 55,
    cost: "дёшево",
    verdict: "Спорно",
    tone: "mid",
    why: "Сейчас в некоторых ваших промптах много запретов подряд ('не пиши то, не упоминай это'). Заменить их на прямые указания того, что нужно делать — сделать дёшево. Но насколько именно это улучшит результат конкретно в вашей связке с Gemini — неизвестно, это не измерено, только предположение по чужим исследованиям на других моделях.",
    source: "документация Anthropic по промптам, критика другого агента",
  },
  {
    id: "min-p",
    name: "Другой способ управлять 'температурой' генерации (min-p)",
    score: 20,
    cost: "дёшево, но недоступно",
    verdict: "Отклонить сейчас",
    tone: "bad",
    why: "Более новый способ управлять непредсказуемостью/случайностью текста при генерации. Есть исследование, которое его хвалит, и отдельное исследование, которое эту похвалу опровергает как преувеличенную. К тому же неизвестно, поддерживает ли Gemini этот параметр вообще технически. Пока не стоит с этим связываться.",
    source: "две спорящие друг с другом научные статьи",
  },
  {
    id: "explicit-cot",
    name: "Просить модель 'сначала подумай, потом пиши'",
    score: 15,
    cost: "дёшево, но бесполезно",
    verdict: "Отклонить",
    tone: "bad",
    why: "Идея: перед написанием сцены просить модель сначала порассуждать, а потом уже писать. Несколько независимых исследований показывают, что это почти не помогает для творческого текста — реально помогает только для математики и логических задач. Может даже сделать текст более шаблонным и предсказуемым, а не лучше.",
    source: "несколько научных статей про рассуждение и творческое письмо",
  },
  {
    id: "hidden-lore",
    name: "Часть лора, скрытая ото всех агентов, кроме автора",
    score: 25,
    cost: "средне",
    verdict: "Отклонить сейчас",
    tone: "bad",
    why: "Идея: держать в базе секрет, который не показывается модели при обычной генерации — например, разгадку, которая должна раскрыться только в финале. Полезно, если у вас в проекте есть детективный сюжетный поворот. Для истории о сотворении мира это вряд ли нужно прямо сейчас.",
    source: "проект NousResearch/autonovel",
  },
  {
    id: "score-gate-loop",
    name: "ИИ сам пишет, сам себя оценивает и сам переписывает по кругу без вас",
    score: 10,
    cost: "очень дорого",
    verdict: "Отклонить",
    tone: "bad",
    why: "Идея: ИИ пишет главу, сам её оценивает по шкале, и если оценка низкая — переписывает заново сам, и так по кругу, пока не наберёт нужный балл, без вашего участия. Это прямо противоречит тому, как вы сами решили строить систему с самого начала: вы — тот, кто управляет процессом, а не ИИ, крутящийся в петле сам с собой. И это дорого, потому что один такой цикл — это много вызовов подряд.",
    source: "проект NousResearch/autonovel",
  },
  {
    id: "full-10-agent",
    name: "Скопировать целиком чужую архитектуру с десятью отдельными ИИ-ролями",
    score: 8,
    cost: "очень дорого",
    verdict: "Отклонить",
    tone: "bad",
    why: "Идея: взять готовую архитектуру с десятью последовательными ИИ-ролями на каждый шаг и скопировать её целиком. Слишком дорого, и на каждой передаче текста между ролями часть контекста теряется — то самое, от чего вы осознанно отказались в самом начале нашего разговора. Из всей этой конструкции пригодилась только одна деталь — отдельная роль-аудитор, не вся схема целиком.",
    source: "проект InkOS",
  },
];

const toneStyles = {
  good: { bar: "bg-emerald-500", badge: "bg-emerald-950 text-emerald-400 border-emerald-800" },
  mid: { bar: "bg-amber-500", badge: "bg-amber-950 text-amber-400 border-amber-800" },
  bad: { bar: "bg-rose-500", badge: "bg-rose-950 text-rose-400 border-rose-800" },
};

export default function IdeaScoreboard() {
  const [sortDesc, setSortDesc] = useState(true);
  const [filter, setFilter] = useState("all");
  const [openId, setOpenId] = useState(null);

  const filtered = useMemo(() => {
    let list = [...IDEAS];
    if (filter !== "all") list = list.filter((i) => i.tone === filter);
    list.sort((a, b) => (sortDesc ? b.score - a.score : a.score - b.score));
    return list;
  }, [sortDesc, filter]);

  const counts = useMemo(
    () => ({
      good: IDEAS.filter((i) => i.tone === "good").length,
      mid: IDEAS.filter((i) => i.tone === "mid").length,
      bad: IDEAS.filter((i) => i.tone === "bad").length,
    }),
    []
  );

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 p-6 font-sans">
      <div className="max-w-3xl mx-auto">
        <div className="mb-6">
          <h1 className="text-xl font-semibold text-neutral-100">Оценка идей: ИИ-соавтор писателя</h1>
          <p className="text-sm text-neutral-500 mt-1">
            Процент — это не измеренная цифра, а моя обоснованная оценка: дорого/дёшево + подходит ли вашему проекту + насколько сильно это подтверждено источниками. Нажмите на строку, чтобы прочитать объяснение простыми словами.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-5">
          <button
            onClick={() => setFilter("all")}
            className={`text-xs px-3 py-1.5 rounded-full border transition ${
              filter === "all"
                ? "bg-neutral-100 text-neutral-900 border-neutral-100"
                : "border-neutral-800 text-neutral-400 hover:border-neutral-600"
            }`}
          >
            Все ({IDEAS.length})
          </button>
          <button
            onClick={() => setFilter("good")}
            className={`text-xs px-3 py-1.5 rounded-full border transition ${
              filter === "good"
                ? "bg-emerald-500 text-neutral-950 border-emerald-500"
                : "border-neutral-800 text-emerald-500 hover:border-emerald-700"
            }`}
          >
            Круто ({counts.good})
          </button>
          <button
            onClick={() => setFilter("mid")}
            className={`text-xs px-3 py-1.5 rounded-full border transition ${
              filter === "mid"
                ? "bg-amber-500 text-neutral-950 border-amber-500"
                : "border-neutral-800 text-amber-500 hover:border-amber-700"
            }`}
          >
            Спорно ({counts.mid})
          </button>
          <button
            onClick={() => setFilter("bad")}
            className={`text-xs px-3 py-1.5 rounded-full border transition ${
              filter === "bad"
                ? "bg-rose-500 text-neutral-950 border-rose-500"
                : "border-neutral-800 text-rose-500 hover:border-rose-700"
            }`}
          >
            Говнище ({counts.bad})
          </button>

          <button
            onClick={() => setSortDesc((s) => !s)}
            className="ml-auto flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border border-neutral-800 text-neutral-400 hover:border-neutral-600 transition"
          >
            <ArrowUpDown size={12} />
            {sortDesc ? "по убыванию" : "по возрастанию"}
          </button>
        </div>

        <div className="flex flex-col gap-2">
          {filtered.map((idea) => {
            const t = toneStyles[idea.tone];
            const isOpen = openId === idea.id;
            return (
              <div
                key={idea.id}
                className="border border-neutral-800 rounded-xl bg-neutral-900/60 overflow-hidden"
              >
                <button
                  onClick={() => setOpenId(isOpen ? null : idea.id)}
                  className="w-full text-left p-4 flex items-center gap-4"
                >
                  <div className="w-12 text-right shrink-0">
                    <span className="text-lg font-semibold text-neutral-100 tabular-nums">{idea.score}</span>
                    <span className="text-xs text-neutral-500">%</span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1.5">
                      <span className="text-sm font-medium text-neutral-100">{idea.name}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full border ${t.badge}`}>
                        {idea.verdict}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full border border-neutral-700 text-neutral-500">
                        {idea.cost}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${t.bar} rounded-full transition-all`}
                        style={{ width: `${idea.score}%` }}
                      />
                    </div>
                  </div>

                  <ChevronDown
                    size={16}
                    className={`shrink-0 text-neutral-500 transition-transform ${isOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 pl-[4rem]">
                    <p className="text-sm text-neutral-400 leading-relaxed mb-2">{idea.why}</p>
                    <p className="text-xs text-neutral-600 font-mono">{idea.source}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex items-center gap-2 text-xs text-neutral-600">
          <Filter size={12} />
          Клик по строке раскрывает объяснение простыми словами и источник
        </div>
      </div>
    </div>
  );
}
