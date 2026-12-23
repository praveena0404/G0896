(() => {
  const canvas = document.getElementById('workshop-canvas');
  const ctx = canvas.getContext('2d');

  // UI Elements
  const levelNumberEl = document.getElementById('level-number');
  const levelTitleEl = document.getElementById('level-title');
  const objectiveTextEl = document.getElementById('objective-text');
  const collectorProgressListEl = document.getElementById('collector-progress-list');

  const telRigEl = document.getElementById('tel-rig');
  const telIncidenceEl = document.getElementById('tel-incidence');
  const telReflectionEl = document.getElementById('tel-reflection');
  const telFreqEl = document.getElementById('tel-freq');

  const prevLevelBtn = document.getElementById('prev-level-btn');
  const nextLevelBtn = document.getElementById('next-level-btn');
  const toggleGuidesBtn = document.getElementById('toggle-guides-btn');
  const toggleAudioBtn = document.getElementById('toggle-audio-btn');
  const audioStateEl = document.getElementById('audio-state');
  const resetLevelBtn = document.getElementById('reset-level-btn');

  const completeOverlay = document.getElementById('complete-overlay');
  const completeTitleEl = document.getElementById('complete-title');
  const completeDescEl = document.getElementById('complete-desc');
  const replayBtn = document.getElementById('replay-btn');
  const nextExpBtn = document.getElementById('next-exp-btn');

  const notesModal = document.getElementById('notes-modal');
  const notesBtn = document.getElementById('notes-btn');
  const closeNotesBtn = document.getElementById('close-notes-btn');

  // Centralized Game State Management
  const gameState = {
    player: { x: 0, y: 0, activeRigId: null },
    mirrorAngles: {}, // rigId -> { angle, angularVelocity, friction }
    collectorMovement: { simTime: 0, speedMultiplier: 1.0 },
    progress: {
      currentLevelIdx: 0,
      completedLevels: new Set(),
      levelCompleted: false
    }
  };

  let showGuides = true;
  let audioEnabled = true;
  let lastFrameTime = performance.now();

  let heliostats = [];
  let collectors = [];
  let baffles = [];
  let suns = [];

  let isDragging = false;
  let keysDown = new Set();

  // Telemetry snapshot for selected rig
  let lastRigTelemetry = { incidence: null, reflection: null };

  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getStageSize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    return { w: rect.width, h: rect.height };
  }

  function loadLevel(idx) {
    gameState.progress.currentLevelIdx =
      (idx + window.WORKSHOP_LEVELS.length) % window.WORKSHOP_LEVELS.length;
    const lvl = window.WORKSHOP_LEVELS[gameState.progress.currentLevelIdx];

    window.workshopAudio.stopAllVoices();
    gameState.progress.levelCompleted = false;
    completeOverlay.classList.add('hidden');
    gameState.collectorMovement.simTime = 0;

    levelNumberEl.textContent = lvl.code;
    levelTitleEl.textContent = lvl.title;
    objectiveTextEl.textContent = lvl.objective;

    suns = [lvl.sun, ...(lvl.extraSuns || [])].map((s) => ({ ...s }));
    heliostats = lvl.heliostats.map((h) => ({ ...h }));
    gameState.mirrorAngles = {};
    heliostats.forEach((h) => {
      gameState.mirrorAngles[h.id] = {
        angle: h.angle,
        angularVelocity: 0,
        friction: 0.86
      };
    });
    collectors = lvl.collectors.map((c) => ({
      ...c,
      charge: 0,
      isLit: false,
      x: 0,
      y: 0,
      ripplePhase: 0
    }));
    baffles = (lvl.baffles || []).map((b) => ({ ...b }));

    gameState.player.activeRigId = heliostats.length > 0 ? heliostats[0].id : null;
    updateCollectorPills();
  }

  function updateCollectorPills() {
    collectorProgressListEl.innerHTML = '';
    collectors.forEach((c) => {
      const pill = document.createElement('div');
      pill.className = 'collector-pill' + (c.charge >= 100 ? ' charged' : '');
      pill.id = `pill-${c.id}`;
      pill.textContent = `${c.label}: ${Math.round(c.charge)}%`;
      collectorProgressListEl.appendChild(pill);
    });
  }

  // Geometry Helpers
  function getHeliostatEndpoints(h, w, hgt) {
    const cx = h.x * w;
    const cy = h.y * hgt;
    const half = h.length / 2;
    const dx = Math.cos(h.angle) * half;
    const dy = Math.sin(h.angle) * half;
    return {
      cx,
      cy,
      x1: cx - dx,
      y1: cy - dy,
      x2: cx + dx,
      y2: cy + dy,
      nx: -Math.sin(h.angle),
      ny: Math.cos(h.angle)
    };
  }

  function intersectRaySegment(ox, oy, dx, dy, x1, y1, x2, y2) {
    const sx = x2 - x1;
    const sy = y2 - y1;
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-7) return null;

    const qpx = x1 - ox;
    const qpy = y1 - oy;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * dy - qpy * dx) / denom;

    if (t > 0.5 && u >= 0 && u <= 1) {
      return { t, u, x: ox + t * dx, y: oy + t * dy };
    }
    return null;
  }

  function intersectRayCircle(ox, oy, dx, dy, cx, cy, r) {
    const fx = ox - cx;
    const fy = oy - cy;
    const a = dx * dx + dy * dy;
    const b = 2 * (fx * dx + fy * dy);
    const c = fx * fx + fy * fy - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;

    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) / (2 * a);
    const t2 = (-b + sqrtDisc) / (2 * a);
    const t = t1 > 0.5 ? t1 : t2 > 0.5 ? t2 : null;
    if (t === null) return null;

    return { t, x: ox + t * dx, y: oy + t * dy };
  }

  function updateCollectors(dt, w, hgt) {
    collectors.forEach((c) => {
      c.isLit = false;
      const m = c.motion;
      const t = gameState.collectorMovement.simTime * gameState.collectorMovement.speedMultiplier;
      if (m.type === 'static') {
        c.x = m.x * w;
        c.y = m.y * hgt;
      } else if (m.type === 'linear') {
        const s = 0.5 + 0.5 * Math.sin(t * m.speed * Math.PI);
        c.x = (m.x1 + (m.x2 - m.x1) * s) * w;
        c.y = (m.y1 + (m.y2 - m.y1) * s) * hgt;
      } else if (m.type === 'pendulum') {
        const theta = Math.sin(t * m.speed) * m.amplitude;
        const len = m.length * Math.min(w, hgt);
        c.x = m.cx * w + Math.sin(theta) * len;
        c.y = m.cy * hgt + Math.cos(theta) * len;
      } else if (m.type === 'orbit') {
        c.x = (m.cx + Math.cos(t * m.speed) * m.rx) * w;
        c.y = (m.cy + Math.sin(t * m.speed) * m.ry) * hgt;
      }
    });
  }

  function traceAllRays(w, hgt) {
    const segments = [];
    const reflections = [];
    lastRigTelemetry = { incidence: null, reflection: null };

    suns.forEach((sun) => {
      let ox = sun.x * w;
      let oy = sun.y * hgt;
      let dx = Math.cos(sun.angle);
      let dy = Math.sin(sun.angle);

      for (let bounce = 0; bounce < 8; bounce++) {
        let closest = null;
        let hitType = null;
        let hitObj = null;

        // Check heliostats
        for (const rig of heliostats) {
          const ep = getHeliostatEndpoints(rig, w, hgt);
          const hit = intersectRaySegment(ox, oy, dx, dy, ep.x1, ep.y1, ep.x2, ep.y2);
          if (hit && (!closest || hit.t < closest.t)) {
            closest = hit;
            hitType = 'heliostat';
            hitObj = { rig, ep };
          }
        }

        // Check baffles
        for (const b of baffles) {
          const hit = intersectRaySegment(
            ox,
            oy,
            dx,
            dy,
            b.x1 * w,
            b.y1 * hgt,
            b.x2 * w,
            b.y2 * hgt
          );
          if (hit && (!closest || hit.t < closest.t)) {
            closest = hit;
            hitType = 'baffle';
          }
        }

        // Check collectors
        for (const c of collectors) {
          const hit = intersectRayCircle(ox, oy, dx, dy, c.x, c.y, c.radius);
          if (hit && (!closest || hit.t < closest.t)) {
            closest = hit;
            hitType = 'collector';
            hitObj = c;
          }
        }

        if (!closest) {
          // Extend to edge of screen
          const farT = Math.max(w, hgt) * 1.5;
          segments.push({ x1: ox, y1: oy, x2: ox + dx * farT, y2: oy + dy * farT, bounce });
          break;
        }

        segments.push({ x1: ox, y1: oy, x2: closest.x, y2: closest.y, bounce });

        if (hitType === 'baffle') {
          break;
        } else if (hitType === 'collector') {
          hitObj.isLit = true;
          break;
        } else if (hitType === 'heliostat') {
          const { rig, ep } = hitObj;
          let nx = ep.nx;
          let ny = ep.ny;
          // Ensure normal faces incoming ray
          if (dx * nx + dy * ny > 0) {
            nx = -nx;
            ny = -ny;
          }
          const dot = dx * nx + dy * ny;
          const rx = dx - 2 * dot * nx;
          const ry = dy - 2 * dot * ny;

          const cosTheta = Math.min(1, Math.max(-1, -dot));
          const angleDeg = (Math.acos(cosTheta) * 180) / Math.PI;

          reflections.push({
            x: closest.x,
            y: closest.y,
            nx,
            ny,
            inDx: -dx,
            inDy: -dy,
            outDx: rx,
            outDy: ry,
            angleDeg,
            rigId: rig.id
          });

          if (rig.id === gameState.player.activeRigId) {
            lastRigTelemetry = { incidence: angleDeg, reflection: angleDeg };
          }

          ox = closest.x + rx * 0.5;
          oy = closest.y + ry * 0.5;
          dx = rx;
          dy = ry;
        }
      }
    });

    return { segments, reflections };
  }

  function updateChargingAndAudio(dt) {
    let allCharged = collectors.length > 0;
    let activeFreq = null;

    collectors.forEach((c) => {
      if (c.isLit) {
        c.charge = Math.min(100, c.charge + dt * 38);
        c.ripplePhase += dt * 5;
        activeFreq = c.freq;
      } else {
        c.charge = Math.max(0, c.charge - dt * 14);
      }

      if (c.charge < 100) allCharged = false;

      window.workshopAudio.updateCollectorVoice(c.id, c.freq, c.isLit, c.charge / 100);

      const pill = document.getElementById(`pill-${c.id}`);
      if (pill) {
        pill.textContent = `${c.label}: ${Math.round(c.charge)}%`;
        pill.className = 'collector-pill' + (c.charge >= 100 ? ' charged' : '');
      }
    });

    // Update Telemetry HUD
    const selRig = heliostats.find((h) => h.id === gameState.player.activeRigId);
    telRigEl.textContent = selRig ? selRig.label : 'None';
    telIncidenceEl.textContent =
      lastRigTelemetry.incidence !== null ? `${lastRigTelemetry.incidence.toFixed(1)}°` : '--°';
    telReflectionEl.textContent =
      lastRigTelemetry.reflection !== null ? `${lastRigTelemetry.reflection.toFixed(1)}°` : '--°';
    telFreqEl.textContent = activeFreq ? `${activeFreq.toFixed(1)} Hz` : '-- Hz';

    if (allCharged && !gameState.progress.levelCompleted) {
      gameState.progress.levelCompleted = true;
      gameState.progress.completedLevels.add(gameState.progress.currentLevelIdx);
      window.workshopAudio.playLevelCompleteChord();
      const lvl = window.WORKSHOP_LEVELS[gameState.progress.currentLevelIdx];
      completeTitleEl.textContent = `${lvl.code}: ${lvl.title} Complete!`;
      completeDescEl.textContent =
        gameState.progress.currentLevelIdx === window.WORKSHOP_LEVELS.length - 1
          ? 'You mastered every experiment in the HelioAcoustica Workshop!'
          : 'All solar collectors reached 100% harmonic resonance.';
      completeOverlay.classList.remove('hidden');
    }
  }

  // Rendering
  function drawWorkshopBackground(w, hgt) {
    // 1. Deep slate-blue workshop mat
    const bgGrad = ctx.createRadialGradient(w * 0.5, hgt * 0.5, 40, w * 0.5, hgt * 0.5, Math.max(w, hgt) * 0.75);
    bgGrad.addColorStop(0, '#161d29');
    bgGrad.addColorStop(1, '#0c1017');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, hgt);

    // 2. Fixed workshop workbench frame
    const pad = 14;
    ctx.strokeStyle = 'rgba(184, 139, 74, 0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, pad, w - pad * 2, hgt - pad * 2);

    // Corner brass registration brackets
    const bLen = 18;
    ctx.strokeStyle = 'rgba(245, 176, 65, 0.55)';
    ctx.lineWidth = 2.5;
    const corners = [
      [pad, pad, 1, 1],
      [w - pad, pad, -1, 1],
      [pad, hgt - pad, 1, -1],
      [w - pad, hgt - pad, -1, -1]
    ];
    corners.forEach(([cx, cy, sx, sy]) => {
      ctx.beginPath();
      ctx.moveTo(cx + sx * bLen, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * bLen);
      ctx.stroke();
    });

    // 3. Minor & Major Drafting Grid
    const minor = 25;
    const major = 100;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = pad; x < w - pad; x += minor) {
      ctx.moveTo(x, pad);
      ctx.lineTo(x, hgt - pad);
    }
    for (let y = pad; y < hgt - pad; y += minor) {
      ctx.moveTo(pad, y);
      ctx.lineTo(w - pad, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(184, 139, 74, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = pad; x < w - pad; x += major) {
      ctx.moveTo(x, pad);
      ctx.lineTo(x, hgt - pad);
    }
    for (let y = pad; y < hgt - pad; y += major) {
      ctx.moveTo(pad, y);
      ctx.lineTo(w - pad, y);
    }
    ctx.stroke();

    // 4. Acoustic Soundboards (mounted left & right background panels)
    const sbW = 46;
    const sbH = Math.min(220, hgt * 0.36);
    const sbY = hgt * 0.5 - sbH * 0.5;
    [pad + 10, w - pad - 10 - sbW].forEach((sbX) => {
      ctx.fillStyle = 'rgba(139, 90, 43, 0.16)';
      ctx.strokeStyle = 'rgba(184, 139, 74, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(sbX, sbY, sbW, sbH);
      ctx.strokeRect(sbX, sbY, sbW, sbH);

      // Acoustic soundhole & resonance ribs
      ctx.strokeStyle = 'rgba(184, 139, 74, 0.22)';
      ctx.beginPath();
      ctx.arc(sbX + sbW * 0.5, sbY + sbH * 0.5, 11, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 1; i <= 3; i++) {
        const ribY = sbY + (sbH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(sbX + 6, ribY);
        ctx.lineTo(sbX + sbW - 6, ribY);
        ctx.stroke();
      }
    });

    // 5. Mechanical Equipment: Analog Acoustic Gauge (bottom-right)
    const gx = w - pad - 54;
    const gy = hgt - pad - 54;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
    ctx.strokeStyle = 'rgba(184, 139, 74, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(gx, gy, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Gauge ticks & needle
    for (let a = -Math.PI * 0.75; a <= Math.PI * 0.75; a += Math.PI * 0.25) {
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(a) * 21, gy + Math.sin(a) * 21);
      ctx.lineTo(gx + Math.cos(a) * 26, gy + Math.sin(a) * 26);
      ctx.stroke();
    }
    const needleAngle = -Math.PI * 0.5 + Math.sin(gameState.collectorMovement.simTime * 1.5) * 0.35;
    ctx.strokeStyle = 'rgba(245, 176, 65, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + Math.cos(needleAngle) * 20, gy + Math.sin(needleAngle) * 20);
    ctx.stroke();

    // 6. Fixed Acoustic Workshop Watermark (bottom-left)
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.font = '700 13px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('HELIOACOUSTICA // BENCH-01 // 2D OPTICS & RESONANCE', pad + 14, hgt - pad - 12);
    ctx.restore();
  }

  function drawSuns(w, hgt) {
    suns.forEach((sun) => {
      const sx = sun.x * w;
      const sy = sun.y * hgt;

      const grad = ctx.createRadialGradient(sx, sy, 4, sx, sy, 36);
      grad.addColorStop(0, '#fff7d6');
      grad.addColorStop(0.4, '#f5b041');
      grad.addColorStop(1, 'rgba(245, 176, 65, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, 36, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.arc(sx, sy, 11, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawBaffles(w, hgt) {
    baffles.forEach((b) => {
      const x1 = b.x1 * w;
      const y1 = b.y1 * hgt;
      const x2 = b.x2 * w;
      const y2 = b.y2 * hgt;

      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }

  function drawCollectorTracks(w, hgt) {
    collectors.forEach((c) => {
      const m = c.motion;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 6]);
      if (m.type === 'linear') {
        ctx.beginPath();
        ctx.moveTo(m.x1 * w, m.y1 * hgt);
        ctx.lineTo(m.x2 * w, m.y2 * hgt);
        ctx.stroke();
      } else if (m.type === 'pendulum') {
        ctx.beginPath();
        ctx.moveTo(m.cx * w, m.cy * hgt);
        ctx.lineTo(c.x, c.y);
        ctx.stroke();
      } else if (m.type === 'orbit') {
        ctx.beginPath();
        ctx.ellipse(m.cx * w, m.cy * hgt, m.rx * w, m.ry * hgt, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    });
  }

  function drawCollectors() {
    collectors.forEach((c) => {
      // Acoustic resonance ripples when lit
      if (c.isLit) {
        for (let i = 0; i < 3; i++) {
          const p = (c.ripplePhase + i * 0.33) % 1;
          ctx.strokeStyle = `rgba(72, 201, 176, ${(1 - p) * 0.45})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(c.x, c.y, c.radius + p * 38, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Collector platform carriage
      ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
      ctx.strokeStyle = 'rgba(184, 139, 74, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius + 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Base circle
      ctx.fillStyle = c.isLit ? '#1d4e4f' : '#1e293b';
      ctx.strokeStyle = c.charge >= 100 ? '#48c9b0' : c.isLit ? '#f5b041' : '#64748b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Charge arc
      if (c.charge > 0) {
        ctx.strokeStyle = '#48c9b0';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(
          c.x,
          c.y,
          c.radius + 6,
          -Math.PI / 2,
          -Math.PI / 2 + (Math.PI * 2 * c.charge) / 100
        );
        ctx.stroke();
      }

      // Frequency label
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(c.freq)}Hz`, c.x, c.y + 4);
    });
  }

  function drawRays(segments) {
    segments.forEach((seg) => {
      // Outer glow
      ctx.strokeStyle = 'rgba(245, 176, 65, 0.25)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();

      // Core beam
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();
    });
  }

  function drawGuides(reflections) {
    if (!showGuides) return;
    reflections.forEach((ref) => {
      // Normal vector
      ctx.strokeStyle = 'rgba(72, 201, 176, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(ref.x, ref.y);
      ctx.lineTo(ref.x + ref.nx * 55, ref.y + ref.ny * 55);
      ctx.stroke();
      ctx.setLineDash([]);

      // Angle label
      ctx.fillStyle = '#a3efe0';
      ctx.font = '11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `θ=${ref.angleDeg.toFixed(0)}°`,
        ref.x + ref.nx * 68,
        ref.y + ref.ny * 68
      );
    });
  }

  function drawHeliostats(w, hgt) {
    heliostats.forEach((rig) => {
      const ep = getHeliostatEndpoints(rig, w, hgt);
      const isSelected = rig.id === gameState.player.activeRigId;

      // Selection ring
      if (isSelected) {
        ctx.strokeStyle = 'rgba(245, 176, 65, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(ep.cx, ep.cy, rig.length * 0.58, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Mechanical pedestal mount
      ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
      ctx.strokeStyle = 'rgba(184, 139, 74, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ep.cx, ep.cy, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Mirror backing (brass)
      ctx.strokeStyle = isSelected ? '#f5b041' : '#b88b4a';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ep.x1, ep.y1);
      ctx.lineTo(ep.x2, ep.y2);
      ctx.stroke();

      // Mirror reflective surface
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ep.x1, ep.y1);
      ctx.lineTo(ep.x2, ep.y2);
      ctx.stroke();

      // Center pivot
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#f5b041';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ep.cx, ep.cy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Label
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 11px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(rig.label, ep.cx, ep.cy + 24);
    });
  }

  // Main Loop
  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    gameState.collectorMovement.simTime += dt;

    // Keyboard rotation with angular velocity & friction
    if (gameState.player.activeRigId && !gameState.progress.levelCompleted) {
      const rig = heliostats.find((h) => h.id === gameState.player.activeRigId);
      const mState = rig ? gameState.mirrorAngles[rig.id] : null;
      if (rig && mState) {
        const fine = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
        const accel = fine ? 0.12 : 0.35;
        if (keysDown.has('ArrowLeft') || keysDown.has('KeyA')) {
          mState.angularVelocity -= accel;
          window.workshopAudio.playTick();
        }
        if (keysDown.has('ArrowRight') || keysDown.has('KeyD')) {
          mState.angularVelocity += accel;
          window.workshopAudio.playTick();
        }
      }
    }

    // Apply rotational friction to all heliostat rigs
    heliostats.forEach((rig) => {
      const mState = gameState.mirrorAngles[rig.id];
      if (!mState) return;
      if (Math.abs(mState.angularVelocity) > 0.0005) {
        rig.angle += mState.angularVelocity * dt;
        mState.angle = rig.angle;
        mState.angularVelocity *= mState.friction;
      } else {
        mState.angularVelocity = 0;
      }
    });

    const { w, h: hgt } = getStageSize();
    ctx.clearRect(0, 0, w, hgt);

    updateCollectors(dt, w, hgt);
    const { segments, reflections } = traceAllRays(w, hgt);
    updateChargingAndAudio(dt);

    drawWorkshopBackground(w, hgt);
    drawCollectorTracks(w, hgt);
    drawBaffles(w, hgt);
    drawRays(segments);
    drawGuides(reflections);
    drawSuns(w, hgt);
    drawCollectors();
    drawHeliostats(w, hgt);

    requestAnimationFrame(loop);
  }

  // Input Handlers
  function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  canvas.addEventListener('pointerdown', (e) => {
    window.workshopAudio.resume();
    const pos = getPointerPos(e);
    const { w, h: hgt } = getStageSize();

    let bestRig = null;
    let bestDist = 75;
    for (const rig of heliostats) {
      const d = Math.hypot(pos.x - rig.x * w, pos.y - rig.y * hgt);
      if (d < bestDist) {
        bestDist = d;
        bestRig = rig;
      }
    }

    if (bestRig) {
      gameState.player.activeRigId = bestRig.id;
      isDragging = true;
      canvas.setPointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const pos = getPointerPos(e);
    gameState.player.x = pos.x;
    gameState.player.y = pos.y;

    if (!isDragging || !gameState.player.activeRigId || gameState.progress.levelCompleted) return;
    const rig = heliostats.find((h) => h.id === gameState.player.activeRigId);
    if (!rig) return;

    const { w, h: hgt } = getStageSize();
    rig.angle = Math.atan2(pos.y - rig.y * hgt, pos.x - rig.x * w);
    if (gameState.mirrorAngles[rig.id]) {
      gameState.mirrorAngles[rig.id].angle = rig.angle;
      gameState.mirrorAngles[rig.id].angularVelocity = 0;
    }
    window.workshopAudio.playTick();
  });

  canvas.addEventListener('pointerup', (e) => {
    isDragging = false;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch (_) {}
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!gameState.player.activeRigId || gameState.progress.levelCompleted) return;
    const rig = heliostats.find((h) => h.id === gameState.player.activeRigId);
    if (!rig) return;
    rig.angle += (e.deltaY > 0 ? 1 : -1) * 0.03;
    if (gameState.mirrorAngles[rig.id]) {
      gameState.mirrorAngles[rig.id].angle = rig.angle;
    }
    window.workshopAudio.playTick();
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    keysDown.add(e.code);
    if (e.code === 'Tab' && heliostats.length > 0) {
      e.preventDefault();
      const idx = heliostats.findIndex((h) => h.id === gameState.player.activeRigId);
      gameState.player.activeRigId = heliostats[(idx + 1) % heliostats.length].id;
    } else if (e.code.startsWith('Digit')) {
      const num = parseInt(e.code.replace('Digit', ''), 10);
      if (num >= 1 && num <= heliostats.length) {
        gameState.player.activeRigId = heliostats[num - 1].id;
      }
    }
  });
  window.addEventListener('keyup', (e) => keysDown.delete(e.code));

  // HUD & Modal Events
  prevLevelBtn.addEventListener('click', () => loadLevel(gameState.progress.currentLevelIdx - 1));
  nextLevelBtn.addEventListener('click', () => loadLevel(gameState.progress.currentLevelIdx + 1));
  resetLevelBtn.addEventListener('click', () => loadLevel(gameState.progress.currentLevelIdx));
  replayBtn.addEventListener('click', () => loadLevel(gameState.progress.currentLevelIdx));
  nextExpBtn.addEventListener('click', () => loadLevel(gameState.progress.currentLevelIdx + 1));

  toggleGuidesBtn.addEventListener('click', () => {
    showGuides = !showGuides;
    toggleGuidesBtn.classList.toggle('active', showGuides);
  });

  toggleAudioBtn.addEventListener('click', () => {
    window.workshopAudio.resume();
    audioEnabled = !audioEnabled;
    window.workshopAudio.setEnabled(audioEnabled);
    audioStateEl.textContent = audioEnabled ? 'ON' : 'OFF';
  });

  notesBtn.addEventListener('click', () => notesModal.classList.remove('hidden'));
  closeNotesBtn.addEventListener('click', () => notesModal.classList.add('hidden'));
  notesModal.addEventListener('click', (e) => {
    if (e.target === notesModal) notesModal.classList.add('hidden');
  });

  window.addEventListener('resize', resizeCanvas);

  // Boot
  resizeCanvas();
  loadLevel(0);
  requestAnimationFrame(loop);
})();
