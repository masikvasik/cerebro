const CACHE_NAME = "cerebro-premium-v3-offline";
const APP_SHELL = [
  "/",
  "/static/manifest.json",
  "/static/icon.svg",
  "/static/icon-192.png",
  "/static/icon-512.png",
  "/static/css/style.css",
  "/static/js/app.js",
  "/static/js/cards.js",
  "/static/js/math.js",
  "/static/js/quests.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Список квестов: сначала сеть, затем сохранённый ответ для выбранного уровня.
  if (url.pathname === "/api/quests/next/") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (error) {
        const cached = await cache.match(request);
        if (cached) return cached;
        return new Response(JSON.stringify({
          id: 0,
          difficulty_level: Number(url.searchParams.get("level") || 1),
          question_text: "В комнате горели 7 свечей. 2 свечи погасили. Сколько свечей останется к утру?",
          options: ["7 свечей", "5 свечей", "2 свечи"],
          correct_option: 3
        }), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      }
    })());
    return;
  }

  // API статистики и отправки результатов не кэшируем: данные должны быть актуальными.
  if (url.pathname.startsWith("/api/")) return;

  // При повторном запуске приложение открывается из кэша, если сервер недоступен.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put("/", response.clone());
        }
        return response;
      } catch (error) {
        return (await caches.match("/")) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && url.origin === self.location.origin) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      return Response.error();
    }
  })());
});
