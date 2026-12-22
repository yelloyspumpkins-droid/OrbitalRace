import re
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST_DIR = ROOT / "dist"
REF_HTML = ROOT / "Orbital-Races.html"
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


def assert_canvas_non_blank(page, canvas_id="world"):
    stats = page.evaluate("""(cid) => {
        const c = document.getElementById(cid);
        if (!c) return null;
        const ctx = c.getContext('2d');
        const rect = c.getBoundingClientRect();
        const data = ctx.getImageData(0, 0, Math.min(c.width, 320), Math.min(c.height, 240)).data;
        let nonZero = 0;
        let distinct = new Set();
        for (let i = 0; i < data.length; i += 16) {
            const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
            distinct.add(k);
            if (data[i] || data[i + 1] || data[i + 2]) nonZero++;
        }
        return { width: rect.width, height: rect.height, nonZero, distinct: distinct.size };
    }""", canvas_id)
    assert stats and stats["width"] > 80 and stats["height"] > 80, f"Canvas {canvas_id} too small: {stats}"
    assert stats["nonZero"] > 20 and stats["distinct"] > 5, f"Canvas {canvas_id} appears blank: {stats}"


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
    page.wait_for_function("Boolean(window.__ORBITAL_RACE__?.state?.atlasPixels)", timeout=10000)
    page.wait_for_timeout(250)

    # 1. Initial Base (garage), textured ship atlas, wallet, non-blank 3D canvas, global no-copy
    assert page.locator("body").evaluate("b => b.classList.contains('inGarage')")
    assert page.locator("#bayStatus").is_visible()
    assert page.locator("#laintBalance").inner_text().strip() == "100"
    assert_canvas_non_blank(page)
    no_copy = page.evaluate("""() => {
        const sels = ['body', '#bayStatus', '#routeCard', '#modeSub', '#laintBalance'];
        const userSelects = sels.map(s => getComputedStyle(document.querySelector(s)).userSelect);
        const selEv = new Event('selectstart', { cancelable: true });
        const copyEv = new Event('copy', { cancelable: true });
        document.dispatchEvent(selEv);
        document.dispatchEvent(copyEv);
        return { userSelects, selPrevented: selEv.defaultPrevented, copyPrevented: copyEv.defaultPrevented };
    }""")
    assert all(u == "none" for u in no_copy["userSelects"]), no_copy
    assert no_copy["selPrevented"] and no_copy["copyPrevented"], no_copy
    no_zoom = page.evaluate("""() => {
        const dblEv = new MouseEvent('dblclick', { cancelable: true });
        document.dispatchEvent(dblEv);
        return {
            dblPrevented: dblEv.defaultPrevented,
            bodyTA: getComputedStyle(document.body).touchAction,
            btnTA: getComputedStyle(document.getElementById('start')).touchAction,
            canvasTA: getComputedStyle(document.getElementById('world')).touchAction,
        };
    }""")
    assert no_zoom["dblPrevented"] and no_zoom["bodyTA"] == "manipulation" and no_zoom["btnTA"] == "manipulation" and no_zoom["canvasTA"] == "none", no_zoom
    ios_pwa = page.evaluate("""async () => {
        const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.getAttribute('content') || '';
        const touchIcon = document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') || '';
        const manifestHref = document.querySelector('link[rel="manifest"]')?.getAttribute('href') || '';
        const res = await fetch(manifestHref);
        const manifest = res.ok ? await res.json() : null;
        return {
            capable: meta('apple-mobile-web-app-capable'),
            statusStyle: meta('apple-mobile-web-app-status-bar-style'),
            title: meta('apple-mobile-web-app-title'),
            hasTouchIcon: Boolean(touchIcon),
            manifestOk: res.ok && manifest?.display === 'standalone',
        };
    }""")
    assert ios_pwa["capable"] == "yes" and ios_pwa["statusStyle"] == "black-translucent" and ios_pwa["hasTouchIcon"] and ios_pwa["manifestOk"], ios_pwa
    print(f"  [PASS] {label}: initial garage + textured ship atlas + wallet + global no-copy + iOS PWA")

    # 2. Fleet menu: Shop, Ascension (cyberpunk УРОВЕНЬ emblem + track), Missions, Pilot 3D portrait & ship specs
    assert page.locator("#pilotBadge").count() == 0
    route_box = page.locator("#routeCard").bounding_box()
    start_box = page.locator("#start").bounding_box()
    shop_box = page.locator("#garageShopBtn").bounding_box()
    hof_box = page.locator("#hallOfFameBtn").bounding_box()
    asc_box = page.locator("#garageAscendBadge").bounding_box()
    set_box = page.locator("#settingsToggle").bounding_box()
    assert route_box["y"] + route_box["height"] <= start_box["y"] + 2, (route_box, start_box)
    assert abs(start_box["width"] - route_box["width"]) <= 2 and start_box["height"] > route_box["height"], (route_box, start_box)
    assert "Орбита Кюгианун" in page.locator("#routeCard").inner_text().strip()
    assert hof_box["y"] + hof_box["height"] <= shop_box["y"] + 2, (hof_box, shop_box)
    assert asc_box["x"] + asc_box["width"] <= set_box["x"] + 2, (asc_box, set_box)
    assert page.locator(".routeItem.isActiveRoute #pickorbit").count() == 1
    page.click("#garageShopBtn")
    assert page.locator("#panel").evaluate("p => p.open && p.classList.contains('shopModal')")
    assert "МАГАЗИН" in page.locator(".shopTop h2").inner_text()
    assert page.locator('#guideShelf .shopCard').count() == 3
    page.click('.shopTabs button[data-shop-tab="pilot"]')
    assert page.locator('#guideShelf .shopCard').count() == 5
    assert page.locator('#guideShelf button[data-buy="0"]').is_disabled()
    assert "Ур. 2" in page.locator('#guideShelf button[data-buy="2"]').inner_text()
    page.click('.shopTabs button[data-shop-tab="skins"]')
    assert page.locator('#guideShelf .shopCard').count() == 6
    page.click("#shopBack")

    # Ascension screen via fleet menu (cyberpunk УРОВЕНЬ emblem, 5 levels ahead, locked card, stats & records)
    page.click("#fleetToggle")
    page.click('#fleetMenu button[data-page="ascend"]')
    assert page.locator("#panel").evaluate("p => p.open && p.classList.contains('ascendModal')")
    assert "ВОЗВЫШЕНИЕ" in page.locator(".ascendTop h2").inner_text()
    assert page.locator(".ascendEmblem .emblemNum").inner_text().strip() == "1"
    assert page.locator(".ascendEmblem .emblemLbl").inner_text().strip() == "УРОВЕНЬ"
    assert page.locator(".ascendEmblem .emblemStar").count() == 0
    assert page.locator("#ascendTrack .ascendNode").count() == 6
    assert page.locator("#ascendTrack .ascendNode.isCurrent .ascendDot").count() == 1
    assert "Разблокируйте, чтобы увидеть дальше" in page.locator("#ascendTrack .ascendLocked").inner_text()
    assert page.locator(".ascendStats .ascendStatCard").count() == 2
    last_ring = page.locator("#ascendTrack .ascendNode").last.locator(".ascendRing").bounding_box()
    locked_box = page.locator("#ascendTrack .ascendLocked").bounding_box()
    assert abs((last_ring["y"] + last_ring["height"] / 2) - (locked_box["y"] + locked_box["height"] / 2)) < 2, (last_ring, locked_box)
    page.click("#ascendBack")

    # Missions screen via fleet menu (repeatable contract + 6 milestone missions)
    page.click("#fleetToggle")
    page.click('#fleetMenu button[data-page="missions"]')
    assert page.locator("#panel").get_attribute("data-window") == "missions"
    assert page.locator("#content .contractBox").count() == 1
    assert page.locator("#content .missionItem").count() == 6
    page.click("#close")

    # Settings Save Export/Import dialog
    page.click("#settingsToggle")
    assert page.locator('#panel[data-window="settings"]').is_visible()
    page.click('.settingsNavCard[data-tab="interface"]')
    page.click("#setSaveBtn")
    assert page.locator("#saveText").is_visible()
    assert '"balance":100' in page.locator("#saveText").input_value()
    page.click("#close")

    page.click("#fleetToggle")
    page.click('#fleetMenu button[data-page="pilots"]')
    assert page.locator("#panel").get_attribute("data-window") == "pilot"
    assert "Rill" in page.locator("#content h2").inner_text()
    assert page.locator("#content .missionItem").count() == 0
    page.wait_for_timeout(150)
    assert_canvas_non_blank(page, "pilotPortrait")
    assert page.locator("#content .pilotSkins").is_enabled()
    page.click("#pilotStatsBtn")
    assert page.locator("#panel").get_attribute("data-window") == "pilotStats"
    stats_txt = page.locator("#content").inner_text()
    assert "Статистика Rill" in stats_txt and "Чистых финишей" in stats_txt, stats_txt
    page.click("#pilotStatsBack")
    assert page.locator("#panel").get_attribute("data-window") == "pilot"
    page.evaluate("window.__ORBITAL_RACE__.tuning('ship')")
    assert page.locator("#panel").get_attribute("data-window") == "ship"
    assert "Самосбор MK.I" in page.locator("#content h2").inner_text()
    assert "Универсал" in page.locator("#content").inner_text()
    page.click("#lt")
    assert "Дорожное министерство" in page.locator("#content").inner_text()
    page.click("#st")
    assert "Универсал" in page.locator("#content").inner_text()
    page.click("#close")

    # Dark top-down Hangar (5x5 sectors Alpha/Beta/Gamma/Delta, level-5 Hangar Key unlock, spotlight click -> Base)
    page.click("#fleetToggle")
    assert "Ангар" in page.locator('#fleetMenu button[data-page="hangar"]').inner_text()
    page.click('#fleetMenu button[data-page="hangar"]')
    assert page.locator("#panel").evaluate("p => p.open && p.classList.contains('hangarModal')")
    assert "АНГАР" in page.locator(".hangarTop h2").inner_text()
    assert page.locator(".hangarSecBtn").count() == 4
    assert page.locator('.hangarSecBtn[data-hsec="all"]').count() == 0
    assert "Прожекторы: 1 / 100" in page.locator("#hangarUnlockedCount").inner_text()
    assert page.locator("#useHangarKeyBtn").is_disabled()
    page.wait_for_timeout(120)
    assert_canvas_non_blank(page, "hangarMapCanvas")
    clamp_check = page.evaluate("""() => {
        const v = window.__ORBITAL_RACE__.state.hangarView;
        v.targetZoom = 0.05;
        v.targetX = -5000;
        v.targetY = -5000;
        for (let i = 0; i < 6; i++) document.getElementById('hangarZoomOut').click();
        const rect = v.surface.getBoundingClientRect();
        return {
            zoom: v.targetZoom,
            minZoom: v.minZoom,
            leftEdge: v.targetX - rect.width / (2 * v.targetZoom),
            rightEdge: v.targetX + rect.width / (2 * v.targetZoom),
            topEdge: v.targetY - rect.height / (2 * v.targetZoom),
            bottomEdge: v.targetY + rect.height / (2 * v.targetZoom),
        };
    }""")
    assert clamp_check["zoom"] >= clamp_check["minZoom"] - 1e-6, clamp_check
    assert clamp_check["leftEdge"] >= -853 and clamp_check["rightEdge"] <= 853, clamp_check
    assert clamp_check["topEdge"] >= -953 and clamp_check["bottomEdge"] <= 953, clamp_check

    # Award level 5 via XP -> receives 1 Hangar Key -> unlock random placeholder -> click its spotlight -> transfers to Base
    unlocked_bay = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        while (api.laintWallet.level < 5) {
            api.grantXp(2000);
        }
        return { level: api.laintWallet.level, keys: api.laintWallet.hangarKeys };
    }""")
    assert unlocked_bay["level"] >= 5 and unlocked_bay["keys"] >= 1, unlocked_bay
    page.click("#hangarBack")
    page.click("#fleetToggle")
    page.click('#fleetMenu button[data-page="hangar"]')
    assert page.locator("#useHangarKeyBtn").is_enabled()
    page.click("#useHangarKeyBtn")
    assert "Прожекторы: 2 / 100" in page.locator("#hangarUnlockedCount").inner_text()
    page.wait_for_timeout(200)
    # Click the newly unlocked & spotlighted placeholder bay directly on hangarMapCanvas
    target_pt = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        const newId = api.laintWallet.unlockedBays[1];
        api.state.hangarView.camX = api.state.hangarView.targetX;
        api.state.hangarView.camY = api.state.hangarView.targetY;
        api.state.hangarView.zoom = api.state.hangarView.targetZoom;
        const [wx, wy] = api.bayWorldPos(newId);
        const rect = api.state.hangarView.surface.getBoundingClientRect();
        return {
            newId,
            cx: rect.left + rect.width * 0.5 + (wx - api.state.hangarView.camX) * api.state.hangarView.zoom,
            cy: rect.top + rect.height * 0.5 + (wy - api.state.hangarView.camY) * api.state.hangarView.zoom,
        };
    }""")
    page.mouse.click(target_pt["cx"], target_pt["cy"])
    assert not page.locator("#panel").evaluate("p => p.open")
    assert "ПРОТОТИП" in page.locator("#modelName").inner_text().upper()
    # Open specs/modifications of the placeholder linelid on Base, then restore baseline wallet state
    page.evaluate("window.__ORBITAL_RACE__.tuning('ship')")
    assert "Прототип" in page.locator("#content h2").inner_text()
    page.click("#lt")
    assert "Временная заглушка" in page.locator("#content").inner_text()
    page.click("#close")
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.laintWallet.unlockedBays = ['alpha-1'];
        api.laintWallet.activeBay = 'alpha-1';
        api.laintWallet.hangarKeys = 0;
        api.laintWallet.level = 1;
        api.laintWallet.xp = 0;
        api.laintWallet.balance = 100;
        document.getElementById('laintBalance').textContent = '100';
        api.focusBaseOnBay('alpha-1');
    }""")
    print(f"  [PASS] {label}: fleet menu, dark top-down Hangar + level-5 key + spotlight->Base, shop, ascension, missions, 3D portrait")

    # 3. Ship bay carousel & locked ship guard
    assert "01 / 03" in page.locator("#bayId").inner_text()
    page.click("#nextShip")
    assert "02 / 03" in page.locator("#bayId").inner_text()
    page.click("#start")
    assert page.locator("#panel").evaluate("p => p.open")
    assert "лайнлид недоступен" in page.locator("#content").inner_text()
    page.click("#close")
    page.click("#nextShip")
    page.click("#nextShip")
    assert "01 / 03" in page.locator("#bayId").inner_text()
    print(f"  [PASS] {label}: bay carousel & locked ship modal")

    # 4. Route picker + scenic backgrounds + Orbit <-> Star theme switching
    page.click("#routeCard")
    assert page.locator("#routes").evaluate("d => d.open")
    bg_check = page.evaluate("""() => ({
        orbitBg: getComputedStyle(document.getElementById('pickorbit').closest('.routeItem'), '::before').backgroundImage,
        starBg: getComputedStyle(document.getElementById('pickstar').closest('.routeItem'), '::before').backgroundImage,
    })""")
    assert "url(" in bg_check["orbitBg"] and bg_check["orbitBg"] != "none", bg_check
    assert "url(" in bg_check["starBg"] and bg_check["starBg"] != "none", bg_check
    orbit_ui = page.evaluate("""() => ({
        bg: getComputedStyle(document.body).getPropertyValue('--ui-bg-top').trim(),
        contrast: getComputedStyle(document.body).getPropertyValue('--asc-contrast').trim(),
    })""")
    page.click("#pickstar")
    assert page.locator("body").evaluate("b => b.classList.contains('starTheme')")
    star_ui = page.evaluate("""() => ({
        bg: getComputedStyle(document.body).getPropertyValue('--ui-bg-top').trim(),
        contrast: getComputedStyle(document.body).getPropertyValue('--asc-contrast').trim(),
    })""")
    assert orbit_ui["bg"] != star_ui["bg"] and "rgba(" in orbit_ui["bg"] and "rgba(" in star_ui["bg"], (orbit_ui, star_ui)
    assert orbit_ui["contrast"] == "#2b82ff" and star_ui["contrast"] == "#ff176b", (orbit_ui, star_ui)
    assert page.locator("#mode option").all_text_contents() == ["Шоссе · 40 км", "Развилка 32"]

    page.click("#routeCard")
    page.click("#pickorbit")
    assert not page.locator("body").evaluate("b => b.classList.contains('starTheme')")
    assert page.locator("#mode option").all_text_contents() == ["15 км · Тестовый круг", "60 км · Полная орбита"]
    print(f"  [PASS] {label}: route picker scenic previews & theme switching")

    # 5. Orbit 15 km race: starting grid, settings menu, free steering, barrier explosion, pause/resume, spamFinish
    page.click("#routeCard")
    page.click('.routeModeBtn[data-route="orbit"][data-mode="15"]')
    page.click("#start")
    assert page.locator("#garage").is_hidden()
    assert not page.locator("#race").is_hidden()
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.length") == 15000
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.fields.length") == 4
    assert page.evaluate("window.__ORBITAL_RACE__.state.phase") == "countdown"

    # Settings icon hidden in race; settings accessible via Pause -> Настройки (sound + clean screen)
    assert page.locator("#settingsToggle").is_hidden()
    assert page.locator("#exitCleanBtn").is_hidden()
    page.click("#pause")
    pause_boxes = [page.locator(s).bounding_box() for s in ["#cont", "#pauseSettings", "#restart", "#back"]]
    assert all(b is not None for b in pause_boxes), pause_boxes
    assert all(abs(b["width"] - pause_boxes[0]["width"]) <= 2 for b in pause_boxes), pause_boxes
    assert all(pause_boxes[i]["y"] < pause_boxes[i + 1]["y"] for i in range(3)), pause_boxes
    page.click("#pauseSettings")
    page.click("#pauseCleanBtn")
    assert page.locator("body").evaluate("b => b.classList.contains('cleanRaceUI')")
    page.click("#pauseSoundBtn")
    assert page.locator("#pauseSoundBtn").get_attribute("aria-pressed") == "true"
    page.click("#pauseSoundBtn")
    assert page.locator("#pauseSoundBtn").get_attribute("aria-pressed") == "false"
    page.click("#pauseSettingsBack")
    page.click("#cont")
    assert not page.locator("#exitCleanBtn").is_hidden()
    page.click("#exitCleanBtn")
    assert not page.locator("body").evaluate("b => b.classList.contains('cleanRaceUI')")
    assert page.locator("#exitCleanBtn").is_hidden()

    # Fast-forward countdown -> race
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
            progress: document.getElementById('progress').textContent,
        };
    }""")
    assert race_metrics["v"] > 10 and race_metrics["z"] > 10 and race_metrics["speed"] > 30, race_metrics

    # Free continuous keyboard steering (D + W -> smooth non-integer x & y)
    page.keyboard.down("KeyD")
    page.keyboard.down("KeyW")
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        for (let i = 0; i < 30; i++) api.tick(1 / 60);
    }""")
    page.keyboard.up("KeyD")
    page.keyboard.up("KeyW")
    free_pos = page.evaluate("({ x: window.__ORBITAL_RACE__.state.player.x, y: window.__ORBITAL_RACE__.state.player.y })")
    assert free_pos["x"] > 0.1 and free_pos["y"] > 0.1, f"Expected free movement: {free_pos}"
    assert abs(free_pos["x"] - round(free_pos["x"])) > 1e-4 or abs(free_pos["y"] - round(free_pos["y"])) > 1e-4, f"Expected non-grid coords: {free_pos}"

    # Virtual joystick continuous analog drag left
    stick_box = page.locator("#stick").bounding_box()
    cx = stick_box["x"] + stick_box["width"] / 2
    cy = stick_box["y"] + stick_box["height"] / 2
    page.mouse.move(cx, cy)
    page.mouse.down()
    page.mouse.move(cx - stick_box["width"] * 0.35, cy)
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        for (let i = 0; i < 45; i++) api.tick(1 / 60);
    }""")
    page.mouse.up()
    after_joy_x = page.evaluate("window.__ORBITAL_RACE__.state.player.x")
    assert after_joy_x < free_pos["x"] - 0.15, (free_pos, after_joy_x)

    # Gas pedal mouse hold
    gas_box = page.locator("#gas").bounding_box()
    page.mouse.move(gas_box["x"] + gas_box["width"] / 2, gas_box["y"] + gas_box["height"] / 2)
    page.mouse.down()
    assert page.locator("#gas").get_attribute("aria-pressed") == "true"
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.gas") == 100
    page.mouse.up()
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.gas") == 0

    # Pause -> checkpoint -> garage -> resume
    page.click("#pause")
    assert page.locator("#panel").get_attribute("data-window") == "pause"
    saved_z = page.evaluate("window.__ORBITAL_RACE__.state.player.z")
    page.click("#back")
    assert page.locator("#resume").is_visible()
    page.click("#resume")
    assert abs(page.evaluate("window.__ORBITAL_RACE__.state.player.z") - saved_z) < 1e-6

    # Finish 15 km Orbit race -> spamFinish broadcast overlay + laint reward (+20 -> 120)
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.tick(3.1);
        api.state.player.x = 0;
        api.state.player.y = 0;
        api.state.player.z = 14995;
        api.state.player.driveSpeed = 120;
        api.state.player.v = 120;
        for (let i = 0; i < 10 && api.state.phase === 'race'; i++) api.tick(1 / 60);
    }""")
    assert page.evaluate("window.__ORBITAL_RACE__.state.phase") == "result"
    assert page.locator("#panel").evaluate("p => p.open && p.classList.contains('finish') && p.classList.contains('spamFinish')")
    assert "ПОБЕДА!" in page.locator("#content .finish-main h2").inner_text()
    assert page.locator("#finishBackgroundScreens .finish-window").count() == 10
    assert page.locator("#finishShipForeground").count() == 1
    assert "XP" in page.locator("#content .finish-xp").inner_text()
    finish_prog = page.evaluate("""() => {
        const w = window.__ORBITAL_RACE__.laintWallet;
        return { balance: w.balance, level: w.level, missions: w.missions };
    }""")
    assert finish_prog["level"] >= 2, finish_prog
    assert finish_prog["missions"].get("first_win") is True and finish_prog["missions"].get("clean_orbit") is True, finish_prog
    assert finish_prog["balance"] >= 256, finish_prog

    # Barrier collision -> 20% speed slowdown, stays in race (no explosion)
    page.click("#again")
    scale_default = page.evaluate("[...document.querySelectorAll('.speedScaleLabel')].map(e => e.textContent)")
    assert scale_default == ["150", "300", "450", "600", "750", "900"], scale_default
    page.evaluate("""() => {
        window.__ORBITAL_RACE__.laintWallet.upgrades.engine = 1;
    }""")
    page.wait_for_function("() => document.querySelectorAll('.speedScaleLabel')[5]?.textContent === '1000'", timeout=5000)
    page.evaluate("""() => {
        window.__ORBITAL_RACE__.laintWallet.upgrades.engine = 0;
    }""")
    page.wait_for_function("() => document.querySelectorAll('.speedScaleLabel')[5]?.textContent === '900'", timeout=5000)
    barrier_res = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.tick(3.1);
        api.state.player.v = 100;
        api.state.player.driveSpeed = 100;
        api.state.player.x = 2.15; // just inside orbit tube wall
        api.state.steer.x = 1;
        let slowed = null;
        for (let i = 0; i < 60 && api.state.phase === 'race'; i++) {
            const before = api.state.player.v;
            api.tick(1 / 60);
            if (slowed === null && api.state.barrierHitCool > 0) {
                api.hud();
                slowed = {
                    before,
                    after: api.state.player.v,
                    cool: api.state.barrierHitCool,
                    noticeHidden: document.getElementById('collisionNotice').hidden,
                    noticeText: document.getElementById('collisionNotice').textContent,
                };
                break;
            }
        }
        return { phase: api.state.phase, slowed };
    }""")
    assert barrier_res["phase"] == "race", barrier_res
    assert barrier_res["slowed"] is not None, barrier_res
    assert barrier_res["slowed"]["noticeHidden"] is False and "Столкновение!" in barrier_res["slowed"]["noticeText"], barrier_res
    ratio = barrier_res["slowed"]["after"] / barrier_res["slowed"]["before"]
    assert 0.72 <= ratio <= 0.85, f"Expected ~20% slowdown on barrier hit, got ratio={ratio}: {barrier_res}"

    rival_bank = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        const b = api.state.bots[0];
        b.destroyedAt = null;
        b.z = 50;
        b.x = 0;
        b.y = 0;
        b.vx = 0;
        b.vy = 0;
        b.roll = 0;
        b.tilt = 0;
        b.targetX = 1.0;
        b.targetY = 0.8;
        b.trajectoryIndex = null;
        b.next = 99;
        for (let i = 0; i < 15; i++) api.tick(1 / 60);
        return { x: b.x, y: b.y, vx: b.vx, vy: b.vy, roll: b.roll, tilt: b.tilt };
    }""")
    assert rival_bank["vx"] > 0 and rival_bank["vy"] > 0 and rival_bank["roll"] < 0 and rival_bank["tilt"] > 0, rival_bank

    elim_res = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        const f0 = api.state.race.fields[0];
        const b = api.state.bots[0];
        b.destroyedAt = null;
        b.fieldDecisions = { [f0.z + ':' + f0.seed]: { hit: true, applied: false } };
        b.z = f0.z - 5;
        b.v = 240;
        b.driveSpeed = 240;
        for (let i = 0; i < 6; i++) api.tick(1 / 60);
        return {
            destroyed: b.destroyedAt != null,
            timer: api.state.rivalElimNoticeTimer,
            text: api.state.rivalElimNoticeText,
            activeTotal: 1 + api.state.bots.filter(x => x.destroyedAt == null).length,
        };
    }""")
    page.wait_for_function("() => !document.getElementById('rivalElimNotice').hidden", timeout=2000)
    assert elim_res["destroyed"] and elim_res["timer"] > 0 and "выбыл" in elim_res["text"] and elim_res["activeTotal"] == 3, elim_res
    assert "ВЫБЫЛ" in page.locator("#rivalElimNotice").inner_text().upper()
    scattered_res = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        const count = api.state.scatteredDebris.length;
        const frag = api.state.scatteredDebris[0];
        frag.z = 500;
        api.state.player.x = frag.x / 8;
        api.state.player.y = frag.y / 6;
        api.state.player.z = 500;
        api.state.player.v = 200;
        api.state.player.driveSpeed = 200;
        api.state.barrierSparks = [];
        api.tick(1 / 60);
        const vAfter = api.state.player.v;
        const sparks = api.state.barrierSparks.length;
        const phase = api.state.phase;
        api.state.scatteredDebris = [];
        api.state.barrierSparks = [];
        return { count, vAfter, sparks, phase };
    }""")
    assert scattered_res["count"] >= 8 and scattered_res["phase"] == "race" and scattered_res["sparks"] > 0 and 186 <= scattered_res["vAfter"] <= 192, scattered_res

    # All rivals finish ahead -> player slows down in place + Вы проиграли modal
    lost_res = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.state.player.x = 0;
        api.state.player.y = 0;
        api.state.player.z = 1200;
        api.state.player.v = 120;
        api.state.player.driveSpeed = 120;
        api.state.bots.forEach((b) => { b.destroyedAt = null; b.z = api.state.race.length; b.finishedAt = 60; });
        api.tick(1 / 60);
        const phaseAfter = api.state.phase;
        for (let i = 0; i < 60; i++) api.tick(1 / 60);
        return {
            phaseAfter,
            phaseFinal: api.state.phase,
            v: api.state.player.v,
            z: api.state.player.z,
            open: document.getElementById('panel').open,
            title: document.querySelector('#content h2')?.textContent || '',
            againText: document.getElementById('again')?.textContent || '',
            backText: document.getElementById('back')?.textContent || '',
        };
    }""")
    assert lost_res["phaseAfter"] == "lost" and lost_res["phaseFinal"] == "lost", lost_res
    assert lost_res["v"] < 80 and lost_res["z"] < 15000, lost_res
    assert lost_res["open"] and "Вы проиграли" in lost_res["title"], lost_res
    assert "Начать заново" in lost_res["againText"] and "На базу" in lost_res["backText"], lost_res
    page.click("#back")
    print(f"  [PASS] {label}: Orbit 15km full gameplay, free steering, barrier 20% slowdown, defeat modal, checkpoint/resume & spamFinish")

    # 6. Orbit 60 km
    page.click("#routeCard")
    page.click('.routeModeBtn[data-route="orbit"][data-mode="60"]')
    page.click("#start")
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.length") == 60000
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.fields.length") == 0
    page.click("#pause")
    page.click("#back")
    print(f"  [PASS] {label}: Orbit 60km mode")

    # 7. Star Highway 40 km & Fork 32 (arrivalFinish on both branches)
    page.click("#routeCard")
    page.click('.routeModeBtn[data-route="star"][data-mode="40"]')
    page.click("#start")
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.kind") == "highway"
    assert page.evaluate("window.__ORBITAL_RACE__.state.race.length") == 40000
    assert page.evaluate("window.__ORBITAL_RACE__.state.bots.length") == 30
    narrow_corridor = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.state.phase = 'race';
        api.state.player.x = 1.7;
        api.state.player.y = 1;
        api.tick(1 / 60);
        const triggered = api.state.offTrackTimer > 0;
        api.state.player.x = 0;
        api.state.offTrackTimer = 0;
        return triggered;
    }""")
    assert narrow_corridor is True
    meteor_spawn = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        const zones = api.state.race.meteorZones || [];
        if (!zones.length) return { zoneCount: 0 };
        const z0 = zones[0];
        api.tick(3.1);
        api.state.player.z = z0.z - 550;
        api.state.player.v = 200;
        api.state.player.driveSpeed = 200;
        api.tick(1 / 60);
        return {
            zoneCount: zones.length,
            spawned: api.state.meteors.length,
            dirs: api.state.meteors.map((m) => [m.vx, m.vy, m.vz]),
        };
    }""")
    page.wait_for_function("() => !document.getElementById('alert').hidden", timeout=2000)
    meteor_alert = page.evaluate("""() => ({
        alertHidden: document.getElementById('alert').hidden,
        alertText: document.getElementById('alert').textContent,
        hazardCells: document.querySelectorAll('#posGrid .pgCells i.hazard').length,
    })""")
    assert meteor_spawn["zoneCount"] >= 8 and meteor_spawn["spawned"] == 3, meteor_spawn
    assert all(vx != 0 and abs(vy) > abs(vx) and vz < 0 for vx, vy, vz in meteor_spawn["dirs"]), meteor_spawn
    assert meteor_alert["alertHidden"] is False and "Вы вошли в зону метеоритного дождя" in meteor_alert["alertText"], meteor_alert
    assert meteor_alert["hazardCells"] >= 1, meteor_alert

    second_zone = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.state.meteorNoticeTimer = 0;
        const z1 = api.state.race.meteorZones[1];
        api.state.player.z = z1.z - 550;
        api.tick(1 / 60);
        return { shown: api.state.meteorNoticeShown, timer: api.state.meteorNoticeTimer, z1Triggered: z1.triggered, totalMeteors: api.state.meteors.length };
    }""")
    assert second_zone["shown"] is True and second_zone["timer"] == 0 and second_zone["z1Triggered"] is True and second_zone["totalMeteors"] == 3, second_zone

    meteor_hit = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        const m = api.state.meteors[0];
        api.state.player.x = m.x / 8;
        api.state.player.y = m.y / 6;
        api.state.player.z = m.z;
        api.tick(1 / 60);
        return {
            phase: api.state.phase,
            sparks: api.state.particles.some((p) => p.spark),
        };
    }""")
    assert meteor_hit["phase"] == "wreck" and meteor_hit["sparks"] is True, meteor_hit
    highway_finish = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.state.phase = 'race';
        api.state.player.x = 0;
        api.state.player.y = 1;
        api.state.player.z = 40000;
        api.state.player.v = 150;
        api.tick(1 / 60);
        const panel = document.getElementById('panel');
        return {
            phase: api.state.phase,
            hasArrival: panel.classList.contains('arrivalFinish'),
            text: panel.textContent || '',
        };
    }""")
    assert highway_finish["phase"] == "result" and highway_finish["hasArrival"] is True, highway_finish
    assert "Вы прибыли в пункт назначения" in highway_finish["text"], highway_finish
    page.click("#back")
    assert page.locator('#panel[data-window="damage"]').is_visible()
    assert page.locator("#damagePortrait").is_visible()
    assert page.locator(".dmgPart").count() == 4
    page.click("#damageToGarage")

    page.click("#routeCard")
    page.click('.routeModeBtn[data-route="star"][data-mode="fork"]')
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
    page.wait_for_timeout(60)
    small_grid = page.evaluate("""() => {
        const pg = document.getElementById('posGrid');
        const vis = [...pg.querySelectorAll('.pgCells i')].filter((el) => getComputedStyle(el).display !== 'none').length;
        return { single: pg.classList.contains('isSingleRow'), vis };
    }""")
    assert small_grid["single"] is True and small_grid["vis"] == 3, small_grid
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.state.player.z = 15000;
        api.tick(1 / 60);
    }""")
    assert page.locator("#panel").evaluate("p => p.open && p.classList.contains('arrivalFinish')")
    assert "Космические палисадники" in page.locator("#content").inner_text()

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
    page.wait_for_timeout(60)
    large_grid = page.evaluate("""() => {
        const pg = document.getElementById('posGrid');
        const vis = [...pg.querySelectorAll('.pgCells i')].filter((el) => getComputedStyle(el).display !== 'none').length;
        return { single: pg.classList.contains('isSingleRow'), vis };
    }""")
    assert large_grid["single"] is False and large_grid["vis"] == 9, large_grid
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.state.player.z = 30000;
        api.tick(1 / 60);
    }""")
    assert "Ньевинские колонии" in page.locator("#content").inner_text()
    page.click("#back")
    assert page.locator('#panel[data-window="damage"]').is_visible()
    page.click("#damageToGarage")
    print(f"  [PASS] {label}: Star Highway 20km + Fork 32 arrivalFinish (small & large branches)")

    # 8. Responsive viewports check
    for vp_name, w, h in [("desktop", 1280, 720), ("mobile_portrait", 390, 844), ("mobile_landscape", 667, 375)]:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(120)
        overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
        assert not overflow, f"Horizontal overflow on {vp_name} ({w}x{h})"
        for sel in ["#routeCard", "#start", "#garageShopBtn", "#hallOfFameBtn", "#garageAscendBadge", "#fleetToggle", "#settingsToggle"]:
            box = page.locator(sel).bounding_box()
            assert box and box["width"] > 20 and box["height"] > 20, f"Bad box for {sel} on {vp_name}: {box}"
            assert box["x"] >= -1 and box["x"] + box["width"] <= w + 2, f"{sel} clipped horizontally on {vp_name}: {box}"
            assert box["y"] >= -1 and box["y"] + box["height"] <= h + 2, f"{sel} clipped vertically on {vp_name}: {box}"
        if vp_name.startswith("mobile"):
            fleet_box = page.locator("#fleetToggle").bounding_box()
            intro_box = page.locator(".intro").bounding_box()
            assert fleet_box["y"] + fleet_box["height"] <= intro_box["y"], (vp_name, fleet_box, intro_box)
            ship_box = page.locator(".shipLabel").bounding_box()
            right_dock = page.locator(".baseRightDock").bounding_box()
            if vp_name == "mobile_portrait":
                assert ship_box["y"] + ship_box["height"] <= right_dock["y"] + 2, (vp_name, ship_box, right_dock)
            page.click("#settingsToggle")
            panel_box = page.locator('#panel[data-window="settings"]').bounding_box()
            assert panel_box, (vp_name, panel_box)
            assert panel_box["x"] >= 0 and panel_box["x"] + panel_box["width"] <= w + 1, (vp_name, panel_box)
            assert panel_box["y"] + panel_box["height"] <= h + 1, (vp_name, panel_box)
            page.click("#close")
        if vp_name == "mobile_landscape":
            page.click("#settingsToggle")
            page.click('.settingsNavCard[data-tab="info"]')
            scroll_info = page.evaluate("""() => {
                const c = document.querySelector('#panel .settingsBody');
                const cs = getComputedStyle(c);
                const prev = c.scrollTop;
                c.scrollTop = 40;
                return { overflowY: cs.overflowY, scrollable: c.scrollHeight > c.clientHeight, scrolled: c.scrollTop > prev };
            }""")
            assert scroll_info["overflowY"] == "auto" and scroll_info["scrollable"] and scroll_info["scrolled"], scroll_info
            page.click("#close")
            page.click("#garageShopBtn")
            shop_fit = page.evaluate("""() => {
                const card = document.querySelector('.shopCard').getBoundingClientRect();
                const btn = document.querySelector('.shopBuyBtn').getBoundingClientRect();
                return {
                    cardBottom: card.bottom,
                    btnBottom: btn.bottom,
                    vh: window.innerHeight,
                    fitsCard: btn.bottom <= card.bottom + 1,
                    fitsViewport: btn.bottom <= window.innerHeight + 1,
                };
            }""")
            assert shop_fit["fitsCard"] and shop_fit["fitsViewport"], shop_fit
            page.click("#shopBack")

        page.click("#start")
        page.wait_for_timeout(80)
        for sel in ["#stick", "#gas", "#pause", "#radar"]:
            box = page.locator(sel).bounding_box()
            assert box and box["width"] > 20 and box["height"] > 20, f"Bad race HUD box for {sel} on {vp_name}: {box}"
            assert box["x"] >= -1 and box["x"] + box["width"] <= w + 2, f"{sel} clipped horizontally on {vp_name}: {box}"
            assert box["y"] >= -1 and box["y"] + box["height"] <= h + 2, f"{sel} clipped vertically on {vp_name}: {box}"
        if vp_name.startswith("mobile"):
            hud_box = page.locator("#race .hud").bounding_box()
            gas_box = page.locator("#gas").bounding_box()
            assert hud_box["width"] <= 108, (vp_name, hud_box)
            assert gas_box["width"] >= 74 and gas_box["height"] >= 108, (vp_name, gas_box)
        page.click("#pause")
        page.click("#back")
    print(f"  [PASS] {label}: responsive layout checks (desktop, mobile portrait, mobile landscape)")

    # 13. Duel route (#pickduel), Track Records (#recordsBtn), and new VFX/HUD state
    page.set_viewport_size({"width": 1280, "height": 720})
    page.click("#routeCard")
    page.click("#recordsBtn")
    assert page.locator("#panel").evaluate("p => p.open")
    assert "СВОДКА РЕКОРДОВ" in page.locator("#content").inner_text()
    page.click("#close")
    page.click("#routeCard")
    page.click("#pickduel")
    assert page.locator("body").evaluate("b => b.classList.contains('duelTheme')")
    assert page.locator("#mode option").all_text_contents() == ["Дуэль 1 на 1 · 19 км"]
    page.click("#start")
    page.wait_for_timeout(120)
    page.evaluate("() => { const api = window.__ORBITAL_RACE__; api.state.phase = 'race'; api.state.player.z = 500; api.state.player.v = 240; api.state.player.driveSpeed = 240; api.tick(0.2); }")
    page.wait_for_timeout(120)
    duel_state = page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        const s = api.state;
        const mirror = document.getElementById('rearMirror');
        const radar = document.getElementById('radar');
        return {
            kind: s.race?.kind,
            length: s.race?.length,
            bots: s.bots.length,
            isAce: Boolean(s.bots[0]?.isAce),
            aceProfile: s.bots[0]?.profileIndex,
            drifted: Math.hypot(s.player.x, s.player.y) > 0.05,
            rearMirrorVisible: Boolean(mirror && !mirror.hidden && document.getElementById('rearCam') && radar && !radar.hidden && mirror.getBoundingClientRect().right <= radar.getBoundingClientRect().left + 2),
        };
    }""")
    assert duel_state["kind"] == "duel" and duel_state["length"] == 19000, duel_state
    assert duel_state["bots"] == 1 and duel_state["isAce"] and duel_state["aceProfile"] == 2, duel_state
    assert duel_state["drifted"], duel_state
    assert duel_state["rearMirrorVisible"], duel_state
    page.click("#pause")
    page.click("#back")
    page.click("#garageAscendBadge")
    assert page.locator("#panel").evaluate("p => p.open && p.classList.contains('ascendModal')")
    page.click("#ascendBack")
    page.evaluate("""() => {
        const api = window.__ORBITAL_RACE__;
        api.laintWallet.stats.orbitBoxes = 1;
    }""")
    page.click("#hallOfFameBtn")
    assert "ЗАЛ СЛАВЫ" in page.locator("#content").inner_text()
    page.click("#openOrbitBox")
    assert page.locator(".hallDropBanner").is_visible()
    page.click("#close")
    print(f"  [PASS] {label}: duel route, track records, Hall of Fame boxes, ascend badge, and rearMirror")

    assert not bad_responses, f"HTTP errors in {label}: {bad_responses}"
    assert not page_errors, f"Page errors in {label}: {page_errors}"
    assert not console_errors, f"Console errors in {label}: {console_errors}"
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
        return {
            launch: read('.launch', ['backgroundColor', 'borderRadius', 'paddingTop', 'paddingLeft']),
            routeCard: read('#routeCard', ['color', 'backgroundColor']),
            mode: read('#mode', ['minHeight', 'fontSize', 'textTransform', 'borderRadius']),
            start: read('#start', ['backgroundColor', 'color', 'fontWeight']),
            fleetToggle: read('#fleetToggle', ['width', 'height', 'borderRadius']),
            settingsToggle: read('#settingsToggle', ['width', 'height', 'borderRadius']),
            wallet: read('.laint-wallet', ['fontSize', 'color']),
        };
    }""")


def check_style_parity(browser, modular_url: str, standalone_url: str):
    if not REF_HTML.exists():
        print("\n[SKIP] Reference Orbital-Races.html absent; skipping baseline style parity check.")
        return

    ref_proc, ref_url = start_static_server(REF_HTML.parent)
    try:
        ctx = browser.new_context(viewport={"width": 1280, "height": 720})
        p_ref = ctx.new_page()
        p_ref.goto(f"{ref_url}/{REF_HTML.name}", wait_until="networkidle")
        s_ref = collect_styles(p_ref)

        p_mod = ctx.new_page()
        p_mod.goto(modular_url, wait_until="networkidle")
        s_mod = collect_styles(p_mod)

        p_dist = ctx.new_page()
        p_dist.goto(standalone_url, wait_until="networkidle")
        s_dist = collect_styles(p_dist)

        assert s_mod == s_ref, f"Modular style mismatch vs reference:\n  mod={s_mod}\n  ref={s_ref}"
        assert s_dist == s_ref, f"Standalone style mismatch vs reference:\n  dist={s_dist}\n  ref={s_ref}"
        print("\n=== [PASS] Computed style parity matches Orbital-Races.html (modular & standalone) ===")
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
