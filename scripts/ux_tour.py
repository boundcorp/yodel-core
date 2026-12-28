#!/usr/bin/env python3
"""
Deterministic end-to-end Android emulator UX test & screenshot capture suite for Yodel.

Exercises every major screen and critical invariant on a headless Android emulator:
  1. Launch & initial Home render check
  2. Settings -> enable Self-Loopback + 25% simulated loss -> TEST YODEL -> verify Yodel-ARQ repair + CLIP_TRANSCRIPT caption
  3. Wake Words screen render check
  4. Crew QR Sync screen + TEST ROUND-TRIP import verification
  5. Radio & Crew Hub -> 3 Hops -> add custom room #GRINDTEST
  6. Force-stop & cold relaunch -> assert #GRINDTEST & persisted Voice Feed survive restart!
  7. Cleanup #GRINDTEST so the emulator stays tidy

Outputs PNG screenshots and `ux_tour_report.json` for multimodal visual critique.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

ADB = os.environ.get("ADB", "/home/linked/Android/Sdk/platform-tools/adb")
ANDROID_CLI = os.environ.get("ANDROID_CLI", "/home/linked/.local/bin/android")
PACKAGE = "net.boundcorp.yodel"


def run(cmd, check=True, timeout=30):
    return subprocess.run(cmd, text=True, capture_output=True, check=check, timeout=timeout)


def adb(device, *args, check=True):
    return run([ADB, "-s", device, *args], check=check)


def get_layout_nodes(device):
    out = run([ANDROID_CLI, "layout", "--device", device], timeout=20).stdout
    data = json.loads(out)
    nodes = []

    def walk(n):
        nodes.append(n)
        for key in ("children", "content"):
            for c in n.get(key, []):
                walk(c)

    for w in data:
        walk(w)
    return nodes


def all_texts(nodes):
    return [n.get("text", "") for n in nodes if n.get("text")]


def parse_center(node):
    m = re.match(r"\[(\d+),(\d+)\]", node.get("center", ""))
    return (m.group(1), m.group(2)) if m else None


def tap_node(device, node):
    xy = parse_center(node)
    if not xy:
        return False
    adb(device, "shell", "input", "tap", xy[0], xy[1])
    return True


def find_node(nodes, *, text=None, text_contains=None, content_desc=None, cls=None):
    for n in nodes:
        if text is not None and n.get("text") == text:
            return n
        if content_desc is not None and n.get("content-desc") == content_desc:
            return n
        if text_contains is not None and text_contains in (n.get("text") or ""):
            return n
        if cls is not None and n.get("class") == cls:
            return n
    return None


def wait_for_text(device, target, timeout_s=15.0):
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            nodes = get_layout_nodes(device)
            if any(target in t for t in all_texts(nodes)):
                return nodes
        except Exception:
            pass
        time.sleep(1.0)
    return []


def screenshot(device, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    run([ANDROID_CLI, "screen", "capture", "--device", device, "--output", str(path)], timeout=20)
    return str(path)


def launch_app(device):
    adb(device, "reverse", "tcp:8081", "tcp:8081")
    for perm in (
        "android.permission.RECORD_AUDIO",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.BLUETOOTH_SCAN",
        "android.permission.BLUETOOTH_CONNECT",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.ACCESS_COARSE_LOCATION",
    ):
        adb(device, "shell", "pm", "grant", PACKAGE, perm, check=False)
    adb(device, "shell", "am", "force-stop", PACKAGE)
    adb(device, "shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1")
    nodes = wait_for_text(device, "HOLD TO YODEL", timeout_s=20.0)
    return nodes


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--device", default="emulator-5554")
    parser.add_argument("--out-dir", default="/tmp/yodel-ux-tour")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    report = {"device": args.device, "checks": [], "screenshots": [], "passed": True}

    def record(name, ok, detail=""):
        report["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
        if not ok:
            report["passed"] = False
        print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""), flush=True)

    # 1. Cold launch & initial Home verification
    nodes = launch_app(args.device)
    record("home_cold_launch", bool(nodes), f"{len(nodes)} UI nodes")
    if not nodes:
        (out_dir / "ux_tour_report.json").write_text(json.dumps(report, indent=2))
        sys.exit(1)
    report["screenshots"].append(screenshot(args.device, out_dir / "01_home_initial.png"))

    # 2. Settings -> Self-Loopback ON + 25% loss -> Save -> TEST YODEL -> verify ARQ repair + caption
    gear = find_node(nodes, text="⚙") or find_node(nodes, content_desc="⚙")
    if gear and tap_node(args.device, gear):
        time.sleep(1.0)
        snodes = get_layout_nodes(args.device)
        sw = find_node(snodes, cls="android.widget.Switch")
        if sw and sw.get("checked") is not True and sw.get("text") != "ON":
            # Toggle switch on if off
            tap_node(args.device, sw)
            time.sleep(0.4)
        # Set mock loss to 25 (last EditText in settings modal)
        edits = [n for n in snodes if n.get("class") == "android.widget.EditText"]
        if len(edits) >= 3:
            tap_node(args.device, edits[2])
            time.sleep(0.3)
            adb(args.device, "shell", "input", "keyevent", "KEYCODE_MOVE_END")
            for _ in range(4):
                adb(args.device, "shell", "input", "keyevent", "KEYCODE_DEL")
            adb(args.device, "shell", "input", "text", "25")
            adb(args.device, "shell", "input", "keyevent", "KEYCODE_BACK")
            time.sleep(0.4)
        snodes = get_layout_nodes(args.device)
        save_btn = find_node(snodes, text="Save")
        if save_btn:
            tap_node(args.device, save_btn)
            time.sleep(0.8)

    nodes = get_layout_nodes(args.device)
    test_btn = find_node(nodes, text="TEST YODEL")
    if test_btn:
        tap_node(args.device, test_btn)
        time.sleep(3.5)
    nodes = get_layout_nodes(args.device)
    texts = all_texts(nodes)
    has_caption = any("Radio check on" in t or "Checking in on" in t or "Long-range link check" in t for t in texts)
    has_feed = any("VERIFIED FEED (" in t and not t.startswith("VERIFIED FEED (0/") for t in texts)
    record("arq_and_caption_delivery", has_caption and has_feed, f"caption={has_caption}, feed={has_feed}")
    report["screenshots"].append(screenshot(args.device, out_dir / "02_home_arq_captions.png"))

    # 3. Wake Words screen (via 4-tab bottom nav WAKE) + live per-rule threshold tuning check
    wake_btn = find_node(nodes, text="WAKE") or find_node(nodes, text_contains="WAKE (")
    if wake_btn and tap_node(args.device, wake_btn):
        wnodes = wait_for_text(args.device, "WAKE WORDS", timeout_s=8.0)
        plus5 = find_node(wnodes, text="+5%")
        thresh_ok = False
        if plus5 and tap_node(args.device, plus5):
            time.sleep(0.5)
            wnodes = get_layout_nodes(args.device)
            thresh_ok = any("Threshold for " in t for t in all_texts(wnodes))
        record("wake_words_screen", bool(wnodes) and thresh_ok, f"threshold_tuned={thresh_ok}")
        report["screenshots"].append(screenshot(args.device, out_dir / "03_wake_words.png"))
        # Restore -5% so emulator stays tidy
        minus5 = find_node(wnodes, text="−5%")
        if minus5:
            tap_node(args.device, minus5)
            time.sleep(0.3)
        back = find_node(wnodes, text="← YODEL") or find_node(wnodes, text="← Back")
        if back:
            tap_node(args.device, back)
        else:
            adb(args.device, "shell", "input", "keyevent", "KEYCODE_BACK")
        time.sleep(1.0)
    else:
        record("wake_words_screen", False, "WAKE button not found")

    # 4. Crew QR Sync + round-trip import (via 4-tab bottom nav CREW)
    nodes = get_layout_nodes(args.device)
    qr_btn = find_node(nodes, text="CREW") or find_node(nodes, text="CREW QR")
    if qr_btn and tap_node(args.device, qr_btn):
        qnodes = wait_for_text(args.device, "CREW QR SYNC", timeout_s=8.0)
        rt_btn = find_node(qnodes, text="TEST ROUND-TRIP")
        if rt_btn:
            tap_node(args.device, rt_btn)
            time.sleep(1.0)
        qnodes = get_layout_nodes(args.device)
        synced = any("Synced crew" in t for t in all_texts(qnodes))
        record("crew_qr_round_trip", bool(qnodes) and synced, f"synced={synced}")
        report["screenshots"].append(screenshot(args.device, out_dir / "04_crew_qr.png"))
        back = find_node(qnodes, text="← Back")
        if back:
            tap_node(args.device, back)
        else:
            adb(args.device, "shell", "input", "keyevent", "KEYCODE_BACK")
        time.sleep(1.0)
    else:
        record("crew_qr_round_trip", False, "CREW button not found")

    # 5. Radio & Crew Hub (via 4-tab bottom nav GEAR) -> 3 Hops + Add custom room #GRINDTEST
    nodes = get_layout_nodes(args.device)
    hub_btn = find_node(nodes, text="GEAR") or find_node(nodes, text="Radio Hub")
    if hub_btn and tap_node(args.device, hub_btn):
        rnodes = wait_for_text(args.device, "RADIO & CREW HUB", timeout_s=8.0)
        hops3 = find_node(rnodes, text="3 Hops")
        if hops3:
            tap_node(args.device, hops3)
            time.sleep(0.4)
        room_input = find_node(rnodes, cls="android.widget.EditText")
        if room_input:
            tap_node(args.device, room_input)
            time.sleep(0.3)
            adb(args.device, "shell", "input", "text", "GRINDTEST")
            adb(args.device, "shell", "input", "keyevent", "KEYCODE_BACK")
            time.sleep(0.4)
            rnodes = get_layout_nodes(args.device)
            add_btn = find_node(rnodes, text="ADD")
            if add_btn:
                tap_node(args.device, add_btn)
                time.sleep(0.8)
        rnodes = get_layout_nodes(args.device)
        has_room = any("#GRINDTEST" in t for t in all_texts(rnodes))
        record("radio_hub_and_custom_room", bool(rnodes) and has_room, f"has_room={has_room}")
        report["screenshots"].append(screenshot(args.device, out_dir / "05_radio_hub.png"))
    else:
        record("radio_hub_and_custom_room", False, "GEAR button not found")

    # 6. Cold Force-Stop & Relaunch Persistence Assertion + Daylight Glare + Design System check
    nodes_after = launch_app(args.device)
    texts_after = all_texts(nodes_after)
    persisted_room = any("#GRINDTEST" in t for t in texts_after)
    persisted_feed = any("VERIFIED FEED (" in t and not t.startswith("VERIFIED FEED (0/") for t in texts_after)
    record(
        "persistence_across_restart",
        persisted_room and persisted_feed,
        f"room={persisted_room}, feed={persisted_feed}",
    )

    # Toggle Daylight High-Contrast mode & capture Home + Radio Hub in Daylight
    glare_btn = find_node(nodes_after, content_desc="Toggle Daylight Glare Mode")
    if glare_btn and tap_node(args.device, glare_btn):
        time.sleep(0.8)
        report["screenshots"].append(screenshot(args.device, out_dir / "06_home_daylight_glare.png"))
        day_nodes = get_layout_nodes(args.device)
        day_gear = find_node(day_nodes, text="GEAR")
        if day_gear and tap_node(args.device, day_gear):
            rday = wait_for_text(args.device, "RADIO & CREW HUB", timeout_s=8.0)
            if rday:
                report["screenshots"].append(screenshot(args.device, out_dir / "08_radio_hub_daylight.png"))
                back_day = find_node(rday, text="← Back")
                if back_day:
                    tap_node(args.device, back_day)
                    time.sleep(0.8)
        nodes_after = get_layout_nodes(args.device)
        glare_btn2 = find_node(nodes_after, content_desc="Toggle Daylight Glare Mode")
        if glare_btn2:
            tap_node(args.device, glare_btn2)
            time.sleep(0.5)

    # Open Design System Showcase via brand logo & capture
    nodes_after = get_layout_nodes(args.device)
    logo_btn = find_node(nodes_after, content_desc="Open Yodel Design System")
    if logo_btn and tap_node(args.device, logo_btn):
        dnodes = wait_for_text(args.device, "YODEL DESIGN KIT", timeout_s=8.0)
        record("design_system_showcase", bool(dnodes))
        report["screenshots"].append(screenshot(args.device, out_dir / "07_design_system.png"))
        back = find_node(dnodes, text="← Back")
        if back:
            tap_node(args.device, back)
            time.sleep(0.8)

    # 7. Multi-Peer Two-Way Encrypted Mesh + Selective NACK Repair Integration Test (host peer_sim.py -> emulator)
    nodes_after = get_layout_nodes(args.device)
    main_pill = find_node(nodes_after, text="#MAIN")
    if main_pill:
        tap_node(args.device, main_pill)
        time.sleep(0.5)
    # Reset local mock loss to 0% so only peer_sim's withheld frames trigger NACK
    gear = find_node(nodes_after, text="⚙") or find_node(nodes_after, content_desc="⚙")
    if gear and tap_node(args.device, gear):
        time.sleep(0.8)
        snodes = get_layout_nodes(args.device)
        edits = [n for n in snodes if n.get("class") == "android.widget.EditText"]
        if len(edits) >= 3:
            tap_node(args.device, edits[2])
            time.sleep(0.2)
            adb(args.device, "shell", "input", "keyevent", "KEYCODE_MOVE_END")
            for _ in range(4):
                adb(args.device, "shell", "input", "keyevent", "KEYCODE_DEL")
            adb(args.device, "shell", "input", "text", "0")
            adb(args.device, "shell", "input", "keyevent", "KEYCODE_BACK")
            time.sleep(0.3)
        snodes = get_layout_nodes(args.device)
        save_btn = find_node(snodes, text="Save")
        if save_btn:
            tap_node(args.device, save_btn)
            time.sleep(0.6)

    repo_root = Path(__file__).resolve().parent.parent
    # Inject real Android GPS fix into emulator so selfLocation + relative bearings compute end-to-end
    adb(args.device, "emu", "geo", "fix", "-119.8850", "39.3280", "2520", check=False)
    time.sleep(0.6)
    adb(args.device, "emu", "redir", "add", "udp:49152:49152", check=False)
    try:
        # Launch TWO simultaneous encrypted remote peers (AUDREY 1-HOP NE + MARCO DIRECT NW)
        # with distinct clip IDs, distinct GPS coordinates, distinct chimes, and overlapping NACK drops.
        audrey_cmd = [
            sys.executable,
            str(repo_root / "scripts" / "peer_sim.py"),
            "--target",
            "127.0.0.1",
            "--room",
            "101",
            "--sender-id",
            str(0xA001),
            "--clip-id",
            "4101",
            "--callsign",
            "AUDREY",
            "--lat",
            "39.3315",
            "--lon",
            "-119.8810",
            "--alt",
            "2558",
            "--pin-label",
            "Meet Point",
            "--pin-lat",
            "39.3298",
            "--pin-lon",
            "-119.8832",
            "--pin-alt",
            "2540",
            "--drop-frames",
            "2,5",
            "--hop-count",
            "1",
            "--wait-nack",
            "8.0",
            "--require-nack",
        ]
        marco_cmd = [
            sys.executable,
            str(repo_root / "scripts" / "peer_sim.py"),
            "--target",
            "127.0.0.1",
            "--room",
            "101",
            "--sender-id",
            str(0xB002),
            "--clip-id",
            "4102",
            "--callsign",
            "MARCO",
            "--lat",
            "39.3306",
            "--lon",
            "-119.8886",
            "--alt",
            "2496",
            "--caption",
            "MARCO checking in from west sector, copy?",
            "--drop-frames",
            "1,4",
            "--hop-count",
            "0",
            "--wait-nack",
            "8.0",
            "--require-nack",
        ]
        proc_audrey = subprocess.Popen(audrey_cmd, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        proc_marco = subprocess.Popen(marco_cmd, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        out_a, err_a = proc_audrey.communicate(timeout=22)
        out_m, err_m = proc_marco.communicate(timeout=22)
        time.sleep(1.2)
        pnodes = get_layout_nodes(args.device)
        ptexts = all_texts(pnodes)
        has_audrey = any("AUDREY" in t for t in ptexts)
        has_marco = any("MARCO" in t for t in ptexts)
        has_hop = any("1-HOP" in t for t in ptexts)
        has_direct = any("DIRECT" in t for t in ptexts)
        repaired_count = sum(1 for t in ptexts if "REPAIRED ✓ +2fr" in t)
        has_audrey_cap = any("Copy from AUDREY" in t for t in ptexts)
        has_marco_cap = any("MARCO checking in" in t for t in ptexts)
        ok_peer = (
            (proc_audrey.returncode == 0)
            and (proc_marco.returncode == 0)
            and has_audrey
            and has_marco
            and has_hop
            and has_direct
            and (repaired_count >= 2)
            and has_audrey_cap
            and has_marco_cap
        )
        record(
            "multi_peer_nack_repair_and_roster",
            ok_peer,
            f"rc=({proc_audrey.returncode},{proc_marco.returncode}), audrey={has_audrey}, marco={has_marco}, hop={has_hop}, direct={has_direct}, repaired_n={repaired_count}, caps=({has_audrey_cap},{has_marco_cap})",
        )
        report["screenshots"].append(screenshot(args.device, out_dir / "09_multi_peer_repaired.png"))

        # 7a. Test REPAIRED status filter + Clip Telemetry Inspector modal on repaired peer clip
        rep_filter = find_node(pnodes, text_contains="REPAIRED (")
        if rep_filter:
            tap_node(args.device, rep_filter)
            time.sleep(0.5)
        pnodes_rep = get_layout_nodes(args.device)
        rep_badge = find_node(pnodes_rep, text="REPAIRED ✓ +2fr")
        inspected_ok = False
        if rep_badge and tap_node(args.device, rep_badge):
            time.sleep(0.6)
            inodes = get_layout_nodes(args.device)
            itexts = all_texts(inodes)
            inspected_ok = (
                any("CLIP TELEMETRY" in t for t in itexts)
                and any(("1-HOP RELAY" in t or "DIRECT RF" in t) for t in itexts)
                and any("25% lost" in t for t in itexts)
            )
            report["screenshots"].append(screenshot(args.device, out_dir / "12_clip_telemetry_sheet.png"))
            close_btn = find_node(inodes, text="Close")
            if close_btn:
                tap_node(args.device, close_btn)
                time.sleep(0.4)
        record("clip_telemetry_inspector", inspected_ok, f"inspected={inspected_ok}")
        # Reset filter to ALL
        pnodes = get_layout_nodes(args.device)
        all_filter = find_node(pnodes, text_contains="ALL (")
        if all_filter:
            tap_node(args.device, all_filter)
            time.sleep(0.4)
        pnodes = get_layout_nodes(args.device)

        # 7b. Expand inline Crew Map Widget on Home -> verify BOTH encrypted GPS peers (AUDREY NE + MARCO NW) & Rally Pins
        map_btn = find_node(pnodes, content_desc="Toggle Crew Map") or find_node(pnodes, text_contains="MAP")
        if map_btn and tap_node(args.device, map_btn):
            time.sleep(0.9)
            mnodes = get_layout_nodes(args.device)
            drop_btn = find_node(mnodes, content_desc="Drop Rally Pin") or find_node(mnodes, text_contains="DROP PIN")
            if drop_btn:
                tap_node(args.device, drop_btn)
                time.sleep(0.5)
                pcomposer = get_layout_nodes(args.device)
                staging_btn = find_node(pcomposer, content_desc="Drop pin Staging") or find_node(pcomposer, text_contains="Staging")
                if staging_btn:
                    tap_node(args.device, staging_btn)
                    time.sleep(0.6)
            mnodes = get_layout_nodes(args.device)
            mtexts = all_texts(mnodes)
            has_map_hdr = any("CREW MAP" in t for t in mtexts)
            has_two_gps = any("2 GPS · 2 PINS" in t for t in mtexts)
            has_audrey_gps = any("AUDREY" in t and "m NE" in t for t in mtexts)
            has_marco_gps = any("MARCO" in t and "m NW" in t for t in mtexts)
            has_pin = any("Meet Point" in t for t in mtexts) and any("Staging" in t for t in mtexts)
            has_self_gps = any("39.3280" in t for t in mtexts)
            record(
                "crew_map_gps_and_pins",
                has_map_hdr and has_two_gps and has_audrey_gps and has_marco_gps and has_pin and has_self_gps,
                f"hdr={has_map_hdr}, two_gps={has_two_gps}, audrey={has_audrey_gps}, marco={has_marco_gps}, pin={has_pin}, self_gps={has_self_gps}",
            )
            report["screenshots"].append(screenshot(args.device, out_dir / "11_crew_map_widget.png"))

            # 7c. Force-stop & cold relaunch -> verify BOTH encrypted peer GPS (AUDREY + MARCO) & Rally Pin survive restart!
            cnodes = launch_app(args.device)
            map_btn2 = find_node(cnodes, content_desc="Toggle Crew Map") or find_node(cnodes, text_contains="MAP")
            persisted_map = False
            persisted_audrey = False
            persisted_marco = False
            persisted_pin = False
            if map_btn2 and tap_node(args.device, map_btn2):
                time.sleep(0.9)
                mnodes2 = get_layout_nodes(args.device)
                mtexts2 = all_texts(mnodes2)
                persisted_audrey = any("AUDREY" in t for t in mtexts2)
                persisted_marco = any("MARCO" in t for t in mtexts2)
                persisted_pin = any("Meet Point" in t for t in mtexts2)
                persisted_map = persisted_audrey and persisted_marco and persisted_pin
                report["screenshots"].append(screenshot(args.device, out_dir / "13_crew_map_persisted.png"))
                clear_btn = find_node(mnodes2, text="CLEAR PINS")
                if clear_btn:
                    tap_node(args.device, clear_btn)
                    time.sleep(0.4)
            record(
                "crew_map_persistence_across_restart",
                persisted_map,
                f"audrey={persisted_audrey}, marco={persisted_marco}, pin={persisted_pin}",
            )
        else:
            record("crew_map_gps_and_pins", False, "MAP toggle button not found")
    finally:
        adb(args.device, "emu", "redir", "del", "udp:49152", check=False)

    # 8. Tidy up #GRINDTEST via GEAR tab & verify 2-Peer Nearby Crew Roster (AUDREY + MARCO) + RF Diagnostics
    nodes_after = get_layout_nodes(args.device)
    hub_btn = find_node(nodes_after, text="GEAR") or find_node(nodes_after, text="Radio Hub")
    if hub_btn and tap_node(args.device, hub_btn):
        rnodes = wait_for_text(args.device, "RADIO & CREW HUB", timeout_s=8.0)
        # Find the ✕ right next to #GRINDTEST if present
        xs = [n for n in rnodes if n.get("text") == "✕"]
        if xs:
            tap_node(args.device, xs[-1])
            time.sleep(0.4)
        # Scroll to Nearby Crew Roster & verify BOTH AUDREY + MARCO appear with distinct chimes
        adb(args.device, "shell", "input", "swipe", "540", "1900", "540", "700", "300")
        time.sleep(0.6)
        roster_nodes = get_layout_nodes(args.device)
        roster_texts = all_texts(roster_nodes)
        roster_ok = any("AUDREY" in t for t in roster_texts) and any("MARCO" in t for t in roster_texts)
        if not roster_ok:
            adb(args.device, "shell", "input", "swipe", "540", "1850", "540", "1100", "300")
            time.sleep(0.6)
            roster_nodes = get_layout_nodes(args.device)
            roster_texts = all_texts(roster_nodes)
            roster_ok = any("AUDREY" in t for t in roster_texts) and any("MARCO" in t for t in roster_texts)
        record("multi_peer_radio_hub_roster", roster_ok, f"roster_both_peers={roster_ok}")
        report["screenshots"].append(screenshot(args.device, out_dir / "14_radio_hub_two_peers.png"))

        # Scroll down further to capture RF Diagnostics & Persisted Voice Feed card
        adb(args.device, "shell", "input", "swipe", "540", "1900", "540", "450", "300")
        time.sleep(0.5)
        adb(args.device, "shell", "input", "swipe", "540", "1900", "540", "650", "300")
        time.sleep(0.5)
        report["screenshots"].append(screenshot(args.device, out_dir / "10_radio_hub_peer_and_diag.png"))

    report_path = out_dir / "ux_tour_report.json"
    report_path.write_text(json.dumps(report, indent=2))
    print(f"Report written to {report_path} (passed={report['passed']})")
    sys.exit(0 if report["passed"] else 1)


if __name__ == "__main__":
    main()
