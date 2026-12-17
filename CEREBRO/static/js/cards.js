(() => {
  const SYMBOLS = ["★", "▲", "●", "◆", "♣", "♠", "♥", "☀", "✿", "⚡"];
  const PAIRS_BY_LEVEL = { 1: 3, 2: 4, 3: 6, 4: 8, 5: 10 };

  const canvas = document.getElementById("cards-canvas");
  const ctx = canvas.getContext("2d");
  const instructionEl = document.getElementById("cards-instruction");
  const errorsEl = document.getElementById("cards-errors");
  const timerEl = document.getElementById("cards-timer");

  let cards = [];
  let cols = 3;
  let rows = 2;
  let flippedIndices = [];
  let errorsCount = 0;
  let startTimeMs = 0;
  let timerInterval = null;
  let previewTimeout = null;
  let flipBackTimeout = null;
  let inputLocked = true;
  let currentLevel = 1;

  function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function computeGrid(totalCards) {
    if (totalCards === 6) return { cols: 3, rows: 2 };
    if (totalCards === 8) return { cols: 4, rows: 2 };
    if (totalCards === 12) return { cols: 4, rows: 3 };
    if (totalCards === 16) return { cols: 4, rows: 4 };
    return { cols: 5, rows: 4 };
  }

  function drawBoard() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const gap = 10;
    const cellW = (canvas.width - gap * (cols + 1)) / cols;
    const cellH = (canvas.height - gap * (rows + 1)) / rows;

    cards.forEach((card, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = gap + c * (cellW + gap);
      const y = gap + r * (cellH + gap);
      card.rect = { x, y, w: cellW, h: cellH };

      ctx.beginPath();
      ctx.roundRect(x, y, cellW, cellH, 12);

      if (card.matched) {
        ctx.fillStyle = "#E4F5EF";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#4C9B7B";
        ctx.stroke();
      } else if (card.open) {
        ctx.fillStyle = "#EAF5FB";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#5B9FC2";
        ctx.stroke();
      } else {
        ctx.fillStyle = "#5B9FC2";
        ctx.fill();
      }

      ctx.fillStyle = card.open || card.matched ? "#20394A" : "#FFFFFF";
      ctx.font = `bold ${Math.min(38, Math.floor(cellH * 0.48))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(card.open || card.matched ? card.symbol : "?", x + cellW / 2, y + cellH / 2);
    });
  }

  function stopCardsGame() {
    clearInterval(timerInterval);
    clearTimeout(previewTimeout);
    clearTimeout(flipBackTimeout);
    timerInterval = null;
  }

  function startCardsGame(level) {
    stopCardsGame();
    currentLevel = level;
    const pairsCount = PAIRS_BY_LEVEL[level] || 3;
    const selected = SYMBOLS.slice(0, pairsCount);
    const deck = shuffle([...selected, ...selected]);

    const grid = computeGrid(deck.length);
    cols = grid.cols;
    rows = grid.rows;

    cards = deck.map((symbol) => ({
      symbol,
      open: true,
      matched: false,
      rect: { x: 0, y: 0, w: 0, h: 0 },
    }));

    flippedIndices = [];
    errorsCount = 0;
    inputLocked = true;

    errorsEl.textContent = "0";
    timerEl.textContent = "00:00";
    instructionEl.textContent = "Запомните расположение карточек (2,5 с)";
    drawBoard();

    previewTimeout = setTimeout(() => {
      cards.forEach((c) => {
        c.open = false;
      });
      drawBoard();
      inputLocked = false;
      instructionEl.textContent = "Найдите одинаковые пары";
      startTimeMs = Date.now();
      timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTimeMs) / 1000);
        timerEl.textContent = window.AppController.formatTimer(elapsed);
      }, 250);
    }, 2500);
  }

  canvas.addEventListener("click", (event) => {
    if (inputLocked) return;

    const bounds = canvas.getBoundingClientRect();
    const scaleX = canvas.width / bounds.width;
    const scaleY = canvas.height / bounds.height;
    const clickX = (event.clientX - bounds.left) * scaleX;
    const clickY = (event.clientY - bounds.top) * scaleY;

    const clickedIdx = cards.findIndex(
      (c) =>
        clickX >= c.rect.x &&
        clickX <= c.rect.x + c.rect.w &&
        clickY >= c.rect.y &&
        clickY <= c.rect.y + c.rect.h
    );

    if (clickedIdx === -1) return;
    const card = cards[clickedIdx];
    if (card.open || card.matched) return;

    card.open = true;
    flippedIndices.push(clickedIdx);
    drawBoard();

    if (flippedIndices.length === 2) {
      const [i1, i2] = flippedIndices;
      if (cards[i1].symbol === cards[i2].symbol) {
        cards[i1].matched = true;
        cards[i2].matched = true;
        flippedIndices = [];
        drawBoard();

        if (cards.every((c) => c.matched)) {
          stopCardsGame();
          const durationSec = (Date.now() - startTimeMs) / 1000;
          window.AppController.submitRoundResult("cards", currentLevel, durationSec, errorsCount);
        }
      } else {
        errorsCount += 1;
        errorsEl.textContent = String(errorsCount);
        inputLocked = true;
        flipBackTimeout = setTimeout(() => {
          cards[i1].open = false;
          cards[i2].open = false;
          flippedIndices = [];
          inputLocked = false;
          drawBoard();
        }, 700);
      }
    }
  });

  window.startCardsGame = startCardsGame;
  window.stopCardsGame = stopCardsGame;
})();
