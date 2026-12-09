# Орбитальные гонки (`OrbitalRace`)

Браузерная 3D-аркада на HTML5 Canvas / WebGL без внешних runtime-зависимостей.

## Структура проекта

- `index.html` — модульная точка входа для разработки и предпросмотра.
- `styles/` — каскад таблиц стилей (`base.css`, `routes.css`, `theme.css`, `overlays.css`).
- `assets/images/` — рамки интерфейса (`frame-red.png`, `frame-cyan.png`), 2048×2048 текстурный атлас корабля (`ship-atlas.png`) и превью трасс (`preview-orbit.jpg`, `preview-star.jpg`).
- `src/` — модульный ES-код игры:
  - `core/` — математика, `localStorage`, общее состояние (`math.js`, `storage.js`, `state.js`);
  - `data/` — константы, каталог руководств, 3D-меши корабля и пилота (`constants.js`, `hullMesh.js`, `pilotMesh.js`);
  - `game/` — экономика лайнтов, чистая физика с профилями болидов и симуляция гонки (`economy.js`, `physics.js`, `simulation.js`);
  - `render/` — загрузка атласа, 3D-движок с текстурированием и свечением, примитивы, модели, ангар и сцена трассы с тоннелем, стартовыми экранами и финишной трансляцией (`atlas.js`, `canvas.js`, `engine3d.js`, `primitives.js`, `models.js`, `hangar.js`, `raceScene.js`);
  - `ui/` — DOM-утилиты, HUD/радар, диалоги (магазин, 3D-портрет пилота, `spamFinish`, `arrivalFinish`) и ввод (`dom.js`, `hud.js`, `dialogs.js`, `input.js`);
  - `audio/` — синтез звука двигателя через Web Audio API (`sound.js`);
  - `main.js` — инициализация и цикл `requestAnimationFrame` с шагом `60 Гц`.
- `scripts/` — локальный HTTP-сервер (`serve.mjs`) и сборщик однофайловой версии (`build-standalone.mjs` -> `dist/orbital-race.html`).
- `tests/` — модульные и сквозные E2E-тесты (`unit/physics.test.mjs`, `e2e/smoke_and_regression.py`, `verify.mjs`).
- `docs/VERIFICATION_PLAN.md` — подробный план регрессионной проверки.

## Команды

```bash
npm run dev        # Запуск локального предпросмотра на http://127.0.0.1:4173
npm run build      # Сборка автономного файла dist/orbital-race.html
npm run test:unit  # Модульные тесты физики и экономики
npm run test:e2e   # Сквозные браузерные тесты (модульная версия + dist)
npm run verify     # Полная проверка всех уровней
```
