import os
import subprocess
import sys
from pathlib import Path


def test_render_dashboard(tmp_path):
    # Import in isolation because static routes are registered at startup.
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<main>Dashboard</main>")
    (tmp_path / "private.txt").write_text("private")
    subprocess.run(
        [sys.executable, "-c", """
import os
from fastapi.testclient import TestClient
from app.main import app

with TestClient(app, base_url="https://testserver") as client:
    assert client.get("/").status_code == 401
    client.auth = ("admin", os.environ["NETSPECTRE_ADMIN_PASSWORD"])
    for route in ("/", "/overview"):
        response = client.get(route)
        assert response.status_code == 200, response.text
        assert response.headers["content-type"].startswith("text/html")
        assert response.text == "<main>Dashboard</main>"
    assert client.get("/api/missing").status_code == 404
    assert client.get("/%2e%2e/private.txt").status_code == 404
"""],
        cwd=Path(__file__).resolve().parents[1],
        env=dict(os.environ, RENDER="true",
                 NETSPECTRE_ADMIN_PASSWORD="test-only-password-for-dashboard",
                 NETSPECTRE_SERVE_STATIC_DIR=str(static),
                 DATABASE_URL=f"sqlite:///{tmp_path / 'test.db'}"),
        check=True,
    )
