const AppState = {
  userToken: null,
  levels: { cards: 1, math: 1, quests: 1 },
  streakDays: 0,
  history: [],
  activeGame: null,
  lastPlayedGame: "cards",
};

const PENDING_RESULTS_KEY = "cerebro_pending_results_v1";
const LOCAL_STATE_KEY = "cerebro_local_state_v1";
const NORM_TIMES = {
  cards: { 1: 12, 2: 18, 3: 28, 4: 40, 5: 55 },
  math: { 1: 10, 2: 14, 3: 18, 4: 22, 5: 26 },
  quests: { 1: 15, 2: 20, 3: 25, 4: 30, 5: 35 },
};
let syncPromise = null;

function getOrCreateUserToken() {
  let token = localStorage.getItem("memory_pwa_user_token");
  if (!token) {
    token = "usr_" + Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem("memory_pwa_user_token", token);
  }
  return token;
}

function readJsonFromStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch (err) {
    console.warn(`Не удалось прочитать локальные данные (${key}):`, err);
    return fallback;
  }
}

function saveJsonToStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.error(`Не удалось сохранить локальные данные (${key}):`, err);
    return false;
  }
}

function loadLocalState() {
  const saved = readJsonFromStorage(LOCAL_STATE_KEY, null);
  if (!saved) return;
  const levels = saved.levels || {};
  for (const game of ["cards", "math", "quests"]) {
    const level = Number(levels[game]);
    if (Number.isInteger(level) && level >= 1 && level <= 5) {
      AppState.levels[game] = level;
    }
  }
  AppState.streakDays = Number(saved.streakDays) || 0;
  AppState.history = Array.isArray(saved.history) ? saved.history : [];
}

function saveLocalState() {
  saveJsonToStorage(LOCAL_STATE_KEY, {
    levels: AppState.levels,
    streakDays: AppState.streakDays,
    history: AppState.history,
  });
}

function getPendingResults() {
  const queue = readJsonFromStorage(PENDING_RESULTS_KEY, []);
  return Array.isArray(queue) ? queue : [];
}

function savePendingResults(queue) {
  const saved = saveJsonToStorage(PENDING_RESULTS_KEY, queue);
  updateSyncStatus();
  return saved;
}

function createResultId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `result_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function roundLikePython(value) {
  const lower = Math.floor(value);
  const fraction = value - lower;
  if (Math.abs(fraction - 0.5) < 1e-9) {
    return lower % 2 === 0 ? lower : lower + 1;
  }
  return Math.round(value);
}

function calculateLocalResult(gameType, level, durationSec, errorsCount) {
  const safeLevel = Math.max(1, Math.min(5, Number(level) || 1));
  const normTime = (NORM_TIMES[gameType] || NORM_TIMES.cards)[safeLevel];
  const safeDuration = Math.max(0.5, Number(durationSec) || 0.5);
  const safeErrors = Math.max(0, Number(errorsCount) || 0);
  let timeBonus = 0;

  if (safeDuration <= 0.8 * normTime) {
    timeBonus = 10;
  } else if (safeDuration > normTime) {
    timeBonus = -Math.min(30, 20 * (safeDuration - normTime) / normTime);
  }

  const score = Math.max(0, Math.min(100, roundLikePython(100 - 20 * safeErrors + timeBonus)));
  let nextLevel = safeLevel;
  let message = `Стабильный результат! Текущий уровень ${nextLevel} сохранён`;

  if (score >= 85 && safeErrors <= 1) {
    nextLevel = Math.min(5, safeLevel + 1);
    message = `Отличный темп! Сложность повышена до уровня ${nextLevel}`;
  } else if (score < 50 || safeErrors >= 3) {
    nextLevel = Math.max(1, safeLevel - 1);
    message = `Уровень упрощён до ${nextLevel} для комфортной тренировки`;
  }

  return { score, next_level: nextLevel, message };
}

function updateSyncStatus() {
  const statusEl = document.getElementById("sync-status-text");
  const indicator = document.getElementById("sync-status");
  if (!statusEl || !indicator) return;

  const pendingCount = getPendingResults().length;
  indicator.classList.toggle("is-offline", !navigator.onLine);
  indicator.classList.toggle("has-pending", pendingCount > 0);

  if (!navigator.onLine) {
    statusEl.textContent = pendingCount
      ? `Офлайн · в очереди ${pendingCount}`
      : "Офлайн · прогресс сохранится";
  } else if (pendingCount > 0) {
    statusEl.textContent = `Ожидает отправки: ${pendingCount}`;
  } else {
    statusEl.textContent = "Прогресс синхронизирован";
  }
}

function formatTimer(seconds) {
  const mins = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function showHelp() {
  const helpModal = document.getElementById("help-modal");
  const helpContent = document.getElementById("help-content");
  helpContent.innerHTML = `
    <h3>CEREBRO — твой brain trainer</h3>
    <p><b>1. Карточки:</b> запомните картинки за 2,5 с и найдите одинаковые пары.</p>
    <p><b>2. Математические цепочки:</b> считайте действия в уме и введите итог.</p>
    <p><b>3. Текстовые квесты:</b> прочитайте задачу и выберите 1 верный ответ.</p>
    <p><b>Офлайн-режим:</b> ранее загруженный интерфейс и задания открываются из кэша. Результаты сохраняются на устройстве и отправляются в базу при восстановлении связи.</p>
    <p><b>Установка PWA:</b> нажмите в меню браузера «Добавить на главный экран».</p>
  `;
  helpModal.style.display = "flex";
}

function closeHelp() {
  document.getElementById("help-modal").style.display = "none";
}

function renderHomeStats() {
  const days = AppState.streakDays;
  const word = days === 1 ? "день" : (days >= 2 && days <= 4 ? "дня" : "дней");
  document.getElementById("streak-value").textContent = `${days} ${word}`;
  const allLevels = Object.values(AppState.levels);
  const overall = Math.round(allLevels.reduce((a, b) => a + b, 0) / allLevels.length);
  const overallEl = document.getElementById("overall-level");
  if (overallEl) overallEl.textContent = String(overall);

  document.getElementById("level-badge-cards").textContent = `Ур. ${AppState.levels.cards}`;
  document.getElementById("level-badge-math").textContent = `Ур. ${AppState.levels.math}`;
  document.getElementById("level-badge-quests").textContent = `Ур. ${AppState.levels.quests}`;

  const sessionsEl = document.getElementById("sessions-count");
  if (sessionsEl) sessionsEl.textContent = String((AppState.history || []).length);

  const chartEl = document.getElementById("history-chart");
  if (!AppState.history || AppState.history.length === 0) {
    chartEl.innerHTML = `<p class="empty-chart">Сыграйте первый раунд, чтобы увидеть статистику</p>`;
    return;
  }

  chartEl.innerHTML = AppState.history
    .map((item) => `
      <div class="chart-bar-wrap">
        <span class="chart-score">${item.avg_score}</span>
        <div class="chart-bar" style="height: ${Math.max(14, Math.round(item.avg_score * 0.75))}px;"></div>
        <span class="chart-date">${item.date}</span>
      </div>
    `)
    .join("");
}

async function fetchUserStats() {
  try {
    const resp = await fetch(`/api/stats/?token=${encodeURIComponent(AppState.userToken)}`);
    if (!resp.ok) return false;
    const data = await resp.json();
    const hasPendingResults = getPendingResults().length > 0;
    AppState.streakDays = hasPendingResults ? AppState.streakDays : (data.streak_days ?? 0);
    if (!hasPendingResults) {
      AppState.levels = { ...AppState.levels, ...(data.levels || {}) };
    }
    AppState.history = data.history || [];
    saveLocalState();
    renderHomeStats();
    updateSyncStatus();
    return true;
  } catch (err) {
    console.warn("Нет связи с сервером при загрузке статистики:", err);
    updateSyncStatus();
    return false;
  }
}

async function refreshHomeData() {
  await syncPendingResults(false);
  await fetchUserStats();
}

function switchScreen(screenName) {
  if (typeof window.stopCardsGame === "function") window.stopCardsGame();
  if (typeof window.stopMathGame === "function") window.stopMathGame();
  if (typeof window.stopQuestsGame === "function") window.stopQuestsGame();

  document.querySelectorAll(".screen").forEach((el) => el.classList.remove("active"));
  document.getElementById(`screen-${screenName}`).classList.add("active");

  const backBtn = document.getElementById("btn-back");
  const titleEl = document.getElementById("header-title");

  if (screenName === "home") {
    AppState.activeGame = null;
    backBtn.classList.add("hidden");
    titleEl.textContent = "CEREBRO";
    refreshHomeData();
  } else {
    AppState.activeGame = screenName;
    AppState.lastPlayedGame = screenName;
    backBtn.classList.remove("hidden");
    const lvl = AppState.levels[screenName] || 1;
    titleEl.textContent = `Уровень ${lvl}`;
  }
  renderHomeStats();
}

function launchGame(gameType) {
  switchScreen(gameType);
  const level = AppState.levels[gameType] || 1;
  if (gameType === "cards" && typeof window.startCardsGame === "function") {
    window.startCardsGame(level);
  } else if (gameType === "math" && typeof window.startMathGame === "function") {
    window.startMathGame(level);
  } else if (gameType === "quests" && typeof window.startQuestsGame === "function") {
    window.startQuestsGame(level);
  }
}

async function syncPendingResults() {
  if (syncPromise) return syncPromise;

  syncPromise = (async () => {
    const synced = [];
    while (true) {
      const queue = getPendingResults();
      if (queue.length === 0) break;
      if (!navigator.onLine) break;

      const item = queue[0];
      try {
        const resp = await fetch("/api/round/submit/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item),
        });
        if (!resp.ok) throw new Error(`Server returned ${resp.status}`);
        const data = await resp.json();

        const updatedQueue = getPendingResults().filter(
          (pending) => pending.client_result_id !== item.client_result_id
        );
        savePendingResults(updatedQueue);
        AppState.levels[item.game_type] = data.next_level;
        AppState.streakDays = data.streak_days ?? AppState.streakDays;
        saveLocalState();
        synced.push({ client_result_id: item.client_result_id, data });
      } catch (err) {
        console.warn("Синхронизация результатов отложена:", err);
        break;
      }
    }
    updateSyncStatus();
    return synced;
  })();

  try {
    return await syncPromise;
  } finally {
    syncPromise = null;
    updateSyncStatus();
  }
}

async function submitRoundResult(gameType, level, durationSec, errorsCount) {
  const resultModal = document.getElementById("result-modal");
  const scoreEl = document.getElementById("result-score");
  const msgEl = document.getElementById("result-message");

  const pendingResult = {
    client_result_id: createResultId(),
    token: AppState.userToken,
    game_type: gameType,
    level: Number(level),
    duration_sec: Number(durationSec.toFixed(1)),
    errors_count: Number(errorsCount),
    played_at: new Date().toISOString(),
  };

  const localResult = calculateLocalResult(
    gameType, pendingResult.level, pendingResult.duration_sec, pendingResult.errors_count
  );
  const queue = getPendingResults();
  queue.push(pendingResult);
  if (!savePendingResults(queue)) {
    scoreEl.textContent = "Не удалось сохранить результат";
    msgEl.textContent = "Браузер не разрешил сохранить результат на устройстве. Проверьте настройки хранилища и повторите тренировку при подключённом сервере.";
    resultModal.style.display = "flex";
    return;
  }

  // Оптимистично меняем уровень локально, чтобы можно было продолжать игру без сервера.
  AppState.levels[gameType] = localResult.next_level;
  saveLocalState();

  let synced = await syncPendingResults();
  if (getPendingResults().some((item) => item.client_result_id === pendingResult.client_result_id) && navigator.onLine) {
    const secondAttempt = await syncPendingResults();
    synced = synced.concat(secondAttempt);
  }
  const outcome = synced.find((item) => item.client_result_id === pendingResult.client_result_id);

  if (outcome) {
    const data = outcome.data;
    AppState.levels[gameType] = data.next_level;
    AppState.streakDays = data.streak_days ?? AppState.streakDays;
    scoreEl.textContent = `Балл: ${data.score} / 100`;
    msgEl.textContent = `${data.message}. Время: ${durationSec.toFixed(1)} с, ошибок: ${errorsCount}. Результат сохранён в базе данных.`;
    if (getPendingResults().length === 0) await fetchUserStats();
  } else {
    scoreEl.textContent = `Балл: ${localResult.score} / 100 · офлайн`;
    msgEl.textContent = `Связь с сервером отсутствует. Результат сохранён на этом устройстве и автоматически отправится в базу данных после восстановления соединения. ${localResult.message}. Время: ${durationSec.toFixed(1)} с, ошибок: ${errorsCount}.`;
  }

  saveLocalState();
  renderHomeStats();
  updateSyncStatus();
  resultModal.style.display = "flex";
}

window.AppController = {
  formatTimer,
  launchGame,
  submitRoundResult,
  getLevel: (gameType) => AppState.levels[gameType] || 1,
};

document.addEventListener("DOMContentLoaded", async () => {
  AppState.userToken = getOrCreateUserToken();
  loadLocalState();
  updateSyncStatus();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.warn("Service Worker не зарегистрирован:", err);
    });
  }

  document.getElementById("btn-help")?.addEventListener("click", showHelp);
  document.getElementById("btn-help-close")?.addEventListener("click", closeHelp);
  document.getElementById("btn-back")?.addEventListener("click", () => switchScreen("home"));

  document.getElementById("btn-start-training")?.addEventListener("click", () => {
    const order = ["cards", "math", "quests"];
    const nextIdx = (order.indexOf(AppState.lastPlayedGame) + 1) % order.length;
    launchGame(order[nextIdx]);
  });

  document.querySelectorAll(".game-tile").forEach((tile) => {
    tile.addEventListener("click", () => launchGame(tile.dataset.game));
  });

  document.getElementById("btn-next-round")?.addEventListener("click", () => {
    document.getElementById("result-modal").style.display = "none";
    if (AppState.activeGame) {
      launchGame(AppState.activeGame);
    }
  });

  document.getElementById("btn-to-home")?.addEventListener("click", () => {
    document.getElementById("result-modal").style.display = "none";
    switchScreen("home");
  });

  window.addEventListener("online", async () => {
    await syncPendingResults();
    if (getPendingResults().length === 0) await fetchUserStats();
  });
  window.addEventListener("offline", updateSyncStatus);
  window.addEventListener("focus", async () => {
    await syncPendingResults();
    if (getPendingResults().length === 0) await fetchUserStats();
  });
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible") {
      await syncPendingResults();
      if (getPendingResults().length === 0) await fetchUserStats();
    }
  });

  await syncPendingResults();
  await fetchUserStats();
  renderHomeStats();
});
