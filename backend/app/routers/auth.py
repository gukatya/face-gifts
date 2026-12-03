import os
from typing import Optional
from urllib.parse import unquote
from fastapi import APIRouter, HTTPException, Header
from pydantic import BaseModel

router = APIRouter(prefix="/auth", tags=["auth"])

ADMIN_TOKEN    = os.getenv("ADMIN_TOKEN",    "face-admin-token")
EMPLOYEE_TOKEN = os.getenv("EMPLOYEE_TOKEN", "face-employee-token")
# Personal token of the manager, Nika (reduced admin). Unlike the shared role tokens it
# identifies one person, so her actions can be attributed reliably.
MANAGER_TOKEN  = os.getenv("MANAGER_TOKEN", "")

# Individual user accounts. Passwords can be overridden via env vars.
_USERS = {
    "kate": {
        "name": "Кейт",
        "position": "Creative Director",
        "password": os.getenv("KATE_PASSWORD", "kate-face-2025"),
        "role": "admin",
        "token": ADMIN_TOKEN,
    },
    "kristina": {
        "name": "Кристина",
        "position": "Head of SMM",
        "password": os.getenv("KRISTINA_PASSWORD", "kristina-face-2025"),
        "role": "admin",
        "token": ADMIN_TOKEN,
    },
    "nika": {
        "name": "Ника",
        "position": "SMM",
        "password": os.getenv("NIKA_PASSWORD", "nika-face-2025"),
        "role": "employee",
        "token": EMPLOYEE_TOKEN,
    },
    "inna": {
        "name": "Инна",
        "position": "SMM",
        "password": os.getenv("INNA_PASSWORD", "inna-face-2025"),
        "role": "employee",
        "token": EMPLOYEE_TOKEN,
    },
    "dasha": {
        "name": "Даша",
        "position": "SMM",
        "password": os.getenv("DASHA_PASSWORD", "dasha-face-2025"),
        "role": "employee",
        "token": EMPLOYEE_TOKEN,
    },
    "nastya": {
        "name": "Настя",
        "position": "SMM",
        "password": os.getenv("NASTYA_PASSWORD", "nastya-face-2025"),
        "role": "employee",
        "token": EMPLOYEE_TOKEN,
    },
}


# Nika (Veronika) is the manager: when a personal MANAGER_TOKEN is configured she
# is upgraded from employee to manager. Without it she stays a regular employee.
if MANAGER_TOKEN:
    _USERS["nika"]["role"] = "manager"
    _USERS["nika"]["position"] = "Manager"
    _USERS["nika"]["token"] = MANAGER_TOKEN


class LoginRequest(BaseModel):
    username: str
    password: str


@router.post("/login")
def login(payload: LoginRequest):
    user = _USERS.get(payload.username.lower().strip())
    if not user or user["password"] != payload.password:
        raise HTTPException(status_code=401, detail="Неверный логин или пароль")
    return {"role": user["role"], "token": user["token"], "name": user["name"]}


def _role_for_token(token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    if token == ADMIN_TOKEN:
        return "admin"
    if MANAGER_TOKEN and token == MANAGER_TOKEN:
        return "manager"
    if token == EMPLOYEE_TOKEN:
        return "employee"
    return None


@router.get("/me")
def me(x_auth_token: Optional[str] = Header(None)):
    role = _role_for_token(x_auth_token)
    if role:
        return {"role": role}
    raise HTTPException(status_code=401, detail="Не авторизован")


def require_admin(x_auth_token: Optional[str] = Header(None)):
    if x_auth_token != ADMIN_TOKEN:
        raise HTTPException(status_code=403, detail="Только администратор")


def require_staff(x_auth_token: Optional[str] = Header(None)):
    """Admin or manager: may approve events and set approval/shipping marks."""
    if _role_for_token(x_auth_token) not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Недостаточно прав")


_ROLE_LABELS = {"admin": "Администратор", "manager": "Менеджер", "employee": "Сотрудник"}


def get_actor(
    x_auth_token: Optional[str] = Header(None),
    x_user_name: Optional[str] = Header(None),
) -> dict:
    """Who is performing the request.

    The manager has a personal token, so her name is verified. Admin and employee
    tokens are shared, so the name comes from the client (X-User-Name, URL-encoded)
    and is only informational.
    """
    role = _role_for_token(x_auth_token)
    if role == "manager":
        name = next((u["name"] for u in _USERS.values() if u["role"] == "manager"), "Менеджер")
        return {"name": name, "role": role, "verified": True}
    name = unquote(x_user_name).strip()[:100] if x_user_name else ""
    return {"name": name or _ROLE_LABELS.get(role or "", "Неизвестно"), "role": role or "", "verified": False}
