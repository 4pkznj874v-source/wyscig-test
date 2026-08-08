import { initializeApp } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  get,
  onValue,
  update,
  remove,
  runTransaction
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

const FINISH = 25;
const PLAYER_ICONS = ["🚗", "🏎️", "🚕", "🚙", "🚓", "🚑", "🚒", "🛻"];

const $ = (id) => document.getElementById(id);
const screens = ["setupError", "homeScreen", "joinScreen", "hostScreen", "playerScreen"];

let db;
let currentRoom = null;
let currentPlayerId = null;
let unsubscribeRoom = null;
let moveLocked = false;

function showScreen(id) {
  screens.forEach((screen) => $(screen).classList.add("hidden"));
  $(id).classList.remove("hidden");
}

function firebaseConfigured() {
  return firebaseConfig.apiKey && !firebaseConfig.apiKey.includes("WKLEJ_") &&
    firebaseConfig.databaseURL && !firebaseConfig.databaseURL.includes("WKLEJ_");
}

function randomRoomCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function makePlayerId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getJoinUrl(roomCode) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("join", roomCode);
  return url.toString();
}

function cleanupListener() {
  if (unsubscribeRoom) unsubscribeRoom();
  unsubscribeRoom = null;
}

async function createRoom() {
  let roomCode;
  for (let i = 0; i < 12; i++) {
    roomCode = randomRoomCode();
    const snap = await get(ref(db, `rooms/${roomCode}`));
    if (!snap.exists()) break;
  }

  currentRoom = roomCode;
  await set(ref(db, `rooms/${roomCode}`), {
    status: "lobby",
    createdAt: Date.now(),
    finish: FINISH,
    winner: null,
    players: {}
  });

  openHost(roomCode);
}

function openHost(roomCode) {
  cleanupListener();
  currentRoom = roomCode;
  showScreen("hostScreen");
  $("hostRoomCode").textContent = roomCode;
  const joinUrl = getJoinUrl(roomCode);
  $("joinUrl").textContent = joinUrl;

  if (window.QRCode) {
    window.QRCode.toCanvas($("qrCanvas"), joinUrl, { width: 160, margin: 1 }, () => {});
  }

  unsubscribeRoom = onValue(ref(db, `rooms/${roomCode}`), (snapshot) => {
    const room = snapshot.val();
    if (!room) {
      showScreen("homeScreen");
      return;
    }
    renderHost(room);
  });
}

function renderHost(room) {
  const players = room.players || {};
  const entries = Object.entries(players);
  $("playersCount").textContent = `${entries.length} ${entries.length === 1 ? "gracz" : "graczy"}`;
  $("startGameBtn").disabled = entries.length < 1 || room.status === "playing";

  if (room.winner && players[room.winner]) {
    $("hostTitle").textContent = `🏆 Wygrywa ${players[room.winner].name}!`;
  } else if (room.status === "playing") {
    $("hostTitle").textContent = "WYŚCIG TRWA!";
  } else {
    $("hostTitle").textContent = entries.length ? "Gotowi?" : "Czekamy na graczy...";
  }

  const board = $("raceBoard");
  board.innerHTML = "";

  if (!entries.length) {
    board.innerHTML = '<div class="empty-state">Zeskanuj QR telefonem lub wpisz kod pokoju.</div>';
    return;
  }

  entries
    .sort((a, b) => (b[1].position || 0) - (a[1].position || 0))
    .forEach(([id, player], index) => {
      const pos = Math.min(player.position || 0, FINISH);
      const pct = (pos / FINISH) * 100;
      const row = document.createElement("div");
      row.className = "racer-row";
      row.innerHTML = `
        <div class="racer-name"><span>${player.icon || PLAYER_ICONS[index % PLAYER_ICONS.length]}</span>${escapeHtml(player.name)}</div>
        <div class="track">
          <div class="track-fill" style="width:${pct}%"></div>
          <div class="car" style="left:calc(${pct}% - 22px)">${player.icon || "🚗"}</div>
          <div class="finish-line">🏁</div>
        </div>
        <div class="score">${pos}/${FINISH}</div>`;
      board.appendChild(row);
    });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  }[char]));
}

async function joinRoom() {
  const roomCode = $("roomCodeInput").value.trim();
  const name = $("playerNameInput").value.trim();
  $("joinError").textContent = "";

  if (!/^\d{4}$/.test(roomCode)) {
    $("joinError").textContent = "Wpisz 4-cyfrowy kod pokoju.";
    return;
  }
  if (!name) {
    $("joinError").textContent = "Wpisz swoje imię.";
    return;
  }

  const roomSnap = await get(ref(db, `rooms/${roomCode}`));
  if (!roomSnap.exists()) {
    $("joinError").textContent = "Nie znaleziono takiego pokoju.";
    return;
  }

  const room = roomSnap.val();
  if (room.status === "playing") {
    $("joinError").textContent = "Ta runda już trwa. Poproś hosta o nową rundę.";
    return;
  }

  const storageKey = `race-player-${roomCode}`;
  currentPlayerId = localStorage.getItem(storageKey) || makePlayerId();
  localStorage.setItem(storageKey, currentPlayerId);
  currentRoom = roomCode;

  const playerCount = Object.keys(room.players || {}).length;
  await set(ref(db, `rooms/${roomCode}/players/${currentPlayerId}`), {
    name: name.slice(0, 18),
    position: 0,
    icon: PLAYER_ICONS[playerCount % PLAYER_ICONS.length],
    joinedAt: Date.now()
  });

  openPlayer(roomCode, currentPlayerId);
}

function openPlayer(roomCode, playerId) {
  cleanupListener();
  showScreen("playerScreen");

  unsubscribeRoom = onValue(ref(db, `rooms/${roomCode}`), (snapshot) => {
    const room = snapshot.val();
    if (!room) {
      alert("Pokój został zamknięty.");
      cleanupListener();
      showScreen("homeScreen");
      return;
    }

    const player = room.players?.[playerId];
    if (!player) {
      cleanupListener();
      showScreen("joinScreen");
      return;
    }

    $("playerGreeting").textContent = `${player.icon || "🚗"} ${player.name}`;
    const pos = Math.min(player.position || 0, FINISH);
    $("playerPosition").textContent = `${pos} / ${FINISH}`;
    $("playerProgress").style.width = `${(pos / FINISH) * 100}%`;

    if (room.winner) {
      const won = room.winner === playerId;
      $("playerStatus").textContent = won ? "🏆 WYGRAŁEŚ!" : `Wygrywa ${room.players?.[room.winner]?.name || "inny gracz"}`;
      $("moveBtn").disabled = true;
    } else if (room.status === "playing") {
      $("playerStatus").textContent = "START! Klikaj jak najszybciej.";
      $("moveBtn").disabled = false;
    } else {
      $("playerStatus").textContent = "Czekamy na start...";
      $("moveBtn").disabled = true;
    }
  });
}

async function movePlayer() {
  if (moveLocked || !currentRoom || !currentPlayerId) return;
  moveLocked = true;

  try {
    const roomRef = ref(db, `rooms/${currentRoom}`);
    const roomSnap = await get(roomRef);
    const room = roomSnap.val();
    if (!room || room.status !== "playing" || room.winner) return;

    const positionRef = ref(db, `rooms/${currentRoom}/players/${currentPlayerId}/position`);
    const result = await runTransaction(positionRef, (position) => Math.min((position || 0) + 1, FINISH));
    const newPosition = result.snapshot.val() || 0;

    if (newPosition >= FINISH) {
      await runTransaction(ref(db, `rooms/${currentRoom}/winner`), (winner) => winner || currentPlayerId);
    }
  } finally {
    setTimeout(() => { moveLocked = false; }, 40);
  }
}

async function startGame() {
  if (!currentRoom) return;
  const playersSnap = await get(ref(db, `rooms/${currentRoom}/players`));
  const players = playersSnap.val() || {};
  const updates = {
    [`rooms/${currentRoom}/status`]: "playing",
    [`rooms/${currentRoom}/winner`]: null
  };
  Object.keys(players).forEach((id) => {
    updates[`rooms/${currentRoom}/players/${id}/position`] = 0;
  });
  await update(ref(db), updates);
}

async function resetGame() {
  if (!currentRoom) return;
  const playersSnap = await get(ref(db, `rooms/${currentRoom}/players`));
  const players = playersSnap.val() || {};
  const updates = {
    [`rooms/${currentRoom}/status`]: "lobby",
    [`rooms/${currentRoom}/winner`]: null
  };
  Object.keys(players).forEach((id) => {
    updates[`rooms/${currentRoom}/players/${id}/position`] = 0;
  });
  await update(ref(db), updates);
}

async function leaveRoom() {
  if (currentRoom && currentPlayerId) {
    await remove(ref(db, `rooms/${currentRoom}/players/${currentPlayerId}`));
    localStorage.removeItem(`race-player-${currentRoom}`);
  }
  cleanupListener();
  currentRoom = null;
  currentPlayerId = null;
  history.replaceState({}, "", window.location.pathname);
  showScreen("homeScreen");
}

function init() {
  if (!firebaseConfigured()) {
    showScreen("setupError");
    return;
  }

  const app = initializeApp(firebaseConfig);
  db = getDatabase(app);

  const params = new URLSearchParams(window.location.search);
  const joinCode = params.get("join");
  if (joinCode && /^\d{4}$/.test(joinCode)) {
    $("roomCodeInput").value = joinCode;
    showScreen("joinScreen");
  } else {
    showScreen("homeScreen");
  }

  $("createRoomBtn").addEventListener("click", createRoom);
  $("joinModeBtn").addEventListener("click", () => showScreen("joinScreen"));
  $("joinRoomBtn").addEventListener("click", joinRoom);
  $("startGameBtn").addEventListener("click", startGame);
  $("resetGameBtn").addEventListener("click", resetGame);
  $("moveBtn").addEventListener("pointerdown", (e) => {
    e.preventDefault();
    movePlayer();
  });
  $("leaveRoomBtn").addEventListener("click", leaveRoom);
  document.querySelectorAll("[data-back]").forEach((el) => el.addEventListener("click", () => showScreen("homeScreen")));
  $("roomCodeInput").addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, 4);
  });
}

init();
