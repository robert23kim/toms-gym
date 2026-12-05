import uuid
from unittest.mock import patch

import pytest
import sqlalchemy
from flask import Flask
from sqlalchemy.orm import sessionmaker

from toms_gym.routes.attempt_routes import attempt_bp

ATTEMPT_ID = str(uuid.uuid4())


@pytest.fixture
def factory():
    engine = sqlalchemy.create_engine("sqlite://")
    with engine.begin() as c:
        c.execute(sqlalchemy.text(
            'CREATE TABLE "Attempt" (id TEXT PRIMARY KEY, lift_type TEXT, weight_kg REAL, status TEXT, video_url TEXT)'))
        c.execute(sqlalchemy.text(
            "INSERT INTO \"Attempt\" VALUES (:id, 'Situp', 0, 'completed', 'https://x/v.mp4')"), {"id": ATTEMPT_ID})
    return sessionmaker(bind=engine)


@pytest.fixture
def client(factory):
    app = Flask(__name__)
    app.register_blueprint(attempt_bp)
    with patch("toms_gym.routes.attempt_routes.get_db_connection", side_effect=lambda: factory()):
        yield app.test_client()


def test_get_attempt_returns_the_row_as_a_mapping(client):
    resp = client.get(f"/attempts/{ATTEMPT_ID}")
    assert resp.status_code == 200, resp.get_json()
    assert resp.get_json()["attempt"] == {
        "id": ATTEMPT_ID, "lift_type": "Situp", "weight_kg": 0, "status": "completed", "video_url": "https://x/v.mp4",
    }


def test_get_attempt_unknown_id_is_404(client):
    assert client.get(f"/attempts/{uuid.uuid4()}").status_code == 404
