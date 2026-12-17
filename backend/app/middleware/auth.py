import json
import urllib.request
import uuid
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from ..config import settings

bearer_scheme = HTTPBearer(auto_error=False)


def verify_supabase_or_local_jwt(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> uuid.UUID:
    """Validate Bearer JWT using Supabase JWT secret (if configured) or local SECRET_KEY."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token",
        )

    token = credentials.credentials
    secrets_to_try = [s for s in (settings.SUPABASE_JWT_SECRET, settings.SECRET_KEY) if s]

    for secret in secrets_to_try:
        try:
            payload = jwt.decode(
                token,
                secret,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
            sub = payload.get("sub")
            if not sub:
                continue
            return uuid.UUID(str(sub))
        except (jwt.PyJWTError, ValueError):
            continue

    if settings.SUPABASE_URL and settings.SUPABASE_ANON_KEY:
        try:
            req = urllib.request.Request(
                f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/user",
                headers={
                    "Authorization": f"Bearer {token}",
                    "apikey": settings.SUPABASE_ANON_KEY,
                },
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    if data.get("id"):
                        return uuid.UUID(str(data["id"]))
        except Exception:
            pass

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired authentication token",
    )
