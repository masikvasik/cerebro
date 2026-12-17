#!/usr/bin/env python3
"""
Главный серверный модуль веб-приложения «Браузерный PWA-тренажёр для тренировки памяти».
Реализован на стандартной библиотеке Python 3 (http.server, sqlite3, json) без сторонних фреймворков.
"""

import json
import math
import os
import random
import sqlite3
from datetime import date, datetime, timedelta
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from adaptive import calculate_adaptive_difficulty

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "db.sqlite3"
STATIC_DIR = BASE_DIR / "static"
TEMPLATES_DIR = BASE_DIR / "templates"
QUESTS_FIXTURE_PATH = BASE_DIR / "data" / "quests.json"


def get_db_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    """Создаёт таблицы БД SQLite 3 и загружает начальный набор текстовых квестов."""
    with get_db_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS trainer_userprofile (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_token TEXT UNIQUE NOT NULL,
                streak_days INTEGER NOT NULL DEFAULT 0,
                last_active_date TEXT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS trainer_difficultystate (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                game_type TEXT NOT NULL,
                current_level INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL,
                UNIQUE(user_id, game_type),
                FOREIGN KEY (user_id) REFERENCES trainer_userprofile(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS trainer_gamesession (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                game_type TEXT NOT NULL,
                difficulty_level INTEGER NOT NULL,
                duration_sec REAL NOT NULL,
                errors_count INTEGER NOT NULL DEFAULT 0,
                score INTEGER NOT NULL,
                played_at TEXT NOT NULL,
                client_result_id TEXT NULL,
                next_level INTEGER NULL,
                FOREIGN KEY (user_id) REFERENCES trainer_userprofile(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS trainer_textquest (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                difficulty_level INTEGER NOT NULL DEFAULT 1,
                question_text TEXT NOT NULL,
                option_1 TEXT NOT NULL,
                option_2 TEXT NOT NULL,
                option_3 TEXT NOT NULL,
                option_4 TEXT NULL,
                correct_option INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_gamesession_played_at
                ON trainer_gamesession(played_at);
            CREATE INDEX IF NOT EXISTS idx_textquest_level
                ON trainer_textquest(difficulty_level);
            """
        )

        # Миграция уже существующей БД: добавляем ключ результата для
        # безопасной повторной отправки офлайн-очереди без дублей.
        session_columns = {
            row["name"] for row in conn.execute("PRAGMA table_info(trainer_gamesession);").fetchall()
        }
        if "client_result_id" not in session_columns:
            conn.execute("ALTER TABLE trainer_gamesession ADD COLUMN client_result_id TEXT NULL;")
        if "next_level" not in session_columns:
            conn.execute("ALTER TABLE trainer_gamesession ADD COLUMN next_level INTEGER NULL;")
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_gamesession_client_result "
            "ON trainer_gamesession(user_id, client_result_id) WHERE client_result_id IS NOT NULL;"
        )

        cur = conn.execute("SELECT COUNT(*) AS cnt FROM trainer_textquest;")
        if cur.fetchone()["cnt"] == 0 and QUESTS_FIXTURE_PATH.exists():
            quests = json.loads(QUESTS_FIXTURE_PATH.read_text(encoding="utf-8"))
            for item in quests:
                conn.execute(
                    """
                    INSERT INTO trainer_textquest
                        (difficulty_level, question_text, option_1, option_2, option_3, option_4, correct_option)
                    VALUES (?, ?, ?, ?, ?, ?, ?);
                    """,
                    (
                        item["difficulty_level"],
                        item["question_text"],
                        item["option_1"],
                        item["option_2"],
                        item["option_3"],
                        item.get("option_4"),
                        item["correct_option"],
                    ),
                )


def get_or_create_profile(conn: sqlite3.Connection, token: str) -> sqlite3.Row:
    now_iso = datetime.now().isoformat(timespec="seconds")
    row = conn.execute(
        "SELECT * FROM trainer_userprofile WHERE user_token = ?;", (token,)
    ).fetchone()

    if row is None:
        conn.execute(
            """
            INSERT INTO trainer_userprofile (user_token, streak_days, last_active_date, created_at)
            VALUES (?, 0, NULL, ?);
            """,
            (token, now_iso),
        )
        row = conn.execute(
            "SELECT * FROM trainer_userprofile WHERE user_token = ?;", (token,)
        ).fetchone()

    for game_code in ("cards", "math", "quests"):
        conn.execute(
            """
            INSERT OR IGNORE INTO trainer_difficultystate
                (user_id, game_type, current_level, updated_at)
            VALUES (?, ?, 1, ?);
            """,
            (row["id"], game_code, now_iso),
        )

    return row


class TrainerRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC_DIR), **kwargs)

    def log_message(self, format: str, *args) -> None:
        print(f"[{datetime.now().strftime('%H:%M:%S')}] {self.address_string()} - {format % args}")

    def _send_json(self, data: dict, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, file_path: Path, content_type: str) -> None:
        if not file_path.exists():
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return
        body = file_path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        route = parsed.path
        query = parse_qs(parsed.query)

        if route == "/":
            self._send_file(TEMPLATES_DIR / "index.html", "text/html; charset=utf-8")
            return

        if route == "/sw.js":
            self._send_file(STATIC_DIR / "sw.js", "application/javascript; charset=utf-8")
            return

        if route == "/manifest.json":
            self._send_file(STATIC_DIR / "manifest.json", "application/manifest+json; charset=utf-8")
            return

        if route == "/api/stats/":
            token = (query.get("token", [""])[0]).strip()
            if not token:
                self._send_json({"error": "Missing token"}, HTTPStatus.BAD_REQUEST)
                return

            with get_db_connection() as conn:
                profile = get_or_create_profile(conn, token)
                today = date.today()
                last_str = profile["last_active_date"]
                streak = profile["streak_days"]

                if last_str:
                    last_dt = date.fromisoformat(last_str)
                    if last_dt < today - timedelta(days=1):
                        streak = 0
                        conn.execute(
                            "UPDATE trainer_userprofile SET streak_days = 0 WHERE id = ?;",
                            (profile["id"],),
                        )

                levels_rows = conn.execute(
                    "SELECT game_type, current_level FROM trainer_difficultystate WHERE user_id = ?;",
                    (profile["id"],),
                ).fetchall()
                levels = {r["game_type"]: r["current_level"] for r in levels_rows}

                history_rows = conn.execute(
                    """
                    SELECT substr(played_at, 1, 10) AS day_str, ROUND(AVG(score)) AS avg_score
                    FROM trainer_gamesession
                    WHERE user_id = ?
                    GROUP BY day_str
                    ORDER BY day_str DESC
                    LIMIT 7;
                    """,
                    (profile["id"],),
                ).fetchall()

                history = []
                for r in reversed(history_rows):
                    d_obj = date.fromisoformat(r["day_str"])
                    history.append({
                        "date": d_obj.strftime("%d.%m"),
                        "avg_score": int(r["avg_score"]),
                    })

            self._send_json({
                "streak_days": streak,
                "levels": levels,
                "history": history,
            })
            return

        if route == "/api/quests/next/":
            try:
                level = max(1, min(5, int(query.get("level", ["1"])[0])))
            except ValueError:
                level = 1

            with get_db_connection() as conn:
                rows = conn.execute(
                    "SELECT * FROM trainer_textquest WHERE difficulty_level = ?;",
                    (level,),
                ).fetchall()
                if not rows:
                    rows = conn.execute("SELECT * FROM trainer_textquest;").fetchall()

            if not rows:
                self._send_json({
                    "id": 0,
                    "difficulty_level": level,
                    "question_text": "В библиотеке 4 полки, на каждой по 12 книг. Сколько всего книг?",
                    "options": ["36 книг", "48 книг", "52 книги", "44 книги"],
                    "correct_option": 2,
                })
                return

            quest = random.choice(rows)
            options = [quest["option_1"], quest["option_2"], quest["option_3"]]
            if quest["option_4"]:
                options.append(quest["option_4"])

            self._send_json({
                "id": quest["id"],
                "difficulty_level": quest["difficulty_level"],
                "question_text": quest["question_text"],
                "options": options,
                "correct_option": quest["correct_option"],
            })
            return

        if route.startswith("/static/"):
            rel_static = route[len("/static/"):]
            self.path = "/" + rel_static
            super().do_GET()
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/round/submit/":
            self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            if content_length <= 0 or content_length > 16_384:
                raise ValueError("Invalid request size")
            raw_body = self.rfile.read(content_length).decode("utf-8")
            payload = json.loads(raw_body)
            token = str(payload["token"]).strip()
            game_type = str(payload["game_type"]).strip()
            level = int(payload["level"])
            duration_sec = float(payload["duration_sec"])
            errors_count = int(payload["errors_count"])
            client_result_id = str(payload.get("client_result_id", "")).strip() or None
            played_at_raw = str(payload.get("played_at", "")).strip()
        except (KeyError, ValueError, TypeError, json.JSONDecodeError):
            self._send_json({"error": "Invalid JSON payload"}, HTTPStatus.BAD_REQUEST)
            return

        if (
            not token
            or len(token) > 160
            or game_type not in ("cards", "math", "quests")
            or not 1 <= level <= 5
            or not math.isfinite(duration_sec)
            or duration_sec <= 0
            or duration_sec > 86_400
            or errors_count < 0
            or errors_count > 10_000
            or (client_result_id is not None and len(client_result_id) > 100)
        ):
            self._send_json({"error": "Invalid round data"}, HTTPStatus.BAD_REQUEST)
            return

        now = datetime.now()
        if played_at_raw:
            try:
                played_at_dt = datetime.fromisoformat(played_at_raw.replace("Z", "+00:00"))
                if played_at_dt.tzinfo is not None:
                    played_at_dt = played_at_dt.astimezone().replace(tzinfo=None)
            except ValueError:
                self._send_json({"error": "Invalid played_at timestamp"}, HTTPStatus.BAD_REQUEST)
                return
        else:
            played_at_dt = now
        now_iso = now.isoformat(timespec="seconds")
        played_at_iso = played_at_dt.isoformat(timespec="seconds")
        played_date = played_at_dt.date()

        with get_db_connection() as conn:
            profile = get_or_create_profile(conn, token)

            # Если сервер успел сохранить раунд, но ответ не дошёл до браузера,
            # повторный запрос вернёт исходный результат, не создавая дубль.
            if client_result_id is not None:
                existing = conn.execute(
                    """
                    SELECT score, difficulty_level, next_level
                    FROM trainer_gamesession
                    WHERE user_id = ? AND client_result_id = ?;
                    """,
                    (profile["id"], client_result_id),
                ).fetchone()
                if existing is not None:
                    self._send_json({
                        "status": "ok",
                        "duplicate": True,
                        "score": int(existing["score"]),
                        "previous_level": int(existing["difficulty_level"]),
                        "next_level": int(existing["next_level"] or existing["difficulty_level"]),
                        "streak_days": int(profile["streak_days"]),
                        "message": "Результат уже был сохранён ранее",
                    })
                    return

            score, next_level, message = calculate_adaptive_difficulty(
                game_type, level, duration_sec, errors_count
            )

            conn.execute(
                """
                INSERT INTO trainer_gamesession
                    (user_id, game_type, difficulty_level, duration_sec, errors_count, score, played_at, client_result_id, next_level)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (profile["id"], game_type, level, duration_sec, errors_count, score, played_at_iso, client_result_id, next_level),
            )

            conn.execute(
                """
                UPDATE trainer_difficultystate
                SET current_level = ?, updated_at = ?
                WHERE user_id = ? AND game_type = ?;
                """,
                (next_level, now_iso, profile["id"], game_type),
            )

            last_str = profile["last_active_date"]
            streak = profile["streak_days"]
            last_date = date.fromisoformat(last_str) if last_str else None
            if last_date is None:
                streak = 1
                latest_active_date = played_date
            elif played_date > last_date:
                streak = streak + 1 if played_date == last_date + timedelta(days=1) else 1
                latest_active_date = played_date
            else:
                # Повторный или запоздавший офлайн-результат не должен
                # передвигать дату последней активности назад.
                latest_active_date = last_date

            conn.execute(
                """
                UPDATE trainer_userprofile
                SET streak_days = ?, last_active_date = ?
                WHERE id = ?;
                """,
                (streak, latest_active_date.isoformat(), profile["id"]),
            )

        self._send_json({
            "status": "ok",
            "score": score,
            "previous_level": level,
            "next_level": next_level,
            "streak_days": streak,
            "message": message,
            "duplicate": False,
        })



def main() -> None:
    init_db()
    host = "0.0.0.0"
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer((host, port), TrainerRequestHandler)
    print(f"Сервер PWA-тренажёра запущен: http://127.0.0.1:{port}/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nОстановка сервера...")
        server.server_close()


if __name__ == "__main__":
    main()
