(() => {
  const questionEl = document.getElementById("quest-text");
  const optionsEl = document.getElementById("quest-options");
  const instructionEl = document.getElementById("quest-instruction");
  const errorsEl = document.getElementById("quest-errors");
  const timerEl = document.getElementById("quest-timer");

  let errorsCount = 0;
  let startTimeMs = 0;
  let timerInterval = null;
  let currentLevel = 1;
  let roundFinished = false;

  function stopQuestsGame() {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  async function startQuestsGame(level) {
    stopQuestsGame();
    currentLevel = level;
    errorsCount = 0;
    roundFinished = false;

    errorsEl.textContent = "0";
    timerEl.textContent = "00:00";
    instructionEl.textContent = "Выберите один правильный ответ";
    questionEl.textContent = "Загрузка логической задачи...";
    optionsEl.innerHTML = "";

    let questData;
    try {
      const resp = await fetch(`/api/quests/next/?level=${level}`);
      if (!resp.ok) throw new Error("Failed to load quest");
      questData = await resp.json();
    } catch (err) {
      questData = {
        question_text: "В комнате горели 7 свечей. 2 свечи погасили. Сколько свечей останется к утру?",
        options: ["7 свечей", "5 свечей", "2 свечи"],
        correct_option: 3,
      };
    }

    questionEl.textContent = questData.question_text;
    startTimeMs = Date.now();
    timerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTimeMs) / 1000);
      timerEl.textContent = window.AppController.formatTimer(elapsed);
    }, 250);

    questData.options.forEach((optText, idx) => {
      const optionNumber = idx + 1;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quest-option-btn";
      btn.textContent = optText;

      btn.addEventListener("click", () => {
        if (roundFinished || btn.classList.contains("wrong")) return;

        if (optionNumber === questData.correct_option) {
          roundFinished = true;
          btn.classList.add("correct");
          stopQuestsGame();
          const durationSec = (Date.now() - startTimeMs) / 1000;
          setTimeout(() => {
            window.AppController.submitRoundResult("quests", currentLevel, durationSec, errorsCount);
          }, 350);
        } else {
          btn.classList.add("wrong");
          errorsCount += 1;
          errorsEl.textContent = String(errorsCount);
          instructionEl.textContent = "Неверный вариант, попробуйте другой";
        }
      });

      optionsEl.appendChild(btn);
    });
  }

  window.startQuestsGame = startQuestsGame;
  window.stopQuestsGame = stopQuestsGame;
})();
