"""
Модуль: adaptive.py
Назначение: Расчёт балла за раунд и автоматическое изменение уровня сложности (1..5).
"""

NORM_TIMES = {
    "cards": {1: 12.0, 2: 18.0, 3: 28.0, 4: 40.0, 5: 55.0},
    "math": {1: 10.0, 2: 14.0, 3: 18.0, 4: 22.0, 5: 26.0},
    "quests": {1: 15.0, 2: 20.0, 3: 25.0, 4: 30.0, 5: 35.0},
}


def calculate_adaptive_difficulty(
    game_type: str, current_level: int, duration_sec: float, errors_count: int
) -> tuple[int, int, str]:
    level = max(1, min(5, int(current_level)))
    norm_time = NORM_TIMES.get(game_type, NORM_TIMES["cards"]).get(level, 15.0)
    safe_duration = max(0.5, float(duration_sec))
    safe_errors = max(0, int(errors_count))

    if safe_duration <= 0.8 * norm_time:
        time_bonus = 10.0
    elif safe_duration <= norm_time:
        time_bonus = 0.0
    else:
        time_bonus = -min(30.0, 20.0 * (safe_duration - norm_time) / norm_time)

    score = max(0, min(100, int(round(100.0 - 20.0 * safe_errors + time_bonus))))

    if score >= 85 and safe_errors <= 1:
        next_level = min(5, level + 1)
        message = f"Отличный темп! Сложность повышена до уровня {next_level}"
    elif score < 50 or safe_errors >= 3:
        next_level = max(1, level - 1)
        message = f"Уровень упрощён до {next_level} для комфортной тренировки"
    else:
        next_level = level
        message = f"Стабильный результат! Текущий уровень {next_level} сохранён"

    return score, next_level, message
