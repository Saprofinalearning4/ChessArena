/* ==========================================================
   CHESS ARENA - COMPLETE CORRECTED GAME SCRIPT
   chess.js 0.10.3 | Supabase JS v2 | Chart.js | Stockfish 19
========================================================== */
(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const db = window.chessArenaDB || null;

  if (typeof Chess === "undefined") {
    alert("Chess library failed to load. Check your internet connection.");
    return;
  }

  const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const STORAGE_KEY = "chessArenaProfile_v5";

  const PIECES = {
    wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
    bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟"
  };

  const AI_LEVELS = {
    beginner: { skill: 0, depth: 2 },
    easy: { skill: 3, depth: 4 },
    intermediate: { skill: 7, depth: 7 },
    hard: { skill: 15, depth: 12 },
    expert: { skill: 18, depth: 16 },
    maximum: { skill: 20, depth: 20 }
  };

  const defaultProfile = {
    rating: 1200, bestRating: 1200, games: 0, wins: 0, draws: 0, losses: 0,
    puzzlesSolved: 0, puzzleAttempts: 0, puzzlePoints: 0,
    lessons: [], ratingHistory: Array.of(1200), recentGames: []
  };

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return saved ? { ...defaultProfile, ...saved } : { ...defaultProfile };
    } catch {
      return { ...defaultProfile };
    }
  }

  let profile = loadProfile();
  let game = new Chess();

  let gameMode = "ai";
  let playerColor = "w";
  let aiDifficulty = "intermediate";

  let selectedSquare = null;
  let legalTargets = [];
  let lastMove = null;
  let boardFlipped = false;

  let initialSeconds = 600;
  let incrementSeconds = 0;
  let whiteTime = 600;
  let blackTime = 600;

  let clockInterval = null;
  let clockRunning = false;
  let paused = false;
  let gameFinished = false;
  let gameRecorded = false;
  let aiThinking = false;

  let lastRenderedWhite = "";
  let lastRenderedBlack = "";

  let stockfish = null;
  let stockfishReady = false;
  let searchId = 0;
  let activeSearchId = 0;
  let localSnapshots = [];

  let onlineGame = null;
  let onlineColor = null;
  let onlineChannel = null;
  let onlineClockInterval = null;
  let onlineSelected = null;
  let onlineBusy = false;
  let toastTimer = null;

  /* ================= GENERAL HELPERS ================= */
  function setText(id, value) {
    const el = $(id);
    if (el && el.textContent !== String(value)) el.textContent = value;
  }

  function toast(message) {
    const el = $("toast");
    if (!el) { console.log(message); return; }
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function escapeHtml(val) {
    return String(val ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }

  function saveProfile() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profile)); }
    catch (err) { console.error("Could not save player progress:", err); }
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
    const val = Math.ceil(seconds);
    return Math.floor(val / 60) + ":" + String(val % 60).padStart(2, "0");
  }

  function downloadText(filename, content) {
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function showPage(pageName) {
    document.querySelectorAll(".page").forEach(p => p.classList.toggle("active", p.id === pageName));
    document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.page === pageName));
    $("mainNav")?.classList.remove("open");
    if (pageName === "progress") renderProfile();
    if (pageName === "learn") renderLessons();
    if (pageName === "puzzles") renderPuzzleStats();
  }

  document.querySelectorAll("[data-page]").forEach(btn => {
    btn.addEventListener("click", () => showPage(btn.dataset.page));
  });
  $("menuToggle")?.addEventListener("click", () => $("mainNav")?.classList.toggle("open"));
    /* ================= SOUND EFFECTS (WEB AUDIO API) ================= */
  let audioCtx = null;

  function playTone(freq, duration, type = "sine", volume = 0.15, delay = 0) {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === "suspended") audioCtx.resume();

      const now = audioCtx.currentTime + delay;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start(now);
      osc.stop(now + duration);
    } catch (e) {
      // Ignore audio errors if browser blocks autoplay before user interaction
    }
  }

  function playMoveSound(chessInstance, moveObj) {
    if (!chessInstance || !moveObj) return;

    if (chessInstance.in_checkmate()) {
      // Victory / checkmate chime
      playTone(523.25, 0.14, "triangle", 0.2, 0);
      playTone(659.25, 0.14, "triangle", 0.2, 0.12);
      playTone(783.99, 0.30, "triangle", 0.22, 0.24);
    } else if (chessInstance.in_check()) {
      // Sharp double-beep for check
      playTone(620, 0.09, "square", 0.12, 0);
      playTone(830, 0.12, "square", 0.12, 0.09);
    } else if (moveObj.captured) {
      // Lower thud for capture
      playTone(190, 0.11, "triangle", 0.22, 0);
    } else {
      // Crisp wooden click for normal move
      playTone(340, 0.06, "sine", 0.15, 0);
    }
  }
  
    document.addEventListener("pointerdown", () => {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass && !audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }, { once: true });


  /* ================= PROFILE & PROGRESS ================= */
  function recordGame(result, mode) {
    if (gameRecorded) return;
    gameRecorded = true;
    profile.games++;
    if (result === "win") { profile.wins++; profile.rating += 10; }
    else if (result === "loss") { profile.losses++; profile.rating = Math.max(100, profile.rating - 8); }
    else { profile.draws++; profile.rating += 2; }

    profile.bestRating = Math.max(profile.bestRating, profile.rating);
    profile.ratingHistory.push(profile.rating);
    profile.ratingHistory = profile.ratingHistory.slice(-30);
    profile.recentGames.unshift({ result, mode, date: new Date().toLocaleDateString(), pgn: game.pgn() });
    profile.recentGames = profile.recentGames.slice(0, 10);
    saveProfile();
    renderProfile();
  }

  function renderProfile() {
    const values = {
      homeRating: profile.rating, homeGames: profile.games, homePuzzles: profile.puzzlesSolved, homeLessons: profile.lessons.length,
      profileRating: profile.rating, profileGames: profile.games, profileWins: profile.wins, profileDraws: profile.draws,
      profileLosses: profile.losses, profileBestRating: profile.bestRating, profileLessons: profile.lessons.length, profilePuzzles: profile.puzzlesSolved
    };
    Object.entries(values).forEach(([id, val]) => setText(id, val));

    const recent = $("recentGames");
    if (recent) {
      recent.innerHTML = profile.recentGames.length
        ? profile.recentGames.map(item => `<div class="move-row"><span>${escapeHtml(item.date)}</span><span>${escapeHtml(item.mode)}</span><strong>${escapeHtml(item.result)}</strong></div>`).join("")
        : "No games recorded yet.";
    }

    const canvas = $("ratingChart");
    if (canvas && window.Chart) {
      if (window.chessRatingChart) window.chessRatingChart.destroy();
      window.chessRatingChart = new Chart(canvas, {
        type: "line",
        data: {
          labels: profile.ratingHistory.map((_, i) => "Game " + (i + 1)),
          datasets: [{ label: "Player rating", data: profile.ratingHistory, borderColor: "#81b64c", backgroundColor: "rgba(129,182,76,.15)", fill: true, tension: 0.25 }]
        },
        options: {
          responsive: true,
          plugins: { legend: { labels: { color: "#eee" } } },
          scales: {
            x: { ticks: { color: "#aaa" }, grid: { color: "#403d39" } },
            y: { ticks: { color: "#aaa" }, grid: { color: "#403d39" } }
          }
        }
      });
    }
    $("chartEmptyMessage")?.classList.toggle("hidden", profile.games > 0);
  }

  /* ================= TIME CONTROLS ================= */
  function parseTimeSelection(selectId, minutesId, incrementId) {
    const select = $(selectId);
    if (!select) return { seconds: 600, increment: 0 };
    if (select.value === "custom") {
      const minutes = Number($(minutesId)?.value);
      const increment = Number($(incrementId)?.value);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) throw new Error("Choose between 1 and 180 minutes.");
      if (!Number.isInteger(increment) || increment < 0 || increment > 60) throw new Error("Increment must be between 0 and 60 seconds.");
      return { seconds: minutes * 60, increment };
    }
    const [seconds, increment] = select.value.split("|").map(Number);
    if (!Number.isFinite(seconds) || !Number.isFinite(increment)) throw new Error("Invalid time control.");
    return { seconds, increment };
  }

  $("timeControl")?.addEventListener("change", () => $("customTimeGroup")?.classList.toggle("hidden", $("timeControl").value !== "custom"));
  $("onlineTimeControl")?.addEventListener("change", () => $("onlineCustomTimeGroup")?.classList.toggle("hidden", $("onlineTimeControl").value !== "custom"));

  /* ================= OFFLINE CHESS BOARD ================= */
  function renderBoard() {
    const board = $("chessboard");
    if (!board) return;
    const matrix = game.board();
    board.innerHTML = "";
    const rows = Array.from({length:8 }, (_, i) => i);
    const cols = Array.from({ length: 8 }, (_, i) => i);
    if (boardFlipped) { rows.reverse(); cols.reverse(); }

    rows.forEach(row => {
      cols.forEach(col => {
        const sq = "abcdefgh"[col] + (8 - row);
        const piece = matrix[row][col];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "square " + ((row + col) % 2 === 0 ? "light" : "dark");
        btn.dataset.square = sq;
        btn.setAttribute("aria-label", sq);
        if (selectedSquare === sq) btn.classList.add("selected");
        if (lastMove && (lastMove.from === sq || lastMove.to === sq)) btn.classList.add("last-move");
        if (legalTargets.includes(sq)) { btn.classList.add("legal"); if (piece) btn.classList.add("capture"); }
        if (piece) {
          btn.textContent = PIECES[piece.color + piece.type];
          btn.classList.add(piece.color === "w" ? "piece-white" : "piece-black");
        }
        btn.addEventListener("click", () => handleSquareClick(sq));
        board.appendChild(btn);
      });
    });
    renderMoveHistory();
    renderCapturedPieces();
  }

  function renderMoveHistory() {
    const target = $("moveHistory");
    if (!target) return;
    const history = game.history();
    if (!history.length) {
      target.textContent = "No moves yet.";
      return;
    }
    let html = "";
    for (let i = 0; i < history.length; i += 2) {
      html += `<div class="move-row"><span>${Math.floor(i / 2) + 1}.</span><span>${escapeHtml(history[i] || "")}</span><span>${escapeHtml(history[i + 1] || "")}</span></div>`;
    }
    target.innerHTML = html;
  }

    function renderCapturedPieces() {
    const white = [], black = [];
    game.history({ verbose: true }).forEach(m => {
      if (!m.captured) return;
      const symbol = PIECES[(m.color === "w" ? "b" : "w") + m.captured];
      if (m.color === "w") white.push(symbol); else black.push(symbol);
    });
    setText("whiteCaptured", white.join(" ") || "—");
    setText("blackCaptured", black.join(" ") || "—");
  }

  function selectSquare(sq) {
    selectedSquare = sq;
    legalTargets = game.moves({ square: sq, verbose: true }).map(m => m.to);
    renderBoard();
  }

  function handleSquareClick(sq) {
    if (gameFinished || paused || aiThinking) return;
    if (gameMode === "ai" && game.turn() !== playerColor) return;
    const piece = game.get(sq);

    if (!selectedSquare) { if (piece && piece.color === game.turn()) selectSquare(sq); return; }
    if (piece && piece.color === game.turn()) { selectSquare(sq); return; }

    const choices = game.moves({ square: selectedSquare, verbose: true }).filter(m => m.to === sq);
    if (!choices.length) { selectedSquare = null; legalTargets = []; renderBoard(); return; }

    let promotion = "q";
    if (choices.some(m => m.promotion)) {
      const choice = prompt("Promote pawn to queen, rook, bishop or knight? Enter q, r, b or n.", "q");
      if (choice === null) return;
      promotion = choice.toLowerCase();
      if (!["q", "r", "b", "n"].includes(promotion)) { toast("Invalid promotion choice."); return; }
    }
    makeLocalMove({ from: selectedSquare, to: sq, promotion });
  }

  /* ================= FLICKER-FREE OFFLINE CLOCK ================= */
  function updateClocks(force = false) {
    const wText = initialSeconds === 0 ? "∞" : formatTime(whiteTime);
    const bText = initialSeconds === 0 ? "∞" : formatTime(blackTime);
    if (force || wText !== lastRenderedWhite) { lastRenderedWhite = wText; setText("whiteClock", wText); }
    if (force || bText !== lastRenderedBlack) { lastRenderedBlack = bText; setText("blackClock", bText); }
  }

  function stopClock() {
    if (clockInterval !== null) { clearInterval(clockInterval); clockInterval = null; }
    clockRunning = false;
  }

  function startClock() {
    stopClock();
    if (initialSeconds === 0 || gameFinished || paused) return;
    if (onlineClockInterval !== null) { clearInterval(onlineClockInterval); onlineClockInterval = null; }

    clockRunning = true;
    let previous = performance.now();

    clockInterval = setInterval(() => {
      if (paused || gameFinished) { stopClock(); return; }
      const now = performance.now();
      const elapsed = (now - previous) / 1000;
      previous = now;

      if (game.turn() === "w") whiteTime = Math.max(0, whiteTime - elapsed);
      else blackTime = Math.max(0, blackTime - elapsed);

      updateClocks();

      if (whiteTime <= 0) { whiteTime = 0; updateClocks(true); stopClock(); finishByTimeout("w"); }
      else if (blackTime <= 0) { blackTime = 0; updateClocks(true); stopClock(); finishByTimeout("b"); }
    }, 100);
  }

  function resetClocks() {
    stopClock();
    whiteTime = initialSeconds;
    blackTime = initialSeconds;
    paused = false;
    updateClocks(true);
    setText("pauseGameBtn", "Pause");
  }

  function finishByTimeout(flaggedColor) {
    if (gameFinished) return;
    gameFinished = true;
    stopClock();
    const winner = flaggedColor === "w" ? "b" : "w";
    const result = gameMode === "ai" ? (winner === playerColor ? "win" : "loss") : (winner === "w" ? "win" : "loss");
    setText("gameStatus", (flaggedColor === "w" ? "White" : "Black") + " ran out of time.");
    recordGame(result, gameMode);
    renderBoard();
  }

  /* ================= OFFLINE GAME MANAGEMENT ================= */
  function saveSnapshot() {
    localSnapshots.push({ fen: game.fen(), whiteTime, blackTime, lastMove: lastMove ? { ...lastMove } : null });
    if (localSnapshots.length > 200) localSnapshots.shift();
  }

  function makeLocalMove(move) {
    if (gameFinished || paused) return;
    saveSnapshot();
    let played;
    try { played = game.move(move); } catch { played = null; }
    if (!played) { localSnapshots.pop(); toast("Illegal move."); return; }

    lastMove = { from: played.from, to: played.to };
      playMoveSound(game, played);

    selectedSquare = null;
    legalTargets = [];

    if (initialSeconds > 0) {
      if (played.color === "w") whiteTime += incrementSeconds;
      else blackTime += incrementSeconds;
      updateClocks(true);
    }

    if (!clockRunning) startClock();
    renderBoard();
    updateGameStatus();

    if (game.game_over()) { finishFromPosition(); return; }
    if (gameMode === "ai" && game.turn() !== playerColor) requestAIMove();
  }

  function updateGameStatus() {
    if (game.in_checkmate()) { setText("gameStatus", "Checkmate! " + (game.turn() === "w" ? "Black" : "White") + " wins."); return; }
    if (game.in_stalemate()) { setText("gameStatus", "Draw by stalemate."); return; }
    if (game.in_draw()) { setText("gameStatus", "The game is a draw."); return; }
    setText("gameStatus", (game.turn() === "w" ? "White" : "Black") + " to move" + (game.in_check() ? " — Check!" : ""));
  }

  function finishFromPosition() {
    if (gameFinished) return;
    gameFinished = true;
    stopClock();
    let result = "draw";
    if (game.in_checkmate()) {
      const winner = game.turn() === "w" ? "b" : "w";
      result = gameMode === "ai" ? (winner === playerColor ? "win" : "loss") : (winner === "w" ? "win" : "loss");
    }
    recordGame(result, gameMode);
    updateGameStatus();
    toast("Game finished.");
  }

  function finishLocalGame(result, message) {
    if (gameFinished) return;
    gameFinished = true;
    stopClock();
    searchId++;
    stockfish?.postMessage("stop");
    aiThinking = false;
    setText("gameStatus", message);
    recordGame(result, gameMode);
    renderBoard();
  }

  function applyGameSettings() {
    const newMode = $("gameMode")?.value || "ai";
    const newColor = $("playerColor")?.value || "w";
    const newDifficulty = $("aiDifficulty")?.value || "intermediate";
    let time;
    try { time = parseTimeSelection("timeControl", "customMinutes", "customIncrement"); }
    catch (err) { toast(err.message); return false; }

    gameMode = newMode;
    playerColor = newColor;
    aiDifficulty = newDifficulty;
    initialSeconds = time.seconds;
    incrementSeconds = time.increment;

    $("aiDifficulty")?.toggleAttribute("disabled", gameMode === "local");
    setText("opponentName", gameMode === "ai" ? "Computer" : "Player 2");
    setText("opponentDescription", gameMode === "ai" ? aiDifficulty + " difficulty" : "Local opponent");
    setText("playerName", gameMode === "ai" ? "You" : "Player 1");
    setText("playerDescription", gameMode === "ai" ? (playerColor === "w" ? "White" : "Black") : "Local game");
    return true;
  }

  function newGame() {
    if (!applyGameSettings()) return;
    searchId++;
    activeSearchId = searchId;
    stockfish?.postMessage("stop");
    aiThinking = false;
    stopClock();

    game = new Chess();
    selectedSquare = null;
    legalTargets = [];
    lastMove = null;
    localSnapshots = [];
    gameFinished = false;
    gameRecorded = false;

    resetClocks();
    boardFlipped = gameMode === "ai" && playerColor === "b";
    renderBoard();
    updateGameStatus();
    startClock();
    if (gameMode === "ai" && playerColor === "b") requestAIMove();
  }

  $("newGameBtn")?.addEventListener("click", newGame);
  $("applySettingsBtn")?.addEventListener("click", newGame);

  $("pauseGameBtn")?.addEventListener("click", () => {
    if (gameFinished) return;
    paused = !paused;
    setText("pauseGameBtn", paused ? "Resume" : "Pause");
    if (paused) {
      stopClock();
      searchId++;
      activeSearchId = searchId;
      stockfish?.postMessage("stop");
      aiThinking = false;
      setText("gameStatus", "Game paused.");
    } else {
      startClock();
      updateGameStatus();
      if (gameMode === "ai" && game.turn() !== playerColor) requestAIMove();
    }
  });

  $("undoBtn")?.addEventListener("click", () => {
    if (!localSnapshots.length) { toast("There are no moves to undo."); return; }
    searchId++;
    activeSearchId = searchId;
    stockfish?.postMessage("stop");
    aiThinking = false;
    stopClock();

    let snap = localSnapshots.pop();
    game.load(snap.fen); whiteTime = snap.whiteTime; blackTime = snap.blackTime; lastMove = snap.lastMove;
    if (gameMode === "ai" && localSnapshots.length > 0) {
      snap = localSnapshots.pop();
      game.load(snap.fen); whiteTime = snap.whiteTime; blackTime = snap.blackTime; lastMove = snap.lastMove;
    }

    gameFinished = false; gameRecorded = false; paused = false;
    selectedSquare = null; legalTargets = [];
    updateClocks(true);
    renderBoard();
    updateGameStatus();
    startClock();
    if (gameMode === "ai" && game.turn() !== playerColor) requestAIMove();
  });

  $("flipBoardBtn")?.addEventListener("click", () => { boardFlipped = !boardFlipped; renderBoard(); });
  $("resignBtn")?.addEventListener("click", () => {
    if (gameFinished || !confirm("Are you sure you want to resign?")) return;
    finishLocalGame(gameMode === "local" ? (game.turn() === "w" ? "loss" : "win") : "loss", "You resigned. Game over.");
  });
  $("downloadPgnBtn")?.addEventListener("click", () => {
    const pgn = game.pgn();
    if (!pgn) { toast("There are no moves to download."); return; }
    downloadText("chess-arena-game.pgn", pgn);
  });

  /* ================= STOCKFISH ENGINE ================= */
  function setupStockfish() {
    try {
      stockfish = new Worker("./stockfish-19-lite-single.js");
      stockfish.onmessage = e => {
        const msg = typeof e.data === "string" ? e.data : "";
        if (msg === "uciok") { stockfish.postMessage("isready"); return; }
        if (msg === "readyok") { stockfishReady = true; return; }
        if (msg.startsWith("bestmove")) {
          if (activeSearchId !== searchId || !aiThinking || gameFinished || paused) return;
          const best = msg.split(/\s+/).at(1);
          aiThinking = false;
          if (!best || best === "(none)" || game.turn() === playerColor) return;
          makeLocalMove({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best.charAt(4) || "q" });
        }
      };
      stockfish.onerror = err => {
        console.error("Stockfish error:", err);
        stockfishReady = false;
        aiThinking = false;
        toast("Computer engine failed to load.");
      };
      stockfish.postMessage("uci");
    } catch (err) {
      console.error("Could not start Stockfish:", err);
      toast("Stockfish file could not be loaded.");
    }
  }

  function requestAIMove() {
    if (gameFinished || paused || game.turn() === playerColor || aiThinking) return;
    if (!stockfish || !stockfishReady) { toast("Computer engine is still loading."); return; }
    aiThinking = true;
    searchId++;
    activeSearchId = searchId;
    const level = AI_LEVELS[aiDifficulty] || AI_LEVELS.intermediate;
    stockfish.postMessage("stop");
    stockfish.postMessage("ucinewgame");
    stockfish.postMessage("setoption name Skill Level value " + level.skill);
    stockfish.postMessage("position fen " + game.fen());
    stockfish.postMessage("go depth " + level.depth);
    setText("gameStatus", "Computer is thinking...");
  }
  /* ================= LESSONS ================= */
  const lessons = [
    { title: "The Chessboard", description: "Understand the 64 squares, files and ranks.", content: "A chessboard has 64 squares arranged in eight files and eight ranks. Each player starts with sixteen pieces. Always place the board so that each player has a light square in the right-hand corner." },
    { title: "How the Pieces Move", description: "Learn how every chess piece moves.", content: "Pawns move forward and capture diagonally. Rooks move horizontally and vertically. Bishops move diagonally. Knights jump in an L shape. Queens combine rook and bishop movement. Kings move one square in any direction." },
    { title: "The Opening", description: "Develop your pieces and control the centre.", content: "Try to control the central squares, develop your knights and bishops, and castle early. Avoid moving the same piece repeatedly without a good reason." },
    { title: "King Safety", description: "Understand check, checkmate and castling.", content: "Check means your king is under attack. You must escape check, capture the attacking piece or block the attack. Castling helps protect your king and connect your rooks." },
    { title: "Basic Tactics", description: "Discover forks, pins and skewers.", content: "A fork attacks two or more enemy pieces. A pin restricts a piece from moving because moving it would expose a more valuable piece. A skewer attacks a valuable piece and exposes another piece behind it." },
    { title: "Checkmate Patterns", description: "Learn common ways to finish a game.", content: "Checkmate occurs when the king is in check and has no legal escape. Coordinate your pieces, restrict the opposing king and look for forcing moves." },
    { title: "Endgame Basics", description: "Improve your play when fewer pieces remain.", content: "In endgames, activate your king, support passed pawns and learn basic king-and-pawn endings. Every tempo can matter." },
    { title: "Think Like a Player", description: "Build a strong thinking routine.", content: "Before every move, ask: What is my opponent threatening? Are my pieces safe? Can I improve my worst-placed piece? Is there a forcing check, capture or threat?" }
  ];
  let currentLesson = 0;

  function renderLessons() {
    const grid = $("lessonGrid");
    if (!grid) return;
    grid.innerHTML = lessons.map((l, i) => {
      const done = profile.lessons.includes(i);
      return `<article class="lesson-card ${done ? "completed" : ""}"><span class="eyebrow">LESSON ${i + 1}</span><h3>${escapeHtml(l.title)}</h3><p>${escapeHtml(l.description)}</p><button class="btn ${done ? "btn-secondary" : ""}" data-lesson="${i}">${done ? "Review lesson" : "Start lesson"}</button></article>`;
    }).join("");
    grid.querySelectorAll("[data-lesson]").forEach(btn => btn.addEventListener("click", () => openLesson(Number(btn.dataset.lesson))));
    const count = profile.lessons.length;
    setText("lessonProgressText", count + " of " + lessons.length + " lessons completed");
    if ($("lessonProgressBar")) $("lessonProgressBar").style.width = (count / lessons.length * 100) + "%";
  }

  function openLesson(index) {
    const l = lessons[index];
    if (!l) return;
    currentLesson = index;
    setText("lessonTitle", l.title);
    if ($("lessonContent")) $("lessonContent").innerHTML = "<p>" + escapeHtml(l.description) + "</p><p>" + escapeHtml(l.content) + "</p>";
    $("lessonViewer")?.classList.remove("hidden");
    $("lessonGrid")?.classList.add("hidden");
    $("completeLessonBtn")?.classList.toggle("hidden", profile.lessons.includes(index));
  }

  $("closeLessonBtn")?.addEventListener("click", () => { $("lessonViewer")?.classList.add("hidden"); $("lessonGrid")?.classList.remove("hidden"); });
  $("completeLessonBtn")?.addEventListener("click", () => {
    if (!profile.lessons.includes(currentLesson)) {
      profile.lessons.push(currentLesson); saveProfile(); renderLessons(); renderProfile(); toast("Lesson completed!");
    }
    $("completeLessonBtn")?.classList.add("hidden");
  });

  /* ================= CHECKMATE & CLASSIC PUZZLES (NO REPEATS) ================= */
  const checkmatePuzzles = [
    {
      id: "cm_1",
      title: "Back-Rank Checkmate",
      difficulty: "MATE IN 1",
      description: "White to move. Deliver checkmate on the back rank.",
      fen: "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1",
      solution: Array.of("d1d8"),
      hint: "Slide your rook all the way to the 8th rank."
    },
    {
      id: "cm_2",
      title: "Scholar's Mate",
      difficulty: "MATE IN 1",
      description: "White to move. Strike the weakest pawn near Black's king.",
      fen: "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
      solution: Array.of("h5f7"),
      hint: "Your queen and bishop both aim at f7."
    },
    {
      id: "cm_3",
      title: "Queen & King Battery",
      difficulty: "MATE IN 1",
      description: "White to move. Your king protects the mating square.",
      fen: "7k/5K2/6Q1/8/8/8/8/8 w - - 0 1",
      solution: Array.of("g6g7"),
      hint: "Bring your queen right in front of Black's king."
    },
    {
      id: "cm_4",
      title: "Smothered Knight",
      difficulty: "MATE IN 1",
      description: "White to move. Black's own pieces trap the king.",
      fen: "6rk/6pp/8/6N1/8/8/8/7K w - - 0 1",
      solution: Array.of("g5f7"),
      hint: "Jump your knight to attack the cornered king."
    },
    {
      id: "cm_5",
      title: "Arabian Mate",
      difficulty: "MATE IN 1",
      description: "White to move. Coordinate your rook and knight.",
      fen: "7k/8/5N1R/8/8/8/8/7K w - - 0 1",
      solution: Array.of("h6h7"),
      hint: "Your knight guards h7 so your rook can deliver mate."
    },
    {
      id: "cm_6",
      title: "Two-Move Ladder Mate",
      difficulty: "MATE IN 2",
      description: "White to move. Force the king to the edge and checkmate.",
      fen: "7k/R7/8/1R6/8/8/8/7K w - - 0 1",
      solution: Array.of("b5b8", "h8h7", "a7a8"),
      hint: "Check with the b5 rook first, then finish with the other rook."
    }
  ];

  const classicPuzzles = [
    {
      id: "cl_1",
      title: "Control the centre",
      difficulty: "OPENING",
      description: "White to move. Play a strong central pawn move.",
      fen: START_FEN,
      solution: Array.of("e2e4"),
      hint: "Move the king's pawn two squares forward."
    },
    {
      id: "cl_2",
      title: "Build your centre",
      difficulty: "OPENING",
      description: "White to move. Advance the queen's pawn.",
      fen: START_FEN,
      solution: Array.of("d2d4"),
      hint: "Move the pawn in front of your queen two squares."
    },
    {
      id: "cl_3",
      title: "Develop a knight",
      difficulty: "OPENING",
      description: "White to move. Develop a knight toward the centre.",
      fen: START_FEN,
      solution: Array.of("g1f3"),
      hint: "Move the knight toward the e5 and d4 squares."
    },
    {
      id: "cl_4",
      title: "Italian Bishop Development",
      difficulty: "OPENING",
      description: "White to move. Aim your bishop at f7.",
      fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
      solution: Array.of("f1c4"),
      hint: "Develop your light-squared bishop to c4."
    },
    {
      id: "cl_5",
      title: "Win the Hanging Queen",
      difficulty: "TACTICS",
      description: "White to move. Capture the undefended piece.",
      fen: "rnb1kbnr/pppp1ppp/8/4p2q/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
      solution: Array.of("f3h4"),
      hint: "Look closely—Black's queen on h5 can be captured by your knight."
    },
    {
      id: "cl_6",
      title: "Royal Knight Fork",
      difficulty: "TACTICS",
      description: "White to move. Attack the enemy king and queen at the same time.",
      fen: "r1b1k2r/pppp1ppp/2n5/4N3/2B1q3/8/PPPP1PPP/RNBQK2R w KQkq - 0 6",
      solution: Array.of("c4f7"),
      hint: "Check the king with your bishop on f7 first to deflect it."
    }
  ];

  // Generates unique endless Mate-in-1 positions without repeating used FENs
  const usedEndlessFens = new Set();

  function generateUniqueEndlessMate() {
    const files = Array.of("a", "b", "c", "d", "e", "f", "g", "h");
    for (let attempt = 0; attempt < 40; attempt++) {
      const fIdx = Math.floor(Math.random() * 6) + 1;
      const kingFile = files.at(fIdx);
      const rookFile = files.at((fIdx + 3) % 8);
      const rookStartRank = Math.floor(Math.random() * 4) + 1; // 1..4
      const fen = `${kingFile}7/8/${kingFile}6/8/${rookStartRank === 4 ? rookFile + "7" : "8"}/${rookStartRank === 3 ? rookFile + "7" : "8"}/${rookStartRank === 2 ? rookFile + "7" : "8"}/${rookStartRank === 1 ? rookFile + "6K" : "7K"} w - - 0 1`;

      if (!usedEndlessFens.has(fen)) {
        usedEndlessFens.add(fen);
        return {
          id: "endless_" + usedEndlessFens.size,
          title: "Endless Rook Checkmate",
          difficulty: "ENDLESS MATE IN 1",
          description: "White to move. Deliver checkmate in one move.",
          fen,
          solution: Array.of(`${rookFile}${rookStartRank}${rookFile}8`),
          hint: `Your king blocks the escape squares—slide your rook to ${rookFile}8.`
        };
      }
    }
    usedEndlessFens.clear();
    return generateUniqueEndlessMate();
  }

  let puzzleCategory = "checkmate"; // "checkmate" or "classic"
  let puzzleNumber = 1;
  let puzzleStep = 0;
  let currentPuzzle = null;
  let puzzleGame = null;
  let puzzleSelected = null;
  let puzzleSolved = false;
  let endlessAdvanceTimer = null;

  if (!Array.isArray(profile.solvedPuzzleIds)) {
    profile.solvedPuzzleIds = new Array();
  }

  function pickNextUnrepeatedPuzzle() {
    const pool = puzzleCategory === "checkmate" ? checkmatePuzzles : classicPuzzles;
    const unsolved = pool.filter(p => !profile.solvedPuzzleIds.includes(p.id) && p.id !== currentPuzzle?.id);

    if (unsolved.length > 0) {
      return unsolved.at(Math.floor(Math.random() * unsolved.length));
    }

    if (puzzleCategory === "checkmate") {
      // Once all curated checkmate puzzles are solved, switch to endless non-repeating mates
      return generateUniqueEndlessMate();
    }

    // If all classic puzzles were solved, reset classic solved tracking so user can replay them in fresh random order
    profile.solvedPuzzleIds = profile.solvedPuzzleIds.filter(id => !id.startsWith("cl_"));
    saveProfile();
    const freshPool = classicPuzzles.filter(p => p.id !== currentPuzzle?.id);
    return freshPool.at(Math.floor(Math.random() * freshPool.length)) || classicPuzzles.at(0);
  }

  function setPuzzleCategory(category) {
    puzzleCategory = category;
    puzzleNumber = 1;
    $("modeCheckmateBtn")?.classList.toggle("btn-secondary", category !== "checkmate");
    $("modeClassicBtn")?.classList.toggle("btn-secondary", category !== "classic");
    loadPuzzle();
  }

  function loadPuzzle() {
    clearTimeout(endlessAdvanceTimer);
    currentPuzzle = pickNextUnrepeatedPuzzle();
    puzzleGame = new Chess(currentPuzzle.fen);
    puzzleStep = 0;
    puzzleSelected = null;
    puzzleSolved = false;

    setText("puzzleTitle", currentPuzzle.title);
    setText("puzzleDifficulty", currentPuzzle.difficulty);
    setText("puzzleDescription", currentPuzzle.description);
    setText("puzzleNumber", puzzleNumber);
    setText(
      "puzzleFeedback",
      puzzleCategory === "checkmate"
        ? "Choose a piece and deliver checkmate."
        : "Choose a piece and find the best move."
    );

    renderPuzzleBoard();
  }

  function renderPuzzleBoard() {
    const target = $("puzzleBoard");
    if (!target || !puzzleGame) return;
    target.innerHTML = "";

    puzzleGame.board().forEach((row, r) => row.forEach((piece, c) => {
      const sq = "abcdefgh"[c] + (8 - r);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "square " + ((r + c) % 2 === 0 ? "light" : "dark");
      if (puzzleSelected === sq) btn.classList.add("selected");
      if (piece) {
        btn.textContent = PIECES[piece.color + piece.type];
        btn.classList.add(piece.color === "w" ? "piece-white" : "piece-black");
      }
      btn.addEventListener("click", () => puzzleClick(sq));
      target.appendChild(btn);
    }));
  }

  function puzzleClick(sq) {
    if (puzzleSolved) return;
    const piece = puzzleGame.get(sq);

    if (!puzzleSelected) {
      if (piece && piece.color === puzzleGame.turn()) { puzzleSelected = sq; renderPuzzleBoard(); }
      return;
    }
    if (piece && piece.color === puzzleGame.turn()) { puzzleSelected = sq; renderPuzzleBoard(); return; }

    const possible = puzzleGame.moves({ square: puzzleSelected, verbose: true }).find(m => m.to === sq);
    if (!possible) { puzzleSelected = null; renderPuzzleBoard(); return; }

    const uci = possible.from + possible.to + (possible.promotion || "");
    const expectedUci = currentPuzzle.solution.at(puzzleStep);
    profile.puzzleAttempts++;

    if (uci === expectedUci) {
      const played = puzzleGame.move({ from: possible.from, to: possible.to, promotion: possible.promotion || "q" });
      playMoveSound(puzzleGame, played);
      puzzleStep++;

      if (puzzleStep >= currentPuzzle.solution.length || (puzzleCategory === "checkmate" && puzzleGame.in_checkmate())) {
        puzzleSolved = true;
        profile.puzzlesSolved++;
        profile.puzzlePoints += 15;
        if (!profile.solvedPuzzleIds.includes(currentPuzzle.id)) {
          profile.solvedPuzzleIds.push(currentPuzzle.id);
        }
        saveProfile();
        renderPuzzleStats();
        renderProfile();
        setText("puzzleFeedback", "Solved! +15 points. Loading next unique puzzle...");

        endlessAdvanceTimer = setTimeout(() => {
          puzzleNumber++;
          loadPuzzle();
        }, 1300);
      } else {
        setText("puzzleFeedback", "Good move! Opponent responds...");
        const replyUci = currentPuzzle.solution.at(puzzleStep);
	        setTimeout(() => {
          const reply = puzzleGame.move({
            from: replyUci.slice(0, 2),
            to: replyUci.slice(2, 4),
            promotion: replyUci.charAt(4) || "q"
          });
          playMoveSound(puzzleGame, reply);
          puzzleStep++;
          renderPuzzleBoard();
          setText("puzzleFeedback", "Your turn — finish the tactic!");
        }, 450);
      }
    } else {
      playTone(150, 0.15, "sawtooth", 0.12, 0);
      setText("puzzleFeedback", "Not quite! Try again or click Hint.");
      saveProfile();
      renderPuzzleStats();
    }

    puzzleSelected = null;
    renderPuzzleBoard();
  }

  function renderPuzzleStats() {
    setText("puzzlesSolvedCount", profile.puzzlesSolved);
    setText("puzzlesAttemptCount", profile.puzzleAttempts);
    setText("puzzlesPoints", profile.puzzlePoints);
  }

  $("modeCheckmateBtn")?.addEventListener("click", () => setPuzzleCategory("checkmate"));
  $("modeClassicBtn")?.addEventListener("click", () => setPuzzleCategory("classic"));

  $("puzzleHintBtn")?.addEventListener("click", () => {
    if (currentPuzzle) setText("puzzleFeedback", "Hint: " + currentPuzzle.hint);
  });

  $("nextPuzzleBtn")?.addEventListener("click", () => {
    puzzleNumber++;
    loadPuzzle();
  });

  /* ================= SUPABASE ONLINE MULTIPLAYER ================= */
  function onlineMessage(msg) { setText("onlineStatus", msg); }

  async function getOnlinePlayer() {
    if (!db) throw new Error("Supabase is not connected. Check supabase.js.");

    const { data, error } = await db.auth.getSession();
    if (error) throw error;

    const user = data.session?.user;
    if (!user || user.is_anonymous) {
      const modal = $("authSection");
      if (modal) {
        modal.classList.remove("hidden");
        modal.hidden = false;
      }
      throw new Error("Please log in or sign up first to play online.");
    }

    return user;
  }

  function makeRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 6 }, () => chars.charAt(Math.floor(Math.random() * chars.length))).join("");
  }

   async function createOnlineRoom() {
    try {
      const user = await getOnlinePlayer();
      const time = parseTimeSelection("onlineTimeControl", "onlineCustomMinutes", "onlineCustomIncrement");
      onlineMessage("Creating your room...");

      let created = null, lastError = null;
      for (let i = 0; i < 5; i++) {
        const { data, error } = await db.from("live_games").insert({
          room_code: makeRoomCode(),
          white_player: user.id,
          black_player: null,
          fen: START_FEN,
          pgn: "",
          status: "waiting",
          turn: "w",
          time_control: time.seconds,
          white_time: time.seconds,
          black_time: time.seconds,
          increment_seconds: time.increment,
          last_move_at: null
        }).select().single();

        if (!error) { created = data; break; }
        lastError = error;
        if (error.code !== "23505") break;
      }

      if (!created) throw lastError || new Error("Could not create room.");
      onlineColor = "w";
      await enterOnlineGame(created);
      toast("Room created! Code: " + created.room_code);
    } catch (err) {
      console.error("Create room error:", err);
      onlineMessage(err.message || "Could not create room.");
    }
  }

    async function joinOnlineRoom() {
    try {
      const user = await getOnlinePlayer();
      const code = $("roomCodeInput")?.value.trim().toUpperCase();
      if (!code || code.length < 4) throw new Error("Enter a valid room code.");
      onlineMessage("Joining room...");

      // 1. Look up the room by room_code
      const { data: room, error: findErr } = await db
        .from("live_games")
        .select("*")
        .eq("room_code", code)
        .maybeSingle();

      if (findErr) throw findErr;
      if (!room) throw new Error("Room code not found.");

      // 2. If you created this room, re-enter as White
      if (room.white_player === user.id) {
        onlineColor = "w";
        await enterOnlineGame(room);
        onlineMessage("Rejoined your room as White.");
        return;
      }

      // 3. If you are already Black in this room, re-enter as Black
      if (room.black_player === user.id) {
        onlineColor = "b";
        await enterOnlineGame(room);
        onlineMessage("Rejoined your game as Black.");
        return;
      }

      // 4. Otherwise, check if the seat is open
      if (room.black_player !== null || room.status !== "waiting") {
        throw new Error("This room is already full or finished.");
      }

      // 5. Claim the Black seat and start the match
      const { data: joined, error: joinErr } = await db
        .from("live_games")
        .update({
          black_player: user.id,
          status: "active",
          last_move_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq("id", room.id)
        .is("black_player", null)
        .select()
        .single();

      if (joinErr || !joined) {
        throw joinErr || new Error("Could not join room. It may have just filled up.");
      }

      onlineColor = "b";
      await enterOnlineGame(joined);
      onlineMessage("You joined the online game as Black!");
      toast("Room joined successfully.");
    } catch (err) {
      console.error("Join room error:", err);
      onlineMessage(err.message || "Could not join room.");
    }
  }

     async function enterOnlineGame(row) {
    onlineGame = row;

    // Show the room code in the lobby area AND in the active game screen
    setText("onlineRoomCode", row.room_code);
    setText("onlineGameCode", row.room_code);
    setText("onlinePlayerColor", onlineColor === "w" ? "White" : "Black");
    setText("onlineWhitePlayer", "White player");
    setText("onlineBlackPlayer", row.black_player ? "Black player" : "Waiting for Black...");

    $("onlineLobby")?.classList.add("hidden");
    $("onlineGameArea")?.classList.remove("hidden");

    renderOnlineBoard();
    updateOnlineClocks();
    subscribeToOnlineGame(row.id);
    startOnlineClock();

    if (row.status === "waiting") {
      onlineMessage("Room created! Share code: " + row.room_code);
      setText("onlineGameStatus", "Waiting for opponent — Room Code: " + row.room_code);
    }
  }


  function renderOnlineBoard() {
    if (!onlineGame) return;
    const target = $("onlineBoard");
    if (!target) return;

    let chess;
    try { chess = new Chess(onlineGame.fen || START_FEN); } catch { return; }

    const matrix = chess.board();
    target.innerHTML = "";
    const rows = Array.from({ length: 8 }, (_, i) => i);
    const cols = Array.from({ length: 8 }, (_, i) => i);
    if (onlineColor === "b") { rows.reverse(); cols.reverse(); }

    rows.forEach(r => cols.forEach(c => {
      const sq = "abcdefgh"[c] + (8 - r);
      const piece = matrix.at(r)?.at(c);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "square " + ((r + c) % 2 === 0 ? "light" : "dark");
      btn.dataset.square = sq;
      if (onlineSelected === sq) btn.classList.add("selected");
      if (piece) {
        btn.textContent = PIECES[piece.color + piece.type];
        btn.classList.add(piece.color === "w" ? "piece-white" : "piece-black");
      }
      btn.addEventListener("click", () => onlineSquareClick(sq));
      target.appendChild(btn);
    }));

    const moves = chess.history();
    setText("onlineMoveHistory", moves.length ? moves.join(" · ") : "No moves yet.");
    setText("onlineTurn", chess.turn() === "w" ? "White to move" : "Black to move");

    if (onlineGame.status === "waiting") {
      setText("onlineGameStatus", "Waiting for opponent — Share Room Code: " + onlineGame.room_code);
    } else if (onlineGame.status === "finished") {
      setText("onlineGameStatus", "Game finished. Result: " + (onlineGame.result || "Draw"));
    } else if (chess.in_checkmate()) {
      setText("onlineGameStatus", "Checkmate!");
    } else if (chess.in_draw()) {
      setText("onlineGameStatus", "Game drawn.");
    } else {
      setText("onlineGameStatus", chess.turn() === "w" ? "White to move" : "Black to move");
    }

    setText("onlineBlackPlayer", onlineGame.black_player ? "Black player" : "Waiting for Black...");
  }


  function onlineSquareClick(sq) {
    if (!onlineGame || onlineGame.status !== "active" || onlineBusy) return;
    if (onlineGame.turn() !== onlineColor) { toast("It is your opponent's turn."); return; }

    const chess = new Chess(onlineGame.fen);
    const piece = chess.get(sq);

    if (!onlineSelected) {
      if (piece && piece.color === onlineColor) { onlineSelected = sq; renderOnlineBoard(); }
      return;
    }
    if (piece && piece.color === onlineColor) { onlineSelected = sq; renderOnlineBoard(); return; }

    const choices = chess.moves({ square: onlineSelected, verbose: true }).filter(m => m.to === sq);
    if (!choices.length) { onlineSelected = null; renderOnlineBoard(); return; }

    let promotion = "q";
    if (choices.some(m => m.promotion)) {
      const choice = prompt("Promote to q, r, b or n?", "q");
      if (choice === null) return;
      promotion = choice.toLowerCase();
      if (!Array.of("q", "r", "b", "n").includes(promotion)) { toast("Invalid promotion."); return; }
    }
    submitOnlineMove(chess, { from: onlineSelected, to: sq, promotion });
  }

  async function submitOnlineMove(chess, move) {
    if (onlineBusy) return;
    onlineBusy = true;
    const prev = { ...onlineGame };

     try {
      const played = chess.move(move);
      if (!played) throw new Error("Illegal move.");
      playMoveSound(chess, played);

      const elapsed = onlineGame.last_move_at ? Math.max(0, (Date.now() - new Date(onlineGame.last_move_at).getTime()) / 1000) : 0;
      let wRem = Number(onlineGame.white_time), bRem = Number(onlineGame.black_time);

      if (onlineColor === "w") wRem = Math.max(0, wRem - elapsed) + Number(onlineGame.increment_seconds);
      else bRem = Math.max(0, bRem - elapsed) + Number(onlineGame.increment_seconds);

      if ((onlineColor === "w" && wRem <= 0) || (onlineColor === "b" && bRem <= 0)) {
        throw new Error("Your clock has expired.");
      }

      let status = "active", result = null;
      if (chess.game_over()) {
        status = "finished";
        result = chess.in_checkmate() ? (onlineColor === "w" ? "1-0" : "0-1") : "1/2-1/2";
      }

      const { data, error } = await db.from("live_games").update({
        fen: chess.fen(),
        pgn: chess.pgn(),
        turn: chess.turn(),
        white_time: Math.floor(wRem),
        black_time: Math.floor(bRem),
        last_move_at: new Date().toISOString(),
        status,
        result,
        updated_at: new Date().toISOString()
            }).eq("id", onlineGame.id).eq("turn", prev.turn).eq("status", "active").select().single();


      if (error || !data) throw error || new Error("Move was not accepted.");
      onlineGame = data;
      onlineSelected = null;
      renderOnlineBoard();
      updateOnlineClocks();
    } catch (err) {
      onlineGame = prev;
      onlineSelected = null;
      renderOnlineBoard();
      toast(err.message || "Could not send move.");
    } finally {
      onlineBusy = false;
    }
  }

  function subscribeToOnlineGame(gameId) {
  if (!db) return;
  if (onlineChannel) { db.removeChannel(onlineChannel); onlineChannel = null; }
  onlineChannel = db.channel("chess-room-" + gameId)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "live_games", filter: "id=eq." + gameId }, payload => {
      if (!payload.new) return;
      onlineGame = payload.new;
      playTone(340, 0.08, "sine", 0.25, 0);
      onlineSelected = null;
      renderOnlineBoard();
      updateOnlineClocks();
    }).subscribe();
}


  function updateOnlineClocks() {
    if (!onlineGame) return;
    let w = Number(onlineGame.white_time), b = Number(onlineGame.black_time);
    if (onlineGame.status === "active" && onlineGame.last_move_at) {
      const elapsed = Math.max(0, (Date.now() - new Date(onlineGame.last_move_at).getTime()) / 1000);
      if (onlineGame.turn === "w") w = Math.max(0, w - elapsed);
      else b = Math.max(0, b - elapsed);
    }
    setText("onlineWhiteClock", formatTime(w));
    setText("onlineBlackClock", formatTime(b));
  }

  function startOnlineClock() {
    if (onlineClockInterval !== null) clearInterval(onlineClockInterval);
    onlineClockInterval = setInterval(() => {
      if (!onlineGame || onlineGame.status !== "active") return;
      updateOnlineClocks();
    }, 500);
  }

    async function resignOnlineGame() {
    if (!onlineGame || onlineGame.status !== "active" || !confirm("Are you sure you want to resign?")) return;
    try {
      const { data, error } = await db.from("live_games").update({
        status: "finished",
        result: onlineColor === "w" ? "0-1" : "1-0",
        updated_at: new Date().toISOString()
      }).eq("id", onlineGame.id).eq("status", "active").select().single();

      if (error) throw error;
      onlineGame = data;
      renderOnlineBoard();
      setText("onlineGameStatus", "You resigned.");
    } catch (err) {
      toast(err.message || "Could not resign.");
    }
  }
	  async function leaveOnlineRoom() {
    if (onlineClockInterval !== null) { clearInterval(onlineClockInterval); onlineClockInterval = null; }
    if (onlineChannel && db) { await db.removeChannel(onlineChannel); onlineChannel = null; }
    onlineGame = null;
    onlineColor = null;
    onlineSelected = null;
    onlineBusy = false;
    $("onlineGameArea")?.classList.add("hidden");
    $("onlineLobby")?.classList.remove("hidden");
    $("createdRoomArea")?.classList.add("hidden");
    onlineMessage("You left the online game.");
  }

  $("createRoomBtn")?.addEventListener("click", createOnlineRoom);
  $("joinRoomBtn")?.addEventListener("click", joinOnlineRoom);
  $("onlineResignBtn")?.addEventListener("click", resignOnlineGame);
  $("leaveRoomBtn")?.addEventListener("click", leaveOnlineRoom);
  $("copyRoomBtn")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("onlineRoomCode")?.textContent || "");
      toast("Room code copied.");
    } catch {
      toast("Copy failed. Select the code and copy it manually.");
    }
  });

    /* ================= AUTH STATUS & STARTUP ================= */
  $("closeAuthBtn")?.addEventListener("click", () => $("authSection")?.classList.add("hidden"));
  $("authSection")?.addEventListener("click", e => { if (e.target === $("authSection")) $("authSection").classList.add("hidden"); });

      async function refreshAccountStatus() {
    if (!db) return;
    try {
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      const user = data.session?.user;
      const isLoggedIn = Boolean(user && !user.is_anonymous);

      $("createRoomBtn")?.toggleAttribute("disabled", !isLoggedIn);
      $("joinRoomBtn")?.toggleAttribute("disabled", !isLoggedIn);

      if (isLoggedIn) {
        setText("accountStatus", user.user_metadata?.display_name || user.email || "Logged in");
        setText("onlineStatus", "Ready to create or join an online game.");
        $("loginBtn")?.setAttribute("hidden", "");
        $("signupBtn")?.setAttribute("hidden", "");
        $("logoutBtn")?.removeAttribute("hidden");
      } else {
        const savedGuest = localStorage.getItem("chessArenaGuestName");
        setText("accountStatus", savedGuest ? "Guest: " + savedGuest : "Guest player");
        setText("onlineStatus", "Log in or create an account to play online.");
        $("loginBtn")?.removeAttribute("hidden");
        $("signupBtn")?.removeAttribute("hidden");
        $("logoutBtn")?.setAttribute("hidden", "");
      }
    } catch (err) {
      console.warn("Account status error:", err);
    }
  }


  if (db) db.auth.onAuthStateChange(() => refreshAccountStatus());

  renderProfile();
  renderLessons();
  loadPuzzle();
  renderPuzzleStats();
  refreshAccountStatus();
  setupStockfish();
  newGame();
})();
