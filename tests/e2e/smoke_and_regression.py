import os
import re
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST_DIR = ROOT / "dist"
UPLOAD_REF = Path("/home/antigravity/upload/278c1ec3-bc6a-4ca8-8fa4-d8df56e4f00b/Orbital-Races-Classic-Star-Translucent-Frames.html")
CHROME_PATH = "/usr/bin/google-chrome"


def start_static_server(directory: Path):
    proc = subprocess.Popen(
        ["node", str(ROOT / "scripts" / "serve.mjs"), "--port", "0", "--dir", str(directory)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        cwd=str(ROOT),
    )
    deadline = time.time() + 10
    while time.time() < deadline:
        line = proc.stdout.readline()
        if not line:
            if proc.poll() is not None:
                err = proc.stderr.read()
                raise RuntimeError(f"Server exited early: {err}")
            time.sleep(0.05)
            continue
        m = re.search(r"SERVING\s+(http://127\.0\.0\.1:\d+)", line)
        if m:
            return proc, m.group(1)
    proc.kill()
    raise RuntimeError("Timed out waiting for static server URL")


def assert_canvas_non_blank(page):
    stats = page.evaluate("""() => {
        const c = document.getElementById('world');
        const ctx = c.getContext('2d');
        const rect = c.getBoundingClientRect();
        const data = ctx.getImageData(0, 0, Math.min(c.width, 320), Math.min(c.height, 240)).data;
        let nonZero = 0;
        let sum = 0;
        let distinct = new Set();
        for (let i = 0; i < data.length; i += 16) {
            const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
            distinct.add(k);
            if (data[i] || data[i + 1] || data[i + 2]) nonZero++;
            sum += data[i] + data[i + 1] + data[i + 2];
        }
        return { width: rect.width, height: rect.height, nonZero, sum, distinct: distinct.size };
    }""")
    assert stats["width"] > 100 and stats["height"] > 100, f"Canvas too small: {stats}"
    assert stats["nonZero"] > 20 and stats["distinct"] > 5, f"Canvas appears blank: {stats}"


def run_target_suite(browser, label: str, url: str):
    print(f"\n=== E2E Suite: {label} ({url}) ===")
    context = browser.new_context(viewport={"width": 1280, "height": 720})
    page = context.new_page()

    console_errors = []
    page_errors = []
    bad_responses = []

    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: page_errors.append(str(err)))
    page.on("response", lambda res: bad_responses.append(f"{res.status} {res.url}") if res.status >= 400 else None)

    page.goto(url, wait_until="networkidle")
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(250)

    # 1. Initial garage & non-blank 3D canvas
    assert page.locator("body").evaluate("b => b.classList.contains('inGarage')")
    assert_canvas_non_blank(page)
    print(f"  [PASS] {label}: initial garage + non-blank 3D canvas")

    # 2. Ship bay carousel & locked ship guard
    assert "01 / 03" in page.locator("#bayId").inner_text()
    page.click("#nextShip")
    assert "02 / 03" in page.locator("#bayId").inner_text()
    assert "Закрытый корабль" in page.locator("#modelName").inner_text()
    page.click("#start")
    assert page.locator("#panel").evaluate("p => p.open")
    assert "лайнлид недоступен" in page.locator("#content").inner_text()
    page.click("#close")
    page.click("#nextShip")
    assert "03 / 03" in page.locator("#bayId").inner_text()
    page.click("#nextShip")
    assert "01 / 03" in page.locator("#bayId").inner_text()
    assert "САМОСБОР" in page.locator("#modelName").inner_text()
    print(f"  [PASS] {label}: bay carousel & locked ship modal")

    # 3. Crew / Ship specs modal & tab switch
    page.wait_for_timeout(950)  # let bay transition finish so pickMeshes populates
    picked = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        const meshes = api.state.pickMeshes;
        const shipMesh = meshes.find(m => m.tab === 'ship' && m.p.length >= 3);
        if (!shipMesh) return null;
        const cx = (shipMesh.p[0][0] + shipMesh.p[1][0] + shipMesh.p[2][0]) / 3;
        const cy = (shipMesh.p[0][1] + shipMesh.p[1][1] + shipMesh.p[2][1]) / 3;
        return { cx, cy, count: meshes.length };
    }""")
    assert picked and picked["count"] > 10, f"pickMeshes empty: {picked}"
    page.mouse.click(picked["cx"], picked["cy"])
    page.wait_for_timeout(100)
    assert page.locator("#panel").evaluate("p => p.open")
    assert page.locator("#panel").get_attribute("data-window") == "ship"
    assert "Самосбор MK.I" in page.locator("#content h2").inner_text()
    page.click("#pt")
    assert page.locator("#panel").get_attribute("data-window") == "pilot"
    assert "Rill" in page.locator("#content h2").inner_text()
    page.click("#close")
    assert not page.locator("#panel").evaluate("p => p.open")
    print(f"  [PASS] {label}: 3D ship picking + crew specs modal")

    # 4. Route picker + scenic backgrounds + Orbit <-> Star theme switching
    page.click("#routeCard")
    assert page.locator("#routes").evaluate("d => d.open")
    bg_check = page.evaluate("""() => {
        const orbitBg = getComputedStyle(document.getElementById('pickorbit'), '::before').backgroundImage;
        const starBg = getComputedStyle(document.getElementById('pickstar'), '::before').backgroundImage;
        return { orbitBg, starBg };
    }""")
    assert "url(" in bg_check["orbitBg"] and bg_check["orbitBg"] != "none", bg_check
    assert "url(" in bg_check["starBg"] and bg_check["starBg"] != "none", bg_check
    page.click("#pickstar")
    assert not page.locator("#routes").evaluate("d => d.open")
    assert page.locator("body").evaluate("b => b.classList.contains('starTheme')")
    assert "Звездная трасса 435-4-3" in page.locator("#routeTitle").inner_text()
    assert page.locator("#mode option").all_text_contents() == ["Шоссе · 20 км", "Развилка 32"]

    page.click("#routeCard")
    page.click("#pickorbit")
    assert not page.locator("body").evaluate("b => b.classList.contains('starTheme')")
    assert page.locator("#mode option").all_text_contents() == ["10 км · Тестовый круг", "60 км · Полная орбита"]
    print(f"  [PASS] {label}: route picker scenic previews & theme switching")

    # 5. Orbit 10 km race: countdown, controls, HUD, clean UI, sound, pause/resume, finish, wreck
    page.select_option("#mode", "10")
    page.click("#start")
    assert page.locator("#garage").is_hidden()
    assert not page.locator("#race").is_hidden()
    assert page.locator("body").evaluate("b => b.classList.contains('raceDisplay')")
    assert page.evaluate("window.__ORBITAL_RACE__.state.phase") == "countdown"
    assert page.locator("#count").inner_text() in ("1", "2", "3")

    # Clean screen toggle
    page.click("#cleanScreen")
    assert page.locator("body").evaluate("b => b.classList.contains('cleanRaceUI')")
    assert page.locator("#cleanScreen").get_attribute("aria-pressed") == "true"
    page.click("#cleanScreen")
    assert not page.locator("body").evaluate("b => b.classList.contains('cleanRaceUI')")

    # Sound button toggle
    page.click("#sound")
    assert page.locator("#sound").get_attribute("aria-pressed") == "true"
    page.click("#sound")
    assert page.locator("#sound").get_attribute("aria-pressed") == "false"

    # Fast-forward countdown
    page.evaluate("window.__ORBITAL_RACE__.tick(3.1)")
    assert page.evaluate("window.__ORBITAL_RACE__.state.phase") == "race"
    assert_canvas_non_blank(page)

    # Space gas + tick steps -> speed and distance increase + HUD updates
    page.keyboard.down("Space")
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        for (let i = 0; i < 120; i++) api.tick(1 / 60);
        api.hud();
    }""")
    page.keyboard.up("Space")
    race_metrics = page.evaluate("""() => {
        const s = window.__ORBITAL_RACE__.state;
        return {
            v: s.player.v,
            z: s.player.z,
            speed: Number(document.getElementById('speed').textContent),
            odo: document.getElementById('odo').textContent,
            progress: document.getElementById('progress').textContent,
        };
    }""")
    assert race_metrics["v"] > 10 and race_metrics["z"] > 10, race_metrics
    assert race_metrics["speed"] > 30, race_metrics
    assert race_metrics["odo"] != "000.000 км", race_metrics

    # Keyboard lane steer (D -> right col=1)
    page.keyboard.down("KeyD")
    page.wait_for_timeout(80)
    page.keyboard.up("KeyD")
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        for (let i = 0; i < 70; i++) api.tick(1 / 60);
    }""")
    assert page.evaluate("window.__ORBITAL_RACE__.state.player.col") == 1

    # Virtual joystick drag left (-1 -> col=0)
    stick_box = page.locator("#stick").bounding_box()
    cx = stick_box["x"] + stick_box["width"] / 2
    cy = stick_box["y"] + stick_box["height"] / 2
    page.mouse.move(cx, cy)
    page.mouse.down()
    page.mouse.move(cx - stick_box["width"] * 0.4, cy)
    page.mouse.up()
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        for (let i = 0; i < 70; i++) api.tick(1 / 60);
    }""")
    assert page.evaluate("window.__ORBITAL_RACE__.state.player.col") == 0

    # Gas pedal mouse hold
    gas_box = page.locator("#gas").bounding_box()
    page.mouse.move(gas_box["x"] + gas_box["width"] / 2, gas_box["y"] + gas_box["height"] / 2)
    page.mouse.down()
    assert page.locator("#gas").get_attribute("aria-pressed") == "true"
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.gas") == 100
    page.mouse.up()
    assert page.locator("#gas").get_attribute("aria-pressed") == "false"
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.gas") == 0

    # Pause -> checkpoint -> garage -> resume
    page.click("#pause")
    assert page.locator("#panel").evaluate("p => p.open")
    assert page.locator("#panel").get_attribute("data-window") == "pause"
    saved_z = page.evaluate("window.__ORBITAL_RACE__.state.player.z")
    assert page.evaluate("Boolean(localStorage.getItem('orbital-races-v2checkpoint'))")
    page.click("#back")
    assert page.locator("body").evaluate("b => b.classList.contains('inGarage')")
    assert page.locator("#resume").is_visible()
    page.click("#resume")
    assert page.evaluate("window.__ORBITAL_RACE__.state.phase") == "countdown"
    assert abs(page.evaluate("window.__ORBITAL_RACE__.state.player.z") - saved_z) < 1e-6

    # Finish rookie race -> victory banner
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.tick(3.1);
        api.state.player.z = 9995;
        api.state.player.driveSpeed = 120;
        api.state.player.v = 120;
        for (let i = 0; i < 10 && api.state.phase === 'race'; i++) api.tick(1 / 60);
    }""")
    assert page.evaluate("window.__ORBITAL_RACE__.state.phase") == "result"
    assert page.locator("#panel").evaluate("p => p.open && p.classList.contains('finish')")
    assert "ПОБЕДА!!!" in page.locator("#content h2").inner_text()
    assert page.evaluate("window.__ORBITAL_RACE__.state.wins") == 1
    assert page.locator("#panel.finish").evaluate("el => getComputedStyle(el).userSelect") == "none"

    # Debris collision -> wreck -> Столкновение modal
    page.click("#again")
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.tick(3.1);
        api.hitField();
        for (let i = 0; i < 16; i++) api.tick(0.1);
    }""")
    assert page.evaluate("window.__ORBITAL_RACE__.state.phase") == "wreck"
    assert page.locator("#panel").evaluate("p => p.open && !p.classList.contains('finish')")
    assert "Столкновение" in page.locator("#content h2").inner_text()
    page.click("#back")
    print(f"  [PASS] {label}: Orbit 10km full gameplay, controls, checkpoint/resume, finish & wreck")

    # 6. Orbit 60 km
    page.select_option("#mode", "60")
    page.click("#start")
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.length") == 60000
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.fields.length") == 0
    page.click("#pause")
    page.click("#back")
    print(f"  [PASS] {label}: Orbit 60km mode")

    # 7. Star Highway 20 km & Fork 32 (both branches)
    page.click("#routeCard")
    page.click("#pickstar")
    page.select_option("#mode", "20")
    page.click("#start")
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.kind") == "highway"
    assert page.evaluate("window.__ORBITAL_RACE__.state.bots.length") == 30
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.length") == 20000
    page.click("#pause")
    page.click("#back")

    # Fork -> small branch (rightmost lane x=1)
    page.select_option("#mode", "fork")
    page.click("#start")
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.tick(3.1);
        api.state.player.x = 1;
        api.state.player.col = 1;
        api.state.player.z = 2005;
        api.tick(1 / 60);
    }""")
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.branch") == "small"
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.length") == 15000
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.state.player.z = 15000;
        api.tick(1 / 60);
    }""")
    assert "Космические палисадники" in page.locator("#content").inner_text()

    # Fork -> large branch (center lane x=0)
    page.click("#again")
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.tick(3.1);
        api.state.player.x = 0;
        api.state.player.col = 0;
        api.state.player.z = 2005;
        api.tick(1 / 60);
    }""")
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.branch") == "large"
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.length") == 30000
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.state.player.z = 30000;
        api.tick(1 / 60);
    }""")
    assert "Ньевинские колонии" in page.locator("#content").inner_text()
    page.click("#back")
    print(f"  [PASS] {label}: Star Highway 20km + Fork 32 (small & large branches)")

    # 8. Responsive viewports check (Desktop, Mobile Portrait, Mobile Landscape)
    for vp_name, w, h in [("desktop", 1280, 720), ("mobile_portrait", 390, 844), ("mobile_landscape", 667, 375)]:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(120)
        overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
        assert not overflow, f"Horizontal overflow on {vp_name} ({w}x{h})"
        for sel in ["#routeCard", "#mode", "#start"]:
            box = page.locator(sel).bounding_box()
            assert box and box["width"] > 20 and box["height"] > 20, f"Bad box for {sel} on {vp_name}: {box}"
            assert box["x"] >= -1 and box["x"] + box["width"] <= w + 2, f"{sel} clipped horizontally on {vp_name}: {box}"
            assert box["y"] >= -1 and box["y"] + box["height"] <= h + 2, f"{sel} clipped vertically on {vp_name}: {box}"

        page.click("#start")
        page.wait_for_timeout(80)
        for sel in ["#stick", "#gas", "#pause", "#radar"]:
            box = page.locator(sel).bounding_box()
            assert box and box["width"] > 20 and box["height"] > 20, f"Bad race HUD box for {sel} on {vp_name}: {box}"
            assert box["x"] >= -1 and box["x"] + box["width"] <= w + 2, f"{sel} clipped horizontally on {vp_name}: {box}"
            assert box["y"] >= -1 and box["y"] + box["height"] <= h + 2, f"{sel} clipped vertically on {vp_name}: {box}"
        page.click("#pause")
        page.click("#back")
    print(f"  [PASS] {label}: responsive layout checks (desktop, mobile portrait, mobile landscape)")

    assert not bad_responses, f"HTTP errors in {label}: {bad_responses}"
    assert not page_errors, f"Page errors in {label}: {page_errors}"
    assert not console_errors, f"Console errors in {label}: {console_errors} (bad_responses={bad_responses})"
    context.close()


def collect_styles(page):
    return page.evaluate("""() => {
        const read = (sel, props) => {
            const el = document.querySelector(sel);
            const cs = getComputedStyle(el);
            const obj = {};
            for (const p of props) obj[p] = cs[p];
            return obj;
        };
        const out = {
            launch: read('.launch', ['backgroundColor', 'borderRadius', 'paddingTop', 'paddingLeft']),
            routeCard: read('#routeCard', ['color', 'backgroundColor']),
            mode: read('#mode', ['minHeight', 'fontSize', 'textTransform', 'borderRadius']),
            start: read('#start', ['backgroundColor', 'color', 'fontWeight']),
        };
        document.getElementById('routeCard').click();
        out.routes = read('#routes', ['backgroundColor']);
        out.pickorbitBefore = read('#pickorbit', ['backgroundColor']).backgroundColor;
        document.getElementById('routesClose').click();
        return out;
    }""")


def check_style_parity(browser, modular_url: str, standalone_url: str):
    if not UPLOAD_REF.exists():
        print("\n[SKIP] Original upload file absent; skipping baseline style parity check.")
        return

    ref_proc, ref_url = start_static_server(UPLOAD_REF.parent)
    try:
        ctx = browser.new_context(viewport={"width": 1280, "height": 720})
        p_ref = ctx.new_page()
        p_ref.goto(f"{ref_url}/{UPLOAD_REF.name}", wait_until="networkidle")
        s_ref = collect_styles(p_ref)

        p_mod = ctx.new_page()
        p_mod.goto(modular_url, wait_until="networkidle")
        s_mod = collect_styles(p_mod)

        p_dist = ctx.new_page()
        p_dist.goto(standalone_url, wait_until="networkidle")
        s_dist = collect_styles(p_dist)

        assert s_mod == s_ref, f"Modular style mismatch vs original:\n  mod={s_mod}\n  ref={s_ref}"
        assert s_dist == s_ref, f"Standalone style mismatch vs original:\n  dist={s_dist}\n  ref={s_ref}"
        print("\n=== [PASS] Computed style parity matches original HTML (modular & standalone) ===")
        ctx.close()
    finally:
        ref_proc.terminate()
        ref_proc.wait(timeout=5)


def main():
    dist_html = DIST_DIR / "orbital-race.html"
    if not dist_html.exists():
        raise FileNotFoundError(f"Standalone build missing: {dist_html}. Run npm run build first.")

    mod_proc, mod_url = start_static_server(ROOT)
    dist_proc, dist_url = start_static_server(DIST_DIR)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path=CHROME_PATH,
                headless=True,
                args=["--no-sandbox"],
            )
            try:
                run_target_suite(browser, "modular", mod_url)
                run_target_suite(browser, "standalone", f"{dist_url}/orbital-race.html")
                check_style_parity(browser, mod_url, f"{dist_url}/orbital-race.html")
            finally:
                browser.close()
    finally:
        mod_proc.terminate()
        dist_proc.terminate()
        mod_proc.wait(timeout=5)
        dist_proc.wait(timeout=5)

    print("\nALL E2E & PARITY TESTS PASSED.")


if __name__ == "__main__":
    main()
