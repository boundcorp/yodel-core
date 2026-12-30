"""django-ergo tool module for @scout (uses real django_ergo.bots.bot_tool when installed)."""

from __future__ import annotations

try:
    from django_ergo.bots import bot_tool
except ImportError:  # pragma: no cover - optional in lean self-host builds
    def bot_tool(_fn=None, **_kwargs):
        def decorator(fn):
            fn._is_yodel_bot_tool = True
            return fn
        return decorator(_fn) if _fn is not None else decorator

from yodel_django.bots_runtime import YodelChannelToolkit


@bot_tool(description="Summarize recent voice transcripts, pins, and detached netsplit messages in an accessible crew.", takes_context=True)
def crew_catchup(ctx, crew_slug: str = "", minutes: int = 120) -> dict:
    tk = YodelChannelToolkit.from_context(ctx, bot_name="scout")
    return tk.get_recent_transcripts(crew_slug=crew_slug or None, minutes=minutes)


@bot_tool(description="Look up live crew GPS roster beacons and compute distance + bearing to a teammate.", takes_context=True)
def locate_teammate(ctx, query: str = "", crew_slug: str = "", my_lat: float | None = None, my_lon: float | None = None) -> dict:
    tk = YodelChannelToolkit.from_context(ctx, bot_name="scout")
    return tk.locate_teammate(query=query, crew_slug=crew_slug or None, my_lat=my_lat, my_lon=my_lon)


@bot_tool(description="Fetch live current weather (temp, wind, gusts) for GPS coordinates via Open-Meteo.", takes_context=True)
def current_weather(ctx, lat: float | None = None, lon: float | None = None, crew_slug: str = "") -> dict:
    tk = YodelChannelToolkit.from_context(ctx, bot_name="scout")
    return tk.get_weather(lat=lat, lon=lon, crew_slug=crew_slug or None)


@bot_tool(description="Drop a crew-wide Rally Pin on the Crew Map when permitted by the crew bot binding.", takes_context=True)
def drop_crew_pin(ctx, label: str, lat: float, lon: float, crew_slug: str = "", room_id: int = 101) -> dict:
    tk = YodelChannelToolkit.from_context(ctx, bot_name="scout")
    return tk.drop_rally_pin(crew_slug=crew_slug or None, label=label, lat=lat, lon=lon, room_id=room_id)
