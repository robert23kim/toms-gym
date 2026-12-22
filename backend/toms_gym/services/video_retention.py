"""Delete an attempt's footage after a successful analysis when the uploader asked.

See docs/plans/2026-11-28-delete-video-after-analysis.md.
"""
import logging
import uuid
from urllib.parse import quote, unquote, urlparse

import sqlalchemy

logger = logging.getLogger(__name__)

_TRUTHY = {"true", "1", "on", "yes"}
_ORIGINAL_PREFIX = "videos/"
_ENGINE_PREFIX = "lifting/{attempt_id}/"
_MASKED_KEYS = ("video_url", "annotated_video_url", "clip_url", "summary_url", "normalized_video_url")


def parse_delete_flag(value) -> bool:
    if value is True:
        return True
    if isinstance(value, str):
        return value.strip().lower() in _TRUTHY
    return False


def _object_name(bucket_name, url):
    """Object name inside bucket_name for a stored URL, else None."""
    if not isinstance(url, str) or not url.strip() or not bucket_name:
        return None
    parsed = urlparse(url.strip())
    path = unquote(parsed.path or "")
    if parsed.scheme == "gs":
        if parsed.netloc != bucket_name:
            return None
        name = path.lstrip("/")
    elif parsed.scheme in ("http", "https") and parsed.netloc in (
            "storage.googleapis.com", "storage.cloud.google.com"):
        head, sep, name = path.lstrip("/").partition("/")
        if head != bucket_name or not sep:
            return None
    else:
        return None
    return name or None


def _attempt_prefix(attempt_id):
    try:
        canonical = str(uuid.UUID(str(attempt_id).strip()))
    except (ValueError, AttributeError, TypeError):
        return None
    return _ENGINE_PREFIX.format(attempt_id=canonical)


def attempt_object_names(bucket_name, video_url, attempt_id, extra_urls):
    """(object names, prefixes) in our bucket holding this attempt's footage."""
    names = []
    for url in [video_url, *(extra_urls or [])]:
        name = _object_name(bucket_name, url)
        if name and name not in names:
            names.append(name)
    prefix = _attempt_prefix(attempt_id)
    return names, [prefix] if prefix else []


def _scrub_clip_urls(value):
    if isinstance(value, dict):
        return {k: (None if k == "clip_url" else _scrub_clip_urls(v)) for k, v in value.items()}
    if isinstance(value, list):
        return [_scrub_clip_urls(v) for v in value]
    return value


def mask_deleted_video(row):
    """Pop video_deleted_at, set video_deleted, and null every footage URL when deleted."""
    deleted = row.pop("video_deleted_at", None) is not None
    row["video_deleted"] = deleted
    if deleted:
        for key in _MASKED_KEYS:
            if key in row:
                row[key] = None
        if "report" in row:
            row["report"] = _scrub_clip_urls(row["report"])
    return row


def _is_missing(exc):
    try:
        from google.api_core.exceptions import NotFound
    except ImportError:  # pragma: no cover
        return type(exc).__name__ == "NotFound"
    return isinstance(exc, NotFound)


_LOCK_ATTEMPT_SQL = """
    SELECT delete_video_after_analysis, video_deleted_at, video_url, lift_type
    FROM "Attempt" WHERE id = :id
    FOR UPDATE
"""

# A separate statement after the lock, so a requeue committed while we waited is seen.
_RESULT_SQL = """
    SELECT processing_status, annotated_video_url, summary_url, normalized_video_url
    FROM "LiftingResult" WHERE attempt_id = :id
"""


def _delete_names(bucket, names):
    for name in names:
        try:
            bucket.blob(name).delete()
        except Exception as exc:
            if not _is_missing(exc):
                raise


def _sweep_prefix(bucket, prefix):
    names = [b.name for b in bucket.list_blobs(prefix=prefix)]
    _delete_names(bucket, names)
    return len(names)


def _fail(outcome, attempt_id, reason, detail=""):
    outcome["reason"] = reason
    logger.warning(f"VIDEO_DELETE_FAILED attempt={attempt_id} reason={reason}{detail}")
    return outcome


def _null_reader_video(session, attempt_id):
    """The second engine's video sits under the swept prefix; drop its link too (savepoint: 023 may be absent)."""
    try:
        with session.begin_nested():
            session.execute(sqlalchemy.text("""
                UPDATE "Recount" SET reader_annotated_video_url = NULL, updated_at = now()
                WHERE attempt_id = :attempt_id AND reader_annotated_video_url IS NOT NULL
            """), {"attempt_id": attempt_id})
    except sqlalchemy.exc.DBAPIError as exc:
        logger.warning(f"RECOUNT_READER_VIDEO_NOT_NULLED attempt={attempt_id} {type(exc).__name__}")


def delete_attempt_video(get_connection, bucket, attempt_id):
    """Best-effort footage deletion; never raises. Returns {"deleted": bool, ...}.

    Holds the Attempt row lock from the status check to the mark, so a requeue
    (which takes the same lock) cannot slip between them.
    """
    outcome = {"attempt_id": str(attempt_id), "deleted": False, "objects": 0, "reason": None}
    session = None
    try:
        prefix = _attempt_prefix(attempt_id)
        session = get_connection()
        row = session.execute(sqlalchemy.text(_LOCK_ATTEMPT_SQL), {"id": attempt_id}).fetchone()
        if row is None:
            outcome["reason"] = "no_attempt"
            return outcome
        if not row.delete_video_after_analysis:
            outcome["reason"] = "kept"
            return outcome
        if prefix is None:
            return _fail(outcome, attempt_id, "bad_attempt_id")
        if row.video_deleted_at is not None:
            session.commit()
            outcome["reason"] = "already_deleted"
            outcome["swept"] = _sweep_prefix(bucket, prefix)
            if outcome["swept"]:
                logger.warning(f"VIDEO_RESWEPT attempt={attempt_id} objects={outcome['swept']}")
            return outcome
        result = session.execute(sqlalchemy.text(_RESULT_SQL), {"id": attempt_id}).fetchone()
        if result is None or result.processing_status != "completed":
            outcome["reason"] = "not_completed"
            logger.info(f"Video kept until analysis completes: attempt={attempt_id}")
            return outcome
        if row.lift_type == "Auto":
            # No detected type means no score yet; keep the video so the owner can pick one and re-analyse.
            outcome["reason"] = "awaiting_lift_type"
            logger.info(f"Video kept until a lift type is set: attempt={attempt_id}")
            return outcome

        bucket_name = bucket.name
        original = _object_name(bucket_name, row.video_url)
        if not original or not original.startswith(_ORIGINAL_PREFIX):
            return _fail(outcome, attempt_id, "original_outside_bucket")
        if row.video_url != f"https://storage.googleapis.com/{bucket_name}/{original}":
            return _fail(outcome, attempt_id, "noncanonical_original")
        shared = session.execute(sqlalchemy.text("""
            SELECT COUNT(*) FROM "Attempt"
            WHERE id <> :id AND (strpos(video_url, :name) > 0 OR strpos(video_url, :quoted) > 0)
              AND created_at <= (SELECT created_at FROM "Attempt" WHERE id = :id)
        """), {"id": attempt_id, "name": original, "quoted": quote(original, safe="/")}).scalar() or 0
        if shared:
            return _fail(outcome, attempt_id, "original_shared", f" other_attempts={shared}")

        derived, _ = attempt_object_names(
            bucket_name, None, attempt_id,
            [result.annotated_video_url, result.summary_url, result.normalized_video_url])
        for blob in bucket.list_blobs(prefix=prefix):
            if blob.name not in derived:
                derived.append(blob.name)
        derived = [n for n in derived if n != original]
        names = derived + [original]

        # Derived copies first and the original last: a partial failure keeps the original, so a re-analysis still works.
        _delete_names(bucket, derived)
        _delete_names(bucket, [original])

        remaining = [n for n in names if bucket.blob(n).exists()]
        remaining += [b.name for b in bucket.list_blobs(prefix=prefix) if b.name not in remaining]
        if remaining:
            return _fail(outcome, attempt_id, "objects_remain",
                         f" remaining={len(remaining)} first={remaining[0]}")

        marked = session.execute(sqlalchemy.text("""
            UPDATE "Attempt" SET video_deleted_at = now()
            WHERE id = :id AND video_deleted_at IS NULL
            RETURNING video_deleted_at
        """), {"id": attempt_id}).fetchone()
        if marked is None:
            outcome["reason"] = "already_deleted"
            return outcome
        session.execute(sqlalchemy.text("""
            UPDATE "LiftingResult"
            SET annotated_video_url = NULL,
                summary_url = :summary_url,
                normalized_video_url = :normalized_video_url,
                updated_at = now()
            WHERE attempt_id = :attempt_id
        """), {
            "attempt_id": attempt_id,
            "summary_url": None if _object_name(bucket_name, result.summary_url) in names else result.summary_url,
            "normalized_video_url": (None if _object_name(bucket_name, result.normalized_video_url) in names
                                     else result.normalized_video_url),
        })
        _null_reader_video(session, attempt_id)
        session.commit()

        outcome.update(deleted=True, objects=len(names), deleted_at=marked[0])
        logger.info(f"VIDEO_DELETED attempt={attempt_id} objects={len(names)}")
        return outcome
    except Exception as exc:
        if session is not None:
            try:
                session.rollback()
            except Exception:
                pass
        outcome["reason"] = "error"
        logger.warning(f"VIDEO_DELETE_FAILED attempt={attempt_id} error={type(exc).__name__}: {exc}")
        return outcome
    finally:
        if session is not None:
            session.close()


_PENDING_SQL = """
    SELECT a.id
    FROM "Attempt" a
    JOIN "LiftingResult" lr ON lr.attempt_id = a.id
    JOIN "UserCompetition" uc ON uc.id = a.user_competition_id
    JOIN "User" u ON u.id = uc.user_id
    WHERE a.delete_video_after_analysis
      AND lr.processing_status = 'completed'
      AND a.lift_type <> 'Auto'
      AND a.id <> :exclude
      AND a.created_at > now() - make_interval(days => :days)
      AND (a.video_deleted_at IS NULL
           OR (NOT COALESCE(u.is_test, false) AND u.email IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM "AnalysisNotification" n
                               WHERE n.attempt_id = a.id AND n.result_type = 'video-deleted')))
    ORDER BY a.created_at DESC
    LIMIT :limit
"""


def pending_attempt_ids(get_connection, exclude, limit=5, days=14):
    """Flagged, analysed attempts whose deletion or deletion email has not landed yet."""
    session = get_connection()
    try:
        rows = session.execute(sqlalchemy.text(_PENDING_SQL),
                               {"exclude": exclude, "limit": limit, "days": days}).fetchall()
        session.commit()
        return [str(r[0]) for r in rows]
    finally:
        session.close()
