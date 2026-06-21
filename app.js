const canvas = document.querySelector("#trackingCanvas");
const ctx = canvas.getContext("2d");

const speedInput = document.querySelector("#speed");
const radiusInput = document.querySelector("#radius");
const heightInput = document.querySelector("#height");
const irregularityInput = document.querySelector("#irregularity");
const speedValue = document.querySelector("#speedValue");
const radiusValue = document.querySelector("#radiusValue");
const heightValue = document.querySelector("#heightValue");
const irregularityValue = document.querySelector("#irregularityValue");
const yawReadout = document.querySelector("#yawReadout");
const pitchReadout = document.querySelector("#pitchReadout");
const omegaReadout = document.querySelector("#omegaReadout");
const angleMetric = document.querySelector("#angleMetric");
const quotientMetric = document.querySelector("#quotientMetric");
const compositeMetric = document.querySelector("#compositeMetric");
const axisMetric = document.querySelector("#axisMetric");
const pauseButton = document.querySelector("#pauseButton");
const resetButton = document.querySelector("#resetButton");
const stepDescription = document.querySelector("#stepDescription");
const stepButtons = [...document.querySelectorAll(".step-tabs button")];

const TAU = Math.PI * 2;
const RAD_TO_DEG = 180 / Math.PI;
const MAX_TRAIL = 320;

const stepText = [
  "타겟 위치 r(t)에서 수평각 theta(t)와 수직각 phi(t)를 atan2 함수로 계산한다.",
  "theta(t)를 미분해 theta' = (x z' - z x') / (x^2 + z^2)를 얻고, 수직각도 같은 방식으로 계산한다.",
  "수평·수직 각속도 성분을 벡터적으로 합성해 조준 장치가 따라가야 하는 순간 회전량을 구한다.",
  "조준 방향을 단위구면 위의 점으로 보고, u x u' 회전축과 접선 방향이 구면 최단 경로와 연결됨을 확인한다.",
];

const state = {
  time: 0,
  lastFrame: performance.now(),
  paused: false,
  step: 0,
  speed: Number(speedInput.value),
  radius: Number(radiusInput.value),
  height: Number(heightInput.value),
  irregularity: Number(irregularityInput.value),
  trail: [],
  sphereTrail: [],
  current: null,
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function length3(v) {
  return Math.hypot(v.x, v.y, v.z);
}

function normalize(v) {
  const len = length3(v) || 1;
  return {
    x: v.x / len,
    y: v.y / len,
    z: v.z / len,
  };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function scale(v, factor) {
  return {
    x: v.x * factor,
    y: v.y * factor,
    z: v.z * factor,
  };
}

function add(a, b) {
  return {
    x: a.x + b.x,
    y: a.y + b.y,
    z: a.z + b.z,
  };
}

function targetState(t) {
  const w = state.speed;
  const r = state.radius;
  const h = state.height;
  const q = state.irregularity;

  const x = r * Math.cos(w * t) + q * 0.32 * r * Math.sin(2.3 * w * t + 0.5);
  const z = r * Math.sin(0.78 * w * t + 0.3) + q * 0.24 * r * Math.cos(1.7 * w * t);
  const y = h * Math.sin(1.35 * w * t + 1.1) + q * 0.18 * r * Math.sin(2.8 * w * t + 2.2);

  const vx = -r * w * Math.sin(w * t) + q * 0.32 * r * 2.3 * w * Math.cos(2.3 * w * t + 0.5);
  const vz = r * 0.78 * w * Math.cos(0.78 * w * t + 0.3) - q * 0.24 * r * 1.7 * w * Math.sin(1.7 * w * t);
  const vy = h * 1.35 * w * Math.cos(1.35 * w * t + 1.1) + q * 0.18 * r * 2.8 * w * Math.cos(2.8 * w * t + 2.2);

  return {
    position: { x, y, z },
    velocity: { x: vx, y: vy, z: vz },
  };
}

function trackingValues(sample) {
  const { position, velocity } = sample;
  const horizontal = Math.hypot(position.x, position.z);
  const distance = length3(position);
  const yaw = Math.atan2(position.z, position.x);
  const pitch = Math.atan2(position.y, horizontal);
  const horizontalRate = horizontal === 0 ? 0 : (position.x * velocity.x + position.z * velocity.z) / horizontal;
  const yawRate =
    (position.x * velocity.z - position.z * velocity.x) /
    Math.max(0.0001, position.x * position.x + position.z * position.z);
  const pitchRate =
    (horizontal * velocity.y - position.y * horizontalRate) /
    Math.max(0.0001, horizontal * horizontal + position.y * position.y);
  const unit = scale(position, 1 / Math.max(distance, 0.0001));
  const radialVelocity = dot(position, velocity);
  const unitDot = add(scale(velocity, 1 / distance), scale(position, -radialVelocity / Math.pow(distance, 3)));
  const geodesicAxis = normalize(cross(unit, unitDot));
  const angularSpeed = Math.hypot(yawRate, pitchRate);
  const sphereAngularSpeed = length3(unitDot);

  return {
    position,
    velocity,
    horizontal,
    distance,
    yaw,
    pitch,
    yawRate,
    pitchRate,
    angularSpeed,
    sphereAngularSpeed,
    unit,
    unitDot,
    geodesicAxis,
  };
}

function syncControls() {
  state.speed = Number(speedInput.value);
  state.radius = Number(radiusInput.value);
  state.height = Number(heightInput.value);
  state.irregularity = Number(irregularityInput.value);

  speedValue.textContent = `${state.speed.toFixed(2)}x`;
  radiusValue.textContent = state.radius.toFixed(2);
  heightValue.textContent = state.height.toFixed(2);
  irregularityValue.textContent = state.irregularity.toFixed(2);
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(rect.width * ratio));
  canvas.height = Math.max(1, Math.floor(rect.height * ratio));
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function viewport() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const split = width > 820 ? width * 0.64 : width;

  return {
    width,
    height,
    main: {
      cx: split * 0.48,
      cy: height * 0.56,
      scale: Math.min(split, height) / 8.6,
      width: split,
    },
    sphere: {
      cx: width > 820 ? split + (width - split) * 0.5 : width * 0.5,
      cy: width > 820 ? height * 0.43 : height * 0.28,
      radius: Math.min(width > 820 ? width - split : width, height) * (width > 820 ? 0.26 : 0.18),
    },
  };
}

function project3(point, view) {
  return {
    x: view.main.cx + (point.x - point.z) * 0.64 * view.main.scale,
    y: view.main.cy - point.y * view.main.scale + (point.x + point.z) * 0.22 * view.main.scale,
  };
}

function spherePoint(unit, view) {
  return {
    x: view.sphere.cx + unit.x * view.sphere.radius,
    y: view.sphere.cy - unit.y * view.sphere.radius,
  };
}

function drawBackground(view) {
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.save();
  ctx.strokeStyle = "rgba(243, 240, 234, 0.08)";
  ctx.lineWidth = 1;

  const gridSize = view.main.scale;
  for (let i = -5; i <= 5; i += 1) {
    const a = project3({ x: i, y: 0, z: -5 }, view);
    const b = project3({ x: i, y: 0, z: 5 }, view);
    const c = project3({ x: -5, y: 0, z: i }, view);
    const d = project3({ x: 5, y: 0, z: i }, view);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(172, 181, 187, 0.84)";
  ctx.font = "12px ui-sans-serif, system-ui";
  ctx.fillText("3D target space", 20, 26);
  ctx.fillText("unit sphere / geodesic view", view.sphere.cx - view.sphere.radius, 26);
  ctx.restore();
}

function drawAxes(view) {
  const origin = project3({ x: 0, y: 0, z: 0 }, view);
  const axes = [
    { end: { x: 2.2, y: 0, z: 0 }, color: "#f07c68", label: "x" },
    { end: { x: 0, y: 2.0, z: 0 }, color: "#8fd26f", label: "y" },
    { end: { x: 0, y: 0, z: 2.2 }, color: "#80aef2", label: "z" },
  ];

  axes.forEach((axis) => {
    const end = project3(axis.end, view);
    ctx.strokeStyle = axis.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.fillStyle = axis.color;
    ctx.fillText(axis.label, end.x + 5, end.y - 5);
  });
}

function drawTrail(view) {
  if (state.trail.length < 2) return;

  ctx.save();
  ctx.lineWidth = 2;
  for (let i = 1; i < state.trail.length; i += 1) {
    const a = project3(state.trail[i - 1], view);
    const b = project3(state.trail[i], view);
    const alpha = i / state.trail.length;
    ctx.strokeStyle = `rgba(101, 215, 208, ${0.05 + alpha * 0.58})`;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawAngleArc(view, values) {
  const radius = 0.8;
  const origin = project3({ x: 0, y: 0, z: 0 }, view);
  const steps = 36;

  ctx.save();
  ctx.strokeStyle = "rgba(237, 194, 100, 0.86)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const a = (values.yaw * i) / steps;
    const p = project3({ x: Math.cos(a) * radius, y: 0, z: Math.sin(a) * radius }, view);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.fillStyle = "#edc264";
  ctx.fillText("theta", origin.x + 34, origin.y - 8);

  const pitchBase = project3(
    {
      x: Math.cos(values.yaw) * radius,
      y: 0,
      z: Math.sin(values.yaw) * radius,
    },
    view,
  );
  const pitchTop = project3(
    {
      x: Math.cos(values.yaw) * radius,
      y: Math.tan(values.pitch) * radius,
      z: Math.sin(values.yaw) * radius,
    },
    view,
  );
  ctx.strokeStyle = "rgba(143, 210, 111, 0.82)";
  ctx.beginPath();
  ctx.moveTo(pitchBase.x, pitchBase.y);
  ctx.lineTo(pitchTop.x, pitchTop.y);
  ctx.stroke();
  ctx.fillStyle = "#8fd26f";
  ctx.fillText("phi", pitchTop.x + 6, pitchTop.y);
  ctx.restore();
}

function drawTarget(view, values) {
  const origin = project3({ x: 0, y: 0, z: 0 }, view);
  const target = project3(values.position, view);
  const velocityEnd = project3(add(values.position, scale(values.velocity, 0.32)), view);
  const unitEnd = project3(scale(values.unit, 2.2), view);

  ctx.save();
  ctx.strokeStyle = "rgba(243, 240, 234, 0.62)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(target.x, target.y);
  ctx.stroke();

  ctx.strokeStyle = "rgba(128, 174, 242, 0.9)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(unitEnd.x, unitEnd.y);
  ctx.stroke();

  ctx.strokeStyle = "rgba(240, 124, 104, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(target.x, target.y);
  ctx.lineTo(velocityEnd.x, velocityEnd.y);
  ctx.stroke();

  ctx.fillStyle = "#f3f0ea";
  ctx.beginPath();
  ctx.arc(origin.x, origin.y, 7, 0, TAU);
  ctx.fill();

  const glow = ctx.createRadialGradient(target.x, target.y, 0, target.x, target.y, 28);
  glow.addColorStop(0, "rgba(237, 194, 100, 0.95)");
  glow.addColorStop(0.35, "rgba(240, 124, 104, 0.48)");
  glow.addColorStop(1, "rgba(240, 124, 104, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(target.x, target.y, 28, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#edc264";
  ctx.beginPath();
  ctx.arc(target.x, target.y, 8, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawRateBars(view, values) {
  const x = 22;
  const y = 48;
  const width = Math.min(310, view.main.width - 42);
  const rows = [
    { label: "theta'", value: values.yawRate, color: "#edc264" },
    { label: "phi'", value: values.pitchRate, color: "#8fd26f" },
    { label: "|omega|", value: values.angularSpeed, color: "#65d7d0" },
  ];

  ctx.save();
  ctx.fillStyle = "rgba(10, 13, 17, 0.72)";
  ctx.strokeStyle = "rgba(243, 240, 234, 0.14)";
  ctx.beginPath();
  ctx.roundRect(x, y, width, 110, 6);
  ctx.fill();
  ctx.stroke();

  rows.forEach((row, index) => {
    const rowY = y + 28 + index * 28;
    const center = x + 88;
    const maxBar = width - 118;
    const bar = clamp(row.value / 2.4, -1, 1) * maxBar * 0.5;
    ctx.fillStyle = "rgba(172, 181, 187, 0.95)";
    ctx.font = "12px ui-sans-serif, system-ui";
    ctx.fillText(row.label, x + 12, rowY + 4);
    ctx.strokeStyle = "rgba(243, 240, 234, 0.22)";
    ctx.beginPath();
    ctx.moveTo(center - maxBar * 0.5, rowY);
    ctx.lineTo(center + maxBar * 0.5, rowY);
    ctx.stroke();
    ctx.fillStyle = row.color;
    ctx.fillRect(bar >= 0 ? center : center + bar, rowY - 5, Math.abs(bar), 10);
  });
  ctx.restore();
}

function drawSphere(view, values) {
  const sphere = view.sphere;

  ctx.save();
  ctx.strokeStyle = "rgba(243, 240, 234, 0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(sphere.cx, sphere.cy, sphere.radius, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = "rgba(128, 174, 242, 0.16)";
  for (let i = -2; i <= 2; i += 1) {
    ctx.beginPath();
    ctx.ellipse(sphere.cx, sphere.cy, sphere.radius, sphere.radius * Math.abs(i) * 0.18, 0, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(sphere.cx, sphere.cy, sphere.radius * Math.abs(i) * 0.18, sphere.radius, 0, 0, TAU);
    ctx.stroke();
  }

  if (state.sphereTrail.length > 1) {
    ctx.lineWidth = 2;
    for (let i = 1; i < state.sphereTrail.length; i += 1) {
      const a = spherePoint(state.sphereTrail[i - 1], view);
      const b = spherePoint(state.sphereTrail[i], view);
      const alpha = i / state.sphereTrail.length;
      ctx.strokeStyle = `rgba(101, 215, 208, ${0.06 + alpha * 0.54})`;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  const point = spherePoint(values.unit, view);
  const tangent = spherePoint(normalize(add(values.unit, scale(values.unitDot, 0.72))), view);
  const axis = spherePoint(values.geodesicAxis, view);

  ctx.strokeStyle = "rgba(237, 194, 100, 0.88)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(point.x, point.y);
  ctx.lineTo(tangent.x, tangent.y);
  ctx.stroke();

  if (state.step >= 3) {
    ctx.strokeStyle = "rgba(240, 124, 104, 0.72)";
    ctx.beginPath();
    ctx.moveTo(sphere.cx, sphere.cy);
    ctx.lineTo(axis.x, axis.y);
    ctx.stroke();
    ctx.fillStyle = "#f07c68";
    ctx.fillText("u x u'", axis.x + 6, axis.y);
  }

  ctx.fillStyle = "#65d7d0";
  ctx.beginPath();
  ctx.arc(point.x, point.y, 6, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawFormulaPanel(view, values) {
  const x = Math.max(20, view.width - 430);
  const y = view.height - 165;
  const width = Math.min(390, view.width - 40);
  const lines = [
    "theta = atan2(z, x)",
    `theta' = ${(values.yawRate).toFixed(4)} rad/s`,
    "phi = atan2(y, sqrt(x^2 + z^2))",
    `|omega| = sqrt(theta'^2 + phi'^2) = ${values.angularSpeed.toFixed(4)}`,
  ];

  ctx.save();
  ctx.fillStyle = "rgba(10, 13, 17, 0.74)";
  ctx.strokeStyle = "rgba(243, 240, 234, 0.14)";
  ctx.beginPath();
  ctx.roundRect(x, y, width, 126, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(172, 181, 187, 0.96)";
  ctx.font = "12px ui-sans-serif, system-ui";
  lines.forEach((line, index) => {
    ctx.fillText(line, x + 14, y + 24 + index * 24);
  });
  ctx.restore();
}

function draw() {
  const values = state.current;
  const view = viewport();

  drawBackground(view);
  drawAxes(view);
  drawTrail(view);
  drawTarget(view, values);

  if (state.step >= 0) drawAngleArc(view, values);
  if (state.step >= 1) drawRateBars(view, values);
  if (state.step >= 2) drawFormulaPanel(view, values);
  drawSphere(view, values);
}

function updateMetrics(values) {
  const axis = values.geodesicAxis;

  yawReadout.textContent = `theta' = ${values.yawRate.toFixed(3)} rad/s`;
  pitchReadout.textContent = `phi' = ${values.pitchRate.toFixed(3)} rad/s`;
  omegaReadout.textContent = `|omega| = ${values.angularSpeed.toFixed(3)} rad/s`;
  angleMetric.textContent = `theta ${(values.yaw * RAD_TO_DEG).toFixed(1)} deg / phi ${(values.pitch * RAD_TO_DEG).toFixed(1)} deg`;
  quotientMetric.textContent = `${values.yawRate.toFixed(4)} = (x z' - z x') / (x^2 + z^2)`;
  compositeMetric.textContent = `${values.angularSpeed.toFixed(4)} rad/s, sphere ${values.sphereAngularSpeed.toFixed(4)} rad/s`;
  axisMetric.textContent = `(${axis.x.toFixed(2)}, ${axis.y.toFixed(2)}, ${axis.z.toFixed(2)})`;
}

function sampleAndStore() {
  const values = trackingValues(targetState(state.time));
  state.current = values;
  state.trail.push(values.position);
  state.sphereTrail.push(values.unit);

  if (state.trail.length > MAX_TRAIL) state.trail.shift();
  if (state.sphereTrail.length > MAX_TRAIL) state.sphereTrail.shift();

  return values;
}

function animate(now) {
  const dt = Math.min((now - state.lastFrame) / 1000, 0.04);
  state.lastFrame = now;

  if (!state.paused) {
    state.time += dt;
    sampleAndStore();
  }

  draw();
  updateMetrics(state.current);
  requestAnimationFrame(animate);
}

function resetTime() {
  state.time = 0;
  state.trail = [];
  state.sphereTrail = [];
  sampleAndStore();
}

function setStep(step) {
  state.step = step;
  stepButtons.forEach((button, index) => {
    button.classList.toggle("active", index === step);
  });
  stepDescription.textContent = stepText[step];
}

[speedInput, radiusInput, heightInput, irregularityInput].forEach((input) => {
  input.addEventListener("input", () => {
    syncControls();
    resetTime();
  });
});

stepButtons.forEach((button, index) => {
  button.addEventListener("click", () => setStep(index));
});

pauseButton.addEventListener("click", () => {
  state.paused = !state.paused;
  pauseButton.textContent = state.paused ? "계속 재생" : "일시정지";
});

resetButton.addEventListener("click", resetTime);
window.addEventListener("resize", resizeCanvas);

resizeCanvas();
syncControls();
setStep(0);
resetTime();
requestAnimationFrame(animate);
