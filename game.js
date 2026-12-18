(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  // DOM Elements
  const hudScore = document.getElementById('hud-score');
  const hudStage = document.getElementById('hud-stage');
  const hudBest = document.getElementById('hud-best');
  const hudHp = document.getElementById('hud-hp');
  const hudWeapon = document.getElementById('hud-weapon');
  const hudShield = document.getElementById('hud-shield');
  const btnBomb = document.getElementById('btn-bomb');
  const bossBarWrap = document.getElementById('boss-bar-wrap');
  const bossNameEl = document.getElementById('boss-name');
  const bossHpText = document.getElementById('boss-hp-text');
  const bossHpFill = document.getElementById('boss-hp-fill');
  const warningBanner = document.getElementById('warning-banner');

  const startOverlay = document.getElementById('start-overlay');
  const pauseOverlay = document.getElementById('pause-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');
  const finalScoreEl = document.getElementById('final-score');
  const finalStageEl = document.getElementById('final-stage');
  const finalKillsEl = document.getElementById('final-kills');
  const finalBestEl = document.getElementById('final-best');

  const btnStart = document.getElementById('btn-start');
  const btnResume = document.getElementById('btn-resume');
  const btnRestart = document.getElementById('btn-restart');
  const btnRestartPause = document.getElementById('btn-restart-pause');
  const btnPause = document.getElementById('btn-pause');
  const btnSound = document.getElementById('btn-sound');

  // --- Web Audio Synthesizer (Zero External Assets) ---
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }
    ensure() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    playTone(type, startFreq, endFreq, duration, volume = 0.08) {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration);
    }
    shoot() {
      this.playTone('triangle', 820, 260, 0.07, 0.045);
    }
    hit() {
      this.playTone('square', 220, 90, 0.05, 0.04);
    }
    explode(big = false) {
      this.playTone('sawtooth', big ? 160 : 240, 28, big ? 0.45 : 0.2, big ? 0.14 : 0.08);
    }
    powerup() {
      this.playTone('sine', 440, 980, 0.16, 0.09);
    }
    bomb() {
      this.playTone('sawtooth', 120, 24, 0.65, 0.16);
      setTimeout(() => this.playTone('sine', 520, 110, 0.35, 0.1), 80);
    }
    warning() {
      this.playTone('sawtooth', 520, 320, 0.25, 0.09);
    }
  }
  const sfx = new SoundFX();

  // --- Game State ---
  const STORAGE_KEY = 'thunder_fighter_best_score_v1';
  let bestScore = Number(localStorage.getItem(STORAGE_KEY) || 0);
  hudBest.textContent = bestScore;

  const keys = Object.create(null);
  let pointerActive = false;
  let pointerX = W / 2;
  let pointerY = H - 100;

  let state = 'start'; // 'start' | 'playing' | 'paused' | 'gameover'
  let score = 0;
  let stage = 1;
  let kills = 0;
  let stageKills = 0;
  let stageTargetKills = 18;
  let screenShake = 0;
  let bombFlash = 0;
  let warningTimer = 0;
  let spawnTimer = 0;
  let lastTime = 0;

  // Entities
  let player = null;
  let bullets = [];
  let enemyBullets = [];
  let enemies = [];
  let boss = null;
  let powerups = [];
  let particles = [];
  let floatTexts = [];
  let shockwaves = [];

  // Starfield Background
  const stars = Array.from({ length: 110 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: Math.random() * 1.6 + 0.4,
    speed: Math.random() * 90 + 30,
    alpha: Math.random() * 0.7 + 0.3,
  }));

  const BOSS_NAMES = [
    '苍穹毁灭者',
    '深渊利维坦',
    '星环仲裁官',
    '天启母舰',
    '混沌霸主',
  ];

  function createPlayer() {
    return {
      x: W / 2,
      y: H - 96,
      r: 15,
      speed: 330,
      hp: 100,
      maxHp: 100,
      shield: 1,
      bombs: 3,
      weaponLv: 1,
      fireCooldown: 0,
      missileCooldown: 0,
      invuln: 0,
      thrusterPhase: 0,
    };
  }

  function resetGame() {
    score = 0;
    stage = 1;
    kills = 0;
    stageKills = 0;
    stageTargetKills = 18;
    screenShake = 0;
    bombFlash = 0;
    warningTimer = 0;
    spawnTimer = 0.6;

    player = createPlayer();
    bullets = [];
    enemyBullets = [];
    enemies = [];
    boss = null;
    powerups = [];
    particles = [];
    floatTexts = [];
    shockwaves = [];

    bossBarWrap.classList.add('hidden');
    warningBanner.classList.add('hidden');
    syncHud();
  }

  function syncHud() {
    hudScore.textContent = score;
    hudStage.textContent = `STAGE ${stage}`;
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
    }
    hudBest.textContent = bestScore;

    if (player) {
      const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
      hudHp.style.width = `${hpPct}%`;
      hudWeapon.textContent = player.weaponLv >= 5 ? 'MAX' : `LV.${player.weaponLv}`;
      hudShield.textContent = `护盾 ${player.shield}`;
      btnBomb.textContent = `核爆 ×${player.bombs}`;
    }

    if (boss) {
      bossBarWrap.classList.remove('hidden');
      const pct = Math.max(0, Math.ceil((boss.hp / boss.maxHp) * 100));
      bossHpFill.style.width = `${pct}%`;
      bossHpText.textContent = `${pct}%`;
    } else {
      bossBarWrap.classList.add('hidden');
    }
  }

  // --- Effects Helpers ---
  function spawnParticles(x, y, color, count = 14, speed = 170) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (Math.random() * 0.8 + 0.2) * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: Math.random() * 0.45 + 0.2,
        maxLife: 0.65,
        r: Math.random() * 3 + 1.2,
        color,
      });
    }
  }

  function addFloatText(x, y, text, color = '#fbbf24') {
    floatTexts.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  function spawnPowerup(x, y, forcedType = null) {
    const types = ['P', 'P', 'S', 'H', 'B'];
    const type = forcedType || types[Math.floor(Math.random() * types.length)];
    powerups.push({
      x: Math.max(24, Math.min(W - 24, x)),
      y,
      vy: 88,
      r: 13,
      type,
      pulse: 0,
    });
  }

  // --- Player Combat ---
  function firePlayerWeapons() {
    const p = player;
    const lv = p.weaponLv;
    sfx.shoot();

    const addBullet = (x, y, vx, vy, dmg, color, w = 4, h = 15) => {
      bullets.push({ x, y, vx, vy, dmg, color, w, h, homing: false });
    };

    if (lv === 1) {
      addBullet(p.x - 10, p.y - 16, 0, -680, 12, '#38bdf8');
      addBullet(p.x + 10, p.y - 16, 0, -680, 12, '#38bdf8');
    } else if (lv === 2) {
      addBullet(p.x, p.y - 22, 0, -720, 14, '#7dd3fc', 5, 18);
      addBullet(p.x - 14, p.y - 12, -55, -670, 11, '#38bdf8');
      addBullet(p.x + 14, p.y - 12, 55, -670, 11, '#38bdf8');
    } else if (lv === 3) {
      addBullet(p.x - 8, p.y - 20, 0, -740, 13, '#38bdf8', 5, 18);
      addBullet(p.x + 8, p.y - 20, 0, -740, 13, '#38bdf8', 5, 18);
      addBullet(p.x - 18, p.y - 10, -105, -660, 11, '#818cf8');
      addBullet(p.x + 18, p.y - 10, 105, -660, 11, '#818cf8');
    } else if (lv === 4) {
      addBullet(p.x, p.y - 24, 0, -780, 20, '#fbbf24', 7, 22);
      addBullet(p.x - 14, p.y - 16, -45, -720, 13, '#38bdf8', 5, 17);
      addBullet(p.x + 14, p.y - 16, 45, -720, 13, '#38bdf8', 5, 17);
      addBullet(p.x - 24, p.y - 8, -135, -650, 11, '#a78bfa');
      addBullet(p.x + 24, p.y - 8, 135, -650, 11, '#a78bfa');
    } else {
      // Lv.5 MAX
      addBullet(p.x, p.y - 26, 0, -820, 26, '#f43f5e', 9, 26);
      addBullet(p.x - 12, p.y - 18, -35, -760, 14, '#fbbf24', 5, 19);
      addBullet(p.x + 12, p.y - 18, 35, -760, 14, '#fbbf24', 5, 19);
      addBullet(p.x - 22, p.y - 10, -110, -700, 13, '#38bdf8', 5, 16);
      addBullet(p.x + 22, p.y - 10, 110, -700, 13, '#38bdf8', 5, 16);
      addBullet(p.x - 28, p.y - 4, -190, -640, 11, '#c084fc');
      addBullet(p.x + 28, p.y - 4, 190, -640, 11, '#c084fc');
    }
  }

  function fireWingmenMissiles() {
    const p = player;
    if (p.weaponLv < 4) return;
    [-34, 34].forEach((offset) => {
      bullets.push({
        x: p.x + offset,
        y: p.y + 4,
        vx: offset * 2,
        vy: -320,
        dmg: p.weaponLv >= 5 ? 24 : 18,
        color: '#34d399',
        w: 6,
        h: 14,
        homing: true,
      });
    });
  }

  function triggerBomb() {
    if (state !== 'playing' || !player || player.bombs <= 0) return;
    player.bombs -= 1;
    bombFlash = 0.55;
    screenShake = 14;
    sfx.bomb();

    shockwaves.push({ x: player.x, y: player.y, r: 16, maxR: 560, life: 0.5, maxLife: 0.5 });

    // Clear enemy bullets
    for (const eb of enemyBullets) {
      spawnParticles(eb.x, eb.y, '#fda4af', 3, 70);
    }
    enemyBullets = [];

    // Damage all regular enemies heavily
    for (const e of enemies) {
      e.hp -= 180 + stage * 30;
      spawnParticles(e.x, e.y, '#fb7185', 10, 150);
    }

    // Damage Boss
    if (boss) {
      const dmg = 260 + stage * 40;
      boss.hp -= dmg;
      addFloatText(boss.x, boss.y, `-${dmg} 核爆!`, '#fb7185');
      spawnParticles(boss.x, boss.y, '#fb7185', 26, 220);
    }

    addFloatText(player.x, player.y - 36, '超能核爆释放!', '#fb7185');
    syncHud();
  }

  function damagePlayer(amount) {
    if (player.invuln > 0) return;
    if (player.shield > 0) {
      player.shield -= 1;
      player.invuln = 1.1;
      screenShake = 7;
      sfx.hit();
      spawnParticles(player.x, player.y, '#38bdf8', 18, 190);
      addFloatText(player.x, player.y - 24, '护盾抵挡!', '#38bdf8');
      syncHud();
      return;
    }

    player.hp -= amount;
    player.invuln = 1.25;
    screenShake = 10;
    sfx.explode(false);
    spawnParticles(player.x, player.y, '#f43f5e', 18, 200);
    if (player.weaponLv > 1) {
      player.weaponLv -= 1;
      addFloatText(player.x, player.y - 26, '火力降级', '#f59e0b');
    }

    if (player.hp <= 0) {
      player.hp = 0;
      triggerGameOver();
    }
    syncHud();
  }

  function triggerGameOver() {
    state = 'gameover';
    sfx.explode(true);
    spawnParticles(player.x, player.y, '#f97316', 45, 260);
    syncHud();
    finalScoreEl.textContent = score;
    finalStageEl.textContent = `STAGE ${stage}`;
    finalKillsEl.textContent = kills;
    finalBestEl.textContent = bestScore;
    gameoverOverlay.classList.remove('hidden');
  }

  // --- Enemy & Boss Spawning ---
  function spawnEnemy() {
    const roll = Math.random();
    const scale = 1 + (stage - 1) * 0.25;

    if (roll < 0.45) {
      // Scout
      enemies.push({
        kind: 'scout',
        x: Math.random() * (W - 60) + 30,
        y: -28,
        r: 16,
        hp: Math.round(24 * scale),
        maxHp: Math.round(24 * scale),
        vx: (Math.random() - 0.5) * 90,
        vy: 135 + stage * 12,
        fireCd: 1.2 + Math.random() * 0.8,
        score: 100,
        age: 0,
      });
    } else if (roll < 0.78) {
      // Striker
      enemies.push({
        kind: 'striker',
        x: Math.random() * (W - 80) + 40,
        y: -34,
        r: 20,
        hp: Math.round(52 * scale),
        maxHp: Math.round(52 * scale),
        vx: 0,
        vy: 85 + stage * 8,
        fireCd: 1.0 + Math.random() * 0.6,
        score: 220,
        age: 0,
      });
    } else if (roll < 0.92) {
      // Kamikaze Drone
      enemies.push({
        kind: 'drone',
        x: Math.random() * (W - 60) + 30,
        y: -26,
        r: 14,
        hp: Math.round(30 * scale),
        maxHp: Math.round(30 * scale),
        vx: 0,
        vy: 190 + stage * 15,
        fireCd: 99,
        score: 160,
        age: 0,
      });
    } else {
      // Heavy Cruiser
      enemies.push({
        kind: 'cruiser',
        x: Math.random() * (W - 110) + 55,
        y: -44,
        r: 28,
        hp: Math.round(130 * scale),
        maxHp: Math.round(130 * scale),
        vx: (Math.random() < 0.5 ? -1 : 1) * 40,
        vy: 55 + stage * 5,
        fireCd: 1.35,
        score: 450,
        age: 0,
      });
    }
  }

  function startBossWarning() {
    warningTimer = 2.4;
    warningBanner.classList.remove('hidden');
    sfx.warning();
  }

  function spawnBoss() {
    const maxHp = 950 + (stage - 1) * 550;
    const name = BOSS_NAMES[(stage - 1) % BOSS_NAMES.length];
    boss = {
      name,
      x: W / 2,
      y: -90,
      targetY: 135,
      r: 50,
      hp: maxHp,
      maxHp,
      vx: 95 + stage * 14,
      fireCd: 1.0,
      pattern: 0,
      age: 0,
    };
    bossNameEl.textContent = `BOSS · ${name} (STAGE ${stage})`;
    syncHud();
  }

  function fireEnemyAimed(x, y, speed, spreadCount = 1, spreadAngle = 0.2, color = '#fb7185') {
    const dx = player.x - x;
    const dy = player.y - y;
    const base = Math.atan2(dy, dx);
    const half = (spreadCount - 1) / 2;
    for (let i = 0; i < spreadCount; i++) {
      const a = base + (i - half) * spreadAngle;
      enemyBullets.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r: 4.5,
        color,
      });
    }
  }

  function fireRadial(x, y, count, speed, offset = 0, color = '#f59e0b') {
    for (let i = 0; i < count; i++) {
      const a = offset + (Math.PI * 2 * i) / count;
      enemyBullets.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r: 4.5,
        color,
      });
    }
  }

  // --- Update Loop ---
  function update(dt) {
    // Background stars always scroll
    for (const s of stars) {
      s.y += s.speed * dt;
      if (s.y > H) {
        s.y = -4;
        s.x = Math.random() * W;
      }
    }

    if (state !== 'playing') return;

    if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 28);
    if (bombFlash > 0) bombFlash = Math.max(0, bombFlash - dt * 1.4);

    // Player movement
    const p = player;
    p.thrusterPhase += dt * 20;
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);

    let mx = 0;
    let my = 0;
    if (keys['ArrowLeft'] || keys['KeyA']) mx -= 1;
    if (keys['ArrowRight'] || keys['KeyD']) mx += 1;
    if (keys['ArrowUp'] || keys['KeyW']) my -= 1;
    if (keys['ArrowDown'] || keys['KeyS']) my += 1;

    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      p.x += (mx / len) * p.speed * dt;
      p.y += (my / len) * p.speed * dt;
      pointerActive = false;
    } else if (pointerActive) {
      const lerp = Math.min(1, dt * 16);
      p.x += (pointerX - p.x) * lerp;
      p.y += (pointerY - p.y) * lerp;
    }

    p.x = Math.max(22, Math.min(W - 22, p.x));
    p.y = Math.max(40, Math.min(H - 28, p.y));

    // Player shooting
    p.fireCooldown -= dt;
    if (p.fireCooldown <= 0) {
      firePlayerWeapons();
      p.fireCooldown = Math.max(0.095, 0.145 - (p.weaponLv - 1) * 0.01);
    }

    p.missileCooldown -= dt;
    if (p.missileCooldown <= 0 && p.weaponLv >= 4) {
      fireWingmenMissiles();
      p.missileCooldown = p.weaponLv >= 5 ? 0.55 : 0.75;
    }

    // Spawning enemies or boss
    if (warningTimer > 0) {
      warningTimer -= dt;
      if (warningTimer <= 0) {
        warningBanner.classList.add('hidden');
        spawnBoss();
      }
    } else if (!boss) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnEnemy();
        spawnTimer = Math.max(0.32, 0.95 - stage * 0.08);
      }
    }

    // Update Player Bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      if (b.homing) {
        let target = boss;
        let bestDist = boss ? Math.hypot(boss.x - b.x, boss.y - b.y) : Infinity;
        for (const e of enemies) {
          const d = Math.hypot(e.x - b.x, e.y - b.y);
          if (d < bestDist) {
            bestDist = d;
            target = e;
          }
        }
        if (target) {
          const desired = Math.atan2(target.y - b.y, target.x - b.x);
          const spd = 480;
          b.vx += (Math.cos(desired) * spd - b.vx) * Math.min(1, dt * 8);
          b.vy += (Math.sin(desired) * spd - b.vy) * Math.min(1, dt * 8);
        }
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.y < -30 || b.y > H + 30 || b.x < -30 || b.x > W + 30) {
        bullets.splice(i, 1);
      }
    }

    // Update Enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.age += dt;

      if (e.kind === 'scout') {
        e.x += Math.sin(e.age * 3.5) * 90 * dt + e.vx * dt;
      } else if (e.kind === 'drone') {
        const dx = p.x - e.x;
        e.vx += Math.sign(dx) * 260 * dt;
        e.vx = Math.max(-180, Math.min(180, e.vx));
        e.x += e.vx * dt;
      } else {
        e.x += e.vx * dt;
      }
      e.y += e.vy * dt;

      if (e.x < e.r + 8) {
        e.x = e.r + 8;
        e.vx = Math.abs(e.vx);
      } else if (e.x > W - e.r - 8) {
        e.x = W - e.r - 8;
        e.vx = -Math.abs(e.vx);
      }

      // Enemy firing
      e.fireCd -= dt;
      if (e.fireCd <= 0 && e.y > 20 && e.y < H - 180) {
        if (e.kind === 'scout') {
          fireEnemyAimed(e.x, e.y + 12, 210 + stage * 15, 1);
          e.fireCd = 2.0;
        } else if (e.kind === 'striker') {
          fireEnemyAimed(e.x, e.y + 16, 230 + stage * 15, 2, 0.22);
          e.fireCd = 1.65;
        } else if (e.kind === 'cruiser') {
          fireEnemyAimed(e.x, e.y + 20, 200 + stage * 12, 5, 0.24, '#f59e0b');
          e.fireCd = 1.9;
        }
      }

      // Bullet collisions with enemy
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + 8) {
          e.hp -= b.dmg;
          spawnParticles(b.x, b.y, b.color, 3, 80);
          bullets.splice(j, 1);
          if (e.hp <= 0) break;
        }
      }

      // Enemy defeated
      if (e.hp <= 0) {
        score += e.score;
        kills += 1;
        stageKills += 1;
        sfx.explode(e.kind === 'cruiser');
        spawnParticles(e.x, e.y, e.kind === 'cruiser' ? '#f59e0b' : '#fb7185', e.kind === 'cruiser' ? 24 : 14, 190);
        addFloatText(e.x, e.y, `+${e.score}`, '#f8fafc');

        const dropChance = e.kind === 'cruiser' ? 0.65 : 0.16;
        if (Math.random() < dropChance) spawnPowerup(e.x, e.y);

        enemies.splice(i, 1);
        syncHud();

        if (!boss && warningTimer <= 0 && stageKills >= stageTargetKills) {
          startBossWarning();
        }
        continue;
      }

      // Collision with player
      if (Math.hypot(e.x - p.x, e.y - p.y) < e.r + p.r) {
        damagePlayer(25);
        e.hp = 0;
        spawnParticles(e.x, e.y, '#f43f5e', 16, 180);
        enemies.splice(i, 1);
        continue;
      }

      if (e.y > H + 60) enemies.splice(i, 1);
    }

    // Update Boss
    if (boss) {
      boss.age += dt;
      if (boss.y < boss.targetY) {
        boss.y += 90 * dt;
      } else {
        boss.x += boss.vx * dt;
        if (boss.x < 72) {
          boss.x = 72;
          boss.vx = Math.abs(boss.vx);
        } else if (boss.x > W - 72) {
          boss.x = W - 72;
          boss.vx = -Math.abs(boss.vx);
        }

        boss.fireCd -= dt;
        if (boss.fireCd <= 0) {
          const angry = boss.hp < boss.maxHp * 0.45;
          boss.pattern = (boss.pattern + 1) % 3;
          if (boss.pattern === 0) {
            fireEnemyAimed(boss.x, boss.y + 36, 235 + stage * 14, angry ? 7 : 5, 0.2, '#fb7185');
            boss.fireCd = angry ? 0.9 : 1.15;
          } else if (boss.pattern === 1) {
            fireRadial(boss.x, boss.y + 10, angry ? 16 : 12, 185 + stage * 12, boss.age, '#f59e0b');
            boss.fireCd = angry ? 0.95 : 1.25;
          } else {
            fireEnemyAimed(boss.x - 36, boss.y + 24, 260 + stage * 14, 3, 0.16, '#c084fc');
            fireEnemyAimed(boss.x + 36, boss.y + 24, 260 + stage * 14, 3, 0.16, '#c084fc');
            boss.fireCd = angry ? 0.85 : 1.1;
          }
        }
      }

      // Bullets hitting boss
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (Math.hypot(b.x - boss.x, b.y - boss.y) < boss.r + 6) {
          boss.hp -= b.dmg;
          spawnParticles(b.x, b.y, b.color, 3, 90);
          bullets.splice(j, 1);
          syncHud();
          if (boss.hp <= 0) break;
        }
      }

      // Boss collision with player
      if (Math.hypot(boss.x - p.x, boss.y - p.y) < boss.r + p.r) {
        damagePlayer(35);
      }

      // Boss defeated
      if (boss.hp <= 0) {
        const bonus = 2000 * stage;
        score += bonus;
        kills += 1;
        screenShake = 18;
        sfx.explode(true);
        spawnParticles(boss.x, boss.y, '#fbbf24', 55, 280);
        spawnParticles(boss.x, boss.y, '#f43f5e', 40, 220);
        shockwaves.push({ x: boss.x, y: boss.y, r: 20, maxR: 420, life: 0.55, maxLife: 0.55 });
        addFloatText(boss.x, boss.y, `BOSS 击破 +${bonus}!`, '#fbbf24');

        // Boss reward drops
        spawnPowerup(boss.x - 30, boss.y, 'P');
        spawnPowerup(boss.x + 30, boss.y, 'H');
        spawnPowerup(boss.x, boss.y + 20, 'B');

        enemyBullets = [];
        boss = null;
        stage += 1;
        stageKills = 0;
        stageTargetKills = 18 + stage * 6;
        syncHud();
      }
    }

    // Update Enemy Bullets
    for (let i = enemyBullets.length - 1; i >= 0; i--) {
      const eb = enemyBullets[i];
      eb.x += eb.vx * dt;
      eb.y += eb.vy * dt;
      if (Math.hypot(eb.x - p.x, eb.y - p.y) < eb.r + p.r - 3) {
        enemyBullets.splice(i, 1);
        damagePlayer(18);
        continue;
      }
      if (eb.y < -20 || eb.y > H + 20 || eb.x < -20 || eb.x > W + 20) {
        enemyBullets.splice(i, 1);
      }
    }

    // Update Powerups
    for (let i = powerups.length - 1; i >= 0; i--) {
      const pw = powerups[i];
      pw.y += pw.vy * dt;
      pw.pulse += dt * 6;

      if (Math.hypot(pw.x - p.x, pw.y - p.y) < pw.r + p.r + 8) {
        sfx.powerup();
        if (pw.type === 'P') {
          if (p.weaponLv < 5) {
            p.weaponLv += 1;
            addFloatText(p.x, p.y - 24, `火力升级 LV.${p.weaponLv}!`, '#fbbf24');
          } else {
            score += 500;
            addFloatText(p.x, p.y - 24, '满级火力 +500', '#fbbf24');
          }
        } else if (pw.type === 'S') {
          p.shield = Math.min(3, p.shield + 1);
          addFloatText(p.x, p.y - 24, '能量护盾 +1', '#38bdf8');
        } else if (pw.type === 'H') {
          p.hp = Math.min(p.maxHp, p.hp + 30);
          addFloatText(p.x, p.y - 24, '装甲修复 +30', '#34d399');
        } else if (pw.type === 'B') {
          p.bombs = Math.min(5, p.bombs + 1);
          addFloatText(p.x, p.y - 24, '核爆补给 +1', '#fb7185');
        }
        spawnParticles(pw.x, pw.y, '#f8fafc', 12, 130);
        powerups.splice(i, 1);
        syncHud();
        continue;
      }

      if (pw.y > H + 30) powerups.splice(i, 1);
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    // Update Shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life -= dt;
      const t = 1 - sw.life / sw.maxLife;
      sw.r = 16 + (sw.maxR - 16) * t;
      if (sw.life <= 0) shockwaves.splice(i, 1);
    }

    // Update Float Texts
    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const ft = floatTexts[i];
      ft.y -= 42 * dt;
      ft.life -= dt;
      if (ft.life <= 0) floatTexts.splice(i, 1);
    }
  }

  // --- Rendering ---
  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#020617');
    grad.addColorStop(0.55, '#071128');
    grad.addColorStop(1, '#0c1836');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle Nebula Glow
    const neb = ctx.createRadialGradient(W * 0.25, H * 0.3, 10, W * 0.25, H * 0.3, 240);
    neb.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    neb.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, W, H);

    // Stars
    for (const s of stars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlayer() {
    if (!player || state === 'gameover') return;
    const p = player;
    if (p.invuln > 0 && Math.floor(p.invuln * 18) % 2 === 0) return;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Wingmen (Lv.4+)
    if (p.weaponLv >= 4) {
      [-34, 34].forEach((ox) => {
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.moveTo(ox, -6);
        ctx.lineTo(ox - 7, 10);
        ctx.lineTo(ox + 7, 10);
        ctx.closePath();
        ctx.fill();
      });
    }

    // Thruster flame
    const flameLen = 14 + Math.sin(p.thrusterPhase) * 5;
    const fGrad = ctx.createLinearGradient(0, 14, 0, 14 + flameLen);
    fGrad.addColorStop(0, '#38bdf8');
    fGrad.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = fGrad;
    ctx.beginPath();
    ctx.moveTo(-6, 14);
    ctx.lineTo(6, 14);
    ctx.lineTo(0, 16 + flameLen);
    ctx.closePath();
    ctx.fill();

    // Main Fighter Body
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(10, -4);
    ctx.lineTo(24, 12);
    ctx.lineTo(10, 10);
    ctx.lineTo(6, 18);
    ctx.lineTo(-6, 18);
    ctx.lineTo(-10, 10);
    ctx.lineTo(-24, 12);
    ctx.lineTo(-10, -4);
    ctx.closePath();
    ctx.fill();

    // Wing Accents
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(6, 6);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();

    // Cockpit
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.ellipse(0, -4, 3.5, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Energy Shield Ring
    if (p.shield > 0) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 29, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawEnemies() {
    for (const e of enemies) {
      ctx.save();
      ctx.translate(e.x, e.y);

      if (e.kind === 'scout') {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.moveTo(0, 16);
        ctx.lineTo(16, -12);
        ctx.lineTo(0, -4);
        ctx.lineTo(-16, -12);
        ctx.closePath();
        ctx.fill();
      } else if (e.kind === 'striker') {
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(0, 20);
        ctx.lineTo(20, -4);
        ctx.lineTo(12, -18);
        ctx.lineTo(-12, -18);
        ctx.lineTo(-20, -4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(-4, -6, 8, 10);
      } else if (e.kind === 'drone') {
        ctx.fillStyle = '#c084fc';
        ctx.beginPath();
        ctx.moveTo(0, 16);
        ctx.lineTo(12, 0);
        ctx.lineTo(0, -14);
        ctx.lineTo(-12, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        // Cruiser
        ctx.fillStyle = '#e11d48';
        ctx.beginPath();
        ctx.moveTo(0, 28);
        ctx.lineTo(28, 4);
        ctx.lineTo(22, -24);
        ctx.lineTo(-22, -24);
        ctx.lineTo(-28, 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-10, -10, 20, 12);
      }

      // Mini HP bar for damaged multi-hit enemies
      if (e.hp < e.maxHp) {
        const bw = e.r * 1.8;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(-bw / 2, -e.r - 10, bw, 4);
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(-bw / 2, -e.r - 10, bw * Math.max(0, e.hp / e.maxHp), 4);
      }

      ctx.restore();
    }
  }

  function drawBoss() {
    if (!boss) return;
    ctx.save();
    ctx.translate(boss.x, boss.y);

    // Outer Hull
    ctx.fillStyle = '#881337';
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 48);
    ctx.lineTo(58, 12);
    ctx.lineTo(48, -32);
    ctx.lineTo(18, -44);
    ctx.lineTo(-18, -44);
    ctx.lineTo(-48, -32);
    ctx.lineTo(-58, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing Reactor Core
    const pulse = 12 + Math.sin(boss.age * 8) * 3;
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, pulse + 10);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.5, '#f43f5e');
    grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, pulse + 10, 0, Math.PI * 2);
    ctx.fill();

    // Wing Cannons
    ctx.fillStyle = '#fda4af';
    ctx.fillRect(-40, 14, 10, 18);
    ctx.fillRect(30, 14, 10, 18);

    ctx.restore();
  }

  function drawBullets() {
    for (const b of bullets) {
      ctx.save();
      ctx.fillStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 10;
      ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
      ctx.restore();
    }

    for (const eb of enemyBullets) {
      ctx.save();
      ctx.fillStyle = eb.color;
      ctx.shadowColor = eb.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPowerups() {
    const colors = { P: '#fbbf24', S: '#38bdf8', H: '#34d399', B: '#fb7185' };
    for (const pw of powerups) {
      const c = colors[pw.type];
      const scale = 1 + Math.sin(pw.pulse) * 0.08;
      ctx.save();
      ctx.translate(pw.x, pw.y);
      ctx.scale(scale, scale);
      ctx.fillStyle = c;
      ctx.shadowColor = c;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(0, 0, pw.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#020617';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pw.type, 0, 1);
      ctx.restore();
    }
  }

  function drawEffects() {
    for (const sw of shockwaves) {
      const alpha = Math.max(0, sw.life / sw.maxLife);
      ctx.save();
      ctx.strokeStyle = `rgba(251, 113, 133, ${alpha})`;
      ctx.lineWidth = 6 * alpha;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const pt of particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const ft of floatTexts) {
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ft.color;
      ctx.font = 'bold 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    if (bombFlash > 0) {
      ctx.fillStyle = `rgba(255, 241, 242, ${bombFlash * 0.55})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function render() {
    ctx.save();
    if (screenShake > 0) {
      const sx = (Math.random() - 0.5) * screenShake;
      const sy = (Math.random() - 0.5) * screenShake;
      ctx.translate(sx, sy);
    }

    drawBackground();
    drawPowerups();
    drawBullets();
    drawEnemies();
    drawBoss();
    drawPlayer();
    drawEffects();

    ctx.restore();
  }

  function loop(ts) {
    if (!lastTime) lastTime = ts;
    const dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // --- Controls & Events ---
  function startGame() {
    resetGame();
    state = 'playing';
    startOverlay.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      pauseOverlay.classList.remove('hidden');
    } else if (state === 'paused') {
      state = 'playing';
      pauseOverlay.classList.add('hidden');
      lastTime = 0;
    }
  }

  function updatePointer(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointerX = ((clientX - rect.left) / rect.width) * W;
    pointerY = ((clientY - rect.top) / rect.height) * H;
  }

  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'Space' || e.code === 'KeyB') {
      triggerBomb();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      togglePause();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      triggerBomb();
      return;
    }
    pointerActive = true;
    updatePointer(e.clientX, e.clientY);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (pointerActive || e.pointerType === 'mouse') {
      if (e.buttons > 0 || e.pointerType === 'touch') {
        pointerActive = true;
        updatePointer(e.clientX, e.clientY);
      }
    }
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    triggerBomb();
  });

  btnStart.addEventListener('click', startGame);
  btnRestart.addEventListener('click', startGame);
  btnRestartPause.addEventListener('click', startGame);
  btnResume.addEventListener('click', togglePause);
  btnPause.addEventListener('click', togglePause);
  btnBomb.addEventListener('click', triggerBomb);

  btnSound.addEventListener('click', () => {
    sfx.enabled = !sfx.enabled;
    btnSound.textContent = sfx.enabled ? '🔊 音效' : '🔇 静音';
  });

  // Boot
  resetGame();
  requestAnimationFrame(loop);
})();
