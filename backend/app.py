import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from httpx import HTTPError as HttpxError
from postgrest import APIError
from supabase import Client, create_client
from supabase.lib.client_options import ClientOptions
from supabase_auth.errors import AuthApiError

load_dotenv(Path(__file__).with_name(".env"))

supabase_url = os.environ.get("SUPABASE_URL")
supabase_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
if not supabase_url or not supabase_key:
    raise RuntimeError("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set")

app = Flask(__name__)
supabase: Client = create_client(supabase_url, supabase_key)


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
    response.headers["Access-Control-Max-Age"] = "86400"
    return response


def authenticated_context():
    authorization = request.headers.get("Authorization", "")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None, None, (jsonify({"error": "Authentication required"}), 401)

    token = token.strip()
    client = create_client(
        supabase_url,
        supabase_key,
        ClientOptions(headers={"Authorization": f"Bearer {token}"}),
    )
    try:
        response = client.auth.get_user(token)
    except AuthApiError:
        return None, None, (jsonify({"error": "Invalid or expired session"}), 401)
    except HttpxError:
        app.logger.exception("Supabase Auth could not be reached")
        return None, None, (jsonify({"error": "Authentication service unavailable"}), 503)

    if not response.user:
        return None, None, (jsonify({"error": "Invalid or expired session"}), 401)
    return client, response.user, None


def user_access(client, user_id):
    memberships = (
        client.table("campus_memberships")
        .select("campus_id, role")
        .eq("user_id", user_id)
        .execute()
        .data
    )
    platform_roles = (
        client.table("platform_roles")
        .select("role")
        .eq("user_id", user_id)
        .execute()
        .data
    )
    owned_events = (
        client.table("events")
        .select("id")
        .eq("organizer_id", user_id)
        .limit(1)
        .execute()
        .data
    )
    roles = {"student"}
    roles.update(membership["role"] for membership in memberships)
    roles.update(role["role"] for role in platform_roles)
    if owned_events:
        roles.add("organizer")
    return roles, memberships


def database_error(error):
    app.logger.exception("Supabase request failed: %s", error)
    return jsonify({"error": "Database request failed"}), 500


@app.get("/")
def index():
    return jsonify({"message": "Events API", "endpoints": [
        "GET /api/events",
        "GET /api/events/<id>",
        "POST /api/registrations",
        "GET /api/me",
        "GET /api/me/registrations",
        "GET /api/events/<id>/registrations",
    ]})


@app.get("/api/events")
def list_events():
    try:
        response = supabase.table("events").select("*").execute()
        return jsonify(response.data)
    except APIError as error:
        return database_error(error)


@app.get("/api/events/<event_id>")
def get_event(event_id):
    try:
        response = supabase.table("events").select("*").eq("id", event_id).limit(1).execute()
        if not response.data:
            return jsonify({"error": "Event not found"}), 404
        return jsonify(response.data[0])
    except APIError as error:
        return database_error(error)


@app.get("/api/me")
def current_user():
    client, user, error = authenticated_context()
    if error:
        return error
    try:
        roles, memberships = user_access(client, str(user.id))
        return jsonify({
            "id": str(user.id),
            "email": user.email,
            "roles": sorted(roles),
            "campuses": memberships,
        })
    except APIError as error:
        return database_error(error)


@app.post("/api/registrations")
def create_registration():
    client, user, error = authenticated_context()
    if error:
        return error

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    event_id = payload.get("event_id")
    if not event_id:
        return jsonify({"error": "event_id is required"}), 400
    user_id = str(user.id)

    try:
        event_response = (
            client.table("events").select("id, capacity, status")
            .eq("id", event_id).limit(1).execute()
        )
        if not event_response.data:
            return jsonify({"error": "Event not found"}), 404

        existing = (
            client.table("registrations").select("id")
            .eq("user_id", user_id).eq("event_id", event_id).limit(1).execute()
        )
        if existing.data:
            return jsonify({"error": "User is already registered for this event"}), 409

        created = client.table("registrations").insert({
            "user_id": user_id,
            "event_id": event_id,
        }).execute()
        if not created.data:
            return jsonify({"error": "Registration could not be created"}), 500
        return jsonify(created.data[0]), 201
    except APIError as error:
        if getattr(error, "code", None) == "23505":
            return jsonify({"error": "User is already registered for this event"}), 409
        if getattr(error, "code", None) == "23514":
            return jsonify({"error": "Event is full"}), 409
        return database_error(error)


@app.get("/api/me/registrations")
def my_registrations():
    client, user, error = authenticated_context()
    if error:
        return error
    try:
        response = (
            client.table("registrations").select("*, events(*)")
            .eq("user_id", str(user.id)).execute()
        )
        return jsonify(response.data)
    except APIError as error:
        return database_error(error)


@app.get("/api/events/<event_id>/registrations")
def event_registrations(event_id):
    client, user, error = authenticated_context()
    if error:
        return error

    try:
        event_response = (
            client.table("events")
            .select("id, organizer_id, campus_id")
            .eq("id", event_id)
            .limit(1)
            .execute()
        )
        if not event_response.data:
            return jsonify({"error": "Event not found"}), 404

        event = event_response.data[0]
        roles, memberships = user_access(client, str(user.id))
        is_platform_admin = "platform_admin" in roles
        is_event_organizer = event.get("organizer_id") == str(user.id)
        is_campus_admin = any(
            membership["campus_id"] == event.get("campus_id")
            and membership["role"] == "campus_admin"
            for membership in memberships
        )
        if not (is_platform_admin or is_event_organizer or is_campus_admin):
            return jsonify({"error": "You do not have access to this event roster"}), 403

        response = (
            client.table("registrations").select("*, users(id, email, role)")
            .eq("event_id", event_id).execute()
        )
        return jsonify(response.data)
    except APIError as error:
        return database_error(error)


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 5000)),
        debug=False,
    )
