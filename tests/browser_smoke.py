"""Проверка настоящего браузера; запуск: python tests/browser_smoke.py."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
handler = partial(SimpleHTTPRequestHandler, directory=ROOT)
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f'http://127.0.0.1:{server.server_port}/'
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for width, height in [(1280, 800), (390, 844)]:
                page = browser.new_page(viewport={'width': width, 'height': height})
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.add_init_script('''
                  window.pendingFrames = new Set();
                  const raf = window.requestAnimationFrame.bind(window);
                  const cancel = window.cancelAnimationFrame.bind(window);
                  window.requestAnimationFrame = cb => {
                    const id = raf(t => { pendingFrames.delete(id); cb(t); });
                    pendingFrames.add(id); return id;
                  };
                  window.cancelAnimationFrame = id => { pendingFrames.delete(id); cancel(id); };
                ''')
                page.goto(url, wait_until='load')
                page.click('#soundButton')
                page.click('#startButton')
                assert page.locator('#startOverlay').evaluate("el => el.classList.contains('hidden')")
                # Повторные pause/resume за один кадр не размножают игровой цикл.
                page.evaluate("""() => {
                  for (let i = 0; i < 8; i++) {
                    document.querySelector('#pauseButton').click();
                    document.querySelector('#resumeButton').click();
                  }
                }""")
                assert page.evaluate('pendingFrames.size') == 1
                page.keyboard.press('Escape')
                assert not page.locator('#pauseOverlay').evaluate("el => el.classList.contains('hidden')")
                page.locator('#pauseOverlay').wait_for(state='visible', timeout=3000)
                assert page.evaluate('pendingFrames.size') == 0
                score = page.locator('#score').inner_text()
                page.wait_for_timeout(300)
                assert page.locator('#score').inner_text() == score
                page.click('#resumeButton')
                page.keyboard.down('ArrowLeft')
                page.wait_for_timeout(250)
                page.keyboard.up('ArrowLeft')
                assert page.evaluate('pendingFrames.size') == 1
                assert not errors, errors
                page.reload()
                assert page.locator('#soundButton').inner_text() == '🔇'
                assert not errors, errors
                print(f'Surf: {width}x{height}, запуск / пауза / управление / звук — OK')
                page.close()
            browser.close()
    finally:
        server.shutdown()
        thread.join()
