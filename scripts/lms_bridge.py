#!/usr/bin/env python3
"""Daybreak <-> Indus LMS bridge.

Runs with the induslms-agent virtualenv, reuses its lms.py (read-only calls
only), refreshes the saved JWT when it has expired, and prints one JSON object:

  {"ok": true, "items": [...pending work...], "announcements": [...], "account": "..."}

Usage: <agent>/.venv/bin/python lms_bridge.py <path-to-induslms-agent>
"""
import contextlib
import io
import json
import os
import sys
from datetime import datetime, timezone


def out(obj):
    sys.stdout.write(json.dumps(obj, default=str))
    sys.exit(0)


agent_dir = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/induslms-agent")
if not os.path.exists(os.path.join(agent_dir, "lms.py")):
    out({"ok": False, "error": f"induslms-agent not found at {agent_dir}"})
sys.path.insert(0, agent_dir)
os.chdir(agent_dir)

import warnings  # noqa: E402
warnings.filterwarnings("ignore")

with contextlib.redirect_stdout(io.StringIO()):
    import lms  # noqa: E402


def is_unauthorized(payload):
    return isinstance(payload, dict) and payload.get("code") == "UNAUTHORIZED"


def fresh_token():
    data = lms.load_token()
    if not data or not data.get("access"):
        return None, None, "not signed in"
    tenant = (data.get("user", {}).get("roles") or [{}])[0].get("tenant_id")
    probe = lms.me(data["access"])
    if not is_unauthorized(probe):
        return data, tenant, None
    if not data.get("refresh"):
        return None, None, "session expired"
    r = lms.refresh_token(data["refresh"])
    if not isinstance(r, dict) or not r.get("access"):
        return None, None, "session expired"
    data["access"] = r["access"]
    if r.get("refresh"):
        data["refresh"] = r["refresh"]
    with contextlib.redirect_stdout(io.StringIO()):
        lms.save_token(data)
    return data, tenant, None


def parse_dt(s):
    if not s:
        return None
    try:
        d = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except Exception:
        return None


DONE = {"submitted", "completed", "graded", "evaluated", "attempted", "done", "reviewed", "closed"}

try:
    data, tenant, err = fresh_token()
    if err:
        out({"ok": False, "error": err})
    tok = data["access"]
    now = datetime.now(timezone.utc)
    items = []

    ov = lms.assignments_overview(tok, tenant)

    for a in (ov.get("assessments") or {}).get("results") or []:
        inner = a.get("assessment") or {}
        status = str(a.get("status") or "").lower()
        due = parse_dt(inner.get("due_date"))
        if status in DONE:
            continue
        if due and (now - due).days > 14:
            continue  # long past — not useful on a morning brief
        items.append({
            "id": f"assess-{a.get('id') or inner.get('id')}",
            "title": inner.get("title") or "Assessment",
            "subject": inner.get("subject") or "",
            "kind": inner.get("assessment_type") or inner.get("type") or "Assessment",
            "teacher": inner.get("teacher_name") or "",
            "due": due.isoformat() if due else None,
            "status": a.get("status") or "pending",
        })

    for t in (ov.get("eol") or {}).get("results") or []:
        status = str(t.get("status") or "").lower()
        if status in DONE or t.get("score") is not None:
            continue
        due = parse_dt(t.get("available_until"))
        if due and due < now:
            continue
        items.append({
            "id": f"eol-{t.get('id')}",
            "title": t.get("title") or "End-of-lesson test",
            "subject": t.get("subject") or "",
            "kind": "EOL test",
            "teacher": "",
            "due": due.isoformat() if due else None,
            "dueText": t.get("expires_message") or "",
            "status": t.get("status") or "pending",
        })

    new_resources = []
    for r in ((ov.get("resources") or {}).get("results") or [])[:8]:
        created = parse_dt(r.get("created_at") or r.get("updated_at"))
        if created and (now - created).days <= 3:
            new_resources.append({"title": r.get("title"), "teacher": r.get("teacher_name"), "date": created.isoformat()})

    notes = []
    try:
        n = lms.api_get_json(tok, f"/api/v1/tenants/{tenant}/notifications/", {"limit": 15}) if hasattr(lms, "api_get_json") else {}
        for x in (n.get("results") if isinstance(n, dict) else []) or []:
            if x.get("is_read"):
                continue
            notes.append({"title": x.get("title") or x.get("message") or "", "date": x.get("created_at")})
    except Exception:
        pass

    items.sort(key=lambda i: i["due"] or "9999")
    out({
        "ok": True,
        "account": data.get("user", {}).get("email", ""),
        "items": items,
        "newResources": new_resources,
        "notifications": notes[:8],
    })
except SystemExit:
    raise
except Exception as e:  # never crash the brief
    out({"ok": False, "error": f"{type(e).__name__}: {e}"})
