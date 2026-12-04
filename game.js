(() => {
  'use strict';

  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d');
  const $ = (selector) => document.querySelector(selector);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const random = (min, max) => min + Math.random() * (max - min);

  const ui = {
    score: $('#score'),
    best: $('#best'),
    lives: $('#lives'),
    combo: $('#combo'),
    level: $('#level'),
    start: $('#startOverlay'),
    pause: $('#pauseOverlay'),
    over: $('#gameOverOverlay'),
    toast: $('#toast'),
    resultTitle: $('#resultTitle'),
    newRecord: $('#newRecord'),
    finalScore: $('#finalScore'),
    finalBest: $('#finalBest'),
    finalStars: $('#finalStars'),
    finalCombo: $('#finalCombo'),
    finalNearMisses: $('#finalNearMisses'),
    finalTime: $('#finalTime'),
    soundButton: $('#soundButton')
  };

  const keys = new Set();
  const storedBest = Number(localStorage.getItem('surf-best') || 0);
  const storedSound = localStorage.getItem('surf-sound');
  const state = {
    running: false,
    paused: false,
    last: 0,
    time: 0,
    score: 0,
    speed: 260,
    obstacleSpawn: 0,
    pickupSpawn: 0,
    sound: storedSound !== 'off',
    best: Number.isFinite(storedBest) ? storedBest : 0,
    pointerX: null,
    lives: 3,
    maxLives: 3,
    shield: false,
    invulnerable: 0,
    combo: 0,
    comboTimer: 0,
    maxCombo: 0,
    starsCollected: 0,
    nearMisses: 0,
    level: 1,
    shake: 0,
    flash: 0,
    flashColor: '255,255,255'
  };

  const player = { x: 0, y: 0, w: 38, h: 58, vx: 0, tilt: 0 };
  let obstacles = [];
  let pickups = [];
  let particles = [];
  let audioContext = null;
  let toastTimer = 0;
  let frameId = null;

  function scheduleFrame() {
    if (frameId === null && state.running && !state.paused) {
      frameId = requestAnimationFrame(loop);
    }
  }

  function cancelFrame() {
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
  }

  function getMultiplier() {
    return Math.min(5, 1 + Math.floor(state.combo / 4));
  }

  function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const rest = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${minutes}:${rest}`;
  }

  function updateHud() {
    ui.score.textContent = Math.floor(state.score).toLocaleString('ru-RU');
    ui.best.textContent = Math.floor(state.best).toLocaleString('ru-RU');
    ui.lives.textContent = `${'❤️'.repeat(state.lives)}${'🖤'.repeat(state.maxLives - state.lives)}`;
    ui.lives.setAttribute('aria-label', `${state.lives} из ${state.maxLives} жизней`);
    ui.combo.textContent = `×${getMultiplier()}`;
    ui.level.textContent = state.level;
  }

  function showToast(message, duration = 1200) {
    ui.toast.textContent = message;
    ui.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.add('hidden'), duration);
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    player.y = rect.height - 105;
    player.x = clamp(player.x || rect.width / 2, 25, rect.width - 25);
  }

  new ResizeObserver(resize).observe(canvas);

  function reset() {
    cancelFrame();
    keys.clear();
    const rect = canvas.getBoundingClientRect();
    Object.assign(state, {
      running: true,
      paused: false,
      last: performance.now(),
      time: 0,
      score: 0,
      speed: 260,
      obstacleSpawn: 0.45,
      pickupSpawn: 1.4,
      pointerX: null,
      lives: state.maxLives,
      shield: false,
      invulnerable: 0,
      combo: 0,
      comboTimer: 0,
      maxCombo: 0,
      starsCollected: 0,
      nearMisses: 0,
      level: 1,
      shake: 0,
      flash: 0
    });
    Object.assign(player, { x: rect.width / 2, y: rect.height - 105, vx: 0, tilt: 0 });
    obstacles = [];
    pickups = [];
    particles = [];
    ui.start.classList.add('hidden');
    ui.pause.classList.add('hidden');
    ui.over.classList.add('hidden');
    ui.newRecord.classList.add('hidden');
    updateHud();
    beep(520, 0.05, 0.025);
    scheduleFrame();
  }

  function togglePause(force) {
    if (!state.running) return;
    const paused = force ?? !state.paused;
    if (paused === state.paused) return;
    state.paused = paused;
    keys.clear();
    state.pointerX = null;
    ui.pause.classList.toggle('hidden', !state.paused);
    state.last = performance.now();
    if (state.paused) cancelFrame();
    else scheduleFrame();
  }

  function end() {
    if (!state.running) return;
    state.running = false;
    cancelFrame();
    keys.clear();
    const finalScore = Math.floor(state.score);
    const isRecord = finalScore > state.best;
    state.best = Math.max(state.best, finalScore);
    localStorage.setItem('surf-best', String(state.best));

    ui.resultTitle.textContent = finalScore >= 5000 ? 'Легендарная волна' : finalScore >= 2500 ? 'Отличный заезд' : 'Хорошая волна';
    ui.newRecord.classList.toggle('hidden', !isRecord);
    ui.finalScore.textContent = finalScore.toLocaleString('ru-RU');
    ui.finalBest.textContent = Math.floor(state.best).toLocaleString('ru-RU');
    ui.finalStars.textContent = state.starsCollected;
    ui.finalCombo.textContent = state.maxCombo;
    ui.finalNearMisses.textContent = state.nearMisses;
    ui.finalTime.textContent = formatTime(state.time);
    ui.over.classList.remove('hidden');
    updateHud();
    beep(120, 0.26, 0.035);
  }

  function getAudioContext() {
    if (!state.sound) return null;
    try {
      if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === 'suspended') audioContext.resume();
      return audioContext;
    } catch {
      return null;
    }
  }

  function beep(frequency = 440, duration = 0.05, volume = 0.03) {
    const audio = getAudioContext();
    if (!audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + duration);
  }

  function spawnObstacle() {
    const rect = canvas.getBoundingClientRect();
    const available = state.level >= 4 ? ['rock', 'buoy', 'kraken', 'whirlpool'] : state.level >= 2 ? ['rock', 'buoy', 'kraken'] : ['rock', 'buoy'];
    const type = available[Math.floor(Math.random() * available.length)];
    const size = type === 'kraken' ? 52 : type === 'whirlpool' ? 48 : 38;
    obstacles.push({
      x: random(34, rect.width - 34),
      y: -70,
      w: size,
      h: size,
      type,
      phase: random(0, Math.PI * 2),
      passed: false,
      active: true
    });
  }

  function spawnPickup() {
    const rect = canvas.getBoundingClientRect();
    const roll = Math.random();
    let type = 'star';
    if (roll > 0.87) type = 'shield';
    else if (roll > 0.78) type = 'heart';
    pickups.push({
      x: random(28, rect.width - 28),
      y: -35,
      r: type === 'star' ? 12 : 15,
      type,
      spin: random(0, Math.PI * 2)
    });
  }

  function rectangleHit(a, b, padding = 7) {
    return Math.abs(a.x - b.x) < (a.w + b.w) / 2 - padding && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - padding;
  }

  function burst(x, y, color, amount = 12) {
    for (let i = 0; i < amount; i += 1) {
      const angle = random(0, Math.PI * 2);
      const speed = random(45, 170);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: random(2, 5),
        life: random(0.35, 0.75),
        maxLife: 0.75,
        color
      });
    }
  }

  function addCombo(amount = 1) {
    state.combo += amount;
    state.comboTimer = 3.8;
    state.maxCombo = Math.max(state.maxCombo, state.combo);
  }

  function takeDamage(obstacle) {
    obstacle.active = false;
    burst(obstacle.x, obstacle.y, '#ffffff', 18);
    state.shake = 0.42;
    state.flash = 0.24;
    state.flashColor = state.shield ? '102,240,229' : '255,120,133';

    if (state.shield) {
      state.shield = false;
      state.invulnerable = 1;
      showToast('🛡️ Щит спас заезд');
      beep(260, 0.1, 0.04);
      return;
    }

    state.lives -= 1;
    state.combo = 0;
    state.comboTimer = 0;
    state.invulnerable = 1.45;
    beep(170, 0.14, 0.04);

    if (state.lives <= 0) {
      end();
    } else {
      showToast(`💥 Осталось жизней: ${state.lives}`);
    }
  }

  function collectPickup(pickup) {
    if (pickup.type === 'star') {
      addCombo();
      state.starsCollected += 1;
      state.score += 100 * getMultiplier();
      burst(pickup.x, pickup.y, '#ffe56b', 11);
      beep(720 + getMultiplier() * 55, 0.055, 0.026);
      return;
    }

    if (pickup.type === 'shield') {
      if (state.shield) {
        state.score += 250;
        showToast('🛡️ Щит уже активен: +250');
      } else {
        state.shield = true;
        showToast('🛡️ Щит активирован');
      }
      burst(pickup.x, pickup.y, '#66f0e5', 16);
      beep(980, 0.09, 0.03);
      return;
    }

    if (state.lives < state.maxLives) {
      state.lives += 1;
      showToast('❤️ Жизнь восстановлена');
    } else {
      state.score += 300;
      showToast('❤️ Полное здоровье: +300');
    }
    burst(pickup.x, pickup.y, '#ff7885', 16);
    beep(620, 0.1, 0.03);
  }

  function update(dt) {
    const rect = canvas.getBoundingClientRect();
    state.time += dt;
    state.level = 1 + Math.floor(state.time / 20);
    state.speed = Math.min(650, 260 + state.time * 7.5 + Math.max(0, state.level - 1) * 8);
    state.score += dt * (state.speed / 52) * getMultiplier();
    state.invulnerable = Math.max(0, state.invulnerable - dt);
    state.shake = Math.max(0, state.shake - dt);
    state.flash = Math.max(0, state.flash - dt);

    if (state.combo > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) state.combo = 0;
    }

    let direction = (keys.has('ArrowLeft') || keys.has('KeyA') ? -1 : 0) + (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0);
    if (state.pointerX !== null) direction = clamp((state.pointerX - player.x) / 70, -1, 1);
    player.vx += (direction * 900 - player.vx * 5.6) * dt;
    player.x += player.vx * dt;
    player.x = clamp(player.x, 25, rect.width - 25);
    player.tilt += (direction * 0.48 - player.tilt) * Math.min(1, dt * 8);

    state.obstacleSpawn -= dt;
    if (state.obstacleSpawn <= 0) {
      spawnObstacle();
      const base = Math.max(0.31, 1.02 - state.time * 0.009);
      state.obstacleSpawn = base + random(0.08, 0.36);
    }

    state.pickupSpawn -= dt;
    if (state.pickupSpawn <= 0) {
      spawnPickup();
      state.pickupSpawn = random(1.45, 2.65);
    }

    for (const obstacle of obstacles) {
      obstacle.y += state.speed * dt;
      obstacle.phase += dt * 3;

      if (!obstacle.passed && obstacle.y > player.y + 38) {
        obstacle.passed = true;
        const distance = Math.abs(obstacle.x - player.x);
        if (distance < 64 && distance > 25) {
          state.nearMisses += 1;
          addCombo();
          state.score += 45 * getMultiplier();
          showToast(`⚡ Рядом! Комбо ${state.combo}`);
          beep(540, 0.045, 0.02);
        }
      }

      if (obstacle.active && state.invulnerable <= 0 && rectangleHit(player, obstacle)) {
        takeDamage(obstacle);
        if (!state.running) return;
      }
    }

    for (const pickup of pickups) {
      pickup.y += state.speed * 0.79 * dt;
      pickup.spin += dt * 4;
    }

    pickups = pickups.filter((pickup) => {
      if (Math.hypot(pickup.x - player.x, pickup.y - player.y) < 31) {
        collectPickup(pickup);
        return false;
      }
      return pickup.y < rect.height + 50;
    });

    obstacles = obstacles.filter((obstacle) => obstacle.active && obstacle.y < rect.height + 90);

    particles.push({
      x: player.x + random(-9, 9),
      y: player.y + 29,
      vx: random(-12, 12),
      vy: random(55, 95),
      r: random(2, 6),
      life: random(0.35, 0.65),
      maxLife: 0.65,
      color: '#ffffff'
    });

    for (const particle of particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 18 * dt;
      particle.r += 5 * dt;
      particle.life -= dt;
    }
    particles = particles.filter((particle) => particle.life > 0);
    updateHud();
  }

  function drawWater(width, height, time) {
    const stageHue = Math.min(24, (state.level - 1) * 3);
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, `hsl(${187 + stageHue} 68% 60%)`);
    gradient.addColorStop(0.46, `hsl(${196 + stageHue} 72% 40%)`);
    gradient.addColorStop(1, `hsl(${204 + stageHue} 86% 27%)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    const sun = ctx.createRadialGradient(width * 0.79, height * 0.13, 0, width * 0.79, height * 0.13, width * 0.44);
    sun.addColorStop(0, 'rgba(255,244,176,.22)');
    sun.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = 'rgba(7,65,83,.16)';
    ctx.beginPath();
    ctx.ellipse(width * 0.14, height * 0.11, 70, 13, -0.08, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 2;
    for (let y = -30; y < height + 45; y += 46) {
      ctx.beginPath();
      for (let x = -20; x < width + 30; x += 24) {
        const waveY = y + Math.sin(x * 0.025 + time * 1.7 + y * 0.02) * 7;
        if (x === -20) ctx.moveTo(x, waveY);
        else ctx.lineTo(x, waveY);
      }
      ctx.strokeStyle = 'rgba(255,255,255,.13)';
      ctx.stroke();
    }

    if (state.comboTimer > 0 && state.combo > 0) {
      const ratio = clamp(state.comboTimer / 3.8, 0, 1);
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      ctx.fillRect(18, height - 15, width - 36, 4);
      ctx.fillStyle = '#66f0e5';
      ctx.fillRect(18, height - 15, (width - 36) * ratio, 4);
    }
  }

  function drawPickup(pickup) {
    ctx.save();
    ctx.translate(pickup.x, pickup.y);
    ctx.rotate(pickup.spin * (pickup.type === 'star' ? 1 : 0.25));
    ctx.shadowBlur = 16;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (pickup.type === 'star') {
      ctx.fillStyle = '#ffe56b';
      ctx.shadowColor = '#fff2a8';
      ctx.beginPath();
      for (let i = 0; i < 10; i += 1) {
        const angle = -Math.PI / 2 + i * Math.PI / 5;
        const radius = i % 2 ? 5 : 12;
        ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.shadowColor = pickup.type === 'shield' ? '#66f0e5' : '#ff7885';
      ctx.font = '27px system-ui';
      ctx.fillText(pickup.type === 'shield' ? '🛡️' : '❤️', 0, 0);
    }
    ctx.restore();
  }

  function drawObstacle(obstacle) {
    ctx.save();
    ctx.translate(obstacle.x, obstacle.y + Math.sin(obstacle.phase) * 3);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${obstacle.w}px system-ui`;
    const icon = obstacle.type === 'rock' ? '🪨' : obstacle.type === 'buoy' ? '🛟' : obstacle.type === 'kraken' ? '🐙' : '🌀';
    ctx.fillText(icon, 0, 0);
    ctx.restore();
  }

  function drawPlayer() {
    if (state.invulnerable > 0 && Math.floor(state.invulnerable * 12) % 2 === 0) return;
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.tilt);

    if (state.shield) {
      const pulse = 3 + Math.sin(state.time * 7) * 2;
      ctx.strokeStyle = 'rgba(102,240,229,.9)';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#66f0e5';
      ctx.shadowBlur = 12 + pulse;
      ctx.beginPath();
      ctx.ellipse(0, 2, 27 + pulse, 43 + pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.shadowColor = 'rgba(0,0,0,.28)';
    ctx.shadowBlur = 11;
    ctx.fillStyle = '#f4fbff';
    ctx.beginPath();
    ctx.ellipse(0, 11, 15, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffcb57';
    ctx.beginPath();
    ctx.arc(0, -8, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '24px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('🏄', 0, -7);
    ctx.restore();
  }

  function drawParticles() {
    for (const particle of particles) {
      ctx.globalAlpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function render() {
    const rect = canvas.getBoundingClientRect();
    ctx.save();
    if (state.shake > 0) ctx.translate(random(-7, 7) * state.shake, random(-7, 7) * state.shake);
    drawWater(rect.width, rect.height, state.time);
    pickups.forEach(drawPickup);
    obstacles.forEach(drawObstacle);
    drawParticles();
    drawPlayer();
    ctx.restore();

    if (state.flash > 0) {
      ctx.fillStyle = `rgba(${state.flashColor},${state.flash * 0.75})`;
      ctx.fillRect(0, 0, rect.width, rect.height);
    }
  }

  function loop(now) {
    frameId = null;
    if (!state.running || state.paused) return;
    const dt = Math.max(0, Math.min(0.032, (now - state.last) / 1000 || 0));
    state.last = now;
    update(dt);
    render();
    scheduleFrame();
  }

  function setPointer(event) {
    const rect = canvas.getBoundingClientRect();
    state.pointerX = event.clientX - rect.left;
  }

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    setPointer(event);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (canvas.hasPointerCapture(event.pointerId)) setPointer(event);
  });
  canvas.addEventListener('pointerup', () => { state.pointerX = null; });
  canvas.addEventListener('pointercancel', () => { state.pointerX = null; });

  addEventListener('keydown', (event) => {
    if (['ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
    keys.add(event.code);
    if ((event.code === 'KeyP' || event.code === 'Escape') && !event.repeat) togglePause();
    if ((event.code === 'Space' || event.code === 'Enter') && !state.running && !event.repeat) reset();
  });
  addEventListener('keyup', (event) => keys.delete(event.code));

  const hold = (element, code) => {
    element.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      keys.add(code);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((name) => element.addEventListener(name, () => keys.delete(code)));
  };

  hold($('#leftButton'), 'ArrowLeft');
  hold($('#rightButton'), 'ArrowRight');
  $('#startButton').onclick = reset;
  $('#restartButton').onclick = reset;
  $('#resumeButton').onclick = () => togglePause(false);
  $('#pauseButton').onclick = () => togglePause();
  ui.soundButton.onclick = () => {
    state.sound = !state.sound;
    localStorage.setItem('surf-sound', state.sound ? 'on' : 'off');
    ui.soundButton.textContent = state.sound ? '🔊' : '🔇';
    ui.soundButton.setAttribute('aria-label', state.sound ? 'Выключить звук' : 'Включить звук');
    if (state.sound) beep(640, 0.05, 0.025);
  };

  addEventListener('blur', () => {
    keys.clear();
    state.pointerX = null;
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.running && !state.paused) togglePause(true);
  });

  ui.best.textContent = Math.floor(state.best).toLocaleString('ru-RU');
  ui.soundButton.textContent = state.sound ? '🔊' : '🔇';
  ui.soundButton.setAttribute('aria-label', state.sound ? 'Выключить звук' : 'Включить звук');
  resize();
  updateHud();
  render();
})();
