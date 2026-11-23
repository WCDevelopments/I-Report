/* ResQReport – Emergency Reporting System (concept)
   Front-end only. "Backend", KYC, OTP and biometrics are simulated in the browser.
   Data lives in localStorage so the Reporter App and Authority Dashboard can talk to each other. */

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fmt = (t) => new Date(t).toLocaleString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kb = (b) => (b / 1024).toFixed(0) + " KB";

function toast(msg, err = false) {
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : "");
  t.textContent = msg;
  $("#toasts").append(t);
  setTimeout(() => t.remove(), 4500);
}

function loginErr(msg, err = false) {
  $("#logErr").textContent = msg;
  setTimeout(() => ($("#logErr").textContent = ""), 4500);
}

async function hash(str) {
  try {
    const buf = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(str),
    );
    return [...new Uint8Array(buf)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return btoa(unescape(encodeURIComponent(str)));
  }
}

/* ---------- constants ---------- */
const TYPES = [
  ["Crime", '<i class="ph ph-police-car" aria-hidden="true"></i>'],
  ["Vehicular Accident", '<i class="ph ph-car" aria-hidden="true"></i>'],
  ["Fire", '<i class="ph ph-flame" aria-hidden="true"></i>'],
  ["Medical Emergency", '<i class="ph ph-ambulance" aria-hidden="true"></i>'],
  ["Natural Disaster", '<i class="ph ph-tornado" aria-hidden="true"></i>'],
  ["Missing Person", '<i class="ph ph-user-focus" aria-hidden="true"></i>'],
  ["Suspicious Activity", '<i class="ph ph-eye" aria-hidden="true"></i>'],
  ["Other", '<i class="ph ph-question" aria-hidden="true"></i>'],
];
const STATUSES = [
  "Pending",
  "Under Review",
  "Dispatched",
  "Resolved",
  "Closed",
];
const STATUS_MSG = {
  Pending: ["Report received", "Your report has been received."],
  "Under Review": [
    "Officer assigned",
    "An officer has been assigned and is reviewing your report.",
  ],
  Dispatched: ["Responders dispatched", "Responders are on their way."],
  Resolved: ["Report resolved", "Your report has been marked as resolved."],
  Closed: ["Report closed", "Your report has been closed."],
};
const AGENCIES = [
  "Police",
  "Fire Department",
  "Hospital",
  "Local Disaster Risk Reduction Office",
];
const STATIONS = {
  // Bacoor, Cavite emergency stations (lat/lng) used for "nearest unit" routing
  Police: [
    ["Bacoor City Police Station", 14.4586, 120.9389],
    ["City of Bacoor Police Substation (Daang Hari Road, Molino)", 14.4316, 120.9888],
    ["Bacoor Police Sub-Station (Molino III)", 14.4063, 120.9776],
    ["City Of Bacoor Police Substation (Queen's Row)", 14.3983, 120.9879],
    ["Cavite Police Bacoor City (New Bacoor City Hall Access Rd)", 14.4317, 120.9675],
  ],
  "Fire Department": [
    ["Bacoor Central Fire Station (Bacoor Blvd, Bayanan)", 14.4305, 120.9683],
    ["Bureau of Fire Protection (Green Valley)", 14.4073, 120.9923],
  ],
  Hospital: [
    ["Metro South Medical Center", 14.4165, 120.9742],
    ["Bacoor Doctors Medical Center", 14.4357, 120.9673],
    ["South City Hospital and Medical Center", 14.4268, 120.9878],
    ["Cavite East Asia Medical Center, Inc.", 14.4094, 120.9772],
    ["St. Michael Medical Hospital", 14.4216, 120.9838],
  ],
  "Local Disaster Risk Reduction Office": [
    ["City of Bacoor Disaster Risk Reduction and Management Office (CBDRRMO)", 14.4317, 120.9675],
  ],
};
const STATUS_COLOR = {
  Pending: "#f59e0b",
  "Under Review": "#2563eb",
  Dispatched: "#7c3aed",
  Resolved: "#16a34a",
  Closed: "#6b7280",
};
const DEFAULT_CENTER = [14.5995, 120.9842];
const AUTH_PIN = "1234";

/* ---------- "database" ---------- */
const DB_KEY = "resq_concept_db";
const fresh = () => ({ users: [], reports: [], notifs: [] });
let db = load();
function load() {
  try {
    return JSON.parse(localStorage.getItem(DB_KEY)) || fresh();
  } catch {
    return fresh();
  }
}
function save() {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    return true;
  } catch {
    toast("Browser storage is full – try fewer/smaller photos.", true);
    return false;
  }
}
window.addEventListener("storage", (e) => {
  if (e.key !== DB_KEY) return;
  const before = db.notifs.length;
  db = load();
  const me = currentUser();
  if (me && db.notifs.length > before) {
    const n = db.notifs.filter((n) => n.userId === me.id).pop();
    if (n) {
      toast("🔔 " + n.title);
      pushNative(n.title, n.body);
    }
  }
  renderAll();
});

/* session */
const sess = {
  get user() {
    return sessionStorage.getItem("resq_user");
  },
  set user(v) {
    v
      ? sessionStorage.setItem("resq_user", v)
      : sessionStorage.removeItem("resq_user");
  },
  get agency() {
    return sessionStorage.getItem("resq_agency");
  },
  set agency(v) {
    v
      ? sessionStorage.setItem("resq_agency", v)
      : sessionStorage.removeItem("resq_agency");
  },
};
const currentUser = () => db.users.find((u) => u.id === sess.user);
function addMapTiles(map) {
  L.tileLayer(
    "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=cb1_5c9v_1_9c3f91932fba73a6297eb5dd",
    {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: "abcd",
      maxZoom: 20,
    },
  ).addTo(map);
}
/* ---------- role switch ---------- */
$$(".roles button").forEach(
  (b) =>
    (b.onclick = () => {
      $$(".roles button").forEach((x) => x.classList.toggle("active", x === b));
      $$(".view").forEach((v) =>
        v.classList.toggle("active", v.id === b.dataset.role),
      );
      if (b.dataset.role === "authority") {
        renderAuthority();
        setTimeout(() => dashMap && dashMap.invalidateSize(), 100);
      }
    }),
);
$("#resetBtn").onclick = () => {
  if (!confirm("Delete all demo users, reports and notifications?")) return;
  localStorage.removeItem(DB_KEY);
  sess.user = null;
  sess.agency = null;
  db = fresh();
  renderAll();
  initReporter();
  toast("Demo data cleared.");
};

/* ---------- modal ---------- */
function openModal(html) {
  $("#modalBody").innerHTML = html;
  $("#modal").hidden = false;
}
function closeModal() {
  $("#modal").hidden = true;
  $("#modalBody").innerHTML = "";
}
$("#modalClose").onclick = closeModal;
$("#modal").onclick = (e) => {
  if (e.target.id === "modal") closeModal();
};

/* =====================================================
   1. REGISTRATION + KYC
   ===================================================== */
$$("[data-authtab]").forEach(
  (t) =>
    (t.onclick = () => {
      $$("[data-authtab]").forEach((x) =>
        x.classList.toggle("active", x === t),
      );
      $("#loginForm").hidden = t.dataset.authtab !== "login";
      $("#registerForm").hidden = t.dataset.authtab !== "register";
    }),
);

function compressImage(file, max = 900, quality = 0.6) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = reject;
    fr.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL("image/jpeg", quality);
        resolve({
          data,
          before: file.size,
          after: Math.round(data.length * 0.75),
        });
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

$("#registerForm").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target,
    v = Object.fromEntries(new FormData(f));
  const email = v.email.trim().toLowerCase(),
    mobile = v.mobile.replace(/\s+/g, "");
  if (db.users.some((u) => u.email === email || u.mobile === mobile))
    return toast("Email or mobile already registered.", true);

  openModal(`<div class="center"><div class="spinner"></div><h3>Verifying identity…</h3>
    <p class="muted">Checking ID document and matching selfie. <br>Please wait...</p></div>`);
  try {
    const [idImg, selfie] = await Promise.all([
      compressImage(f.idfile.files[0], 500, 0.5),
      compressImage(f.selfie.files[0], 400, 0.5),
    ]);
    await sleep(2200); // pretend KYC provider call
    const user = {
      id: "U" + Date.now(),
      name: v.name.trim(),
      email,
      mobile,
      pass: await hash(v.password),
      idImg: idImg.data,
      selfie: selfie.data,
      status: "verified",
      verifiedAt: Date.now(),
      otp: false,
      hasLoggedIn: false,
    };
    db.users.push(user);
    if (!save()) {
      db.users.pop();
      closeModal();
      return;
    }
    closeModal();
    toast("✔ Verification successful. Account activated – please log in.");
    f.reset();
    $("[data-authtab=login]").click();
    $("#loginForm [name=identifier]").value = email;
  } catch {
    closeModal();
    toast("Could not read the uploaded images.", true);
  }
};

/* =====================================================
   2. LOGIN (+ optional OTP / biometric)
   ===================================================== */
$("#loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  const id = v.identifier.trim().toLowerCase().replace(/\s+/g, "");
  const user = db.users.find((u) => u.email === id || u.mobile === id);
  if (!user || user.pass !== (await hash(v.password)))
    return loginErr("Wrong email/mobile or password.", true);
  if (user.status !== "verified")
    return toast("Account is not verified yet.", true);
  if (user.otp) return askOtp(user);
  finishLogin(user);
};
function askOtp(user) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  toast(`📩 SMS to ${user.mobile}: your OTP is ${code}`);
  openModal(`<h3>Enter one-time password</h3><p class="muted">A 6-digit code was "sent" to your mobile (see the notification).</p>
    <form id="otpForm" class="form" style="padding:0"><input class="otp" maxlength="6" inputmode="numeric" required autofocus>
    <button class="btn primary">Verify</button></form>`);
  $("#otpForm").onsubmit = (ev) => {
    ev.preventDefault();
    if ($("#otpForm input").value === code) {
      closeModal();
      finishLogin(user);
    } else toast("Incorrect OTP.", true);
  };
}
function finishLogin(user) {
  user.hasLoggedIn = true;
  save();
  sess.user = user.id;
  $("#loginForm").reset();
  initReporter();
  toast("Welcome, " + user.name.split(" ")[0] + "!");
}
$("#logoutBtn").onclick = () => {
  sess.user = null;
  resetDraft();
  initReporter();
};

/* ---------- settings ---------- */
const screens = ["homeScreen", "wizard", "notifScreen", "settingsScreen"];
function showScreen(id) {
  screens.forEach((s) => ($("#" + s).hidden = s !== id));
  if (id === "notifScreen") markNotifsRead();
}
$$("[data-close]").forEach((b) => (b.onclick = () => showScreen("homeScreen")));
$("#settingsBtn").onclick = () => {
  const u = currentUser();
  $("#optOtp").checked = u.otp;
  showScreen("settingsScreen");
};
$("#optOtp").onchange = (e) => {
  const u = currentUser();
  u.otp = e.target.checked;
  save();
  toast("OTP " + (u.otp ? "enabled" : "disabled"));
};
$("#pushBtn").onclick = async () => {
  if (!("Notification" in window))
    return toast("Push not supported in this browser.", true);
  const p = await Notification.requestPermission();
  toast(
    p === "granted" ? "Push notifications enabled." : "Permission not granted.",
    p !== "granted",
  );
};
function pushNative(title, body) {
  try {
    if ("Notification" in window && Notification.permission === "granted")
      new Notification(title, { body });
  } catch {}
}

function initReporter() {
  const u = currentUser();
  $("#authView").hidden = !!u;
  $("#appView").hidden = !u;
  if (u) {
    $("#whoName").textContent = u.name;
    showScreen("homeScreen");
  }
  renderAll();
}

/* =====================================================
   3–7. REPORT WIZARD
   ===================================================== */
let draft,
  step = 1,
  pickMap,
  pickMarker;
const STEP_NAMES = [
  "",
  "1 · Emergency type",
  "2 · Capture evidence",
  "3 · Location",
  "4 · Incident details",
  "5 · Review & submit",
];

function resetDraft() {
  draft = {
    type: null,
    photos: [],
    video: null,
    audio: null,
    loc: null,
    details: null,
  };
  step = 1;
}
resetDraft();

$("#createBtn").onclick = () => {
  resetDraft();
  $("#detailsForm").reset();
  $("#photoPreview").innerHTML = "";
  $("#videoInfo").textContent = "";
  $("#audioPreview").hidden = true;
  $("#compressInfo").textContent = "";
  $("#locInfo").textContent = "Tap the map to pin a location.";
  if (pickMarker) {
    pickMap.removeLayer(pickMarker);
    pickMarker = null;
  }
  buildTypes();
  showScreen("wizard");
  goStep(1);
};

function buildTypes() {
  $("#typeGrid").innerHTML = TYPES.map(
    ([t, i]) =>
      `<button type="button" class="type-btn ${draft.type === t ? "sel" : ""}" data-type="${t}"><span>${i}</span>${t}</button>`,
  ).join("");
  $$(".type-btn").forEach(
    (b) =>
      (b.onclick = () => {
        draft.type = b.dataset.type;
        buildTypes();
      }),
  );
}

function goStep(n) {
  step = n;
  $$(".step").forEach((s) => (s.hidden = +s.dataset.step !== n));
  $("#progressBar").style.width = (n / 5) * 100 + "%";
  $("#stepLabel").textContent = STEP_NAMES[n];
  $("#backBtn").textContent = n === 1 ? "Cancel" : "Back";
  $("#nextBtn").innerHTML = n === 5 ? '<i class="ph ph-siren" aria-hidden="true"></i> Submit report' : "Next";
  if (n === 3) initPickMap();
  if (n === 5) renderReview();
}
$("#backBtn").onclick = () =>
  step === 1 ? showScreen("homeScreen") : goStep(step - 1);
$("#nextBtn").onclick = () => {
  if (step === 1 && !draft.type)
    return toast("Please choose an emergency type.", true);
  if (
    step === 2 &&
    !draft.photos.length &&
    !confirm("No photos added. Continue without evidence?")
  )
    return;
  if (step === 3 && !draft.loc) return toast("Please select a location.", true);
  if (step === 4) {
    const f = $("#detailsForm");
    if (!f.reportValidity()) return;
    const v = Object.fromEntries(new FormData(f));
    draft.details = {
      title: v.title.trim(),
      description: v.description.trim(),
      people: +v.people || 0,
      injuries: v.injuries,
      suspect: v.suspect,
    };
  }
  step === 5 ? submitReport() : goStep(step + 1);
};

/* 4. evidence */
$("#photoInput").onchange = async (e) => {
  let before = 0,
    after = 0;
  for (const file of e.target.files) {
    try {
      const r = await compressImage(file);
      draft.photos.push(r.data);
      before += r.before;
      after += r.after;
    } catch {}
  }
  e.target.value = "";
  if (before)
    $("#compressInfo").textContent =
      `Compressed ${kb(before)} → ${kb(after)} to save mobile data.`;
  drawPhotos();
};
function drawPhotos() {
  $("#photoPreview").innerHTML = draft.photos
    .map(
      (p, i) =>
        `<div><img src="${p}"><button type="button" data-i="${i}">✕</button></div>`,
    )
    .join("");
  $$("#photoPreview button").forEach(
    (b) =>
      (b.onclick = () => {
        draft.photos.splice(+b.dataset.i, 1);
        drawPhotos();
      }),
  );
}
$("#videoInput").onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  draft.video = { name: f.name, size: f.size };
  $("#videoInfo").textContent =
    `🎥 ${f.name} (${kb(f.size)}) – in a real app this would be compressed & uploaded to storage.`;
};
let recorder,
  chunks = [];
$("#recBtn").onclick = async () => {
  const btn = $("#recBtn");
  if (recorder && recorder.state === "recording") {
    recorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream);
    chunks = [];
    recorder.ondataavailable = (ev) => chunks.push(ev.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      btn.textContent = "🎙️ Record voice (optional)";
      btn.classList.remove("rec");
      const blob = new Blob(chunks, { type: recorder.mimeType });
      const fr = new FileReader();
      fr.onload = () => {
        draft.audio = fr.result;
        const a = $("#audioPreview");
        a.src = fr.result;
        a.hidden = false;
      };
      fr.readAsDataURL(blob);
    };
    recorder.start();
    btn.textContent = "⏹ Stop recording";
    btn.classList.add("rec");
  } catch {
    toast("Microphone not available or permission denied.", true);
  }
};

/* 5. location */
function initPickMap() {
  if (!pickMap) {
    if (typeof L === "undefined") {
      $("#pickMap").innerHTML =
        '<p class="hint" style="padding:12px">Map library could not load (offline?). Use "Use my GPS".</p>';
      return;
    }
    // Inside initPickMap()
    pickMap = L.map("pickMap").setView(DEFAULT_CENTER, 13);
    addMapTiles(pickMap);
    pickMap.on("click", (e) => setLocation(e.latlng.lat, e.latlng.lng));
  }
  setTimeout(() => pickMap.invalidateSize(), 80);
  if (draft.loc) pickMap.setView([draft.loc.lat, draft.loc.lng], 16);
}
async function setLocation(lat, lng, address) {
  draft.loc = {
    lat,
    lng,
    address: address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    time: Date.now(),
  };
  if (pickMap) {
    if (pickMarker) pickMarker.setLatLng([lat, lng]);
    else {
      pickMarker = L.marker([lat, lng], { draggable: true }).addTo(pickMap);
      pickMarker.on("dragend", () => {
        const p = pickMarker.getLatLng();
        setLocation(p.lat, p.lng);
      });
    }
    pickMap.setView([lat, lng], Math.max(pickMap.getZoom(), 16));
  }
  drawLoc();
  if (!address) {
    // reverse geocode (best effort)
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`,
      );
      const j = await r.json();
      if (j.display_name && draft.loc && draft.loc.lat === lat) {
        draft.loc.address = j.display_name;
        drawLoc();
      }
    } catch {}
  }
}
function drawLoc() {
  const l = draft.loc;
  $("#locInfo").innerHTML =
    `<b>Address:</b> ${esc(l.address)}<br><b>Lat/Lng:</b> ${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}<br><b>Date/time:</b> ${fmt(l.time)}`;
}
$("#gpsBtn").onclick = () => {
  if (!navigator.geolocation) return toast("GPS not supported.", true);
  toast("Getting your location…");
  navigator.geolocation.getCurrentPosition(
    (p) => setLocation(p.coords.latitude, p.coords.longitude),
    () =>
      toast("Could not get GPS. Pin the location on the map instead.", true),
    { enableHighAccuracy: true, timeout: 10000 },
  );
};
async function searchAddress() {
  const q = $("#addrSearch").value.trim();
  if (!q) return;
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
    );
    const j = await r.json();
    if (!j.length) return toast("Address not found.", true);
    setLocation(+j[0].lat, +j[0].lon, j[0].display_name);
  } catch {
    toast("Address search failed (offline?).", true);
  }
}
$("#addrBtn").onclick = searchAddress;
$("#addrSearch").onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    searchAddress();
  }
};

/* 7. review */
function renderReview() {
  const d = draft.details,
    t = TYPES.find((x) => x[0] === draft.type);
  $("#reviewBox").innerHTML = `
    <div class="box"><h4>Incident type</h4>${t[1]} ${esc(draft.type)}</div>
    <div class="box"><h4>Photos (${draft.photos.length})</h4><div class="thumbs">${draft.photos.map((p) => `<div><img src="${p}"></div>`).join("") || '<span class="muted">None</span>'}</div>
      ${draft.video ? `<div class="hint">🎥 ${esc(draft.video.name)}</div>` : ""}${draft.audio ? '<div class="hint">🎙️ Voice recording attached</div>' : ""}</div>
    <div class="box"><h4>Location</h4>${esc(draft.loc.address)}</div>
    <div class="box"><h4>Description</h4><b>${esc(d.title)}</b><br>${esc(d.description)}<br>
      <span class="muted">People: ${d.people} · Injuries: ${d.injuries} · Suspect present: ${d.suspect}</span></div>`;
}

/* =====================================================
   8. SERVER PROCESSING (simulated backend)
   ===================================================== */
const server = {
  route(type, injuries) {
    const m = {
      Crime: ["Police"],
      "Suspicious Activity": ["Police"],
      "Missing Person": ["Police"],
      Fire: ["Fire Department"],
      "Medical Emergency": ["Hospital"],
      "Natural Disaster": ["Local Disaster Risk Reduction Office"],
      "Vehicular Accident": ["Police"],
      Other: ["Police"],
    };
    const a = [...m[type]];
    if (injuries === "Yes" && !a.includes("Hospital")) a.push("Hospital");
    if (type === "Fire" && injuries === "Yes") a.push("Hospital");
    return a;
  },
  nearest(agency, loc) {
    const rad = (x) => (x * Math.PI) / 180;
    const dist = (a, b, c, d) => {
      const dl = rad(c - a),
        dn = rad(d - b);
      const h =
        Math.sin(dl / 2) ** 2 +
        Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dn / 2) ** 2;
      return 12742 * Math.asin(Math.sqrt(h));
    };
    return STATIONS[agency]
      .map(([n, la, ln]) => ({ name: n, km: dist(loc.lat, loc.lng, la, ln) }))
      .sort((x, y) => x.km - y.km)[0];
  },
  submit(user, d) {
    const now = new Date();
    const id = `IRP-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${Math.floor(1000 + Math.random() * 9000)}`;
    const agencies = this.route(d.type, d.details.injuries);
    const report = {
      id,
      userId: user.id,
      createdAt: now.getTime(),
      type: d.type,
      photos: d.photos,
      video: d.video,
      audio: d.audio,
      loc: d.loc,
      ...d.details,
      status: "Pending",
      agencies,
      assigned: agencies.map((a) => ({ agency: a, ...this.nearest(a, d.loc) })),
      history: [{ status: "Pending", at: now.getTime(), by: "System" }],
      messages: [],
    };
    db.reports.push(report);
    this.notify(user.id, report, "Pending");
    return report;
  },
  notify(userId, report, status, extraBody) {
    const [title, body] = STATUS_MSG[status];
    db.notifs.push({
      id: "N" + Date.now() + Math.random(),
      userId,
      reportId: report.id,
      title,
      body: extraBody || `${body} (${report.id})`,
      at: Date.now(),
      read: false,
    });
  },
};

async function submitReport() {
  const user = currentUser();
  openModal(
    `<div class="center"><div class="spinner"></div><h3>Uploading report…</h3><p class="muted">Sending to the server and notifying the appropriate agency.</p></div>`,
  );
  await sleep(1400);
  const before = JSON.stringify(db);
  const r = server.submit(user, draft);
  if (!save()) {
    db = JSON.parse(before);
    closeModal();
    return;
  }
  closeModal();
  openModal(`<div class="center"><div style="font-size:3rem"></div><h3>Report submitted</h3>
    <p>Report ID: <b>${r.id}</b></p>
    <p class="muted">Routed to: ${r.agencies.map(esc).join(", ")}</p>
    <p class="hint">${r.assigned.map((a) => `${esc(a.agency)} → ${esc(a.name)} (${a.km.toFixed(1)} km)`).join("<br>")}</p>
    <button class="btn primary" onclick="closeModal()">Done</button></div>`);
  pushNative("Report received", r.id);
  resetDraft();
  showScreen("homeScreen");
  renderAll();
}

/* =====================================================
   10. USER NOTIFICATIONS
   ===================================================== */
function markNotifsRead() {
  const u = currentUser();
  if (!u) return;
  const mine = db.notifs.filter((n) => n.userId === u.id);
  mine.forEach((n) => (n.read = true));
  save();
  renderNotifs(mine);
}
function renderNotifs(listOverride) {
  const u = currentUser();
  if (!u) return;
  const mine = listOverride || db.notifs.filter((n) => n.userId === u.id);
  $("#notifList").innerHTML = mine.length
    ? [...mine]
        .reverse()
        .map(
          (n) =>
            `<div class="item ${n.read ? "" : "unread"}"><div class="title">${esc(n.title)}</div><div>${esc(n.body)}</div><small>${fmt(n.at)}</small></div>`,
        )
        .join("")
    : '<div class="empty">No notifications yet.</div>';
}
$("#bellBtn").onclick = () => showScreen("notifScreen");

function renderMyReports() {
  const u = currentUser();
  if (!u) return;
  const mine = db.reports
    .filter((r) => r.userId === u.id)
    .sort((a, b) => b.createdAt - a.createdAt);
  $("#myReports").innerHTML = mine.length
    ? mine
        .map(
          (r) => `
    <div class="item" data-id="${r.id}">
      <div class="top"><span class="title">${esc(r.title)}</span><span class="pill s-${r.status.replace(" ", "")}">${r.status}</span></div>
      <small>${esc(r.type)} · ${r.id} · ${fmt(r.createdAt)}</small></div>`,
        )
        .join("")
    : '<div class="empty">You have not submitted any reports.</div>';
  $$("#myReports .item").forEach(
    (i) => (i.onclick = () => openReporterDetail(i.dataset.id)),
  );
  const unread = db.notifs.filter((n) => n.userId === u.id && !n.read).length;
  $("#bellCount").hidden = !unread;
  $("#bellCount").textContent = unread;
}
function openReporterDetail(id) {
  const r = db.reports.find((x) => x.id === id);
  if (!r) return;
  openModal(`<h3>${esc(r.title)}</h3><span class="pill s-${r.status.replace(" ", "")}">${r.status}</span>
    <dl class="kv"><dt>Report ID</dt><dd>${r.id}</dd><dt>Type</dt><dd>${esc(r.type)}</dd><dt>Submitted</dt><dd>${fmt(r.createdAt)}</dd>
    <dt>Location</dt><dd>${esc(r.loc.address)}</dd><dt>Agency</dt><dd>${r.agencies.map(esc).join(", ")}</dd></dl>
    <h4>Progress</h4><div class="timeline">${r.history.map((h) => `<div><b>${h.status}</b> <small>${fmt(h.at)}</small></div>`).join("")}</div>
    ${r.messages.length ? `<h4>Messages from responders</h4>${r.messages.map((m) => `<div class="item"><b>${esc(m.from)}</b>: ${esc(m.text)}<br><small>${fmt(m.at)}</small></div>`).join("")}` : ""}`);
}

/* =====================================================
   9. AUTHORITY DASHBOARD
   ===================================================== */
let dashMap, dashLayer;
$("#authForm").onsubmit = (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  if (v.pin !== AUTH_PIN) return toast("Invalid PIN.", true);
  sess.agency = v.agency;
  e.target.reset();
  renderAuthority();
  setTimeout(() => dashMap && dashMap.invalidateSize(), 100);
};
$("#authLogout").onclick = () => {
  sess.agency = null;
  renderAuthority();
};
$("#statusFilter").onchange = renderAuthority;

function visibleReports() {
  const a = sess.agency;
  if (!a) return [];
  const all = a.startsWith("Command");
  const f = $("#statusFilter").value;
  return db.reports
    .filter((r) => (all || r.agencies.includes(a)) && (!f || r.status === f))
    .sort((x, y) => y.createdAt - x.createdAt);
}

function renderAuthority() {
  const a = sess.agency;
  $("#authLogin").hidden = !!a;
  $("#authDash").hidden = !a;
  if (!a) return;
  $("#dashTitle").textContent = a;
  const all = a.startsWith("Command");
  const scope = db.reports.filter((r) => all || r.agencies.includes(a));
  $("#dashSub").textContent = `${scope.length} report(s) in scope`;
  $("#stats").innerHTML = STATUSES.map(
    (s) =>
      `<div class="stat"><span class="muted tiny">${s}</span><b>${scope.filter((r) => r.status === s).length}</b></div>`,
  ).join("");

  const list = visibleReports();
  $("#dashList").innerHTML = list.length
    ? list
        .map(
          (r) => `
    <div class="item" data-id="${r.id}">
      <div class="top"><span class="title">${esc(r.title)}</span><span class="pill s-${r.status.replace(" ", "")}">${r.status}</span></div>
      <small>${esc(r.type)} · ${r.id}<br>${esc(r.loc.address).slice(0, 70)}<br>${fmt(r.createdAt)}</small></div>`,
        )
        .join("")
    : '<div class="empty">No reports match.</div>';
  $$("#dashList .item").forEach(
    (i) => (i.onclick = () => openAuthorityDetail(i.dataset.id)),
  );

  if (typeof L === "undefined") return;
  if (!dashMap) {
    dashMap = L.map("dashMap").setView(DEFAULT_CENTER, 11);

    L.tileLayer(
      "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=cb1_5c9v_1_9c3f91932fba73a6297eb5dd",
      {
        attribution: "© OpenStreetMap",
        maxZoom: 19,
      },
    ).addTo(dashMap);
    dashLayer = L.layerGroup().addTo(dashMap);
  }
  dashLayer.clearLayers();
  const pts = [];
  list.forEach((r) => {
    const m = L.circleMarker([r.loc.lat, r.loc.lng], {
      radius: 10,
      color: "#fff",
      weight: 2,
      fillColor: STATUS_COLOR[r.status],
      fillOpacity: 0.95,
    }).addTo(dashLayer);
    m.bindTooltip(`${r.type}: ${r.title}`);
    m.on("click", () => openAuthorityDetail(r.id));
    pts.push([r.loc.lat, r.loc.lng]);
  });
  if (pts.length) dashMap.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
  setTimeout(() => dashMap.invalidateSize(), 80);
}

function openAuthorityDetail(id) {
  const r = db.reports.find((x) => x.id === id);
  if (!r) return;
  const u = db.users.find((x) => x.id === r.userId);
  openModal(`
    <h3>${esc(r.title)}</h3>
    <span class="pill s-${r.status.replace(" ", "")}">${r.status}</span>
    <dl class="kv">
      <dt>Report ID</dt><dd>${r.id}</dd><dt>Type</dt><dd>${esc(r.type)}</dd><dt>Submitted</dt><dd>${fmt(r.createdAt)}</dd>
      <dt>Location</dt><dd>${esc(r.loc.address)}<br><small>${r.loc.lat.toFixed(5)}, ${r.loc.lng.toFixed(5)}</small></dd>
      <dt>Description</dt><dd>${esc(r.description)}</dd>
      <dt>People involved</dt><dd>${r.people}</dd><dt>Injuries</dt><dd>${r.injuries}</dd><dt>Suspect present</dt><dd>${r.suspect}</dd>
      <dt>Reporter</dt><dd>${reporter}</dd>
      <dt>Notified</dt><dd>${r.assigned.map((a) => `${esc(a.agency)} → ${esc(a.name)} (${a.km.toFixed(1)} km)`).join("<br>")}</dd>
    </dl>
    <h4>Evidence</h4>
    <div class="evidence">${r.photos.map((p) => `<img src="${p}" onclick="window.open(this.src)">`).join("") || '<span class="muted">No photos</span>'}</div>
    ${r.video ? `<div class="hint">🎥 Video: ${esc(r.video.name)} (${kb(r.video.size)})</div>` : ""}
    ${r.audio ? `<audio controls src="${r.audio}"></audio>` : ""}
    <h4>Status</h4>
    <div class="row"><select id="newStatus">${STATUSES.map((s) => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select>
      <button class="btn primary small" id="saveStatus">Update</button></div>
    <div class="timeline">${r.history.map((h) => `<div><b>${h.status}</b> <small>${fmt(h.at)} · ${esc(h.by)}</small></div>`).join("")}</div>
    <h4>Contact reporter</h4>
    <div class="row"><input id="msgText" placeholder="Message to reporter…"><button class="btn small" id="sendMsg">Send</button></div>
    ${r.messages.map((m) => `<div class="hint">→ ${esc(m.text)} <small>(${fmt(m.at)})</small></div>`).join("")}`);

  $("#saveStatus").onclick = () => {
    const s = $("#newStatus").value;
    if (s === r.status) return;
    r.status = s;
    r.history.push({ status: s, at: Date.now(), by: sess.agency });
    server.notify(r.userId, r, s);
    save();
    toast("Status updated → reporter notified.");
    renderAll();
    openAuthorityDetail(id);
  };
  $("#sendMsg").onclick = () => {
    const text = $("#msgText").value.trim();
    if (!text) return;
    r.messages.push({ from: sess.agency, text, at: Date.now() });
    db.notifs.push({
      id: "N" + Date.now(),
      userId: r.userId,
      reportId: r.id,
      title: "Message from " + sess.agency,
      body: text,
      at: Date.now(),
      read: false,
    });
    save();
    toast("Message sent.");
    renderAll();
    openAuthorityDetail(id);
  };
}

/* ---------- boot ---------- */
function renderAll() {
  renderMyReports();
  renderNotifs();
  renderAuthority();
}
initReporter();
