(() => {
  const STEPS_BY_LEVEL = { 1: 3, 2: 4, 3: 5, 4: 6, 5: 7 };

  const canvas = document.getElementById("math-canvas");
  const ctx = canvas.getContext("2d");
  const inputArea = document.getElementById("math-input-area");
  const answerInput = document.getElementById("math-answer-input");
  const submitBtn = document.getElementById("btn-math-submit");
  const instructionEl = document.getElementById("math-instruction");
  const errorsEl = document.getElementById("math-errors");
  const timerEl = document.getElementById("math-timer");

  let expectedSum = 0;
  let errorsCount = 0;
  let startTimeMs = 0;
  let timerInterval = null;
  let stepTimeout = null;
  let currentLevel = 1;
  let waitingForAnswer = false;

  function drawCanvasText(mainText, subText = "") {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#EAF5FB";
    ctx.beginPath();
    ctx.roundRect(14, 14, canvas.width - 28, canvas.height - 28, 14);
    ctx.fill();

    if (subText) {
      ctx.fillStyle = "#668397";
      ctx.font = "600 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(subText, canvas.width / 2, 54);
    }

    ctx.fillStyle = "#20394A";
    ctx.font = "800 46px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(mainText, canvas.width / 2, canvas.height / 2 + 10);
  }

  function generateChain(stepsCount) {
    let current = Math.floor(Math.random() * 15) + 5;
    const sequence = [{ text: String(current), label: "Начальное число" }];

    for (let i = 1; i <= stepsCount; i++) {
      const delta = Math.floor(Math.random() * 9) + 2;
      const canSubtract = current - delta >= 0;
      const isAdd = !canSubtract || Math.random() >= 0.45;

      if (isAdd) {
        current += delta;
        sequence.push({ text: `+ ${delta}`, label: `Шаг ${i} из ${stepsCount}` });
      } else {
        current -= delta;
        sequence.push({ text: `− ${delta}`, label: `Шаг ${i} из ${stepsCount}` });
      }
    }

    return { sequence, total: current };
  }

  function stopMathGame() {
    clearInterval(timerInterval);
    clearTimeout(stepTimeout);
    timerInterval = null;
  }

  function startMathGame(level) {
    stopMathGame();
    currentLevel = level;
    errorsCount = 0;
    waitingForAnswer = false;

    errorsEl.textContent = "0";
    timerEl.textContent = "00:00";
    answerInput.value = "";
    inputArea.classList.add("hidden");
    instructionEl.textContent = "Запоминайте и считайте действия в уме";

    const stepsCount = STEPS_BY_LEVEL[level] || 3;
    const { sequence, total } = generateChain(stepsCount);
    expectedSum = total;

    let stepIdx = 0;
    function showNextStep() {
      if (stepIdx < sequence.length) {
        const item = sequence[stepIdx];
        drawCanvasText(item.text, item.label);
        stepIdx += 1;
        stepTimeout = setTimeout(showNextStep, 1200);
      } else {
        drawCanvasText("= ?", "Введите итоговый результат");
        inputArea.classList.remove("hidden");
        instructionEl.textContent = "Запишите получившееся число";
        waitingForAnswer = true;
        answerInput.focus();
        startTimeMs = Date.now();
        timerInterval = setInterval(() => {
          const elapsed = Math.floor((Date.now() - startTimeMs) / 1000);
          timerEl.textContent = window.AppController.formatTimer(elapsed);
        }, 250);
      }
    }

    showNextStep();
  }

  function checkMathAnswer() {
    if (!waitingForAnswer) return;
    const userVal = Number(answerInput.value);
    if (answerInput.value.trim() === "" || Number.isNaN(userVal)) return;

    if (userVal === expectedSum) {
      waitingForAnswer = false;
      stopMathGame();
      const durationSec = (Date.now() - startTimeMs) / 1000;
      window.AppController.submitRoundResult("math", currentLevel, durationSec, errorsCount);
    } else {
      errorsCount += 1;
      errorsEl.textContent = String(errorsCount);
      instructionEl.textContent = "Неверно, проверьте расчёт и попробуйте ещё раз";
      answerInput.value = "";
      answerInput.focus();
    }
  }

  submitBtn.addEventListener("click", checkMathAnswer);
  answerInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") checkMathAnswer();
  });

  window.startMathGame = startMathGame;
  window.stopMathGame = stopMathGame;
})();
