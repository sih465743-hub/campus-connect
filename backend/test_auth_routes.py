import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app import app


class FakeTable:
    def __init__(self, client, name):
        self.client = client
        self.name = name
        self.operation = "select"
        self.values = None

    def select(self, *_args, **_kwargs):
        self.operation = "select"
        return self

    def insert(self, values):
        self.operation = "insert"
        self.values = values
        return self

    def eq(self, *_args, **_kwargs):
        return self

    def limit(self, *_args, **_kwargs):
        return self

    def execute(self):
        if self.operation == "insert":
            self.client.inserted_registration = self.values
            return SimpleNamespace(data=[self.values])
        if self.name == "events":
            return SimpleNamespace(data=[{"id": "event-id", "capacity": 10, "status": "active"}])
        return SimpleNamespace(data=[])


class FakeClient:
    def __init__(self):
        self.inserted_registration = None

    def table(self, name):
        return FakeTable(self, name)


class AuthenticationBoundaryTests(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()

    def test_private_routes_reject_missing_bearer_token(self):
        protected_requests = (
            ("GET", "/api/me"),
            ("GET", "/api/me/registrations"),
            ("GET", "/api/events/event-id/registrations"),
            ("POST", "/api/registrations"),
        )

        for method, path in protected_requests:
            with self.subTest(method=method, path=path):
                response = self.client.open(path, method=method, json={})
                self.assertEqual(response.status_code, 401)
                self.assertEqual(response.get_json()["error"], "Authentication required")

    def test_cors_preflight_allows_authorization_header(self):
        response = self.client.options("/api/me")

        self.assertIn("Authorization", response.headers["Access-Control-Allow-Headers"])

    def test_registration_uses_authenticated_user_not_payload_identity(self):
        fake_client = FakeClient()
        authenticated_user = SimpleNamespace(id="trusted-user-id")
        with patch("app.authenticated_context", return_value=(fake_client, authenticated_user, None)):
            response = self.client.post(
                "/api/registrations",
                json={"event_id": "event-id", "user_id": "attacker-chosen-id"},
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(fake_client.inserted_registration["user_id"], "trusted-user-id")


if __name__ == "__main__":
    unittest.main()
