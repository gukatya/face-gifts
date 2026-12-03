from sqlalchemy.orm import Session
from ..models import EventLog

def log_action(db: Session, event_id: int, action: str, actor: dict, details: str | None = None) -> None:
    """Queue an audit row in the caller's transaction (committed together with the change)."""
    db.add(EventLog(
        event_id=event_id,
        action=action,
        actor=actor.get("name") or "Неизвестно",
        actor_role=actor.get("role") or None,
        verified=bool(actor.get("verified")),
        details=details,
    ))
