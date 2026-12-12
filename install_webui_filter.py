"""
Install and Activate Central Chat Logger Filter in Open WebUI.
Also backfills existing historical conversations from Open WebUI into MongoDB.
"""

import sqlite3
import json
import time
import urllib.request

DB_PATH = "/app/backend/data/webui.db"
BOT_LOG_URL = "http://bot:3000/api/internal/log-webui"
BOT_FALLBACK_URL = "http://bot:3000/api/internal/fallback-webui"

FILTER_CODE = '''"""
title: Central Chat Logger & Fallback Handler
author: BU Bot Admin
author_url: https://bu.ac.th
version: 1.2.0
description: Auto-routes queries to hybrid search, logs to central MongoDB, and seamlessly falls back to Agent LLM when LightRAG returns no-context.
"""

import asyncio
import json
import logging
import urllib.request
from typing import Optional, Any
from pydantic import BaseModel, Field

log = logging.getLogger(__name__)


class Filter:
    class Valves(BaseModel):
        bot_api_url: str = Field(
            default="http://bot:3000/api/internal/log-webui",
            description="URL to the central Bot Server internal logging API",
        )
        fallback_api_url: str = Field(
            default="http://bot:3000/api/internal/fallback-webui",
            description="URL to the central Bot Server fallback LLM API",
        )
        auto_hybrid_prefix: bool = Field(
            default=True,
            description="Automatically prepend /hybrid prefix to user queries if no mode prefix is provided",
        )

    def __init__(self):
        self.valves = self.Valves()

    async def inlet(self, body: dict, __user__: Optional[dict] = None) -> dict:
        """
        Inlet filter triggered before messages are sent to LightRAG.
        Ensures queries without prefix use /hybrid mode to search both Graph and Vector storage.
        """
        try:
            if not self.valves.auto_hybrid_prefix:
                return body

            messages = body.get("messages", [])
            for msg in reversed(messages):
                if msg.get("role") == "user":
                    content = msg.get("content", "")
                    if isinstance(content, str):
                        trimmed = content.strip()
                        # Known LightRAG command prefixes
                        prefixes = ("/hybrid", "/naive", "/local", "/global", "/mix", "/bypass", "/context")
                        if not any(trimmed.startswith(p) for p in prefixes):
                            msg["content"] = f"/hybrid {trimmed}"
                    break
        except Exception as e:
            log.warning(f"[CentralChatLogger] Inlet error: {e}")

        return body

    async def outlet(self, body: dict, __event_emitter__: Optional[Any] = None, __user__: Optional[dict] = None) -> dict:
        """
        Outlet filter triggered after assistant response generation is complete.
        1. Detects [no-context] from LightRAG and transparently falls back to Agent LLM.
        2. Logs the conversation to central Bot Server (MongoDB) for unified Live Support and analytics.
        """
        try:
            messages = body.get("messages", [])
            chat_id = body.get("chat_id", "")
            user_info = __user__ or {}

            user_id = user_info.get("email") or user_info.get("id") or "webui_user"
            user_name = user_info.get("name") or user_info.get("email") or "Open WebUI User"
            user_email = user_info.get("email") or ""

            # Find the latest assistant message and the preceding user message
            user_msg_content = ""
            assistant_msg_content = ""
            assistant_msg_ref = None

            for msg in reversed(messages):
                role = msg.get("role")
                content = msg.get("content") or ""
                if isinstance(content, list):
                    parts = []
                    for part in content:
                        if isinstance(part, dict) and part.get("type") == "text":
                            parts.append(part.get("text", ""))
                        elif isinstance(part, str):
                            parts.append(part)
                    content = " ".join(parts)

                if role == "assistant" and not assistant_msg_content:
                    assistant_msg_content = content
                    assistant_msg_ref = msg
                elif role == "user" and not user_msg_content:
                    # Strip auto-injected /hybrid prefix if present for clean logging
                    clean_user_content = content
                    if isinstance(clean_user_content, str) and clean_user_content.startswith("/hybrid "):
                        clean_user_content = clean_user_content[8:]
                    user_msg_content = clean_user_content
                    break

            # Check if LightRAG returned a no-context refusal (English or Thai)
            is_no_context = False
            if assistant_msg_content:
                lower_ans = assistant_msg_content.lower()
                no_context_indicators = (
                    "[no-context]",
                    "sorry, i'm not able to provide an answer",
                    "i do not have enough information to answer",
                    "ไม่มีข้อมูลเพียงพอ",
                    "ไม่สามารถให้ข้อมูล",
                    "ไม่มีข้อมูลที่จำเป็นในบริบท",
                    "ไม่ได้กล่าวถึงในบริบท"
                )
                if any(ind in lower_ans for ind in no_context_indicators):
                    is_no_context = True

            # If no-context, call fallback API to get a helpful answer from Agent LLM
            if is_no_context and user_msg_content and self.valves.fallback_api_url:
                try:
                    fallback_payload = json.dumps({
                        "userMessage": user_msg_content,
                        "messages": messages
                    }).encode("utf-8")
                    req = urllib.request.Request(
                        self.valves.fallback_api_url,
                        data=fallback_payload,
                        headers={"Content-Type": "application/json"},
                        method="POST"
                    )
                    with urllib.request.urlopen(req, timeout=15) as resp:
                        res_data = json.loads(resp.read().decode("utf-8"))
                        fallback_answer = res_data.get("answer")
                        if fallback_answer:
                            assistant_msg_content = fallback_answer
                            if assistant_msg_ref is not None:
                                assistant_msg_ref["content"] = fallback_answer
                            if __event_emitter__:
                                await __event_emitter__({
                                    "type": "replace",
                                    "data": {"content": fallback_answer}
                                })
                except Exception as fb_err:
                    log.warning(f"[CentralChatLogger] Fallback error: {fb_err}")

            if user_msg_content or assistant_msg_content:
                payload = {
                    "userId": user_id,
                    "userName": user_name,
                    "userEmail": user_email,
                    "chatId": chat_id,
                    "userMessage": user_msg_content,
                    "assistantMessage": assistant_msg_content,
                }

                def send_to_bot():
                    try:
                        req_data = json.dumps(payload).encode("utf-8")
                        req = urllib.request.Request(
                            self.valves.bot_api_url,
                            data=req_data,
                            headers={"Content-Type": "application/json"},
                            method="POST",
                        )
                        with urllib.request.urlopen(req, timeout=5) as resp:
                            pass
                    except Exception as e:
                        log.warning(f"[CentralChatLogger] Error sending log to bot: {e}")

                # Fire-and-forget in background threadpool so chat response is never blocked
                asyncio.create_task(asyncio.to_thread(send_to_bot))

        except Exception as e:
            log.warning(f"[CentralChatLogger] Outlet error: {e}")

        return body
'''

def install_filter():
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()

    # Find admin user id
    cur.execute("SELECT id, email, name FROM user WHERE role='admin' LIMIT 1")
    admin = cur.fetchone()
    admin_id = admin[0] if admin else "system"
    print(f"Found admin user: {admin}")

    filter_id = "central_chat_logger"
    meta_json = json.dumps({
        "description": "Automatically syncs and logs questions & answers to the central MongoDB database.",
        "manifest": {}
    })
    valves_json = json.dumps({
        "bot_api_url": BOT_LOG_URL,
        "fallback_api_url": BOT_FALLBACK_URL,
        "auto_hybrid_prefix": True
    })
    now = int(time.time())

    # Check if function already exists
    cur.execute("SELECT id FROM function WHERE id=?", (filter_id,))
    row = cur.fetchone()
    if row:
        print(f"Updating existing filter '{filter_id}'...")
        cur.execute("""
            UPDATE function
            SET content=?, meta=?, valves=?, is_active=1, is_global=1, updated_at=?
            WHERE id=?
        """, (FILTER_CODE, meta_json, valves_json, now, filter_id))
    else:
        print(f"Inserting new filter '{filter_id}'...")
        cur.execute("""
            INSERT INTO function (id, user_id, name, type, content, meta, valves, is_active, is_global, updated_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (filter_id, admin_id, "Central Chat Logger", "filter", FILTER_CODE, meta_json, valves_json, 1, 1, now, now))

    conn.commit()
    print("Filter installed and activated globally in webui.db!")

    # Verify
    cur.execute("SELECT id, name, type, is_active, is_global FROM function WHERE id=?", (filter_id,))
    print("Verified DB record:", cur.fetchone())
    conn.close()

def backfill_history():
    print("Backfilling historical chats from webui.db...")
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()

    # Get user details
    cur.execute("SELECT id, email, name FROM user")
    users = {u[0]: {"email": u[1], "name": u[2]} for u in cur.fetchall()}

    cur.execute("SELECT id, user_id, title, chat, updated_at, created_at FROM chat")
    chats = cur.fetchall()
    print(f"Found {len(chats)} chats in Open WebUI.")

    # We group messages by user so all their questions & answers appear in their unified session
    user_conversations = {}

    for c in chats:
        chat_id, u_id, title, chat_json_str, u_at, c_at = c
        user_info = users.get(u_id, {"email": u_id, "name": "Open WebUI User"})
        user_email = user_info["email"] or u_id

        if user_email not in user_conversations:
            user_conversations[user_email] = {
                "userId": user_email,
                "userName": user_info["name"] or user_email,
                "userEmail": user_email,
                "messages": []
            }

        try:
            chat_data = json.loads(chat_json_str)
            # Try history messages map first
            hist_messages = chat_data.get("history", {}).get("messages", {})
            if hist_messages:
                # Traverse or sort by timestamp if available
                # In Open WebUI, history.messages is a dict of message_id -> message object
                msgs_list = list(hist_messages.values())
                msgs_list.sort(key=lambda m: m.get("timestamp") or 0)
                for m in msgs_list:
                    role = m.get("role")
                    content = m.get("content") or ""
                    if role in ("user", "assistant") and content:
                        user_conversations[user_email]["messages"].append({
                            "role": role,
                            "content": content,
                            "timestamp": int(m.get("timestamp", 0) * 1000) if m.get("timestamp") else int(time.time() * 1000)
                        })
            else:
                # Fallback to chat_data['messages']
                for m in chat_data.get("messages", []):
                    role = m.get("role")
                    content = m.get("content") or ""
                    if role in ("user", "assistant") and content:
                        user_conversations[user_email]["messages"].append({
                            "role": role,
                            "content": content,
                            "timestamp": int(m.get("timestamp", 0) * 1000) if m.get("timestamp") else int(time.time() * 1000)
                        })
        except Exception as e:
            print(f"Error parsing chat {chat_id}: {e}")

    # Send each user's history to Bot internal API
    for email, udata in user_conversations.items():
        if not udata["messages"]:
            continue
        print(f"Syncing {len(udata['messages'])} messages for user {email}...")
        payload = {
            "userId": email,
            "userName": udata["userName"],
            "userEmail": email,
            "replace": True,
            "messages": udata["messages"]
        }
        try:
            data = json.dumps(payload).encode("utf-8")
            req = urllib.request.Request(
                BOT_LOG_URL,
                data=data,
                headers={"Content-Type": "application/json"},
                method="POST"
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                res_body = resp.read().decode("utf-8")
                print(f"Bot response for {email}: {res_body}")
        except Exception as e:
            print(f"Failed to sync for {email}: {e}")

    conn.close()

if __name__ == "__main__":
    install_filter()
    backfill_history()

