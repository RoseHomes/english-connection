"""Vercel entrypoint for the same-origin API and compiled React application."""
from pathlib import Path

from fastapi import HTTPException
from starlette.staticfiles import StaticFiles

from backend.api import create_app

app = create_app(serverless=True)


@app.get("/api/{path:path}", include_in_schema=False)
@app.head("/api/{path:path}", include_in_schema=False)
@app.get("/api", include_in_schema=False)
@app.head("/api", include_in_schema=False)
def unknown_api_path():
    raise HTTPException(404, "API route unavailable")


frontend = Path(__file__).resolve().parents[1] / "frontend" / "dist"
# Vercel discovers explicit Starlette mounts for CDN promotion. Keep the
# low-priority frontend route for the SPA document and direct chapter links.
app.mount("/assets", StaticFiles(directory=frontend / "assets", check_dir=False), name="frontend-assets")
app.frontend("/", directory=frontend, fallback="index.html", check_dir=False)
