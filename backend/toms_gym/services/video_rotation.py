"""Clockwise degrees a stored recorder clip must turn to stand upright (contract in
docs/sessions/2026-12-06-tom-jess-uploads/judge.md section 7). None = not known, same as 0."""
from typing import Optional

VALID_ROTATIONS = (0, 90, 180, 270)
ENGINE_ROTATIONS = (90, 180, 270)
INVALID_ROTATION_ERROR = "video_rotation must be 0, 90, 180 or 270"


def parse_video_rotation(value) -> Optional[int]:
    if isinstance(value, str):
        value = value.strip()
        if not (value.isascii() and value.isdigit()):
            return None
        value = int(value)
    if type(value) is not int:
        return None
    return value if value in VALID_ROTATIONS else None


def engine_video_rotation(value) -> Optional[int]:
    """The value to send the engine, or None to send no key (today's request)."""
    return value if type(value) is int and value in ENGINE_ROTATIONS else None
