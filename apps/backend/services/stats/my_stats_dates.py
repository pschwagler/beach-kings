"""Calendar-day keys for the My Stats queries."""

from sqlalchemy import case, func

from backend.database.models import Session


def session_day_key():
    """Return a sortable ISO day for ISO and legacy US dates, or NULL."""
    raw = func.trim(Session.date)
    day = case(
        (raw.op("~")(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}($|[T ][0-9]{2}:[0-9]{2})"), func.left(raw, 10)),
        (
            raw.op("~")(r"^[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}$"),
            func.concat(
                func.split_part(raw, "/", 3),
                "-",
                func.lpad(func.split_part(raw, "/", 1), 2, "0"),
                "-",
                func.lpad(func.split_part(raw, "/", 2), 2, "0"),
            ),
        ),
    )
    return case((func.pg_input_is_valid(day, "date"), day))
