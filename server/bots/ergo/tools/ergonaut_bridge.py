"""django-ergo tool module for @ergo (Ergonaut HTTP API bridge)."""

from __future__ import annotations

try:
    from django_ergo.bots import bot_tool
except ImportError:  # pragma: no cover - optional in lean self-host builds
    def bot_tool(_fn=None, **_kwargs):
        def decorator(fn):
            fn._is_yodel_bot_tool = True
            return fn
        return decorator(_fn) if _fn is not None else decorator

from yodel_django.bots_runtime import ask_ergonaut_server, list_ergonaut_bots


@bot_tool(description="List available bots on the configured Ergonaut server.", takes_context=True)
def ergo_list_bots(ctx) -> dict:
    return list_ergonaut_bots()


@bot_tool(description="Send a concise request to a named Ergonaut bot and return its reply.", takes_context=True)
def ergo_ask_bot(ctx, bot_name: str, message: str) -> dict:
    return ask_ergonaut_server(bot_name=bot_name, message=message)
