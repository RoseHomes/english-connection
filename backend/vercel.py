"""Vercel entrypoint for the same-origin API and compiled React application."""
from pathlib import Path

from fastapi import HTTPException

from backend.api import create_app

app = create_app(serverless=True)


@app.get("/api/{path:path}", include_in_schema=False)
@app.head("/api/{path:path}", include_in_schema=False)
@app.get("/api", include_in_schema=False)
@app.head("/api", include_in_schema=False)
def unknown_api_path():
    raise HTTPException(404, "API route unavailable")


app.frontend(
    "/", directory=Path(__file__).resolve().parents[1] / "frontend" / "dist",
    fallback="index.html", check_dir=False,
)
