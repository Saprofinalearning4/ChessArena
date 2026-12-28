
/* ==========================================================
   CHESS ARENA - COMPLETE CORRECTED GAME SCRIPT
   chess.js 0.10.3
   Supabase JS v2
   Chart.js
   Stockfish 19 Lite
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
    wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
    bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟"
  };

  const AI_LEVELS = {
    beginner:     {skill:0, depth:2},
    easy:         {skill:3, depth:4},
    intermediate: {skill:7, depth:7},
    hard:         {skill:15, depth:12},
    expert:       {skill:18, depth:16},
    maximum:      {skill:20, depth:20}
  };

  const defaultProfile = {
    rating:1200,
    bestRating:1200,
    games:0,
    wins:0,
    draws:0,
    losses:0,
    puzzlesSolved:0,
    puzzleAttempts:0,
    puzzlePoints:0,
    lessons:[],
    ratingHistory:[1200],
    recentGames:[]
  };

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return saved ? {...defaultProfile,...saved} : {...defaultProfile};
    } catch {
      return {...defaultProfile};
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

  /* ==========================================================
     GENERAL HELPERS
  ========================================================== */

  function setText(id,value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  function toast(message) {
    const element = $("toast");
    if (!element) {
      console.log(message);
      return;
    }

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      element.classList.remove("show");
    },2800);
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g,char => ({
      "&":"&amp;",
      "<":"&lt;",
      ">":"&gt;",
      '"':"&quot;",
      "'":"&#39;"
    })[char]);
  }

  function saveProfile() {
    try {
      localStorage.setItem(STORAGE_KEY,JSON.stringify(profile));
    } catch(error) {
      console.error("Could not save player progress:",error);
    }
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";

    const value = Math.ceil(seconds);
    const minutes = Math.floor(value/60);
    const remaining = value%60;

    return minutes+":"+String(remaining).padStart(2,"0");
  }

  function downloadText(filename,content) {
    const blob = new Blob([content],{type:"text/plain"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  function showPage(pageName) {
    document.querySelectorAll(".page").forEach(page => {
      page.classList.toggle("active",page.id===pageName);
    });

    document.querySelectorAll(".nav-link").forEach(button => {
      button.classList.toggle("active",button.dataset.page===pageName);
    });

    $("mainNav")?.classList.remove("open");

    if (pageName==="progress") renderProfile();
    if (pageName==="learn") renderLessons();
    if (pageName==="puzzles") renderPuzzleStats();
  }

  document.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click",() => showPage(button.dataset.page));
  });

  $("menuToggle")?.addEventListener("click",() => {
    $("mainNav")?.classList.toggle("open");
  });

  /* ==========================================================
     PLAYER PROFILE AND PROGRESS
  ========================================================== */

  function recordGame(result,mode) {
    if (gameRecorded) return;

    gameRecorded = true;
    profile.games++;

    if (result==="win") {
      profile.wins++;
      profile.rating += 10;
    } else if (result==="loss") {
      profile.losses++;
      profile.rating = Math.max(100,profile.rating-8);
    } else {
      profile.draws++;
      profile.rating += 2;
    }

    profile.bestRating = Math.max(profile.bestRating,profile.rating);

    profile.ratingHistory.push(profile.rating);
    profile.ratingHistory = profile.ratingHistory.slice(-30);

    profile.recentGames.unshift({
      result,
      mode,
      date:new Date().toLocaleDateString(),
      pgn:game.pgn()
    });

    profile.recentGames = profile.recentGames.slice(0,10);

    saveProfile();
    renderProfile();
  }

  function renderProfile() {
    const values = {
      homeRating:profile.rating,
      homeGames:profile.games,
      homePuzzles:profile.puzzlesSolved,
      homeLessons:profile.lessons.length,

      profileRating:profile.rating,
      profileGames:profile.games,
      profileWins:profile.wins,
      profileDraws:profile.draws,
      profileLosses:profile.losses,
      profileBestRating:profile.bestRating,
      profileLessons:profile.lessons.length,
      profilePuzzles:profile.puzzlesSolved
    };

    Object.entries(values).forEach(([id,value]) => {
      setText(id,value);
    });

    const recent = $("recentGames");

    if (recent) {
      recent.innerHTML = profile.recentGames.length
        ? profile.recentGames.map(item => `
          <div class="move-row">
            <span>${escapeHtml(item.date)}</span>
            <span>${escapeHtml(item.mode)}</span>
            <strong>${escapeHtml(item.result)}</strong>
          </div>
        `).join("")
        : "No games recorded yet.";
    }

    const canvas = $("ratingChart");

    if (canvas && window.Chart) {
      if (window.chessRatingChart) {
        window.chessRatingChart.destroy();
      }

      window.chessRatingChart = new Chart(canvas,{
        type:"line",
        data:{
          labels:profile.ratingHistory.map((_,i)=>"Game "+(i+1)),
          datasets:[{
            label:"Player rating",
            data:profile.ratingHistory,
            borderColor:"#81b64c",
            backgroundColor:"rgba(129,182,76,.15)",
            fill:true,
            tension:.25
          }]
        },
        options:{
          responsive:true,
          plugins:{
            legend:{labels:{color:"#eee"}}
          },
          scales:{
            x:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            },
            y:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            }
          }
        }
      });
    }

    if ($("chartEmptyMessage")) {
      $("chartEmptyMessage").classList.toggle("hidden",profile.games>0);
    }
  }

  /* ==========================================================
     TIME CONTROL SETTINGS
  ========================================================== */

  function parseTimeSelection(selectId,minutesId,incrementId) {
    const select = $(selectId);

    if (!select) {
      return {seconds:600,increment:0};
    }

    if (select.value==="custom") {
      const minutes = Number($(minutesId)?.value);
      const increment = Number($(incrementId)?.value);

      if (!Number.isInteger(minutes) || minutes<1 || minutes>180) {
        throw new Error("Choose between 1 and 180 minutes.");
      }

      if (!Number.isInteger(increment) || increment<0 || increment>60) {
        throw new Error("Increment must be between 0 and 60 seconds.");
      }

      return {
        seconds:minutes*60,
        increment
      };
    }

    const [seconds,increment] = select.value.split("|").map(Number);

    if (!Number.isFinite(seconds) || !Number.isFinite(increment)) {
      throw new Error("Invalid time control.");
    }

    return {seconds,increment};
  }

  $("timeControl")?.addEventListener("change",() => {
    $("customTimeGroup")?.classList.toggle(
      "hidden",
      $("timeControl").value!=="custom"
    );
  });

  $("onlineTimeControl")?.addEventListener("change",() => {
    $("onlineCustomTimeGroup")?.classList.toggle(
      "hidden",
      $("onlineTimeControl").value!=="custom"
    );
  });

  /* ==========================================================
     OFFLINE CHESS BOARD
  ========================================================== */

  function renderBoard() {
    const board = $("chessboard");
    if (!board) return;

    const matrix = game.board();

    board.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (boardFlipped) {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(row => {
      cols.forEach(col => {
        const squareName = "abcdefgh"[col]+(8-row);
        const piece = matrix[row][col];

        const button = document.createElement("button");

        button.type = "button";
        button.className = "square "+((row+col)%2===0?"light":"dark");
        button.dataset.square = squareName;
        button.setAttribute("aria-label",squareName);

        if (selectedSquare===squareName) {
          button.classList.add("selected");
        }

        if (lastMove && (
          lastMove.from===squareName ||
          lastMove.to===squareName
        )) {
          button.classList.add("last-move");
        }

        if (legalTargets.includes(squareName)) {
          button.classList.add("legal");

          if (piece) button.classList.add("capture");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w" ? "piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          handleSquareClick(squareName);
        });

        board.appendChild(button);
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

    for (let i=0;i<history.length;i+=2) {
      html += `
        <div class="move-row">
          <span>${Math.floor(i/2)+1}.</span>
          <span>${escapeHtml(history[i]||"")}</span>
          <span>${escapeHtml(history[i+1]||"")}</span>
        </div>
      `;
    }

    target.innerHTML = html;
  }

  function renderCapturedPieces() {
    const history = game.history({verbose:true});

    const white = [];
    const black = [];

    history.forEach(move => {
      if (!move.captured) return;

      const capturedColor = move.color==="w" ? "b":"w";
      const symbol = PIECES[capturedColor+move.captured];

      if (move.color==="w") white.push(symbol);
      else black.push(symbol);
    });

    setText("whiteCaptured",white.join(" ")||"—");
    setText("blackCaptured",black.join(" ")||"—");
  }

  function selectSquare(square) {
    selectedSquare = square;

    legalTargets = game.moves({
      square,
      verbose:true
    }).map(move => move.to);

    renderBoard();
  }

  function handleSquareClick(square) {
    if (gameFinished || paused || aiThinking) return;

    if (gameMode==="ai" && game.turn()!==playerColor) return;

    const piece = game.get(square);

    if (!selectedSquare) {
      if (piece && piece.color===game.turn()) {
        selectSquare(square);
      }
      return;
    }

    if (piece && piece.color===game.turn()) {
      selectSquare(square);
      return;
    }

    const choices = game.moves({
      square:selectedSquare,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      selectedSquare = null;
      legalTargets = [];
      renderBoard();
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt(
        "Promote your pawn to queen, rook, bishop or knight? Enter q, r, b or n.",
        "q"
      );

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion choice.");
        return;
      }
    }

    makeLocalMove({
      from:selectedSquare,
      to:square,
      promotion
    });
  }

  /* ==========================================================
     OFFLINE GAME CLOCK
  ========================================================== */

  function updateClocks() {
    setText("whiteClock",formatTime(whiteTime));
    setText("blackClock",formatTime(blackTime));
  }

  function stopClock() {
    clearInterval(clockInterval);
    clockInterval = null;
    clockRunning = false;
  }

  function startClock() {
    if (
      initialSeconds===0 ||
      gameFinished ||
      paused ||
      clockRunning
    ) return;

    clockRunning = true;

    let previous = Date.now();

    clockInterval = setInterval(() => {
      if (paused || gameFinished) return;

      const now = Date.now();
      const elapsed = (now-previous)/1000;

      previous = now;

      if (game.turn()==="w") {
        whiteTime -= elapsed;
      } else {
        blackTime -= elapsed;
      }

      updateClocks();

      if (whiteTime<=0) {
        whiteTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("w");
      } else if (blackTime<=0) {
        blackTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("b");
      }
    },200);
  }

  function resetClocks() {
    stopClock();

    whiteTime = initialSeconds;
    blackTime = initialSeconds;

    paused = false;

    updateClocks();
    setText("pauseGameBtn","Pause");
  }

  function finishByTimeout(flaggedColor) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    const winner = flaggedColor==="w" ? "b":"w";

    let result;

    if (gameMode==="ai") {
      result = winner===playerColor ? "win":"loss";
    } else {
      result = winner==="w" ? "win":"loss";
    }

    setText(
      "gameStatus",
      (flaggedColor==="w"?"White":"Black")+" ran out of time."
    );

    recordGame(result,gameMode);
    renderBoard();
  }

  /* ==========================================================
     OFFLINE GAME MANAGEMENT
  ========================================================== */

  function saveSnapshot() {
    localSnapshots.push({
      fen:game.fen(),
      whiteTime,
      blackTime,
      lastMove:lastMove ? {...lastMove}:null
    });

    if (localSnapshots.length>200) {
      localSnapshots.shift();
    }
  }

  function makeLocalMove(move) {
    if (gameFinished || paused) return;

    saveSnapshot();

    let played;

    try {
      played = game.move(move);
    } catch {
      played = null;
    }

    if (!played) {
      localSnapshots.pop();
      toast("Illegal move.");
      return;
    }

    lastMove = {
      from:played.from,
      to:played.to
    };

    selectedSquare = null;
    legalTargets = [];

    if (initialSeconds>0) {
      if (played.color==="w") {
        whiteTime += incrementSeconds;
      } else {
        blackTime += incrementSeconds;
      }
    }

    if (!clockRunning) startClock();

    renderBoard();
    updateGameStatus();

    if (game.game_over()) {
      finishFromPosition();
      return;
    }

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  }

  function updateGameStatus() {
    if (game.in_checkmate()) {
      setText(
        "gameStatus",
        "Checkmate! "+(game.turn()==="w"?"Black":"White")+" wins."
      );
      return;
    }

    if (game.in_stalemate()) {
      setText("gameStatus","Draw by stalemate.");
      return;
    }

    if (game.in_draw()) {
      setText("gameStatus","The game is a draw.");
      return;
    }

    const side = game.turn()==="w" ? "White":"Black";

    setText(
      "gameStatus",
      side+" to move"+(game.in_check()?" — Check!":"")
    );
  }

  function finishFromPosition() {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    let result = "draw";

    if (game.in_checkmate()) {
      const winner = game.turn()==="w" ? "b":"w";

      if (gameMode==="ai") {
        result = winner===playerColor ? "win":"loss";
      } else {
        result = winner==="w" ? "win":"loss";
      }
    }

    recordGame(result,gameMode);
    updateGameStatus();
    toast("Game finished.");
  }

  function finishLocalGame(result,message) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    searchId++;
    stockfish?.postMessage("stop");
    aiThinking = false;

    setText("gameStatus",message);

    recordGame(result,gameMode);
    renderBoard();
  }

  function applyGameSettings() {
    const newMode = $("gameMode")?.value || "ai";
    const newColor = $("playerColor")?.value || "w";
    const newDifficulty = $("aiDifficulty")?.value || "intermediate";

    let time;

    try {
      time = parseTimeSelection(
        "timeControl",
        "customMinutes",
        "customIncrement"
      );
    } catch(error) {
      toast(error.message);
      return false;
    }

    gameMode = newMode;
    playerColor = newColor;
    aiDifficulty = newDifficulty;

    initialSeconds = time.seconds;
    incrementSeconds = time.increment;

    $("aiDifficulty")?.toggleAttribute("disabled",gameMode==="local");

    setText("opponentName",gameMode==="ai"?"Computer":"Player 2");
    setText(
      "opponentDescription",
      gameMode==="ai"?aiDifficulty+" difficulty":"Local opponent"
    );

    setText("playerName",gameMode==="ai"?"You":"Player 1");
    setText(
      "playerDescription",
      gameMode==="ai"?(playerColor==="w"?"White":"Black"):"Local game"
    );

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

    boardFlipped = gameMode==="ai" && playerColor==="b";

    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && playerColor==="b") {
      requestAIMove();
    }
  }

  $("newGameBtn")?.addEventListener("click",newGame);
  $("applySettingsBtn")?.addEventListener("click",newGame);

  $("pauseGameBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    paused = !paused;

    setText("pauseGameBtn",paused?"Resume":"Pause");

    if (paused) {
      stopClock();

      searchId++;
      activeSearchId = searchId;

      stockfish?.postMessage("stop");
      aiThinking = false;

      setText("gameStatus","Game paused.");
    } else {
      startClock();
      updateGameStatus();

      if (gameMode==="ai" && game.turn()!==playerColor) {
        requestAIMove();
      }
    }
  });

  $("undoBtn")?.addEventListener("click",() => {
    if (!localSnapshots.length) {
      toast("There are no moves to undo.");
      return;
    }

    searchId++;
    activeSearchId = searchId;

    stockfish?.postMessage("stop");
    aiThinking = false;

    stopClock();

    const snapshot = localSnapshots.pop();

    game.load(snapshot.fen);

    whiteTime = snapshot.whiteTime;
    blackTime = snapshot.blackTime;
    lastMove = snapshot.lastMove;

    if (gameMode==="ai" && localSnapshots.length>0) {
      const previous = localSnapshots.pop();

      game.load(previous.fen);

      whiteTime = previous.whiteTime;
      blackTime = previous.blackTime;
      lastMove = previous.lastMove;
    }

    gameFinished = false;
    gameRecorded = false;
    paused = false;

    selectedSquare = null;
    legalTargets = [];

    updateClocks();
    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  });

  $("flipBoardBtn")?.addEventListener("click",() => {
    boardFlipped = !boardFlipped;
    renderBoard();
  });

  $("resignBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    if (!confirm("Are you sure you want to resign?")) return;

    let result = "loss";

    if (gameMode==="local") {
      result = game.turn()==="w" ? "loss":"win";
    }

    finishLocalGame(result,"You resigned. Game over.");
  });

  $("downloadPgnBtn")?.addEventListener("click",() => {
    const pgn = game.pgn();

    if (!pgn) {
      toast("There are no moves to download.");
      return;
    }

    downloadText("chess-arena-game.pgn",pgn);
  });

  /* ==========================================================
     STOCKFISH ENGINE
  ========================================================== */

  function setupStockfish() {
    try {
      stockfish = new Worker("./stockfish-19-lite-single.js");

      stockfish.onmessage = event => {
        const message = typeof event.data==="string" ? event.data:"";

        if (message==="uciok") {
          stockfish.postMessage("isready");
          return;
        }

        if (message==="readyok") {
          stockfishReady = true;
          console.log("Stockfish engine ready.");
          return;
        }

        if (message.startsWith("bestmove")) {
          const responseSearchId = activeSearchId;

          if (responseSearchId!==searchId) return;
          if (!aiThinking || gameFinished || paused) return;

          const best = message.split(/\s+/)[1];

          aiThinking = false;

          if (!best || best==="(none)") return;
          if (game.turn()===playerColor) return;

          const move = {
            from:best.slice(0,2),
            to:best.slice(2,4),
            promotion:best[4]||"q"
          };

          makeLocalMove(move);
        }
      };

      stockfish.onerror = error => {
        console.error("Stockfish error:",error);
        stockfishReady = false;
        aiThinking = false;
        toast("Computer engine failed to load.");
      };

      stockfish.postMessage("uci");

    } catch(error) {
      console.error("Could not start Stockfish:",error);
      toast("Stockfish file could not be loaded.");
    }
  }

  function requestAIMove() {
    if (
      gameFinished ||
      paused ||
      game.turn()===playerColor ||
      aiThinking
    ) return;

    if (!stockfish || !stockfishReady) {
      toast("Computer engine is still loading.");
      return;
    }

    aiThinking = true;

    searchId++;
    activeSearchId = searchId;

    const level = AI_LEVELS[aiDifficulty] || AI_LEVELS.intermediate;

    stockfish.postMessage("stop");
    stockfish.postMessage("ucinewgame");

    stockfish.postMessage(
      "setoption name Skill Level value "+level.skill
    );

    stockfish.postMessage("position fen "+game.fen());
    stockfish.postMessage("go depth "+level.depth);

    setText("gameStatus","Computer is thinking...");
  }

  /* ==========================================================
     CHESS LESSONS
  ========================================================== */

  const lessons = [
    {
      title:"The Chessboard",
      description:"Understand the 64 squares, files and ranks.",
      content:"A chessboard has 64 squares arranged in eight files and eight ranks. Each player starts with sixteen pieces. Always place the board so that each player has a light square in the right-hand corner."
    },
    {
      title:"How the Pieces Move",
      description:"Learn how every chess piece moves.",
      content:"Pawns move forward and capture diagonally. Rooks move horizontally and vertically. Bishops move diagonally. Knights jump in an L shape. Queens combine rook and bishop movement. Kings move one square in any direction."
    },
    {
      title:"The Opening",
      description:"Develop your pieces and control the centre.",
      content:"Try to control the central squares, develop your knights and bishops, and castle early. Avoid moving the same piece repeatedly without a good reason."
    },
    {
      title:"King Safety",
      description:"Understand check, checkmate and castling.",
      content:"Check means your king is under attack. You must escape check, capture the attacking piece or block the attack. Castling helps protect your king and connect your rooks."
    },
    {
      title:"Basic Tactics",
      description:"Discover forks, pins and skewers.",
      content:"A fork attacks two or more enemy pieces. A pin restricts a piece because moving it would expose a more valuable piece. A skewer attacks a valuable piece and exposes another piece behind it."
    },
    {
      title:"Checkmate Patterns",
      description:"Learn common ways to finish a game.",
      content:"Checkmate occurs when the king is in check and has no legal escape. Coordinate your pieces, restrict the opposing king and look for forcing moves."
    },
    {
      title:"Endgame Basics",
      description:"Improve your play when fewer pieces remain.",
      content:"In endgames, activate your king, support passed pawns and learn basic king-and-pawn endings. Every tempo can matter."
    },
    {
      title:"Think Like a Player",
      description:"Build a strong thinking routine.",
      content:"Before every move, ask: What is my opponent threatening? Are my pieces safe? Can I improve my worst-placed piece? Is there a forcing check, capture or threat?"
    }
  ];

  let currentLesson = 0;

  function renderLessons() {
    const grid = $("lessonGrid");
    if (!grid) return;

    grid.innerHTML = lessons.map((lesson,index) => {
      const completed = profile.lessons.includes(index);

      return `
        <article class="lesson-card ${completed?"completed":""}">
          <span class="eyebrow">LESSON ${index+1}</span>
          <h3>${escapeHtml(lesson.title)}</h3>
          <p>${escapeHtml(lesson.description)}</p>
          <button class="btn ${completed?"btn-secondary":""}" data-lesson="${index}">
            ${completed?"Review lesson":"Start lesson"}
          </button>
        </article>
      `;
    }).join("");

    grid.querySelectorAll("[data-lesson]").forEach(button => {
      button.addEventListener("click",() => {
        openLesson(Number(button.dataset.lesson));
      });
    });

    const count = profile.lessons.length;

    setText("lessonProgressText",count+" of "+lessons.length+" lessons completed");

    if ($("lessonProgressBar")) {
      $("lessonProgressBar").style.width =
        (count/lessons.length*100)+"%";
    }
  }

  function openLesson(index) {
    const lesson = lessons[index];
    if (!lesson) return;

    currentLesson = index;

    setText("lessonTitle",lesson.title);

    if ($("lessonContent")) {
      $("lessonContent").innerHTML =
        "<p>"+escapeHtml(lesson.description)+"</p>"+
        "<p>"+escapeHtml(lesson.content)+"</p>";
    }

    $("lessonViewer")?.classList.remove("hidden");
    $("lessonGrid")?.classList.add("hidden");

    $("completeLessonBtn")?.classList.toggle(
      "hidden",
      profile.lessons.includes(index)
    );
  }

  $("closeLessonBtn")?.addEventListener("click",() => {
    $("lessonViewer")?.classList.add("hidden");
    $("lessonGrid")?.classList.remove("hidden");
  });

  $("completeLessonBtn")?.addEventListener("click",() => {
    if (!profile.lessons.includes(currentLesson)) {
      profile.lessons.push(currentLesson);

      saveProfile();
      renderLessons();
      renderProfile();

      toast("Lesson completed!");
    }

    $("completeLessonBtn")?.classList.add("hidden");
  });

  /* ==========================================================
     CHESS PUZZLES
  ========================================================== */

  const puzzles = [
    {
      title:"Control the centre",
      difficulty:"BEGINNER",
      description:"White to move. Play a strong central pawn move.",
      fen:START_FEN,
      solution:["e2e4"],
      hint:"Move the king's pawn two squares forward."
    },
    {
      title:"Build your centre",
      difficulty:"BEGINNER",
      description:"White to move. Advance the queen's pawn.",
      fen:START_FEN,
      solution:["d2d4"],
      hint:"Move the pawn in front of your queen two squares."
    },
    {
      title:"Develop a knight",
      difficulty:"BEGINNER",
      description:"White to move. Develop a knight toward the centre.",
      fen:START_FEN,
      solution:["g1f3"],
      hint:"Move the knight toward the e5 and d4 squares."
    }
  ];

  let puzzleIndex = 0;
  let puzzleGame = null;
  let puzzleSelected = null;
  let puzzleSolved = false;

  function loadPuzzle() {
    const puzzle = puzzles[puzzleIndex];

    puzzleGame = new Chess(puzzle.fen);
    puzzleSelected = null;
    puzzleSolved = false;

    setText("puzzleTitle",puzzle.title);
    setText("puzzleDifficulty",puzzle.difficulty);
    setText("puzzleDescription",puzzle.description);
    setText("puzzleNumber",puzzleIndex+1);
    setText("puzzleFeedback","Choose a piece and make your move.");

    renderPuzzleBoard();
  }

  function renderPuzzleBoard() {
    const target = $("puzzleBoard");
    if (!target || !puzzleGame) return;

    target.innerHTML = "";

    const matrix = puzzleGame.board();

    matrix.forEach((row,r) => {
      row.forEach((piece,c) => {
        const square = "abcdefgh"[c]+(8-r);

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        if (puzzleSelected===square) {
          button.classList.add("selected");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => puzzleClick(square));

        target.appendChild(button);
      });
    });
  }

  function puzzleClick(square) {
    if (puzzleSolved) return;

    const piece = puzzleGame.get(square);

    if (!puzzleSelected) {
      if (piece && piece.color===puzzleGame.turn()) {
        puzzleSelected = square;
        renderPuzzleBoard();
      }
      return;
    }

    if (piece && piece.color===puzzleGame.turn()) {
      puzzleSelected = square;
      renderPuzzleBoard();
      return;
    }

    const possible = puzzleGame.moves({
      square:puzzleSelected,
      verbose:true
    }).find(move => move.to===square);

    if (!possible) {
      puzzleSelected = null;
      renderPuzzleBoard();
      return;
    }

    const uci = possible.from+possible.to+(possible.promotion||"");

    profile.puzzleAttempts++;

    if (puzzles[puzzleIndex].solution.includes(uci)) {
      puzzleGame.move({
        from:possible.from,
        to:possible.to,
        promotion:possible.promotion||"q"
      });

      puzzleSolved = true;

      profile.puzzlesSolved++;
      profile.puzzlePoints += 10;

      setText("puzzleFeedback","Correct! Excellent work. +10 points.");

      saveProfile();
      renderPuzzleStats();
      renderProfile();
    } else {
      setText("puzzleFeedback","Not quite. Try again or use the hint.");
    }

    puzzleSelected = null;
    renderPuzzleBoard();
  }

  function renderPuzzleStats() {
    setText("puzzlesSolvedCount",profile.puzzlesSolved);
    setText("puzzlesAttemptCount",profile.puzzleAttempts);
    setText("puzzlesPoints",profile.puzzlePoints);
  }

  $("puzzleHintBtn")?.addEventListener("click",() => {
    if (!puzzles[puzzleIndex]) return;

    setText(
      "puzzleFeedback",
      "Hint: "+puzzles[puzzleIndex].hint
    );
  });

  $("nextPuzzleBtn")?.addEventListener("click",() => {
    puzzleIndex = (puzzleIndex+1)%puzzles.length;
    loadPuzzle();
  });

  /* ==========================================================
     SUPABASE ONLINE MULTIPLAYER
  ========================================================== */

  function onlineMessage(message) {
    setText("onlineStatus",message);
  }

  async function getLoggedInUser() {
    if (!db) {
      throw new Error("Supabase is not connected. Check supabase.js.");
    }

    const {data,error} = await db.auth.getUser();

    if (error) throw error;

    if (!data.user) {
      throw new Error("Please log in before playing online.");
    }

    return data.user;
  }

  function makeRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let code = "";

    for (let i=0;i<6;i++) {
      code += chars[Math.floor(Math.random()*chars.length)];
    }

    return code;
  }

  function getOnlineTime() {
    return parseTimeSelection(
      "onlineTimeControl",
      "onlineCustomMinutes",
      "onlineCustomIncrement"
    );
  }

  async function createOnlineRoom() {
    try {
      const user = await getLoggedInUser();
      const time = getOnlineTime();

      onlineMessage("Creating your room...");

      let created = null;
      let lastError = null;

      for (let attempt=0;attempt<5;attempt++) {
        const roomCode = makeRoomCode();

        const {data,error} = await db
          .from("live_games")
          .insert({
            room_code:roomCode,
            white_player:user.id,
            black_player:null,
            fen:START_FEN,
            pgn:"",
            status:"waiting",
            turn:"w",
            time_control:time.seconds,
            white_time:time.seconds,
            black_time:time.seconds,
            increment_seconds:time.increment,
            last_move_at:null
          })
          .select()
          .single();

        if (!error) {
          created = data;
          break;
        }

        lastError = error;

        if (error.code!=="23505") break;
      }

      if (!created) {
        throw lastError || new Error("Could not create room.");
      }

      onlineColor = "w";

      setText("onlineRoomCode",created.room_code);
      $("createdRoomArea")?.classList.remove("hidden");

      await enterOnlineGame(created);

      onlineMessage("Room created. Share the code with your opponent.");
      toast("Online room created.");

    } catch(error) {
      console.error("Create room error:",error);
      onlineMessage(error.message || "Could not create room.");
    }
  }

  async function joinOnlineRoom() {
    try {
      await getLoggedInUser();

      const code = $("roomCodeInput")?.value.trim().toUpperCase();

      if (!code || code.length<4) {
        throw new Error("Enter a valid room code.");
      }

      onlineMessage("Joining room...");

      const {data,error} = await db.rpc("join_chess_room",{
        p_room_code:code
      });

      if (error) throw error;

      const joined = Array.isArray(data) ? data[0]:data;

      if (!joined) {
        throw new Error("The room could not be found.");
      }

      onlineColor = "b";

      await enterOnlineGame(joined);

      onlineMessage("You joined the online game.");
      toast("Room joined successfully.");

    } catch(error) {
      console.error("Join room error:",error);
      onlineMessage(error.message || "Could not join room.");
    }
  }

  async function enterOnlineGame(row) {
    onlineGame = row;

    $("onlineLobby")?.classList.add("hidden");
    $("onlineGameArea")?.classList.remove("hidden");

    setText("onlineGameCode",row.room_code);
    setText("onlinePlayerColor",onlineColor==="w"?"White":"Black");

    setText("onlineWhitePlayer","White player");
    setText(
      "onlineBlackPlayer",
      row.black_player ? "Black player":"Waiting for Black..."
    );

    renderOnlineBoard();
    updateOnlineClocks();

    subscribeToOnlineGame(row.id);
    startOnlineClock();
  }

  function renderOnlineBoard() {
    if (!onlineGame) return;

    const target = $("onlineBoard");
    if (!target) return;

    let chess;

    try {
      chess = new Chess(onlineGame.fen || START_FEN);
    } catch(error) {
      console.error("Invalid online FEN:",error);
      return;
    }

    const matrix = chess.board();

    target.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (onlineColor==="b") {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(r => {
      cols.forEach(c => {
        const square = "abcdefgh"[c]+(8-r);
        const piece = matrix[r][c];

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        button.dataset.square = square;

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          onlineSquareClick(square);
        });

        target.appendChild(button);
      });
    });

    const moves = chess.history();

    setText(
      "onlineMoveHistory",
      moves.length ? moves.join(" · "):"No moves yet."
    );

    setText(
      "onlineTurn",
      chess.turn()==="w"?"White to move":"Black to move"
    );

    if (onlineGame.status==="waiting") {
      setText("onlineGameStatus","Waiting for opponent.");
    } else if (onlineGame.status==="finished") {
      setText("onlineGameStatus","Game finished. Result: "+(onlineGame.result||"Draw"));
    } else if (chess.in_checkmate()) {
      setText("onlineGameStatus","Checkmate!");
    } else if (chess.in_draw()) {
      setText("onlineGameStatus","Game drawn.");
    } else {
      setText(
        "onlineGameStatus",
        chess.turn()==="w"?"White to move":"Black to move"
      );
    }

    setText(
      "onlineBlackPlayer",
      onlineGame.black_player ? "Black player":"Waiting for Black..."
    );
  }

  function onlineSquareClick(square) {
    if (!onlineGame || onlineGame.status!=="active" || onlineBusy) return;

    if (onlineGame.turn!==onlineColor) {
      toast("It is your opponent's turn.");
      return;
    }

    const chess = new Chess(onlineGame.fen);
    const piece = chess.get(square);

    if (!onlineSelected) {
      if (piece && piece.color===onlineColor) {
        onlineSelected = square;
      }
      return;
    }

    if (piece && piece.color===onlineColor) {
      onlineSelected = square;
      return;
    }

    const choices = chess.moves({
      square:onlineSelected,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      onlineSelected = null;
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt("Promote to q, r, b or n?","q");

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion.");
        return;
      }
    }

    submitOnlineMove(chess,{
      from:onlineSelected,
      to:square,
      promotion
    });
  }

  async function submitOnlineMove(chess,move) {
    if (onlineBusy) return;

    onlineBusy = true;

    const previous = {...onlineGame};

    try {
      const played = chess.move(move);

      if (!played) {
        throw new Error("Illegal move.");
      }

      const elapsed = onlineGame.last_move_at
        ? Math.max(
            0,
            (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
          )
        : 0;

      let whiteRemaining = Number(onlineGame.white_time);
      let blackRemaining = Number(onlineGame.black_time);

      if (onlineColor==="w") {
        whiteRemaining = Math.max(0,whiteRemaining-elapsed)+Number(onlineGame.increment_seconds);
      } else {
        blackRemaining = Math.max(0,blackRemaining-elapsed)+Number(onlineGame.increment_seconds);
      }

      if (
        (onlineColor==="w" && whiteRemaining<=0) ||
        (onlineColor==="b" && blackRemaining<=0)
      ) {
        throw new Error("Your clock has expired.");
      }

      let status = "active";
      let result = null;

      if (chess.game_over()) {
        status = "finished";

        if (chess.in_checkmate()) {
          result = onlineColor==="w" ? "1-0":"0-1";
        } else {
          result = "1/2-1/2";
        }
      }

      const update = {
        fen:chess.fen(),
        pgn:chess.pgn(),
        turn:chess.turn(),
        white_time:Math.floor(whiteRemaining),
        black_time:Math.floor(blackRemaining),
        last_move_at:new Date().toISOString(),
        status,
        result,
        updated_at:new Date().toISOString()
      };

      const {data,error} = await db
        .from("live_games")
        .update(update)
        .eq("id",onlineGame.id)
        .eq("turn",previous.turn)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      if (!data) {
        throw new Error("Move was not accepted. Refresh the game.");
      }

      onlineGame = data;
      onlineSelected = null;

      renderOnlineBoard();
      updateOnlineClocks();

    } catch(error) {
      console.error("Online move error:",error);

      onlineGame = previous;
      onlineSelected = null;

      renderOnlineBoard();

      toast(error.message || "Could not send your move.");

    } finally {
      onlineBusy = false;
    }
  }

  function subscribeToOnlineGame(gameId) {
    if (!db) return;

    if (onlineChannel) {
      db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineChannel = db.channel("chess-room-"+gameId)
      .on(
        "postgres_changes",
        {
          event:"UPDATE",
          schema:"public",
          table:"live_games",
          filter:"id=eq."+gameId
        },
        payload => {
          if (!payload.new) return;

          onlineGame = payload.new;
          onlineSelected = null;

          renderOnlineBoard();
          updateOnlineClocks();
        }
      )
      .subscribe(status => {
        if (status==="SUBSCRIBED") {
          console.log("Online chess realtime connected.");
        }
      });
  }

  function updateOnlineClocks() {
    if (!onlineGame) return;

    let white = Number(onlineGame.white_time);
    let black = Number(onlineGame.black_time);

    if (onlineGame.status==="active" && onlineGame.last_move_at) {
      const elapsed = Math.max(
        0,
        (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
      );

      if (onlineGame.turn==="w") {
        white = Math.max(0,white-elapsed);
      } else {
        black = Math.max(0,black-elapsed);
      }
    }

    setText("onlineWhiteClock",formatTime(white));
    setText("onlineBlackClock",formatTime(black));
  }

  function startOnlineClock() {
    clearInterval(onlineClockInterval);

    onlineClockInterval = setInterval(() => {
      updateOnlineClocks();
    },500);
  }

  async function resignOnlineGame() {
    if (!onlineGame || onlineGame.status!=="active") return;

    if (!confirm("Are you sure you want to resign?")) return;

    const result = onlineColor==="w" ? "0-1":"1-0";

    try {
      const {data,error} = await db
        .from("live_games")
        .update({
          status:"finished",
          result,
          updated_at:new Date().toISOString()
        })
        .eq("id",onlineGame.id)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      onlineGame = data;

      renderOnlineBoard();

      setText("onlineGameStatus","You resigned.");

    } catch(error) {
      toast(error.message || "Could not resign.");
    }
  }

  async function leaveOnlineRoom() {
    clearInterval(onlineClockInterval);
    onlineClockInterval = null;

    if (onlineChannel && db) {
      await db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineGame = null;
    onlineColor = null;
    onlineSelected = null;
    onlineBusy = false;

    $("onlineGameArea")?.classList.add("hidden");
    $("onlineLobby")?.classList.remove("hidden");
    $("createdRoomArea")?.classList.add("hidden");

    onlineMessage("You left the online game.");
  }

  $("createRoomBtn")?.addEventListener("click",createOnlineRoom);
  $("joinRoomBtn")?.addEventListener("click",joinOnlineRoom);
  $("onlineResignBtn")?.addEventListener("click",resignOnlineGame);
  $("leaveRoomBtn")?.addEventListener("click",leaveOnlineRoom);

  $("copyRoomBtn")?.addEventListener("click",async() => {
    const code = $("onlineRoomCode")?.textContent || "";

    try {
      await navigator.clipboard.writeText(code);
      toast("Room code copied.");
    } catch {
      toast("Copy failed. Select the code and copy it manually.");
    }
  });

  /* ==========================================================
     AUTHENTICATION STATUS
     auth.js handles actual registration and login.
  ========================================================== */

  $("closeAuthBtn")?.addEventListener("click",() => {
    $("authSection")?.classList.add("hidden");
  });

  $("authSection")?.addEventListener("click",event => {
    if (event.target===$("authSection")) {
      $("authSection").classList.add("hidden");
    }
  });

  async function refreshAccountStatus() {
    if (!db) return;

    try {
      const {data,error} = await db.auth.getUser();

      if (error) throw error;

      if (data.user) {
        setText("accountStatus",data.user.email || "Logged in");

        $("loginBtn")?.setAttribute("hidden","");
        $("logoutBtn")?.removeAttribute("hidden");
      } else {
        setText("accountStatus","Guest player");

        $("loginBtn")?.removeAttribute("hidden");
        $("logoutBtn")?.setAttribute("hidden","");
      }
    } catch(error) {
      console.warn("Account status error:",error);
    }
  }

  if (db) {
    db.auth.onAuthStateChange(() => {
      refreshAccountStatus();
    });
  }

  /* ==========================================================
     INITIALIZATION
  ========================================================== */

  function initialize() {
    renderProfile();
    renderLessons();
    renderPuzzleStats();

    loadPuzzle();

    newGame();

    setupStockfish();

    refreshAccountStatus();

    console.log("================================");
    console.log("CHESS ARENA INITIALIZED");
    console.log("Offline chess: Ready");
    console.log("Chess lessons: Ready");
    console.log("Chess puzzles: Ready");
    console.log("Player progress: Ready");
    console.log("Online chess: Supabase dependent");
    console.log("================================");
  }

  initialize();

})();

/* ==========================================================
   CHESS ARENA - COMPLETE CORRECTED GAME SCRIPT
   chess.js 0.10.3
   Supabase JS v2
   Chart.js
   Stockfish 19 Lite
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
    wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
    bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟"
  };

  const AI_LEVELS = {
    beginner:     {skill:0, depth:2},
    easy:         {skill:3, depth:4},
    intermediate: {skill:7, depth:7},
    hard:         {skill:15, depth:12},
    expert:       {skill:18, depth:16},
    maximum:      {skill:20, depth:20}
  };

  const defaultProfile = {
    rating:1200,
    bestRating:1200,
    games:0,
    wins:0,
    draws:0,
    losses:0,
    puzzlesSolved:0,
    puzzleAttempts:0,
    puzzlePoints:0,
    lessons:[],
    ratingHistory:[1200],
    recentGames:[]
  };

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return saved ? {...defaultProfile,...saved} : {...defaultProfile};
    } catch {
      return {...defaultProfile};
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

  /* ==========================================================
     GENERAL HELPERS
  ========================================================== */

  function setText(id,value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  function toast(message) {
    const element = $("toast");
    if (!element) {
      console.log(message);
      return;
    }

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      element.classList.remove("show");
    },2800);
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g,char => ({
      "&":"&amp;",
      "<":"&lt;",
      ">":"&gt;",
      '"':"&quot;",
      "'":"&#39;"
    })[char]);
  }

  function saveProfile() {
    try {
      localStorage.setItem(STORAGE_KEY,JSON.stringify(profile));
    } catch(error) {
      console.error("Could not save player progress:",error);
    }
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";

    const value = Math.ceil(seconds);
    const minutes = Math.floor(value/60);
    const remaining = value%60;

    return minutes+":"+String(remaining).padStart(2,"0");
  }

  function downloadText(filename,content) {
    const blob = new Blob([content],{type:"text/plain"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  function showPage(pageName) {
    document.querySelectorAll(".page").forEach(page => {
      page.classList.toggle("active",page.id===pageName);
    });

    document.querySelectorAll(".nav-link").forEach(button => {
      button.classList.toggle("active",button.dataset.page===pageName);
    });

    $("mainNav")?.classList.remove("open");

    if (pageName==="progress") renderProfile();
    if (pageName==="learn") renderLessons();
    if (pageName==="puzzles") renderPuzzleStats();
  }

  document.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click",() => showPage(button.dataset.page));
  });

  $("menuToggle")?.addEventListener("click",() => {
    $("mainNav")?.classList.toggle("open");
  });

  /* ==========================================================
     PLAYER PROFILE AND PROGRESS
  ========================================================== */

  function recordGame(result,mode) {
    if (gameRecorded) return;

    gameRecorded = true;
    profile.games++;

    if (result==="win") {
      profile.wins++;
      profile.rating += 10;
    } else if (result==="loss") {
      profile.losses++;
      profile.rating = Math.max(100,profile.rating-8);
    } else {
      profile.draws++;
      profile.rating += 2;
    }

    profile.bestRating = Math.max(profile.bestRating,profile.rating);

    profile.ratingHistory.push(profile.rating);
    profile.ratingHistory = profile.ratingHistory.slice(-30);

    profile.recentGames.unshift({
      result,
      mode,
      date:new Date().toLocaleDateString(),
      pgn:game.pgn()
    });

    profile.recentGames = profile.recentGames.slice(0,10);

    saveProfile();
    renderProfile();
  }

  function renderProfile() {
    const values = {
      homeRating:profile.rating,
      homeGames:profile.games,
      homePuzzles:profile.puzzlesSolved,
      homeLessons:profile.lessons.length,

      profileRating:profile.rating,
      profileGames:profile.games,
      profileWins:profile.wins,
      profileDraws:profile.draws,
      profileLosses:profile.losses,
      profileBestRating:profile.bestRating,
      profileLessons:profile.lessons.length,
      profilePuzzles:profile.puzzlesSolved
    };

    Object.entries(values).forEach(([id,value]) => {
      setText(id,value);
    });

    const recent = $("recentGames");

    if (recent) {
      recent.innerHTML = profile.recentGames.length
        ? profile.recentGames.map(item => `
          <div class="move-row">
            <span>${escapeHtml(item.date)}</span>
            <span>${escapeHtml(item.mode)}</span>
            <strong>${escapeHtml(item.result)}</strong>
          </div>
        `).join("")
        : "No games recorded yet.";
    }

    const canvas = $("ratingChart");

    if (canvas && window.Chart) {
      if (window.chessRatingChart) {
        window.chessRatingChart.destroy();
      }

      window.chessRatingChart = new Chart(canvas,{
        type:"line",
        data:{
          labels:profile.ratingHistory.map((_,i)=>"Game "+(i+1)),
          datasets:[{
            label:"Player rating",
            data:profile.ratingHistory,
            borderColor:"#81b64c",
            backgroundColor:"rgba(129,182,76,.15)",
            fill:true,
            tension:.25
          }]
        },
        options:{
          responsive:true,
          plugins:{
            legend:{labels:{color:"#eee"}}
          },
          scales:{
            x:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            },
            y:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            }
          }
        }
      });
    }

    if ($("chartEmptyMessage")) {
      $("chartEmptyMessage").classList.toggle("hidden",profile.games>0);
    }
  }

  /* ==========================================================
     TIME CONTROL SETTINGS
  ========================================================== */

  function parseTimeSelection(selectId,minutesId,incrementId) {
    const select = $(selectId);

    if (!select) {
      return {seconds:600,increment:0};
    }

    if (select.value==="custom") {
      const minutes = Number($(minutesId)?.value);
      const increment = Number($(incrementId)?.value);

      if (!Number.isInteger(minutes) || minutes<1 || minutes>180) {
        throw new Error("Choose between 1 and 180 minutes.");
      }

      if (!Number.isInteger(increment) || increment<0 || increment>60) {
        throw new Error("Increment must be between 0 and 60 seconds.");
      }

      return {
        seconds:minutes*60,
        increment
      };
    }

    const [seconds,increment] = select.value.split("|").map(Number);

    if (!Number.isFinite(seconds) || !Number.isFinite(increment)) {
      throw new Error("Invalid time control.");
    }

    return {seconds,increment};
  }

  $("timeControl")?.addEventListener("change",() => {
    $("customTimeGroup")?.classList.toggle(
      "hidden",
      $("timeControl").value!=="custom"
    );
  });

  $("onlineTimeControl")?.addEventListener("change",() => {
    $("onlineCustomTimeGroup")?.classList.toggle(
      "hidden",
      $("onlineTimeControl").value!=="custom"
    );
  });

  /* ==========================================================
     OFFLINE CHESS BOARD
  ========================================================== */

  function renderBoard() {
    const board = $("chessboard");
    if (!board) return;

    const matrix = game.board();

    board.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (boardFlipped) {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(row => {
      cols.forEach(col => {
        const squareName = "abcdefgh"[col]+(8-row);
        const piece = matrix[row][col];

        const button = document.createElement("button");

        button.type = "button";
        button.className = "square "+((row+col)%2===0?"light":"dark");
        button.dataset.square = squareName;
        button.setAttribute("aria-label",squareName);

        if (selectedSquare===squareName) {
          button.classList.add("selected");
        }

        if (lastMove && (
          lastMove.from===squareName ||
          lastMove.to===squareName
        )) {
          button.classList.add("last-move");
        }

        if (legalTargets.includes(squareName)) {
          button.classList.add("legal");

          if (piece) button.classList.add("capture");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w" ? "piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          handleSquareClick(squareName);
        });

        board.appendChild(button);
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

    for (let i=0;i<history.length;i+=2) {
      html += `
        <div class="move-row">
          <span>${Math.floor(i/2)+1}.</span>
          <span>${escapeHtml(history[i]||"")}</span>
          <span>${escapeHtml(history[i+1]||"")}</span>
        </div>
      `;
    }

    target.innerHTML = html;
  }

  function renderCapturedPieces() {
    const history = game.history({verbose:true});

    const white = [];
    const black = [];

    history.forEach(move => {
      if (!move.captured) return;

      const capturedColor = move.color==="w" ? "b":"w";
      const symbol = PIECES[capturedColor+move.captured];

      if (move.color==="w") white.push(symbol);
      else black.push(symbol);
    });

    setText("whiteCaptured",white.join(" ")||"—");
    setText("blackCaptured",black.join(" ")||"—");
  }

  function selectSquare(square) {
    selectedSquare = square;

    legalTargets = game.moves({
      square,
      verbose:true
    }).map(move => move.to);

    renderBoard();
  }

  function handleSquareClick(square) {
    if (gameFinished || paused || aiThinking) return;

    if (gameMode==="ai" && game.turn()!==playerColor) return;

    const piece = game.get(square);

    if (!selectedSquare) {
      if (piece && piece.color===game.turn()) {
        selectSquare(square);
      }
      return;
    }

    if (piece && piece.color===game.turn()) {
      selectSquare(square);
      return;
    }

    const choices = game.moves({
      square:selectedSquare,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      selectedSquare = null;
      legalTargets = [];
      renderBoard();
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt(
        "Promote your pawn to queen, rook, bishop or knight? Enter q, r, b or n.",
        "q"
      );

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion choice.");
        return;
      }
    }

    makeLocalMove({
      from:selectedSquare,
      to:square,
      promotion
    });
  }

  /* ==========================================================
     OFFLINE GAME CLOCK
  ========================================================== */

  function updateClocks() {
    setText("whiteClock",formatTime(whiteTime));
    setText("blackClock",formatTime(blackTime));
  }

  function stopClock() {
    clearInterval(clockInterval);
    clockInterval = null;
    clockRunning = false;
  }

  function startClock() {
    if (
      initialSeconds===0 ||
      gameFinished ||
      paused ||
      clockRunning
    ) return;

    clockRunning = true;

    let previous = Date.now();

    clockInterval = setInterval(() => {
      if (paused || gameFinished) return;

      const now = Date.now();
      const elapsed = (now-previous)/1000;

      previous = now;

      if (game.turn()==="w") {
        whiteTime -= elapsed;
      } else {
        blackTime -= elapsed;
      }

      updateClocks();

      if (whiteTime<=0) {
        whiteTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("w");
      } else if (blackTime<=0) {
        blackTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("b");
      }
    },200);
  }

  function resetClocks() {
    stopClock();

    whiteTime = initialSeconds;
    blackTime = initialSeconds;

    paused = false;

    updateClocks();
    setText("pauseGameBtn","Pause");
  }

  function finishByTimeout(flaggedColor) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    const winner = flaggedColor==="w" ? "b":"w";

    let result;

    if (gameMode==="ai") {
      result = winner===playerColor ? "win":"loss";
    } else {
      result = winner==="w" ? "win":"loss";
    }

    setText(
      "gameStatus",
      (flaggedColor==="w"?"White":"Black")+" ran out of time."
    );

    recordGame(result,gameMode);
    renderBoard();
  }

  /* ==========================================================
     OFFLINE GAME MANAGEMENT
  ========================================================== */

  function saveSnapshot() {
    localSnapshots.push({
      fen:game.fen(),
      whiteTime,
      blackTime,
      lastMove:lastMove ? {...lastMove}:null
    });

    if (localSnapshots.length>200) {
      localSnapshots.shift();
    }
  }

  function makeLocalMove(move) {
    if (gameFinished || paused) return;

    saveSnapshot();

    let played;

    try {
      played = game.move(move);
    } catch {
      played = null;
    }

    if (!played) {
      localSnapshots.pop();
      toast("Illegal move.");
      return;
    }

    lastMove = {
      from:played.from,
      to:played.to
    };

    selectedSquare = null;
    legalTargets = [];

    if (initialSeconds>0) {
      if (played.color==="w") {
        whiteTime += incrementSeconds;
      } else {
        blackTime += incrementSeconds;
      }
    }

    if (!clockRunning) startClock();

    renderBoard();
    updateGameStatus();

    if (game.game_over()) {
      finishFromPosition();
      return;
    }

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  }

  function updateGameStatus() {
    if (game.in_checkmate()) {
      setText(
        "gameStatus",
        "Checkmate! "+(game.turn()==="w"?"Black":"White")+" wins."
      );
      return;
    }

    if (game.in_stalemate()) {
      setText("gameStatus","Draw by stalemate.");
      return;
    }

    if (game.in_draw()) {
      setText("gameStatus","The game is a draw.");
      return;
    }

    const side = game.turn()==="w" ? "White":"Black";

    setText(
      "gameStatus",
      side+" to move"+(game.in_check()?" — Check!":"")
    );
  }

  function finishFromPosition() {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    let result = "draw";

    if (game.in_checkmate()) {
      const winner = game.turn()==="w" ? "b":"w";

      if (gameMode==="ai") {
        result = winner===playerColor ? "win":"loss";
      } else {
        result = winner==="w" ? "win":"loss";
      }
    }

    recordGame(result,gameMode);
    updateGameStatus();
    toast("Game finished.");
  }

  function finishLocalGame(result,message) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    searchId++;
    stockfish?.postMessage("stop");
    aiThinking = false;

    setText("gameStatus",message);

    recordGame(result,gameMode);
    renderBoard();
  }

  function applyGameSettings() {
    const newMode = $("gameMode")?.value || "ai";
    const newColor = $("playerColor")?.value || "w";
    const newDifficulty = $("aiDifficulty")?.value || "intermediate";

    let time;

    try {
      time = parseTimeSelection(
        "timeControl",
        "customMinutes",
        "customIncrement"
      );
    } catch(error) {
      toast(error.message);
      return false;
    }

    gameMode = newMode;
    playerColor = newColor;
    aiDifficulty = newDifficulty;

    initialSeconds = time.seconds;
    incrementSeconds = time.increment;

    $("aiDifficulty")?.toggleAttribute("disabled",gameMode==="local");

    setText("opponentName",gameMode==="ai"?"Computer":"Player 2");
    setText(
      "opponentDescription",
      gameMode==="ai"?aiDifficulty+" difficulty":"Local opponent"
    );

    setText("playerName",gameMode==="ai"?"You":"Player 1");
    setText(
      "playerDescription",
      gameMode==="ai"?(playerColor==="w"?"White":"Black"):"Local game"
    );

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

    boardFlipped = gameMode==="ai" && playerColor==="b";

    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && playerColor==="b") {
      requestAIMove();
    }
  }

  $("newGameBtn")?.addEventListener("click",newGame);
  $("applySettingsBtn")?.addEventListener("click",newGame);

  $("pauseGameBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    paused = !paused;

    setText("pauseGameBtn",paused?"Resume":"Pause");

    if (paused) {
      stopClock();

      searchId++;
      activeSearchId = searchId;

      stockfish?.postMessage("stop");
      aiThinking = false;

      setText("gameStatus","Game paused.");
    } else {
      startClock();
      updateGameStatus();

      if (gameMode==="ai" && game.turn()!==playerColor) {
        requestAIMove();
      }
    }
  });

  $("undoBtn")?.addEventListener("click",() => {
    if (!localSnapshots.length) {
      toast("There are no moves to undo.");
      return;
    }

    searchId++;
    activeSearchId = searchId;

    stockfish?.postMessage("stop");
    aiThinking = false;

    stopClock();

    const snapshot = localSnapshots.pop();

    game.load(snapshot.fen);

    whiteTime = snapshot.whiteTime;
    blackTime = snapshot.blackTime;
    lastMove = snapshot.lastMove;

    if (gameMode==="ai" && localSnapshots.length>0) {
      const previous = localSnapshots.pop();

      game.load(previous.fen);

      whiteTime = previous.whiteTime;
      blackTime = previous.blackTime;
      lastMove = previous.lastMove;
    }

    gameFinished = false;
    gameRecorded = false;
    paused = false;

    selectedSquare = null;
    legalTargets = [];

    updateClocks();
    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  });

  $("flipBoardBtn")?.addEventListener("click",() => {
    boardFlipped = !boardFlipped;
    renderBoard();
  });

  $("resignBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    if (!confirm("Are you sure you want to resign?")) return;

    let result = "loss";

    if (gameMode==="local") {
      result = game.turn()==="w" ? "loss":"win";
    }

    finishLocalGame(result,"You resigned. Game over.");
  });

  $("downloadPgnBtn")?.addEventListener("click",() => {
    const pgn = game.pgn();

    if (!pgn) {
      toast("There are no moves to download.");
      return;
    }

    downloadText("chess-arena-game.pgn",pgn);
  });

  /* ==========================================================
     STOCKFISH ENGINE
  ========================================================== */

  function setupStockfish() {
    try {
      stockfish = new Worker("./stockfish-19-lite-single.js");

      stockfish.onmessage = event => {
        const message = typeof event.data==="string" ? event.data:"";

        if (message==="uciok") {
          stockfish.postMessage("isready");
          return;
        }

        if (message==="readyok") {
          stockfishReady = true;
          console.log("Stockfish engine ready.");
          return;
        }

        if (message.startsWith("bestmove")) {
          const responseSearchId = activeSearchId;

          if (responseSearchId!==searchId) return;
          if (!aiThinking || gameFinished || paused) return;

          const best = message.split(/\s+/)[1];

          aiThinking = false;

          if (!best || best==="(none)") return;
          if (game.turn()===playerColor) return;

          const move = {
            from:best.slice(0,2),
            to:best.slice(2,4),
            promotion:best[4]||"q"
          };

          makeLocalMove(move);
        }
      };

      stockfish.onerror = error => {
        console.error("Stockfish error:",error);
        stockfishReady = false;
        aiThinking = false;
        toast("Computer engine failed to load.");
      };

      stockfish.postMessage("uci");

    } catch(error) {
      console.error("Could not start Stockfish:",error);
      toast("Stockfish file could not be loaded.");
    }
  }

  function requestAIMove() {
    if (
      gameFinished ||
      paused ||
      game.turn()===playerColor ||
      aiThinking
    ) return;

    if (!stockfish || !stockfishReady) {
      toast("Computer engine is still loading.");
      return;
    }

    aiThinking = true;

    searchId++;
    activeSearchId = searchId;

    const level = AI_LEVELS[aiDifficulty] || AI_LEVELS.intermediate;

    stockfish.postMessage("stop");
    stockfish.postMessage("ucinewgame");

    stockfish.postMessage(
      "setoption name Skill Level value "+level.skill
    );

    stockfish.postMessage("position fen "+game.fen());
    stockfish.postMessage("go depth "+level.depth);

    setText("gameStatus","Computer is thinking...");
  }

  /* ==========================================================
     CHESS LESSONS
  ========================================================== */

  const lessons = [
    {
      title:"The Chessboard",
      description:"Understand the 64 squares, files and ranks.",
      content:"A chessboard has 64 squares arranged in eight files and eight ranks. Each player starts with sixteen pieces. Always place the board so that each player has a light square in the right-hand corner."
    },
    {
      title:"How the Pieces Move",
      description:"Learn how every chess piece moves.",
      content:"Pawns move forward and capture diagonally. Rooks move horizontally and vertically. Bishops move diagonally. Knights jump in an L shape. Queens combine rook and bishop movement. Kings move one square in any direction."
    },
    {
      title:"The Opening",
      description:"Develop your pieces and control the centre.",
      content:"Try to control the central squares, develop your knights and bishops, and castle early. Avoid moving the same piece repeatedly without a good reason."
    },
    {
      title:"King Safety",
      description:"Understand check, checkmate and castling.",
      content:"Check means your king is under attack. You must escape check, capture the attacking piece or block the attack. Castling helps protect your king and connect your rooks."
    },
    {
      title:"Basic Tactics",
      description:"Discover forks, pins and skewers.",
      content:"A fork attacks two or more enemy pieces. A pin restricts a piece because moving it would expose a more valuable piece. A skewer attacks a valuable piece and exposes another piece behind it."
    },
    {
      title:"Checkmate Patterns",
      description:"Learn common ways to finish a game.",
      content:"Checkmate occurs when the king is in check and has no legal escape. Coordinate your pieces, restrict the opposing king and look for forcing moves."
    },
    {
      title:"Endgame Basics",
      description:"Improve your play when fewer pieces remain.",
      content:"In endgames, activate your king, support passed pawns and learn basic king-and-pawn endings. Every tempo can matter."
    },
    {
      title:"Think Like a Player",
      description:"Build a strong thinking routine.",
      content:"Before every move, ask: What is my opponent threatening? Are my pieces safe? Can I improve my worst-placed piece? Is there a forcing check, capture or threat?"
    }
  ];

  let currentLesson = 0;

  function renderLessons() {
    const grid = $("lessonGrid");
    if (!grid) return;

    grid.innerHTML = lessons.map((lesson,index) => {
      const completed = profile.lessons.includes(index);

      return `
        <article class="lesson-card ${completed?"completed":""}">
          <span class="eyebrow">LESSON ${index+1}</span>
          <h3>${escapeHtml(lesson.title)}</h3>
          <p>${escapeHtml(lesson.description)}</p>
          <button class="btn ${completed?"btn-secondary":""}" data-lesson="${index}">
            ${completed?"Review lesson":"Start lesson"}
          </button>
        </article>
      `;
    }).join("");

    grid.querySelectorAll("[data-lesson]").forEach(button => {
      button.addEventListener("click",() => {
        openLesson(Number(button.dataset.lesson));
      });
    });

    const count = profile.lessons.length;

    setText("lessonProgressText",count+" of "+lessons.length+" lessons completed");

    if ($("lessonProgressBar")) {
      $("lessonProgressBar").style.width =
        (count/lessons.length*100)+"%";
    }
  }

  function openLesson(index) {
    const lesson = lessons[index];
    if (!lesson) return;

    currentLesson = index;

    setText("lessonTitle",lesson.title);

    if ($("lessonContent")) {
      $("lessonContent").innerHTML =
        "<p>"+escapeHtml(lesson.description)+"</p>"+
        "<p>"+escapeHtml(lesson.content)+"</p>";
    }

    $("lessonViewer")?.classList.remove("hidden");
    $("lessonGrid")?.classList.add("hidden");

    $("completeLessonBtn")?.classList.toggle(
      "hidden",
      profile.lessons.includes(index)
    );
  }

  $("closeLessonBtn")?.addEventListener("click",() => {
    $("lessonViewer")?.classList.add("hidden");
    $("lessonGrid")?.classList.remove("hidden");
  });

  $("completeLessonBtn")?.addEventListener("click",() => {
    if (!profile.lessons.includes(currentLesson)) {
      profile.lessons.push(currentLesson);

      saveProfile();
      renderLessons();
      renderProfile();

      toast("Lesson completed!");
    }

    $("completeLessonBtn")?.classList.add("hidden");
  });

  /* ==========================================================
     CHESS PUZZLES
  ========================================================== */

  const puzzles = [
    {
      title:"Control the centre",
      difficulty:"BEGINNER",
      description:"White to move. Play a strong central pawn move.",
      fen:START_FEN,
      solution:["e2e4"],
      hint:"Move the king's pawn two squares forward."
    },
    {
      title:"Build your centre",
      difficulty:"BEGINNER",
      description:"White to move. Advance the queen's pawn.",
      fen:START_FEN,
      solution:["d2d4"],
      hint:"Move the pawn in front of your queen two squares."
    },
    {
      title:"Develop a knight",
      difficulty:"BEGINNER",
      description:"White to move. Develop a knight toward the centre.",
      fen:START_FEN,
      solution:["g1f3"],
      hint:"Move the knight toward the e5 and d4 squares."
    }
  ];

  let puzzleIndex = 0;
  let puzzleGame = null;
  let puzzleSelected = null;
  let puzzleSolved = false;

  function loadPuzzle() {
    const puzzle = puzzles[puzzleIndex];

    puzzleGame = new Chess(puzzle.fen);
    puzzleSelected = null;
    puzzleSolved = false;

    setText("puzzleTitle",puzzle.title);
    setText("puzzleDifficulty",puzzle.difficulty);
    setText("puzzleDescription",puzzle.description);
    setText("puzzleNumber",puzzleIndex+1);
    setText("puzzleFeedback","Choose a piece and make your move.");

    renderPuzzleBoard();
  }

  function renderPuzzleBoard() {
    const target = $("puzzleBoard");
    if (!target || !puzzleGame) return;

    target.innerHTML = "";

    const matrix = puzzleGame.board();

    matrix.forEach((row,r) => {
      row.forEach((piece,c) => {
        const square = "abcdefgh"[c]+(8-r);

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        if (puzzleSelected===square) {
          button.classList.add("selected");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => puzzleClick(square));

        target.appendChild(button);
      });
    });
  }

  function puzzleClick(square) {
    if (puzzleSolved) return;

    const piece = puzzleGame.get(square);

    if (!puzzleSelected) {
      if (piece && piece.color===puzzleGame.turn()) {
        puzzleSelected = square;
        renderPuzzleBoard();
      }
      return;
    }

    if (piece && piece.color===puzzleGame.turn()) {
      puzzleSelected = square;
      renderPuzzleBoard();
      return;
    }

    const possible = puzzleGame.moves({
      square:puzzleSelected,
      verbose:true
    }).find(move => move.to===square);

    if (!possible) {
      puzzleSelected = null;
      renderPuzzleBoard();
      return;
    }

    const uci = possible.from+possible.to+(possible.promotion||"");

    profile.puzzleAttempts++;

    if (puzzles[puzzleIndex].solution.includes(uci)) {
      puzzleGame.move({
        from:possible.from,
        to:possible.to,
        promotion:possible.promotion||"q"
      });

      puzzleSolved = true;

      profile.puzzlesSolved++;
      profile.puzzlePoints += 10;

      setText("puzzleFeedback","Correct! Excellent work. +10 points.");

      saveProfile();
      renderPuzzleStats();
      renderProfile();
    } else {
      setText("puzzleFeedback","Not quite. Try again or use the hint.");
    }

    puzzleSelected = null;
    renderPuzzleBoard();
  }

  function renderPuzzleStats() {
    setText("puzzlesSolvedCount",profile.puzzlesSolved);
    setText("puzzlesAttemptCount",profile.puzzleAttempts);
    setText("puzzlesPoints",profile.puzzlePoints);
  }

  $("puzzleHintBtn")?.addEventListener("click",() => {
    if (!puzzles[puzzleIndex]) return;

    setText(
      "puzzleFeedback",
      "Hint: "+puzzles[puzzleIndex].hint
    );
  });

  $("nextPuzzleBtn")?.addEventListener("click",() => {
    puzzleIndex = (puzzleIndex+1)%puzzles.length;
    loadPuzzle();
  });

  /* ==========================================================
     SUPABASE ONLINE MULTIPLAYER
  ========================================================== */

  function onlineMessage(message) {
    setText("onlineStatus",message);
  }

  async function getLoggedInUser() {
    if (!db) {
      throw new Error("Supabase is not connected. Check supabase.js.");
    }

    const {data,error} = await db.auth.getUser();

    if (error) throw error;

    if (!data.user) {
      throw new Error("Please log in before playing online.");
    }

    return data.user;
  }

  function makeRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let code = "";

    for (let i=0;i<6;i++) {
      code += chars[Math.floor(Math.random()*chars.length)];
    }

    return code;
  }

  function getOnlineTime() {
    return parseTimeSelection(
      "onlineTimeControl",
      "onlineCustomMinutes",
      "onlineCustomIncrement"
    );
  }

  async function createOnlineRoom() {
    try {
      const user = await getLoggedInUser();
      const time = getOnlineTime();

      onlineMessage("Creating your room...");

      let created = null;
      let lastError = null;

      for (let attempt=0;attempt<5;attempt++) {
        const roomCode = makeRoomCode();

        const {data,error} = await db
          .from("live_games")
          .insert({
            room_code:roomCode,
            white_player:user.id,
            black_player:null,
            fen:START_FEN,
            pgn:"",
            status:"waiting",
            turn:"w",
            time_control:time.seconds,
            white_time:time.seconds,
            black_time:time.seconds,
            increment_seconds:time.increment,
            last_move_at:null
          })
          .select()
          .single();

        if (!error) {
          created = data;
          break;
        }

        lastError = error;

        if (error.code!=="23505") break;
      }

      if (!created) {
        throw lastError || new Error("Could not create room.");
      }

      onlineColor = "w";

      setText("onlineRoomCode",created.room_code);
      $("createdRoomArea")?.classList.remove("hidden");

      await enterOnlineGame(created);

      onlineMessage("Room created. Share the code with your opponent.");
      toast("Online room created.");

    } catch(error) {
      console.error("Create room error:",error);
      onlineMessage(error.message || "Could not create room.");
    }
  }

  async function joinOnlineRoom() {
    try {
      await getLoggedInUser();

      const code = $("roomCodeInput")?.value.trim().toUpperCase();

      if (!code || code.length<4) {
        throw new Error("Enter a valid room code.");
      }

      onlineMessage("Joining room...");

      const {data,error} = await db.rpc("join_chess_room",{
        p_room_code:code
      });

      if (error) throw error;

      const joined = Array.isArray(data) ? data[0]:data;

      if (!joined) {
        throw new Error("The room could not be found.");
      }

      onlineColor = "b";

      await enterOnlineGame(joined);

      onlineMessage("You joined the online game.");
      toast("Room joined successfully.");

    } catch(error) {
      console.error("Join room error:",error);
      onlineMessage(error.message || "Could not join room.");
    }
  }

  async function enterOnlineGame(row) {
    onlineGame = row;

    $("onlineLobby")?.classList.add("hidden");
    $("onlineGameArea")?.classList.remove("hidden");

    setText("onlineGameCode",row.room_code);
    setText("onlinePlayerColor",onlineColor==="w"?"White":"Black");

    setText("onlineWhitePlayer","White player");
    setText(
      "onlineBlackPlayer",
      row.black_player ? "Black player":"Waiting for Black..."
    );

    renderOnlineBoard();
    updateOnlineClocks();

    subscribeToOnlineGame(row.id);
    startOnlineClock();
  }

  function renderOnlineBoard() {
    if (!onlineGame) return;

    const target = $("onlineBoard");
    if (!target) return;

    let chess;

    try {
      chess = new Chess(onlineGame.fen || START_FEN);
    } catch(error) {
      console.error("Invalid online FEN:",error);
      return;
    }

    const matrix = chess.board();

    target.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (onlineColor==="b") {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(r => {
      cols.forEach(c => {
        const square = "abcdefgh"[c]+(8-r);
        const piece = matrix[r][c];

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        button.dataset.square = square;

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          onlineSquareClick(square);
        });

        target.appendChild(button);
      });
    });

    const moves = chess.history();

    setText(
      "onlineMoveHistory",
      moves.length ? moves.join(" · "):"No moves yet."
    );

    setText(
      "onlineTurn",
      chess.turn()==="w"?"White to move":"Black to move"
    );

    if (onlineGame.status==="waiting") {
      setText("onlineGameStatus","Waiting for opponent.");
    } else if (onlineGame.status==="finished") {
      setText("onlineGameStatus","Game finished. Result: "+(onlineGame.result||"Draw"));
    } else if (chess.in_checkmate()) {
      setText("onlineGameStatus","Checkmate!");
    } else if (chess.in_draw()) {
      setText("onlineGameStatus","Game drawn.");
    } else {
      setText(
        "onlineGameStatus",
        chess.turn()==="w"?"White to move":"Black to move"
      );
    }

    setText(
      "onlineBlackPlayer",
      onlineGame.black_player ? "Black player":"Waiting for Black..."
    );
  }

  function onlineSquareClick(square) {
    if (!onlineGame || onlineGame.status!=="active" || onlineBusy) return;

    if (onlineGame.turn!==onlineColor) {
      toast("It is your opponent's turn.");
      return;
    }

    const chess = new Chess(onlineGame.fen);
    const piece = chess.get(square);

    if (!onlineSelected) {
      if (piece && piece.color===onlineColor) {
        onlineSelected = square;
      }
      return;
    }

    if (piece && piece.color===onlineColor) {
      onlineSelected = square;
      return;
    }

    const choices = chess.moves({
      square:onlineSelected,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      onlineSelected = null;
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt("Promote to q, r, b or n?","q");

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion.");
        return;
      }
    }

    submitOnlineMove(chess,{
      from:onlineSelected,
      to:square,
      promotion
    });
  }

  async function submitOnlineMove(chess,move) {
    if (onlineBusy) return;

    onlineBusy = true;

    const previous = {...onlineGame};

    try {
      const played = chess.move(move);

      if (!played) {
        throw new Error("Illegal move.");
      }

      const elapsed = onlineGame.last_move_at
        ? Math.max(
            0,
            (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
          )
        : 0;

      let whiteRemaining = Number(onlineGame.white_time);
      let blackRemaining = Number(onlineGame.black_time);

      if (onlineColor==="w") {
        whiteRemaining = Math.max(0,whiteRemaining-elapsed)+Number(onlineGame.increment_seconds);
      } else {
        blackRemaining = Math.max(0,blackRemaining-elapsed)+Number(onlineGame.increment_seconds);
      }

      if (
        (onlineColor==="w" && whiteRemaining<=0) ||
        (onlineColor==="b" && blackRemaining<=0)
      ) {
        throw new Error("Your clock has expired.");
      }

      let status = "active";
      let result = null;

      if (chess.game_over()) {
        status = "finished";

        if (chess.in_checkmate()) {
          result = onlineColor==="w" ? "1-0":"0-1";
        } else {
          result = "1/2-1/2";
        }
      }

      const update = {
        fen:chess.fen(),
        pgn:chess.pgn(),
        turn:chess.turn(),
        white_time:Math.floor(whiteRemaining),
        black_time:Math.floor(blackRemaining),
        last_move_at:new Date().toISOString(),
        status,
        result,
        updated_at:new Date().toISOString()
      };

      const {data,error} = await db
        .from("live_games")
        .update(update)
        .eq("id",onlineGame.id)
        .eq("turn",previous.turn)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      if (!data) {
        throw new Error("Move was not accepted. Refresh the game.");
      }

      onlineGame = data;
      onlineSelected = null;

      renderOnlineBoard();
      updateOnlineClocks();

    } catch(error) {
      console.error("Online move error:",error);

      onlineGame = previous;
      onlineSelected = null;

      renderOnlineBoard();

      toast(error.message || "Could not send your move.");

    } finally {
      onlineBusy = false;
    }
  }

  function subscribeToOnlineGame(gameId) {
    if (!db) return;

    if (onlineChannel) {
      db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineChannel = db.channel("chess-room-"+gameId)
      .on(
        "postgres_changes",
        {
          event:"UPDATE",
          schema:"public",
          table:"live_games",
          filter:"id=eq."+gameId
        },
        payload => {
          if (!payload.new) return;

          onlineGame = payload.new;
          onlineSelected = null;

          renderOnlineBoard();
          updateOnlineClocks();
        }
      )
      .subscribe(status => {
        if (status==="SUBSCRIBED") {
          console.log("Online chess realtime connected.");
        }
      });
  }

  function updateOnlineClocks() {
    if (!onlineGame) return;

    let white = Number(onlineGame.white_time);
    let black = Number(onlineGame.black_time);

    if (onlineGame.status==="active" && onlineGame.last_move_at) {
      const elapsed = Math.max(
        0,
        (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
      );

      if (onlineGame.turn==="w") {
        white = Math.max(0,white-elapsed);
      } else {
        black = Math.max(0,black-elapsed);
      }
    }

    setText("onlineWhiteClock",formatTime(white));
    setText("onlineBlackClock",formatTime(black));
  }

  function startOnlineClock() {
    clearInterval(onlineClockInterval);

    onlineClockInterval = setInterval(() => {
      updateOnlineClocks();
    },500);
  }

  async function resignOnlineGame() {
    if (!onlineGame || onlineGame.status!=="active") return;

    if (!confirm("Are you sure you want to resign?")) return;

    const result = onlineColor==="w" ? "0-1":"1-0";

    try {
      const {data,error} = await db
        .from("live_games")
        .update({
          status:"finished",
          result,
          updated_at:new Date().toISOString()
        })
        .eq("id",onlineGame.id)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      onlineGame = data;

      renderOnlineBoard();

      setText("onlineGameStatus","You resigned.");

    } catch(error) {
      toast(error.message || "Could not resign.");
    }
  }

  async function leaveOnlineRoom() {
    clearInterval(onlineClockInterval);
    onlineClockInterval = null;

    if (onlineChannel && db) {
      await db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineGame = null;
    onlineColor = null;
    onlineSelected = null;
    onlineBusy = false;

    $("onlineGameArea")?.classList.add("hidden");
    $("onlineLobby")?.classList.remove("hidden");
    $("createdRoomArea")?.classList.add("hidden");

    onlineMessage("You left the online game.");
  }

  $("createRoomBtn")?.addEventListener("click",createOnlineRoom);
  $("joinRoomBtn")?.addEventListener("click",joinOnlineRoom);
  $("onlineResignBtn")?.addEventListener("click",resignOnlineGame);
  $("leaveRoomBtn")?.addEventListener("click",leaveOnlineRoom);

  $("copyRoomBtn")?.addEventListener("click",async() => {
    const code = $("onlineRoomCode")?.textContent || "";

    try {
      await navigator.clipboard.writeText(code);
      toast("Room code copied.");
    } catch {
      toast("Copy failed. Select the code and copy it manually.");
    }
  });

  /* ==========================================================
     AUTHENTICATION STATUS
     auth.js handles actual registration and login.
  ========================================================== */

  $("closeAuthBtn")?.addEventListener("click",() => {
    $("authSection")?.classList.add("hidden");
  });

  $("authSection")?.addEventListener("click",event => {
    if (event.target===$("authSection")) {
      $("authSection").classList.add("hidden");
    }
  });

  async function refreshAccountStatus() {
    if (!db) return;

    try {
      const {data,error} = await db.auth.getUser();

      if (error) throw error;

      if (data.user) {
        setText("accountStatus",data.user.email || "Logged in");

        $("loginBtn")?.setAttribute("hidden","");
        $("logoutBtn")?.removeAttribute("hidden");
      } else {
        setText("accountStatus","Guest player");

        $("loginBtn")?.removeAttribute("hidden");
        $("logoutBtn")?.setAttribute("hidden","");
      }
    } catch(error) {
      console.warn("Account status error:",error);
    }
  }

  if (db) {
    db.auth.onAuthStateChange(() => {
      refreshAccountStatus();
    });
  }

  /* ==========================================================
     INITIALIZATION
  ========================================================== */

  function initialize() {
    renderProfile();
    renderLessons();
    renderPuzzleStats();

    loadPuzzle();

    newGame();

    setupStockfish();

    refreshAccountStatus();

    console.log("================================");
    console.log("CHESS ARENA INITIALIZED");
    console.log("Offline chess: Ready");
    console.log("Chess lessons: Ready");
    console.log("Chess puzzles: Ready");
    console.log("Player progress: Ready");
    console.log("Online chess: Supabase dependent");
    console.log("================================");
  }

  initialize();

})();

/* ==========================================================
   CHESS ARENA - COMPLETE CORRECTED GAME SCRIPT
   chess.js 0.10.3
   Supabase JS v2
   Chart.js
   Stockfish 19 Lite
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
    wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
    bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟"
  };

  const AI_LEVELS = {
    beginner:     {skill:0, depth:2},
    easy:         {skill:3, depth:4},
    intermediate: {skill:7, depth:7},
    hard:         {skill:15, depth:12},
    expert:       {skill:18, depth:16},
    maximum:      {skill:20, depth:20}
  };

  const defaultProfile = {
    rating:1200,
    bestRating:1200,
    games:0,
    wins:0,
    draws:0,
    losses:0,
    puzzlesSolved:0,
    puzzleAttempts:0,
    puzzlePoints:0,
    lessons:[],
    ratingHistory:[1200],
    recentGames:[]
  };

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return saved ? {...defaultProfile,...saved} : {...defaultProfile};
    } catch {
      return {...defaultProfile};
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

  /* ==========================================================
     GENERAL HELPERS
  ========================================================== */

  function setText(id,value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  function toast(message) {
    const element = $("toast");
    if (!element) {
      console.log(message);
      return;
    }

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      element.classList.remove("show");
    },2800);
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g,char => ({
      "&":"&amp;",
      "<":"&lt;",
      ">":"&gt;",
      '"':"&quot;",
      "'":"&#39;"
    })[char]);
  }

  function saveProfile() {
    try {
      localStorage.setItem(STORAGE_KEY,JSON.stringify(profile));
    } catch(error) {
      console.error("Could not save player progress:",error);
    }
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";

    const value = Math.ceil(seconds);
    const minutes = Math.floor(value/60);
    const remaining = value%60;

    return minutes+":"+String(remaining).padStart(2,"0");
  }

  function downloadText(filename,content) {
    const blob = new Blob([content],{type:"text/plain"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  function showPage(pageName) {
    document.querySelectorAll(".page").forEach(page => {
      page.classList.toggle("active",page.id===pageName);
    });

    document.querySelectorAll(".nav-link").forEach(button => {
      button.classList.toggle("active",button.dataset.page===pageName);
    });

    $("mainNav")?.classList.remove("open");

    if (pageName==="progress") renderProfile();
    if (pageName==="learn") renderLessons();
    if (pageName==="puzzles") renderPuzzleStats();
  }

  document.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click",() => showPage(button.dataset.page));
  });

  $("menuToggle")?.addEventListener("click",() => {
    $("mainNav")?.classList.toggle("open");
  });

  /* ==========================================================
     PLAYER PROFILE AND PROGRESS
  ========================================================== */

  function recordGame(result,mode) {
    if (gameRecorded) return;

    gameRecorded = true;
    profile.games++;

    if (result==="win") {
      profile.wins++;
      profile.rating += 10;
    } else if (result==="loss") {
      profile.losses++;
      profile.rating = Math.max(100,profile.rating-8);
    } else {
      profile.draws++;
      profile.rating += 2;
    }

    profile.bestRating = Math.max(profile.bestRating,profile.rating);

    profile.ratingHistory.push(profile.rating);
    profile.ratingHistory = profile.ratingHistory.slice(-30);

    profile.recentGames.unshift({
      result,
      mode,
      date:new Date().toLocaleDateString(),
      pgn:game.pgn()
    });

    profile.recentGames = profile.recentGames.slice(0,10);

    saveProfile();
    renderProfile();
  }

  function renderProfile() {
    const values = {
      homeRating:profile.rating,
      homeGames:profile.games,
      homePuzzles:profile.puzzlesSolved,
      homeLessons:profile.lessons.length,

      profileRating:profile.rating,
      profileGames:profile.games,
      profileWins:profile.wins,
      profileDraws:profile.draws,
      profileLosses:profile.losses,
      profileBestRating:profile.bestRating,
      profileLessons:profile.lessons.length,
      profilePuzzles:profile.puzzlesSolved
    };

    Object.entries(values).forEach(([id,value]) => {
      setText(id,value);
    });

    const recent = $("recentGames");

    if (recent) {
      recent.innerHTML = profile.recentGames.length
        ? profile.recentGames.map(item => `
          <div class="move-row">
            <span>${escapeHtml(item.date)}</span>
            <span>${escapeHtml(item.mode)}</span>
            <strong>${escapeHtml(item.result)}</strong>
          </div>
        `).join("")
        : "No games recorded yet.";
    }

    const canvas = $("ratingChart");

    if (canvas && window.Chart) {
      if (window.chessRatingChart) {
        window.chessRatingChart.destroy();
      }

      window.chessRatingChart = new Chart(canvas,{
        type:"line",
        data:{
          labels:profile.ratingHistory.map((_,i)=>"Game "+(i+1)),
          datasets:[{
            label:"Player rating",
            data:profile.ratingHistory,
            borderColor:"#81b64c",
            backgroundColor:"rgba(129,182,76,.15)",
            fill:true,
            tension:.25
          }]
        },
        options:{
          responsive:true,
          plugins:{
            legend:{labels:{color:"#eee"}}
          },
          scales:{
            x:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            },
            y:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            }
          }
        }
      });
    }

    if ($("chartEmptyMessage")) {
      $("chartEmptyMessage").classList.toggle("hidden",profile.games>0);
    }
  }

  /* ==========================================================
     TIME CONTROL SETTINGS
  ========================================================== */

  function parseTimeSelection(selectId,minutesId,incrementId) {
    const select = $(selectId);

    if (!select) {
      return {seconds:600,increment:0};
    }

    if (select.value==="custom") {
      const minutes = Number($(minutesId)?.value);
      const increment = Number($(incrementId)?.value);

      if (!Number.isInteger(minutes) || minutes<1 || minutes>180) {
        throw new Error("Choose between 1 and 180 minutes.");
      }

      if (!Number.isInteger(increment) || increment<0 || increment>60) {
        throw new Error("Increment must be between 0 and 60 seconds.");
      }

      return {
        seconds:minutes*60,
        increment
      };
    }

    const [seconds,increment] = select.value.split("|").map(Number);

    if (!Number.isFinite(seconds) || !Number.isFinite(increment)) {
      throw new Error("Invalid time control.");
    }

    return {seconds,increment};
  }

  $("timeControl")?.addEventListener("change",() => {
    $("customTimeGroup")?.classList.toggle(
      "hidden",
      $("timeControl").value!=="custom"
    );
  });

  $("onlineTimeControl")?.addEventListener("change",() => {
    $("onlineCustomTimeGroup")?.classList.toggle(
      "hidden",
      $("onlineTimeControl").value!=="custom"
    );
  });

  /* ==========================================================
     OFFLINE CHESS BOARD
  ========================================================== */

  function renderBoard() {
    const board = $("chessboard");
    if (!board) return;

    const matrix = game.board();

    board.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (boardFlipped) {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(row => {
      cols.forEach(col => {
        const squareName = "abcdefgh"[col]+(8-row);
        const piece = matrix[row][col];

        const button = document.createElement("button");

        button.type = "button";
        button.className = "square "+((row+col)%2===0?"light":"dark");
        button.dataset.square = squareName;
        button.setAttribute("aria-label",squareName);

        if (selectedSquare===squareName) {
          button.classList.add("selected");
        }

        if (lastMove && (
          lastMove.from===squareName ||
          lastMove.to===squareName
        )) {
          button.classList.add("last-move");
        }

        if (legalTargets.includes(squareName)) {
          button.classList.add("legal");

          if (piece) button.classList.add("capture");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w" ? "piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          handleSquareClick(squareName);
        });

        board.appendChild(button);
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

    for (let i=0;i<history.length;i+=2) {
      html += `
        <div class="move-row">
          <span>${Math.floor(i/2)+1}.</span>
          <span>${escapeHtml(history[i]||"")}</span>
          <span>${escapeHtml(history[i+1]||"")}</span>
        </div>
      `;
    }

    target.innerHTML = html;
  }

  function renderCapturedPieces() {
    const history = game.history({verbose:true});

    const white = [];
    const black = [];

    history.forEach(move => {
      if (!move.captured) return;

      const capturedColor = move.color==="w" ? "b":"w";
      const symbol = PIECES[capturedColor+move.captured];

      if (move.color==="w") white.push(symbol);
      else black.push(symbol);
    });

    setText("whiteCaptured",white.join(" ")||"—");
    setText("blackCaptured",black.join(" ")||"—");
  }

  function selectSquare(square) {
    selectedSquare = square;

    legalTargets = game.moves({
      square,
      verbose:true
    }).map(move => move.to);

    renderBoard();
  }

  function handleSquareClick(square) {
    if (gameFinished || paused || aiThinking) return;

    if (gameMode==="ai" && game.turn()!==playerColor) return;

    const piece = game.get(square);

    if (!selectedSquare) {
      if (piece && piece.color===game.turn()) {
        selectSquare(square);
      }
      return;
    }

    if (piece && piece.color===game.turn()) {
      selectSquare(square);
      return;
    }

    const choices = game.moves({
      square:selectedSquare,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      selectedSquare = null;
      legalTargets = [];
      renderBoard();
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt(
        "Promote your pawn to queen, rook, bishop or knight? Enter q, r, b or n.",
        "q"
      );

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion choice.");
        return;
      }
    }

    makeLocalMove({
      from:selectedSquare,
      to:square,
      promotion
    });
  }

  /* ==========================================================
     OFFLINE GAME CLOCK
  ========================================================== */

  function updateClocks() {
    setText("whiteClock",formatTime(whiteTime));
    setText("blackClock",formatTime(blackTime));
  }

  function stopClock() {
    clearInterval(clockInterval);
    clockInterval = null;
    clockRunning = false;
  }

  function startClock() {
    if (
      initialSeconds===0 ||
      gameFinished ||
      paused ||
      clockRunning
    ) return;

    clockRunning = true;

    let previous = Date.now();

    clockInterval = setInterval(() => {
      if (paused || gameFinished) return;

      const now = Date.now();
      const elapsed = (now-previous)/1000;

      previous = now;

      if (game.turn()==="w") {
        whiteTime -= elapsed;
      } else {
        blackTime -= elapsed;
      }

      updateClocks();

      if (whiteTime<=0) {
        whiteTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("w");
      } else if (blackTime<=0) {
        blackTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("b");
      }
    },200);
  }

  function resetClocks() {
    stopClock();

    whiteTime = initialSeconds;
    blackTime = initialSeconds;

    paused = false;

    updateClocks();
    setText("pauseGameBtn","Pause");
  }

  function finishByTimeout(flaggedColor) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    const winner = flaggedColor==="w" ? "b":"w";

    let result;

    if (gameMode==="ai") {
      result = winner===playerColor ? "win":"loss";
    } else {
      result = winner==="w" ? "win":"loss";
    }

    setText(
      "gameStatus",
      (flaggedColor==="w"?"White":"Black")+" ran out of time."
    );

    recordGame(result,gameMode);
    renderBoard();
  }

  /* ==========================================================
     OFFLINE GAME MANAGEMENT
  ========================================================== */

  function saveSnapshot() {
    localSnapshots.push({
      fen:game.fen(),
      whiteTime,
      blackTime,
      lastMove:lastMove ? {...lastMove}:null
    });

    if (localSnapshots.length>200) {
      localSnapshots.shift();
    }
  }

  function makeLocalMove(move) {
    if (gameFinished || paused) return;

    saveSnapshot();

    let played;

    try {
      played = game.move(move);
    } catch {
      played = null;
    }

    if (!played) {
      localSnapshots.pop();
      toast("Illegal move.");
      return;
    }

    lastMove = {
      from:played.from,
      to:played.to
    };

    selectedSquare = null;
    legalTargets = [];

    if (initialSeconds>0) {
      if (played.color==="w") {
        whiteTime += incrementSeconds;
      } else {
        blackTime += incrementSeconds;
      }
    }

    if (!clockRunning) startClock();

    renderBoard();
    updateGameStatus();

    if (game.game_over()) {
      finishFromPosition();
      return;
    }

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  }

  function updateGameStatus() {
    if (game.in_checkmate()) {
      setText(
        "gameStatus",
        "Checkmate! "+(game.turn()==="w"?"Black":"White")+" wins."
      );
      return;
    }

    if (game.in_stalemate()) {
      setText("gameStatus","Draw by stalemate.");
      return;
    }

    if (game.in_draw()) {
      setText("gameStatus","The game is a draw.");
      return;
    }

    const side = game.turn()==="w" ? "White":"Black";

    setText(
      "gameStatus",
      side+" to move"+(game.in_check()?" — Check!":"")
    );
  }

  function finishFromPosition() {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    let result = "draw";

    if (game.in_checkmate()) {
      const winner = game.turn()==="w" ? "b":"w";

      if (gameMode==="ai") {
        result = winner===playerColor ? "win":"loss";
      } else {
        result = winner==="w" ? "win":"loss";
      }
    }

    recordGame(result,gameMode);
    updateGameStatus();
    toast("Game finished.");
  }

  function finishLocalGame(result,message) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    searchId++;
    stockfish?.postMessage("stop");
    aiThinking = false;

    setText("gameStatus",message);

    recordGame(result,gameMode);
    renderBoard();
  }

  function applyGameSettings() {
    const newMode = $("gameMode")?.value || "ai";
    const newColor = $("playerColor")?.value || "w";
    const newDifficulty = $("aiDifficulty")?.value || "intermediate";

    let time;

    try {
      time = parseTimeSelection(
        "timeControl",
        "customMinutes",
        "customIncrement"
      );
    } catch(error) {
      toast(error.message);
      return false;
    }

    gameMode = newMode;
    playerColor = newColor;
    aiDifficulty = newDifficulty;

    initialSeconds = time.seconds;
    incrementSeconds = time.increment;

    $("aiDifficulty")?.toggleAttribute("disabled",gameMode==="local");

    setText("opponentName",gameMode==="ai"?"Computer":"Player 2");
    setText(
      "opponentDescription",
      gameMode==="ai"?aiDifficulty+" difficulty":"Local opponent"
    );

    setText("playerName",gameMode==="ai"?"You":"Player 1");
    setText(
      "playerDescription",
      gameMode==="ai"?(playerColor==="w"?"White":"Black"):"Local game"
    );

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

    boardFlipped = gameMode==="ai" && playerColor==="b";

    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && playerColor==="b") {
      requestAIMove();
    }
  }

  $("newGameBtn")?.addEventListener("click",newGame);
  $("applySettingsBtn")?.addEventListener("click",newGame);

  $("pauseGameBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    paused = !paused;

    setText("pauseGameBtn",paused?"Resume":"Pause");

    if (paused) {
      stopClock();

      searchId++;
      activeSearchId = searchId;

      stockfish?.postMessage("stop");
      aiThinking = false;

      setText("gameStatus","Game paused.");
    } else {
      startClock();
      updateGameStatus();

      if (gameMode==="ai" && game.turn()!==playerColor) {
        requestAIMove();
      }
    }
  });

  $("undoBtn")?.addEventListener("click",() => {
    if (!localSnapshots.length) {
      toast("There are no moves to undo.");
      return;
    }

    searchId++;
    activeSearchId = searchId;

    stockfish?.postMessage("stop");
    aiThinking = false;

    stopClock();

    const snapshot = localSnapshots.pop();

    game.load(snapshot.fen);

    whiteTime = snapshot.whiteTime;
    blackTime = snapshot.blackTime;
    lastMove = snapshot.lastMove;

    if (gameMode==="ai" && localSnapshots.length>0) {
      const previous = localSnapshots.pop();

      game.load(previous.fen);

      whiteTime = previous.whiteTime;
      blackTime = previous.blackTime;
      lastMove = previous.lastMove;
    }

    gameFinished = false;
    gameRecorded = false;
    paused = false;

    selectedSquare = null;
    legalTargets = [];

    updateClocks();
    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  });

  $("flipBoardBtn")?.addEventListener("click",() => {
    boardFlipped = !boardFlipped;
    renderBoard();
  });

  $("resignBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    if (!confirm("Are you sure you want to resign?")) return;

    let result = "loss";

    if (gameMode==="local") {
      result = game.turn()==="w" ? "loss":"win";
    }

    finishLocalGame(result,"You resigned. Game over.");
  });

  $("downloadPgnBtn")?.addEventListener("click",() => {
    const pgn = game.pgn();

    if (!pgn) {
      toast("There are no moves to download.");
      return;
    }

    downloadText("chess-arena-game.pgn",pgn);
  });

  /* ==========================================================
     STOCKFISH ENGINE
  ========================================================== */

  function setupStockfish() {
    try {
      stockfish = new Worker("./stockfish-19-lite-single.js");

      stockfish.onmessage = event => {
        const message = typeof event.data==="string" ? event.data:"";

        if (message==="uciok") {
          stockfish.postMessage("isready");
          return;
        }

        if (message==="readyok") {
          stockfishReady = true;
          console.log("Stockfish engine ready.");
          return;
        }

        if (message.startsWith("bestmove")) {
          const responseSearchId = activeSearchId;

          if (responseSearchId!==searchId) return;
          if (!aiThinking || gameFinished || paused) return;

          const best = message.split(/\s+/)[1];

          aiThinking = false;

          if (!best || best==="(none)") return;
          if (game.turn()===playerColor) return;

          const move = {
            from:best.slice(0,2),
            to:best.slice(2,4),
            promotion:best[4]||"q"
          };

          makeLocalMove(move);
        }
      };

      stockfish.onerror = error => {
        console.error("Stockfish error:",error);
        stockfishReady = false;
        aiThinking = false;
        toast("Computer engine failed to load.");
      };

      stockfish.postMessage("uci");

    } catch(error) {
      console.error("Could not start Stockfish:",error);
      toast("Stockfish file could not be loaded.");
    }
  }

  function requestAIMove() {
    if (
      gameFinished ||
      paused ||
      game.turn()===playerColor ||
      aiThinking
    ) return;

    if (!stockfish || !stockfishReady) {
      toast("Computer engine is still loading.");
      return;
    }

    aiThinking = true;

    searchId++;
    activeSearchId = searchId;

    const level = AI_LEVELS[aiDifficulty] || AI_LEVELS.intermediate;

    stockfish.postMessage("stop");
    stockfish.postMessage("ucinewgame");

    stockfish.postMessage(
      "setoption name Skill Level value "+level.skill
    );

    stockfish.postMessage("position fen "+game.fen());
    stockfish.postMessage("go depth "+level.depth);

    setText("gameStatus","Computer is thinking...");
  }

  /* ==========================================================
     CHESS LESSONS
  ========================================================== */

  const lessons = [
    {
      title:"The Chessboard",
      description:"Understand the 64 squares, files and ranks.",
      content:"A chessboard has 64 squares arranged in eight files and eight ranks. Each player starts with sixteen pieces. Always place the board so that each player has a light square in the right-hand corner."
    },
    {
      title:"How the Pieces Move",
      description:"Learn how every chess piece moves.",
      content:"Pawns move forward and capture diagonally. Rooks move horizontally and vertically. Bishops move diagonally. Knights jump in an L shape. Queens combine rook and bishop movement. Kings move one square in any direction."
    },
    {
      title:"The Opening",
      description:"Develop your pieces and control the centre.",
      content:"Try to control the central squares, develop your knights and bishops, and castle early. Avoid moving the same piece repeatedly without a good reason."
    },
    {
      title:"King Safety",
      description:"Understand check, checkmate and castling.",
      content:"Check means your king is under attack. You must escape check, capture the attacking piece or block the attack. Castling helps protect your king and connect your rooks."
    },
    {
      title:"Basic Tactics",
      description:"Discover forks, pins and skewers.",
      content:"A fork attacks two or more enemy pieces. A pin restricts a piece because moving it would expose a more valuable piece. A skewer attacks a valuable piece and exposes another piece behind it."
    },
    {
      title:"Checkmate Patterns",
      description:"Learn common ways to finish a game.",
      content:"Checkmate occurs when the king is in check and has no legal escape. Coordinate your pieces, restrict the opposing king and look for forcing moves."
    },
    {
      title:"Endgame Basics",
      description:"Improve your play when fewer pieces remain.",
      content:"In endgames, activate your king, support passed pawns and learn basic king-and-pawn endings. Every tempo can matter."
    },
    {
      title:"Think Like a Player",
      description:"Build a strong thinking routine.",
      content:"Before every move, ask: What is my opponent threatening? Are my pieces safe? Can I improve my worst-placed piece? Is there a forcing check, capture or threat?"
    }
  ];

  let currentLesson = 0;

  function renderLessons() {
    const grid = $("lessonGrid");
    if (!grid) return;

    grid.innerHTML = lessons.map((lesson,index) => {
      const completed = profile.lessons.includes(index);

      return `
        <article class="lesson-card ${completed?"completed":""}">
          <span class="eyebrow">LESSON ${index+1}</span>
          <h3>${escapeHtml(lesson.title)}</h3>
          <p>${escapeHtml(lesson.description)}</p>
          <button class="btn ${completed?"btn-secondary":""}" data-lesson="${index}">
            ${completed?"Review lesson":"Start lesson"}
          </button>
        </article>
      `;
    }).join("");

    grid.querySelectorAll("[data-lesson]").forEach(button => {
      button.addEventListener("click",() => {
        openLesson(Number(button.dataset.lesson));
      });
    });

    const count = profile.lessons.length;

    setText("lessonProgressText",count+" of "+lessons.length+" lessons completed");

    if ($("lessonProgressBar")) {
      $("lessonProgressBar").style.width =
        (count/lessons.length*100)+"%";
    }
  }

  function openLesson(index) {
    const lesson = lessons[index];
    if (!lesson) return;

    currentLesson = index;

    setText("lessonTitle",lesson.title);

    if ($("lessonContent")) {
      $("lessonContent").innerHTML =
        "<p>"+escapeHtml(lesson.description)+"</p>"+
        "<p>"+escapeHtml(lesson.content)+"</p>";
    }

    $("lessonViewer")?.classList.remove("hidden");
    $("lessonGrid")?.classList.add("hidden");

    $("completeLessonBtn")?.classList.toggle(
      "hidden",
      profile.lessons.includes(index)
    );
  }

  $("closeLessonBtn")?.addEventListener("click",() => {
    $("lessonViewer")?.classList.add("hidden");
    $("lessonGrid")?.classList.remove("hidden");
  });

  $("completeLessonBtn")?.addEventListener("click",() => {
    if (!profile.lessons.includes(currentLesson)) {
      profile.lessons.push(currentLesson);

      saveProfile();
      renderLessons();
      renderProfile();

      toast("Lesson completed!");
    }

    $("completeLessonBtn")?.classList.add("hidden");
  });

  /* ==========================================================
     CHESS PUZZLES
  ========================================================== */

  const puzzles = [
    {
      title:"Control the centre",
      difficulty:"BEGINNER",
      description:"White to move. Play a strong central pawn move.",
      fen:START_FEN,
      solution:["e2e4"],
      hint:"Move the king's pawn two squares forward."
    },
    {
      title:"Build your centre",
      difficulty:"BEGINNER",
      description:"White to move. Advance the queen's pawn.",
      fen:START_FEN,
      solution:["d2d4"],
      hint:"Move the pawn in front of your queen two squares."
    },
    {
      title:"Develop a knight",
      difficulty:"BEGINNER",
      description:"White to move. Develop a knight toward the centre.",
      fen:START_FEN,
      solution:["g1f3"],
      hint:"Move the knight toward the e5 and d4 squares."
    }
  ];

  let puzzleIndex = 0;
  let puzzleGame = null;
  let puzzleSelected = null;
  let puzzleSolved = false;

  function loadPuzzle() {
    const puzzle = puzzles[puzzleIndex];

    puzzleGame = new Chess(puzzle.fen);
    puzzleSelected = null;
    puzzleSolved = false;

    setText("puzzleTitle",puzzle.title);
    setText("puzzleDifficulty",puzzle.difficulty);
    setText("puzzleDescription",puzzle.description);
    setText("puzzleNumber",puzzleIndex+1);
    setText("puzzleFeedback","Choose a piece and make your move.");

    renderPuzzleBoard();
  }

  function renderPuzzleBoard() {
    const target = $("puzzleBoard");
    if (!target || !puzzleGame) return;

    target.innerHTML = "";

    const matrix = puzzleGame.board();

    matrix.forEach((row,r) => {
      row.forEach((piece,c) => {
        const square = "abcdefgh"[c]+(8-r);

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        if (puzzleSelected===square) {
          button.classList.add("selected");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => puzzleClick(square));

        target.appendChild(button);
      });
    });
  }

  function puzzleClick(square) {
    if (puzzleSolved) return;

    const piece = puzzleGame.get(square);

    if (!puzzleSelected) {
      if (piece && piece.color===puzzleGame.turn()) {
        puzzleSelected = square;
        renderPuzzleBoard();
      }
      return;
    }

    if (piece && piece.color===puzzleGame.turn()) {
      puzzleSelected = square;
      renderPuzzleBoard();
      return;
    }

    const possible = puzzleGame.moves({
      square:puzzleSelected,
      verbose:true
    }).find(move => move.to===square);

    if (!possible) {
      puzzleSelected = null;
      renderPuzzleBoard();
      return;
    }

    const uci = possible.from+possible.to+(possible.promotion||"");

    profile.puzzleAttempts++;

    if (puzzles[puzzleIndex].solution.includes(uci)) {
      puzzleGame.move({
        from:possible.from,
        to:possible.to,
        promotion:possible.promotion||"q"
      });

      puzzleSolved = true;

      profile.puzzlesSolved++;
      profile.puzzlePoints += 10;

      setText("puzzleFeedback","Correct! Excellent work. +10 points.");

      saveProfile();
      renderPuzzleStats();
      renderProfile();
    } else {
      setText("puzzleFeedback","Not quite. Try again or use the hint.");
    }

    puzzleSelected = null;
    renderPuzzleBoard();
  }

  function renderPuzzleStats() {
    setText("puzzlesSolvedCount",profile.puzzlesSolved);
    setText("puzzlesAttemptCount",profile.puzzleAttempts);
    setText("puzzlesPoints",profile.puzzlePoints);
  }

  $("puzzleHintBtn")?.addEventListener("click",() => {
    if (!puzzles[puzzleIndex]) return;

    setText(
      "puzzleFeedback",
      "Hint: "+puzzles[puzzleIndex].hint
    );
  });

  $("nextPuzzleBtn")?.addEventListener("click",() => {
    puzzleIndex = (puzzleIndex+1)%puzzles.length;
    loadPuzzle();
  });

  /* ==========================================================
     SUPABASE ONLINE MULTIPLAYER
  ========================================================== */

  function onlineMessage(message) {
    setText("onlineStatus",message);
  }

  async function getLoggedInUser() {
    if (!db) {
      throw new Error("Supabase is not connected. Check supabase.js.");
    }

    const {data,error} = await db.auth.getUser();

    if (error) throw error;

    if (!data.user) {
      throw new Error("Please log in before playing online.");
    }

    return data.user;
  }

  function makeRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let code = "";

    for (let i=0;i<6;i++) {
      code += chars[Math.floor(Math.random()*chars.length)];
    }

    return code;
  }

  function getOnlineTime() {
    return parseTimeSelection(
      "onlineTimeControl",
      "onlineCustomMinutes",
      "onlineCustomIncrement"
    );
  }

  async function createOnlineRoom() {
    try {
      const user = await getLoggedInUser();
      const time = getOnlineTime();

      onlineMessage("Creating your room...");

      let created = null;
      let lastError = null;

      for (let attempt=0;attempt<5;attempt++) {
        const roomCode = makeRoomCode();

        const {data,error} = await db
          .from("live_games")
          .insert({
            room_code:roomCode,
            white_player:user.id,
            black_player:null,
            fen:START_FEN,
            pgn:"",
            status:"waiting",
            turn:"w",
            time_control:time.seconds,
            white_time:time.seconds,
            black_time:time.seconds,
            increment_seconds:time.increment,
            last_move_at:null
          })
          .select()
          .single();

        if (!error) {
          created = data;
          break;
        }

        lastError = error;

        if (error.code!=="23505") break;
      }

      if (!created) {
        throw lastError || new Error("Could not create room.");
      }

      onlineColor = "w";

      setText("onlineRoomCode",created.room_code);
      $("createdRoomArea")?.classList.remove("hidden");

      await enterOnlineGame(created);

      onlineMessage("Room created. Share the code with your opponent.");
      toast("Online room created.");

    } catch(error) {
      console.error("Create room error:",error);
      onlineMessage(error.message || "Could not create room.");
    }
  }

  async function joinOnlineRoom() {
    try {
      await getLoggedInUser();

      const code = $("roomCodeInput")?.value.trim().toUpperCase();

      if (!code || code.length<4) {
        throw new Error("Enter a valid room code.");
      }

      onlineMessage("Joining room...");

      const {data,error} = await db.rpc("join_chess_room",{
        p_room_code:code
      });

      if (error) throw error;

      const joined = Array.isArray(data) ? data[0]:data;

      if (!joined) {
        throw new Error("The room could not be found.");
      }

      onlineColor = "b";

      await enterOnlineGame(joined);

      onlineMessage("You joined the online game.");
      toast("Room joined successfully.");

    } catch(error) {
      console.error("Join room error:",error);
      onlineMessage(error.message || "Could not join room.");
    }
  }

  async function enterOnlineGame(row) {
    onlineGame = row;

    $("onlineLobby")?.classList.add("hidden");
    $("onlineGameArea")?.classList.remove("hidden");

    setText("onlineGameCode",row.room_code);
    setText("onlinePlayerColor",onlineColor==="w"?"White":"Black");

    setText("onlineWhitePlayer","White player");
    setText(
      "onlineBlackPlayer",
      row.black_player ? "Black player":"Waiting for Black..."
    );

    renderOnlineBoard();
    updateOnlineClocks();

    subscribeToOnlineGame(row.id);
    startOnlineClock();
  }

  function renderOnlineBoard() {
    if (!onlineGame) return;

    const target = $("onlineBoard");
    if (!target) return;

    let chess;

    try {
      chess = new Chess(onlineGame.fen || START_FEN);
    } catch(error) {
      console.error("Invalid online FEN:",error);
      return;
    }

    const matrix = chess.board();

    target.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (onlineColor==="b") {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(r => {
      cols.forEach(c => {
        const square = "abcdefgh"[c]+(8-r);
        const piece = matrix[r][c];

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        button.dataset.square = square;

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          onlineSquareClick(square);
        });

        target.appendChild(button);
      });
    });

    const moves = chess.history();

    setText(
      "onlineMoveHistory",
      moves.length ? moves.join(" · "):"No moves yet."
    );

    setText(
      "onlineTurn",
      chess.turn()==="w"?"White to move":"Black to move"
    );

    if (onlineGame.status==="waiting") {
      setText("onlineGameStatus","Waiting for opponent.");
    } else if (onlineGame.status==="finished") {
      setText("onlineGameStatus","Game finished. Result: "+(onlineGame.result||"Draw"));
    } else if (chess.in_checkmate()) {
      setText("onlineGameStatus","Checkmate!");
    } else if (chess.in_draw()) {
      setText("onlineGameStatus","Game drawn.");
    } else {
      setText(
        "onlineGameStatus",
        chess.turn()==="w"?"White to move":"Black to move"
      );
    }

    setText(
      "onlineBlackPlayer",
      onlineGame.black_player ? "Black player":"Waiting for Black..."
    );
  }

  function onlineSquareClick(square) {
    if (!onlineGame || onlineGame.status!=="active" || onlineBusy) return;

    if (onlineGame.turn!==onlineColor) {
      toast("It is your opponent's turn.");
      return;
    }

    const chess = new Chess(onlineGame.fen);
    const piece = chess.get(square);

    if (!onlineSelected) {
      if (piece && piece.color===onlineColor) {
        onlineSelected = square;
      }
      return;
    }

    if (piece && piece.color===onlineColor) {
      onlineSelected = square;
      return;
    }

    const choices = chess.moves({
      square:onlineSelected,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      onlineSelected = null;
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt("Promote to q, r, b or n?","q");

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion.");
        return;
      }
    }

    submitOnlineMove(chess,{
      from:onlineSelected,
      to:square,
      promotion
    });
  }

  async function submitOnlineMove(chess,move) {
    if (onlineBusy) return;

    onlineBusy = true;

    const previous = {...onlineGame};

    try {
      const played = chess.move(move);

      if (!played) {
        throw new Error("Illegal move.");
      }

      const elapsed = onlineGame.last_move_at
        ? Math.max(
            0,
            (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
          )
        : 0;

      let whiteRemaining = Number(onlineGame.white_time);
      let blackRemaining = Number(onlineGame.black_time);

      if (onlineColor==="w") {
        whiteRemaining = Math.max(0,whiteRemaining-elapsed)+Number(onlineGame.increment_seconds);
      } else {
        blackRemaining = Math.max(0,blackRemaining-elapsed)+Number(onlineGame.increment_seconds);
      }

      if (
        (onlineColor==="w" && whiteRemaining<=0) ||
        (onlineColor==="b" && blackRemaining<=0)
      ) {
        throw new Error("Your clock has expired.");
      }

      let status = "active";
      let result = null;

      if (chess.game_over()) {
        status = "finished";

        if (chess.in_checkmate()) {
          result = onlineColor==="w" ? "1-0":"0-1";
        } else {
          result = "1/2-1/2";
        }
      }

      const update = {
        fen:chess.fen(),
        pgn:chess.pgn(),
        turn:chess.turn(),
        white_time:Math.floor(whiteRemaining),
        black_time:Math.floor(blackRemaining),
        last_move_at:new Date().toISOString(),
        status,
        result,
        updated_at:new Date().toISOString()
      };

      const {data,error} = await db
        .from("live_games")
        .update(update)
        .eq("id",onlineGame.id)
        .eq("turn",previous.turn)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      if (!data) {
        throw new Error("Move was not accepted. Refresh the game.");
      }

      onlineGame = data;
      onlineSelected = null;

      renderOnlineBoard();
      updateOnlineClocks();

    } catch(error) {
      console.error("Online move error:",error);

      onlineGame = previous;
      onlineSelected = null;

      renderOnlineBoard();

      toast(error.message || "Could not send your move.");

    } finally {
      onlineBusy = false;
    }
  }

  function subscribeToOnlineGame(gameId) {
    if (!db) return;

    if (onlineChannel) {
      db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineChannel = db.channel("chess-room-"+gameId)
      .on(
        "postgres_changes",
        {
          event:"UPDATE",
          schema:"public",
          table:"live_games",
          filter:"id=eq."+gameId
        },
        payload => {
          if (!payload.new) return;

          onlineGame = payload.new;
          onlineSelected = null;

          renderOnlineBoard();
          updateOnlineClocks();
        }
      )
      .subscribe(status => {
        if (status==="SUBSCRIBED") {
          console.log("Online chess realtime connected.");
        }
      });
  }

  function updateOnlineClocks() {
    if (!onlineGame) return;

    let white = Number(onlineGame.white_time);
    let black = Number(onlineGame.black_time);

    if (onlineGame.status==="active" && onlineGame.last_move_at) {
      const elapsed = Math.max(
        0,
        (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
      );

      if (onlineGame.turn==="w") {
        white = Math.max(0,white-elapsed);
      } else {
        black = Math.max(0,black-elapsed);
      }
    }

    setText("onlineWhiteClock",formatTime(white));
    setText("onlineBlackClock",formatTime(black));
  }

  function startOnlineClock() {
    clearInterval(onlineClockInterval);

    onlineClockInterval = setInterval(() => {
      updateOnlineClocks();
    },500);
  }

  async function resignOnlineGame() {
    if (!onlineGame || onlineGame.status!=="active") return;

    if (!confirm("Are you sure you want to resign?")) return;

    const result = onlineColor==="w" ? "0-1":"1-0";

    try {
      const {data,error} = await db
        .from("live_games")
        .update({
          status:"finished",
          result,
          updated_at:new Date().toISOString()
        })
        .eq("id",onlineGame.id)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      onlineGame = data;

      renderOnlineBoard();

      setText("onlineGameStatus","You resigned.");

    } catch(error) {
      toast(error.message || "Could not resign.");
    }
  }

  async function leaveOnlineRoom() {
    clearInterval(onlineClockInterval);
    onlineClockInterval = null;

    if (onlineChannel && db) {
      await db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineGame = null;
    onlineColor = null;
    onlineSelected = null;
    onlineBusy = false;

    $("onlineGameArea")?.classList.add("hidden");
    $("onlineLobby")?.classList.remove("hidden");
    $("createdRoomArea")?.classList.add("hidden");

    onlineMessage("You left the online game.");
  }

  $("createRoomBtn")?.addEventListener("click",createOnlineRoom);
  $("joinRoomBtn")?.addEventListener("click",joinOnlineRoom);
  $("onlineResignBtn")?.addEventListener("click",resignOnlineGame);
  $("leaveRoomBtn")?.addEventListener("click",leaveOnlineRoom);

  $("copyRoomBtn")?.addEventListener("click",async() => {
    const code = $("onlineRoomCode")?.textContent || "";

    try {
      await navigator.clipboard.writeText(code);
      toast("Room code copied.");
    } catch {
      toast("Copy failed. Select the code and copy it manually.");
    }
  });

  /* ==========================================================
     AUTHENTICATION STATUS
     auth.js handles actual registration and login.
  ========================================================== */

  $("closeAuthBtn")?.addEventListener("click",() => {
    $("authSection")?.classList.add("hidden");
  });

  $("authSection")?.addEventListener("click",event => {
    if (event.target===$("authSection")) {
      $("authSection").classList.add("hidden");
    }
  });

  async function refreshAccountStatus() {
    if (!db) return;

    try {
      const {data,error} = await db.auth.getUser();

      if (error) throw error;

      if (data.user) {
        setText("accountStatus",data.user.email || "Logged in");

        $("loginBtn")?.setAttribute("hidden","");
        $("logoutBtn")?.removeAttribute("hidden");
      } else {
        setText("accountStatus","Guest player");

        $("loginBtn")?.removeAttribute("hidden");
        $("logoutBtn")?.setAttribute("hidden","");
      }
    } catch(error) {
      console.warn("Account status error:",error);
    }
  }

  if (db) {
    db.auth.onAuthStateChange(() => {
      refreshAccountStatus();
    });
  }

  /* ==========================================================
     INITIALIZATION
  ========================================================== */

  function initialize() {
    renderProfile();
    renderLessons();
    renderPuzzleStats();

    loadPuzzle();

    newGame();

    setupStockfish();

    refreshAccountStatus();

    console.log("================================");
    console.log("CHESS ARENA INITIALIZED");
    console.log("Offline chess: Ready");
    console.log("Chess lessons: Ready");
    console.log("Chess puzzles: Ready");
    console.log("Player progress: Ready");
    console.log("Online chess: Supabase dependent");
    console.log("================================");
  }

  initialize();

})();

/* ==========================================================
   CHESS ARENA - COMPLETE CORRECTED GAME SCRIPT
   chess.js 0.10.3
   Supabase JS v2
   Chart.js
   Stockfish 19 Lite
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
    wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
    bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟"
  };

  const AI_LEVELS = {
    beginner:     {skill:0, depth:2},
    easy:         {skill:3, depth:4},
    intermediate: {skill:7, depth:7},
    hard:         {skill:15, depth:12},
    expert:       {skill:18, depth:16},
    maximum:      {skill:20, depth:20}
  };

  const defaultProfile = {
    rating:1200,
    bestRating:1200,
    games:0,
    wins:0,
    draws:0,
    losses:0,
    puzzlesSolved:0,
    puzzleAttempts:0,
    puzzlePoints:0,
    lessons:[],
    ratingHistory:[1200],
    recentGames:[]
  };

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return saved ? {...defaultProfile,...saved} : {...defaultProfile};
    } catch {
      return {...defaultProfile};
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

  /* ==========================================================
     GENERAL HELPERS
  ========================================================== */

  function setText(id,value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  function toast(message) {
    const element = $("toast");
    if (!element) {
      console.log(message);
      return;
    }

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      element.classList.remove("show");
    },2800);
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g,char => ({
      "&":"&amp;",
      "<":"&lt;",
      ">":"&gt;",
      '"':"&quot;",
      "'":"&#39;"
    })[char]);
  }

  function saveProfile() {
    try {
      localStorage.setItem(STORAGE_KEY,JSON.stringify(profile));
    } catch(error) {
      console.error("Could not save player progress:",error);
    }
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";

    const value = Math.ceil(seconds);
    const minutes = Math.floor(value/60);
    const remaining = value%60;

    return minutes+":"+String(remaining).padStart(2,"0");
  }

  function downloadText(filename,content) {
    const blob = new Blob([content],{type:"text/plain"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  function showPage(pageName) {
    document.querySelectorAll(".page").forEach(page => {
      page.classList.toggle("active",page.id===pageName);
    });

    document.querySelectorAll(".nav-link").forEach(button => {
      button.classList.toggle("active",button.dataset.page===pageName);
    });

    $("mainNav")?.classList.remove("open");

    if (pageName==="progress") renderProfile();
    if (pageName==="learn") renderLessons();
    if (pageName==="puzzles") renderPuzzleStats();
  }

  document.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click",() => showPage(button.dataset.page));
  });

  $("menuToggle")?.addEventListener("click",() => {
    $("mainNav")?.classList.toggle("open");
  });

  /* ==========================================================
     PLAYER PROFILE AND PROGRESS
  ========================================================== */

  function recordGame(result,mode) {
    if (gameRecorded) return;

    gameRecorded = true;
    profile.games++;

    if (result==="win") {
      profile.wins++;
      profile.rating += 10;
    } else if (result==="loss") {
      profile.losses++;
      profile.rating = Math.max(100,profile.rating-8);
    } else {
      profile.draws++;
      profile.rating += 2;
    }

    profile.bestRating = Math.max(profile.bestRating,profile.rating);

    profile.ratingHistory.push(profile.rating);
    profile.ratingHistory = profile.ratingHistory.slice(-30);

    profile.recentGames.unshift({
      result,
      mode,
      date:new Date().toLocaleDateString(),
      pgn:game.pgn()
    });

    profile.recentGames = profile.recentGames.slice(0,10);

    saveProfile();
    renderProfile();
  }

  function renderProfile() {
    const values = {
      homeRating:profile.rating,
      homeGames:profile.games,
      homePuzzles:profile.puzzlesSolved,
      homeLessons:profile.lessons.length,

      profileRating:profile.rating,
      profileGames:profile.games,
      profileWins:profile.wins,
      profileDraws:profile.draws,
      profileLosses:profile.losses,
      profileBestRating:profile.bestRating,
      profileLessons:profile.lessons.length,
      profilePuzzles:profile.puzzlesSolved
    };

    Object.entries(values).forEach(([id,value]) => {
      setText(id,value);
    });

    const recent = $("recentGames");

    if (recent) {
      recent.innerHTML = profile.recentGames.length
        ? profile.recentGames.map(item => `
          <div class="move-row">
            <span>${escapeHtml(item.date)}</span>
            <span>${escapeHtml(item.mode)}</span>
            <strong>${escapeHtml(item.result)}</strong>
          </div>
        `).join("")
        : "No games recorded yet.";
    }

    const canvas = $("ratingChart");

    if (canvas && window.Chart) {
      if (window.chessRatingChart) {
        window.chessRatingChart.destroy();
      }

      window.chessRatingChart = new Chart(canvas,{
        type:"line",
        data:{
          labels:profile.ratingHistory.map((_,i)=>"Game "+(i+1)),
          datasets:[{
            label:"Player rating",
            data:profile.ratingHistory,
            borderColor:"#81b64c",
            backgroundColor:"rgba(129,182,76,.15)",
            fill:true,
            tension:.25
          }]
        },
        options:{
          responsive:true,
          plugins:{
            legend:{labels:{color:"#eee"}}
          },
          scales:{
            x:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            },
            y:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            }
          }
        }
      });
    }

    if ($("chartEmptyMessage")) {
      $("chartEmptyMessage").classList.toggle("hidden",profile.games>0);
    }
  }

  /* ==========================================================
     TIME CONTROL SETTINGS
  ========================================================== */

  function parseTimeSelection(selectId,minutesId,incrementId) {
    const select = $(selectId);

    if (!select) {
      return {seconds:600,increment:0};
    }

    if (select.value==="custom") {
      const minutes = Number($(minutesId)?.value);
      const increment = Number($(incrementId)?.value);

      if (!Number.isInteger(minutes) || minutes<1 || minutes>180) {
        throw new Error("Choose between 1 and 180 minutes.");
      }

      if (!Number.isInteger(increment) || increment<0 || increment>60) {
        throw new Error("Increment must be between 0 and 60 seconds.");
      }

      return {
        seconds:minutes*60,
        increment
      };
    }

    const [seconds,increment] = select.value.split("|").map(Number);

    if (!Number.isFinite(seconds) || !Number.isFinite(increment)) {
      throw new Error("Invalid time control.");
    }

    return {seconds,increment};
  }

  $("timeControl")?.addEventListener("change",() => {
    $("customTimeGroup")?.classList.toggle(
      "hidden",
      $("timeControl").value!=="custom"
    );
  });

  $("onlineTimeControl")?.addEventListener("change",() => {
    $("onlineCustomTimeGroup")?.classList.toggle(
      "hidden",
      $("onlineTimeControl").value!=="custom"
    );
  });

  /* ==========================================================
     OFFLINE CHESS BOARD
  ========================================================== */

  function renderBoard() {
    const board = $("chessboard");
    if (!board) return;

    const matrix = game.board();

    board.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (boardFlipped) {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(row => {
      cols.forEach(col => {
        const squareName = "abcdefgh"[col]+(8-row);
        const piece = matrix[row][col];

        const button = document.createElement("button");

        button.type = "button";
        button.className = "square "+((row+col)%2===0?"light":"dark");
        button.dataset.square = squareName;
        button.setAttribute("aria-label",squareName);

        if (selectedSquare===squareName) {
          button.classList.add("selected");
        }

        if (lastMove && (
          lastMove.from===squareName ||
          lastMove.to===squareName
        )) {
          button.classList.add("last-move");
        }

        if (legalTargets.includes(squareName)) {
          button.classList.add("legal");

          if (piece) button.classList.add("capture");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w" ? "piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          handleSquareClick(squareName);
        });

        board.appendChild(button);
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

    for (let i=0;i<history.length;i+=2) {
      html += `
        <div class="move-row">
          <span>${Math.floor(i/2)+1}.</span>
          <span>${escapeHtml(history[i]||"")}</span>
          <span>${escapeHtml(history[i+1]||"")}</span>
        </div>
      `;
    }

    target.innerHTML = html;
  }

  function renderCapturedPieces() {
    const history = game.history({verbose:true});

    const white = [];
    const black = [];

    history.forEach(move => {
      if (!move.captured) return;

      const capturedColor = move.color==="w" ? "b":"w";
      const symbol = PIECES[capturedColor+move.captured];

      if (move.color==="w") white.push(symbol);
      else black.push(symbol);
    });

    setText("whiteCaptured",white.join(" ")||"—");
    setText("blackCaptured",black.join(" ")||"—");
  }

  function selectSquare(square) {
    selectedSquare = square;

    legalTargets = game.moves({
      square,
      verbose:true
    }).map(move => move.to);

    renderBoard();
  }

  function handleSquareClick(square) {
    if (gameFinished || paused || aiThinking) return;

    if (gameMode==="ai" && game.turn()!==playerColor) return;

    const piece = game.get(square);

    if (!selectedSquare) {
      if (piece && piece.color===game.turn()) {
        selectSquare(square);
      }
      return;
    }

    if (piece && piece.color===game.turn()) {
      selectSquare(square);
      return;
    }

    const choices = game.moves({
      square:selectedSquare,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      selectedSquare = null;
      legalTargets = [];
      renderBoard();
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt(
        "Promote your pawn to queen, rook, bishop or knight? Enter q, r, b or n.",
        "q"
      );

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion choice.");
        return;
      }
    }

    makeLocalMove({
      from:selectedSquare,
      to:square,
      promotion
    });
  }

  /* ==========================================================
     OFFLINE GAME CLOCK
  ========================================================== */

  function updateClocks() {
    setText("whiteClock",formatTime(whiteTime));
    setText("blackClock",formatTime(blackTime));
  }

  function stopClock() {
    clearInterval(clockInterval);
    clockInterval = null;
    clockRunning = false;
  }

  function startClock() {
    if (
      initialSeconds===0 ||
      gameFinished ||
      paused ||
      clockRunning
    ) return;

    clockRunning = true;

    let previous = Date.now();

    clockInterval = setInterval(() => {
      if (paused || gameFinished) return;

      const now = Date.now();
      const elapsed = (now-previous)/1000;

      previous = now;

      if (game.turn()==="w") {
        whiteTime -= elapsed;
      } else {
        blackTime -= elapsed;
      }

      updateClocks();

      if (whiteTime<=0) {
        whiteTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("w");
      } else if (blackTime<=0) {
        blackTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("b");
      }
    },200);
  }

  function resetClocks() {
    stopClock();

    whiteTime = initialSeconds;
    blackTime = initialSeconds;

    paused = false;

    updateClocks();
    setText("pauseGameBtn","Pause");
  }

  function finishByTimeout(flaggedColor) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    const winner = flaggedColor==="w" ? "b":"w";

    let result;

    if (gameMode==="ai") {
      result = winner===playerColor ? "win":"loss";
    } else {
      result = winner==="w" ? "win":"loss";
    }

    setText(
      "gameStatus",
      (flaggedColor==="w"?"White":"Black")+" ran out of time."
    );

    recordGame(result,gameMode);
    renderBoard();
  }

  /* ==========================================================
     OFFLINE GAME MANAGEMENT
  ========================================================== */

  function saveSnapshot() {
    localSnapshots.push({
      fen:game.fen(),
      whiteTime,
      blackTime,
      lastMove:lastMove ? {...lastMove}:null
    });

    if (localSnapshots.length>200) {
      localSnapshots.shift();
    }
  }

  function makeLocalMove(move) {
    if (gameFinished || paused) return;

    saveSnapshot();

    let played;

    try {
      played = game.move(move);
    } catch {
      played = null;
    }

    if (!played) {
      localSnapshots.pop();
      toast("Illegal move.");
      return;
    }

    lastMove = {
      from:played.from,
      to:played.to
    };

    selectedSquare = null;
    legalTargets = [];

    if (initialSeconds>0) {
      if (played.color==="w") {
        whiteTime += incrementSeconds;
      } else {
        blackTime += incrementSeconds;
      }
    }

    if (!clockRunning) startClock();

    renderBoard();
    updateGameStatus();

    if (game.game_over()) {
      finishFromPosition();
      return;
    }

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  }

  function updateGameStatus() {
    if (game.in_checkmate()) {
      setText(
        "gameStatus",
        "Checkmate! "+(game.turn()==="w"?"Black":"White")+" wins."
      );
      return;
    }

    if (game.in_stalemate()) {
      setText("gameStatus","Draw by stalemate.");
      return;
    }

    if (game.in_draw()) {
      setText("gameStatus","The game is a draw.");
      return;
    }

    const side = game.turn()==="w" ? "White":"Black";

    setText(
      "gameStatus",
      side+" to move"+(game.in_check()?" — Check!":"")
    );
  }

  function finishFromPosition() {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    let result = "draw";

    if (game.in_checkmate()) {
      const winner = game.turn()==="w" ? "b":"w";

      if (gameMode==="ai") {
        result = winner===playerColor ? "win":"loss";
      } else {
        result = winner==="w" ? "win":"loss";
      }
    }

    recordGame(result,gameMode);
    updateGameStatus();
    toast("Game finished.");
  }

  function finishLocalGame(result,message) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    searchId++;
    stockfish?.postMessage("stop");
    aiThinking = false;

    setText("gameStatus",message);

    recordGame(result,gameMode);
    renderBoard();
  }

  function applyGameSettings() {
    const newMode = $("gameMode")?.value || "ai";
    const newColor = $("playerColor")?.value || "w";
    const newDifficulty = $("aiDifficulty")?.value || "intermediate";

    let time;

    try {
      time = parseTimeSelection(
        "timeControl",
        "customMinutes",
        "customIncrement"
      );
    } catch(error) {
      toast(error.message);
      return false;
    }

    gameMode = newMode;
    playerColor = newColor;
    aiDifficulty = newDifficulty;

    initialSeconds = time.seconds;
    incrementSeconds = time.increment;

    $("aiDifficulty")?.toggleAttribute("disabled",gameMode==="local");

    setText("opponentName",gameMode==="ai"?"Computer":"Player 2");
    setText(
      "opponentDescription",
      gameMode==="ai"?aiDifficulty+" difficulty":"Local opponent"
    );

    setText("playerName",gameMode==="ai"?"You":"Player 1");
    setText(
      "playerDescription",
      gameMode==="ai"?(playerColor==="w"?"White":"Black"):"Local game"
    );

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

    boardFlipped = gameMode==="ai" && playerColor==="b";

    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && playerColor==="b") {
      requestAIMove();
    }
  }

  $("newGameBtn")?.addEventListener("click",newGame);
  $("applySettingsBtn")?.addEventListener("click",newGame);

  $("pauseGameBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    paused = !paused;

    setText("pauseGameBtn",paused?"Resume":"Pause");

    if (paused) {
      stopClock();

      searchId++;
      activeSearchId = searchId;

      stockfish?.postMessage("stop");
      aiThinking = false;

      setText("gameStatus","Game paused.");
    } else {
      startClock();
      updateGameStatus();

      if (gameMode==="ai" && game.turn()!==playerColor) {
        requestAIMove();
      }
    }
  });

  $("undoBtn")?.addEventListener("click",() => {
    if (!localSnapshots.length) {
      toast("There are no moves to undo.");
      return;
    }

    searchId++;
    activeSearchId = searchId;

    stockfish?.postMessage("stop");
    aiThinking = false;

    stopClock();

    const snapshot = localSnapshots.pop();

    game.load(snapshot.fen);

    whiteTime = snapshot.whiteTime;
    blackTime = snapshot.blackTime;
    lastMove = snapshot.lastMove;

    if (gameMode==="ai" && localSnapshots.length>0) {
      const previous = localSnapshots.pop();

      game.load(previous.fen);

      whiteTime = previous.whiteTime;
      blackTime = previous.blackTime;
      lastMove = previous.lastMove;
    }

    gameFinished = false;
    gameRecorded = false;
    paused = false;

    selectedSquare = null;
    legalTargets = [];

    updateClocks();
    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  });

  $("flipBoardBtn")?.addEventListener("click",() => {
    boardFlipped = !boardFlipped;
    renderBoard();
  });

  $("resignBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    if (!confirm("Are you sure you want to resign?")) return;

    let result = "loss";

    if (gameMode==="local") {
      result = game.turn()==="w" ? "loss":"win";
    }

    finishLocalGame(result,"You resigned. Game over.");
  });

  $("downloadPgnBtn")?.addEventListener("click",() => {
    const pgn = game.pgn();

    if (!pgn) {
      toast("There are no moves to download.");
      return;
    }

    downloadText("chess-arena-game.pgn",pgn);
  });

  /* ==========================================================
     STOCKFISH ENGINE
  ========================================================== */

  function setupStockfish() {
    try {
      stockfish = new Worker("./stockfish-19-lite-single.js");

      stockfish.onmessage = event => {
        const message = typeof event.data==="string" ? event.data:"";

        if (message==="uciok") {
          stockfish.postMessage("isready");
          return;
        }

        if (message==="readyok") {
          stockfishReady = true;
          console.log("Stockfish engine ready.");
          return;
        }

        if (message.startsWith("bestmove")) {
          const responseSearchId = activeSearchId;

          if (responseSearchId!==searchId) return;
          if (!aiThinking || gameFinished || paused) return;

          const best = message.split(/\s+/)[1];

          aiThinking = false;

          if (!best || best==="(none)") return;
          if (game.turn()===playerColor) return;

          const move = {
            from:best.slice(0,2),
            to:best.slice(2,4),
            promotion:best[4]||"q"
          };

          makeLocalMove(move);
        }
      };

      stockfish.onerror = error => {
        console.error("Stockfish error:",error);
        stockfishReady = false;
        aiThinking = false;
        toast("Computer engine failed to load.");
      };

      stockfish.postMessage("uci");

    } catch(error) {
      console.error("Could not start Stockfish:",error);
      toast("Stockfish file could not be loaded.");
    }
  }

  function requestAIMove() {
    if (
      gameFinished ||
      paused ||
      game.turn()===playerColor ||
      aiThinking
    ) return;

    if (!stockfish || !stockfishReady) {
      toast("Computer engine is still loading.");
      return;
    }

    aiThinking = true;

    searchId++;
    activeSearchId = searchId;

    const level = AI_LEVELS[aiDifficulty] || AI_LEVELS.intermediate;

    stockfish.postMessage("stop");
    stockfish.postMessage("ucinewgame");

    stockfish.postMessage(
      "setoption name Skill Level value "+level.skill
    );

    stockfish.postMessage("position fen "+game.fen());
    stockfish.postMessage("go depth "+level.depth);

    setText("gameStatus","Computer is thinking...");
  }

  /* ==========================================================
     CHESS LESSONS
  ========================================================== */

  const lessons = [
    {
      title:"The Chessboard",
      description:"Understand the 64 squares, files and ranks.",
      content:"A chessboard has 64 squares arranged in eight files and eight ranks. Each player starts with sixteen pieces. Always place the board so that each player has a light square in the right-hand corner."
    },
    {
      title:"How the Pieces Move",
      description:"Learn how every chess piece moves.",
      content:"Pawns move forward and capture diagonally. Rooks move horizontally and vertically. Bishops move diagonally. Knights jump in an L shape. Queens combine rook and bishop movement. Kings move one square in any direction."
    },
    {
      title:"The Opening",
      description:"Develop your pieces and control the centre.",
      content:"Try to control the central squares, develop your knights and bishops, and castle early. Avoid moving the same piece repeatedly without a good reason."
    },
    {
      title:"King Safety",
      description:"Understand check, checkmate and castling.",
      content:"Check means your king is under attack. You must escape check, capture the attacking piece or block the attack. Castling helps protect your king and connect your rooks."
    },
    {
      title:"Basic Tactics",
      description:"Discover forks, pins and skewers.",
      content:"A fork attacks two or more enemy pieces. A pin restricts a piece because moving it would expose a more valuable piece. A skewer attacks a valuable piece and exposes another piece behind it."
    },
    {
      title:"Checkmate Patterns",
      description:"Learn common ways to finish a game.",
      content:"Checkmate occurs when the king is in check and has no legal escape. Coordinate your pieces, restrict the opposing king and look for forcing moves."
    },
    {
      title:"Endgame Basics",
      description:"Improve your play when fewer pieces remain.",
      content:"In endgames, activate your king, support passed pawns and learn basic king-and-pawn endings. Every tempo can matter."
    },
    {
      title:"Think Like a Player",
      description:"Build a strong thinking routine.",
      content:"Before every move, ask: What is my opponent threatening? Are my pieces safe? Can I improve my worst-placed piece? Is there a forcing check, capture or threat?"
    }
  ];

  let currentLesson = 0;

  function renderLessons() {
    const grid = $("lessonGrid");
    if (!grid) return;

    grid.innerHTML = lessons.map((lesson,index) => {
      const completed = profile.lessons.includes(index);

      return `
        <article class="lesson-card ${completed?"completed":""}">
          <span class="eyebrow">LESSON ${index+1}</span>
          <h3>${escapeHtml(lesson.title)}</h3>
          <p>${escapeHtml(lesson.description)}</p>
          <button class="btn ${completed?"btn-secondary":""}" data-lesson="${index}">
            ${completed?"Review lesson":"Start lesson"}
          </button>
        </article>
      `;
    }).join("");

    grid.querySelectorAll("[data-lesson]").forEach(button => {
      button.addEventListener("click",() => {
        openLesson(Number(button.dataset.lesson));
      });
    });

    const count = profile.lessons.length;

    setText("lessonProgressText",count+" of "+lessons.length+" lessons completed");

    if ($("lessonProgressBar")) {
      $("lessonProgressBar").style.width =
        (count/lessons.length*100)+"%";
    }
  }

  function openLesson(index) {
    const lesson = lessons[index];
    if (!lesson) return;

    currentLesson = index;

    setText("lessonTitle",lesson.title);

    if ($("lessonContent")) {
      $("lessonContent").innerHTML =
        "<p>"+escapeHtml(lesson.description)+"</p>"+
        "<p>"+escapeHtml(lesson.content)+"</p>";
    }

    $("lessonViewer")?.classList.remove("hidden");
    $("lessonGrid")?.classList.add("hidden");

    $("completeLessonBtn")?.classList.toggle(
      "hidden",
      profile.lessons.includes(index)
    );
  }

  $("closeLessonBtn")?.addEventListener("click",() => {
    $("lessonViewer")?.classList.add("hidden");
    $("lessonGrid")?.classList.remove("hidden");
  });

  $("completeLessonBtn")?.addEventListener("click",() => {
    if (!profile.lessons.includes(currentLesson)) {
      profile.lessons.push(currentLesson);

      saveProfile();
      renderLessons();
      renderProfile();

      toast("Lesson completed!");
    }

    $("completeLessonBtn")?.classList.add("hidden");
  });

  /* ==========================================================
     CHESS PUZZLES
  ========================================================== */

  const puzzles = [
    {
      title:"Control the centre",
      difficulty:"BEGINNER",
      description:"White to move. Play a strong central pawn move.",
      fen:START_FEN,
      solution:["e2e4"],
      hint:"Move the king's pawn two squares forward."
    },
    {
      title:"Build your centre",
      difficulty:"BEGINNER",
      description:"White to move. Advance the queen's pawn.",
      fen:START_FEN,
      solution:["d2d4"],
      hint:"Move the pawn in front of your queen two squares."
    },
    {
      title:"Develop a knight",
      difficulty:"BEGINNER",
      description:"White to move. Develop a knight toward the centre.",
      fen:START_FEN,
      solution:["g1f3"],
      hint:"Move the knight toward the e5 and d4 squares."
    }
  ];

  let puzzleIndex = 0;
  let puzzleGame = null;
  let puzzleSelected = null;
  let puzzleSolved = false;

  function loadPuzzle() {
    const puzzle = puzzles[puzzleIndex];

    puzzleGame = new Chess(puzzle.fen);
    puzzleSelected = null;
    puzzleSolved = false;

    setText("puzzleTitle",puzzle.title);
    setText("puzzleDifficulty",puzzle.difficulty);
    setText("puzzleDescription",puzzle.description);
    setText("puzzleNumber",puzzleIndex+1);
    setText("puzzleFeedback","Choose a piece and make your move.");

    renderPuzzleBoard();
  }

  function renderPuzzleBoard() {
    const target = $("puzzleBoard");
    if (!target || !puzzleGame) return;

    target.innerHTML = "";

    const matrix = puzzleGame.board();

    matrix.forEach((row,r) => {
      row.forEach((piece,c) => {
        const square = "abcdefgh"[c]+(8-r);

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        if (puzzleSelected===square) {
          button.classList.add("selected");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => puzzleClick(square));

        target.appendChild(button);
      });
    });
  }

  function puzzleClick(square) {
    if (puzzleSolved) return;

    const piece = puzzleGame.get(square);

    if (!puzzleSelected) {
      if (piece && piece.color===puzzleGame.turn()) {
        puzzleSelected = square;
        renderPuzzleBoard();
      }
      return;
    }

    if (piece && piece.color===puzzleGame.turn()) {
      puzzleSelected = square;
      renderPuzzleBoard();
      return;
    }

    const possible = puzzleGame.moves({
      square:puzzleSelected,
      verbose:true
    }).find(move => move.to===square);

    if (!possible) {
      puzzleSelected = null;
      renderPuzzleBoard();
      return;
    }

    const uci = possible.from+possible.to+(possible.promotion||"");

    profile.puzzleAttempts++;

    if (puzzles[puzzleIndex].solution.includes(uci)) {
      puzzleGame.move({
        from:possible.from,
        to:possible.to,
        promotion:possible.promotion||"q"
      });

      puzzleSolved = true;

      profile.puzzlesSolved++;
      profile.puzzlePoints += 10;

      setText("puzzleFeedback","Correct! Excellent work. +10 points.");

      saveProfile();
      renderPuzzleStats();
      renderProfile();
    } else {
      setText("puzzleFeedback","Not quite. Try again or use the hint.");
    }

    puzzleSelected = null;
    renderPuzzleBoard();
  }

  function renderPuzzleStats() {
    setText("puzzlesSolvedCount",profile.puzzlesSolved);
    setText("puzzlesAttemptCount",profile.puzzleAttempts);
    setText("puzzlesPoints",profile.puzzlePoints);
  }

  $("puzzleHintBtn")?.addEventListener("click",() => {
    if (!puzzles[puzzleIndex]) return;

    setText(
      "puzzleFeedback",
      "Hint: "+puzzles[puzzleIndex].hint
    );
  });

  $("nextPuzzleBtn")?.addEventListener("click",() => {
    puzzleIndex = (puzzleIndex+1)%puzzles.length;
    loadPuzzle();
  });

  /* ==========================================================
     SUPABASE ONLINE MULTIPLAYER
  ========================================================== */

  function onlineMessage(message) {
    setText("onlineStatus",message);
  }

  async function getLoggedInUser() {
    if (!db) {
      throw new Error("Supabase is not connected. Check supabase.js.");
    }

    const {data,error} = await db.auth.getUser();

    if (error) throw error;

    if (!data.user) {
      throw new Error("Please log in before playing online.");
    }

    return data.user;
  }

  function makeRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let code = "";

    for (let i=0;i<6;i++) {
      code += chars[Math.floor(Math.random()*chars.length)];
    }

    return code;
  }

  function getOnlineTime() {
    return parseTimeSelection(
      "onlineTimeControl",
      "onlineCustomMinutes",
      "onlineCustomIncrement"
    );
  }

  async function createOnlineRoom() {
    try {
      const user = await getLoggedInUser();
      const time = getOnlineTime();

      onlineMessage("Creating your room...");

      let created = null;
      let lastError = null;

      for (let attempt=0;attempt<5;attempt++) {
        const roomCode = makeRoomCode();

        const {data,error} = await db
          .from("live_games")
          .insert({
            room_code:roomCode,
            white_player:user.id,
            black_player:null,
            fen:START_FEN,
            pgn:"",
            status:"waiting",
            turn:"w",
            time_control:time.seconds,
            white_time:time.seconds,
            black_time:time.seconds,
            increment_seconds:time.increment,
            last_move_at:null
          })
          .select()
          .single();

        if (!error) {
          created = data;
          break;
        }

        lastError = error;

        if (error.code!=="23505") break;
      }

      if (!created) {
        throw lastError || new Error("Could not create room.");
      }

      onlineColor = "w";

      setText("onlineRoomCode",created.room_code);
      $("createdRoomArea")?.classList.remove("hidden");

      await enterOnlineGame(created);

      onlineMessage("Room created. Share the code with your opponent.");
      toast("Online room created.");

    } catch(error) {
      console.error("Create room error:",error);
      onlineMessage(error.message || "Could not create room.");
    }
  }

  async function joinOnlineRoom() {
    try {
      await getLoggedInUser();

      const code = $("roomCodeInput")?.value.trim().toUpperCase();

      if (!code || code.length<4) {
        throw new Error("Enter a valid room code.");
      }

      onlineMessage("Joining room...");

      const {data,error} = await db.rpc("join_chess_room",{
        p_room_code:code
      });

      if (error) throw error;

      const joined = Array.isArray(data) ? data[0]:data;

      if (!joined) {
        throw new Error("The room could not be found.");
      }

      onlineColor = "b";

      await enterOnlineGame(joined);

      onlineMessage("You joined the online game.");
      toast("Room joined successfully.");

    } catch(error) {
      console.error("Join room error:",error);
      onlineMessage(error.message || "Could not join room.");
    }
  }

  async function enterOnlineGame(row) {
    onlineGame = row;

    $("onlineLobby")?.classList.add("hidden");
    $("onlineGameArea")?.classList.remove("hidden");

    setText("onlineGameCode",row.room_code);
    setText("onlinePlayerColor",onlineColor==="w"?"White":"Black");

    setText("onlineWhitePlayer","White player");
    setText(
      "onlineBlackPlayer",
      row.black_player ? "Black player":"Waiting for Black..."
    );

    renderOnlineBoard();
    updateOnlineClocks();

    subscribeToOnlineGame(row.id);
    startOnlineClock();
  }

  function renderOnlineBoard() {
    if (!onlineGame) return;

    const target = $("onlineBoard");
    if (!target) return;

    let chess;

    try {
      chess = new Chess(onlineGame.fen || START_FEN);
    } catch(error) {
      console.error("Invalid online FEN:",error);
      return;
    }

    const matrix = chess.board();

    target.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (onlineColor==="b") {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(r => {
      cols.forEach(c => {
        const square = "abcdefgh"[c]+(8-r);
        const piece = matrix[r][c];

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        button.dataset.square = square;

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          onlineSquareClick(square);
        });

        target.appendChild(button);
      });
    });

    const moves = chess.history();

    setText(
      "onlineMoveHistory",
      moves.length ? moves.join(" · "):"No moves yet."
    );

    setText(
      "onlineTurn",
      chess.turn()==="w"?"White to move":"Black to move"
    );

    if (onlineGame.status==="waiting") {
      setText("onlineGameStatus","Waiting for opponent.");
    } else if (onlineGame.status==="finished") {
      setText("onlineGameStatus","Game finished. Result: "+(onlineGame.result||"Draw"));
    } else if (chess.in_checkmate()) {
      setText("onlineGameStatus","Checkmate!");
    } else if (chess.in_draw()) {
      setText("onlineGameStatus","Game drawn.");
    } else {
      setText(
        "onlineGameStatus",
        chess.turn()==="w"?"White to move":"Black to move"
      );
    }

    setText(
      "onlineBlackPlayer",
      onlineGame.black_player ? "Black player":"Waiting for Black..."
    );
  }

  function onlineSquareClick(square) {
    if (!onlineGame || onlineGame.status!=="active" || onlineBusy) return;

    if (onlineGame.turn!==onlineColor) {
      toast("It is your opponent's turn.");
      return;
    }

    const chess = new Chess(onlineGame.fen);
    const piece = chess.get(square);

    if (!onlineSelected) {
      if (piece && piece.color===onlineColor) {
        onlineSelected = square;
      }
      return;
    }

    if (piece && piece.color===onlineColor) {
      onlineSelected = square;
      return;
    }

    const choices = chess.moves({
      square:onlineSelected,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      onlineSelected = null;
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt("Promote to q, r, b or n?","q");

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion.");
        return;
      }
    }

    submitOnlineMove(chess,{
      from:onlineSelected,
      to:square,
      promotion
    });
  }

  async function submitOnlineMove(chess,move) {
    if (onlineBusy) return;

    onlineBusy = true;

    const previous = {...onlineGame};

    try {
      const played = chess.move(move);

      if (!played) {
        throw new Error("Illegal move.");
      }

      const elapsed = onlineGame.last_move_at
        ? Math.max(
            0,
            (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
          )
        : 0;

      let whiteRemaining = Number(onlineGame.white_time);
      let blackRemaining = Number(onlineGame.black_time);

      if (onlineColor==="w") {
        whiteRemaining = Math.max(0,whiteRemaining-elapsed)+Number(onlineGame.increment_seconds);
      } else {
        blackRemaining = Math.max(0,blackRemaining-elapsed)+Number(onlineGame.increment_seconds);
      }

      if (
        (onlineColor==="w" && whiteRemaining<=0) ||
        (onlineColor==="b" && blackRemaining<=0)
      ) {
        throw new Error("Your clock has expired.");
      }

      let status = "active";
      let result = null;

      if (chess.game_over()) {
        status = "finished";

        if (chess.in_checkmate()) {
          result = onlineColor==="w" ? "1-0":"0-1";
        } else {
          result = "1/2-1/2";
        }
      }

      const update = {
        fen:chess.fen(),
        pgn:chess.pgn(),
        turn:chess.turn(),
        white_time:Math.floor(whiteRemaining),
        black_time:Math.floor(blackRemaining),
        last_move_at:new Date().toISOString(),
        status,
        result,
        updated_at:new Date().toISOString()
      };

      const {data,error} = await db
        .from("live_games")
        .update(update)
        .eq("id",onlineGame.id)
        .eq("turn",previous.turn)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      if (!data) {
        throw new Error("Move was not accepted. Refresh the game.");
      }

      onlineGame = data;
      onlineSelected = null;

      renderOnlineBoard();
      updateOnlineClocks();

    } catch(error) {
      console.error("Online move error:",error);

      onlineGame = previous;
      onlineSelected = null;

      renderOnlineBoard();

      toast(error.message || "Could not send your move.");

    } finally {
      onlineBusy = false;
    }
  }

  function subscribeToOnlineGame(gameId) {
    if (!db) return;

    if (onlineChannel) {
      db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineChannel = db.channel("chess-room-"+gameId)
      .on(
        "postgres_changes",
        {
          event:"UPDATE",
          schema:"public",
          table:"live_games",
          filter:"id=eq."+gameId
        },
        payload => {
          if (!payload.new) return;

          onlineGame = payload.new;
          onlineSelected = null;

          renderOnlineBoard();
          updateOnlineClocks();
        }
      )
      .subscribe(status => {
        if (status==="SUBSCRIBED") {
          console.log("Online chess realtime connected.");
        }
      });
  }

  function updateOnlineClocks() {
    if (!onlineGame) return;

    let white = Number(onlineGame.white_time);
    let black = Number(onlineGame.black_time);

    if (onlineGame.status==="active" && onlineGame.last_move_at) {
      const elapsed = Math.max(
        0,
        (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
      );

      if (onlineGame.turn==="w") {
        white = Math.max(0,white-elapsed);
      } else {
        black = Math.max(0,black-elapsed);
      }
    }

    setText("onlineWhiteClock",formatTime(white));
    setText("onlineBlackClock",formatTime(black));
  }

  function startOnlineClock() {
    clearInterval(onlineClockInterval);

    onlineClockInterval = setInterval(() => {
      updateOnlineClocks();
    },500);
  }

  async function resignOnlineGame() {
    if (!onlineGame || onlineGame.status!=="active") return;

    if (!confirm("Are you sure you want to resign?")) return;

    const result = onlineColor==="w" ? "0-1":"1-0";

    try {
      const {data,error} = await db
        .from("live_games")
        .update({
          status:"finished",
          result,
          updated_at:new Date().toISOString()
        })
        .eq("id",onlineGame.id)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      onlineGame = data;

      renderOnlineBoard();

      setText("onlineGameStatus","You resigned.");

    } catch(error) {
      toast(error.message || "Could not resign.");
    }
  }

  async function leaveOnlineRoom() {
    clearInterval(onlineClockInterval);
    onlineClockInterval = null;

    if (onlineChannel && db) {
      await db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineGame = null;
    onlineColor = null;
    onlineSelected = null;
    onlineBusy = false;

    $("onlineGameArea")?.classList.add("hidden");
    $("onlineLobby")?.classList.remove("hidden");
    $("createdRoomArea")?.classList.add("hidden");

    onlineMessage("You left the online game.");
  }

  $("createRoomBtn")?.addEventListener("click",createOnlineRoom);
  $("joinRoomBtn")?.addEventListener("click",joinOnlineRoom);
  $("onlineResignBtn")?.addEventListener("click",resignOnlineGame);
  $("leaveRoomBtn")?.addEventListener("click",leaveOnlineRoom);

  $("copyRoomBtn")?.addEventListener("click",async() => {
    const code = $("onlineRoomCode")?.textContent || "";

    try {
      await navigator.clipboard.writeText(code);
      toast("Room code copied.");
    } catch {
      toast("Copy failed. Select the code and copy it manually.");
    }
  });

  /* ==========================================================
     AUTHENTICATION STATUS
     auth.js handles actual registration and login.
  ========================================================== */

  $("closeAuthBtn")?.addEventListener("click",() => {
    $("authSection")?.classList.add("hidden");
  });

  $("authSection")?.addEventListener("click",event => {
    if (event.target===$("authSection")) {
      $("authSection").classList.add("hidden");
    }
  });

  async function refreshAccountStatus() {
    if (!db) return;

    try {
      const {data,error} = await db.auth.getUser();

      if (error) throw error;

      if (data.user) {
        setText("accountStatus",data.user.email || "Logged in");

        $("loginBtn")?.setAttribute("hidden","");
        $("logoutBtn")?.removeAttribute("hidden");
      } else {
        setText("accountStatus","Guest player");

        $("loginBtn")?.removeAttribute("hidden");
        $("logoutBtn")?.setAttribute("hidden","");
      }
    } catch(error) {
      console.warn("Account status error:",error);
    }
  }

  if (db) {
    db.auth.onAuthStateChange(() => {
      refreshAccountStatus();
    });
  }

  /* ==========================================================
     INITIALIZATION
  ========================================================== */

  function initialize() {
    renderProfile();
    renderLessons();
    renderPuzzleStats();

    loadPuzzle();

    newGame();

    setupStockfish();

    refreshAccountStatus();

    console.log("================================");
    console.log("CHESS ARENA INITIALIZED");
    console.log("Offline chess: Ready");
    console.log("Chess lessons: Ready");
    console.log("Chess puzzles: Ready");
    console.log("Player progress: Ready");
    console.log("Online chess: Supabase dependent");
    console.log("================================");
  }

  initialize();

})();

/* ==========================================================
   CHESS ARENA - COMPLETE CORRECTED GAME SCRIPT
   chess.js 0.10.3
   Supabase JS v2
   Chart.js
   Stockfish 19 Lite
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
    wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
    bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟"
  };

  const AI_LEVELS = {
    beginner:     {skill:0, depth:2},
    easy:         {skill:3, depth:4},
    intermediate: {skill:7, depth:7},
    hard:         {skill:15, depth:12},
    expert:       {skill:18, depth:16},
    maximum:      {skill:20, depth:20}
  };

  const defaultProfile = {
    rating:1200,
    bestRating:1200,
    games:0,
    wins:0,
    draws:0,
    losses:0,
    puzzlesSolved:0,
    puzzleAttempts:0,
    puzzlePoints:0,
    lessons:[],
    ratingHistory:[1200],
    recentGames:[]
  };

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return saved ? {...defaultProfile,...saved} : {...defaultProfile};
    } catch {
      return {...defaultProfile};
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

  /* ==========================================================
     GENERAL HELPERS
  ========================================================== */

  function setText(id,value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  function toast(message) {
    const element = $("toast");
    if (!element) {
      console.log(message);
      return;
    }

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      element.classList.remove("show");
    },2800);
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g,char => ({
      "&":"&amp;",
      "<":"&lt;",
      ">":"&gt;",
      '"':"&quot;",
      "'":"&#39;"
    })[char]);
  }

  function saveProfile() {
    try {
      localStorage.setItem(STORAGE_KEY,JSON.stringify(profile));
    } catch(error) {
      console.error("Could not save player progress:",error);
    }
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";

    const value = Math.ceil(seconds);
    const minutes = Math.floor(value/60);
    const remaining = value%60;

    return minutes+":"+String(remaining).padStart(2,"0");
  }

  function downloadText(filename,content) {
    const blob = new Blob([content],{type:"text/plain"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  function showPage(pageName) {
    document.querySelectorAll(".page").forEach(page => {
      page.classList.toggle("active",page.id===pageName);
    });

    document.querySelectorAll(".nav-link").forEach(button => {
      button.classList.toggle("active",button.dataset.page===pageName);
    });

    $("mainNav")?.classList.remove("open");

    if (pageName==="progress") renderProfile();
    if (pageName==="learn") renderLessons();
    if (pageName==="puzzles") renderPuzzleStats();
  }

  document.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click",() => showPage(button.dataset.page));
  });

  $("menuToggle")?.addEventListener("click",() => {
    $("mainNav")?.classList.toggle("open");
  });

  /* ==========================================================
     PLAYER PROFILE AND PROGRESS
  ========================================================== */

  function recordGame(result,mode) {
    if (gameRecorded) return;

    gameRecorded = true;
    profile.games++;

    if (result==="win") {
      profile.wins++;
      profile.rating += 10;
    } else if (result==="loss") {
      profile.losses++;
      profile.rating = Math.max(100,profile.rating-8);
    } else {
      profile.draws++;
      profile.rating += 2;
    }

    profile.bestRating = Math.max(profile.bestRating,profile.rating);

    profile.ratingHistory.push(profile.rating);
    profile.ratingHistory = profile.ratingHistory.slice(-30);

    profile.recentGames.unshift({
      result,
      mode,
      date:new Date().toLocaleDateString(),
      pgn:game.pgn()
    });

    profile.recentGames = profile.recentGames.slice(0,10);

    saveProfile();
    renderProfile();
  }

  function renderProfile() {
    const values = {
      homeRating:profile.rating,
      homeGames:profile.games,
      homePuzzles:profile.puzzlesSolved,
      homeLessons:profile.lessons.length,

      profileRating:profile.rating,
      profileGames:profile.games,
      profileWins:profile.wins,
      profileDraws:profile.draws,
      profileLosses:profile.losses,
      profileBestRating:profile.bestRating,
      profileLessons:profile.lessons.length,
      profilePuzzles:profile.puzzlesSolved
    };

    Object.entries(values).forEach(([id,value]) => {
      setText(id,value);
    });

    const recent = $("recentGames");

    if (recent) {
      recent.innerHTML = profile.recentGames.length
        ? profile.recentGames.map(item => `
          <div class="move-row">
            <span>${escapeHtml(item.date)}</span>
            <span>${escapeHtml(item.mode)}</span>
            <strong>${escapeHtml(item.result)}</strong>
          </div>
        `).join("")
        : "No games recorded yet.";
    }

    const canvas = $("ratingChart");

    if (canvas && window.Chart) {
      if (window.chessRatingChart) {
        window.chessRatingChart.destroy();
      }

      window.chessRatingChart = new Chart(canvas,{
        type:"line",
        data:{
          labels:profile.ratingHistory.map((_,i)=>"Game "+(i+1)),
          datasets:[{
            label:"Player rating",
            data:profile.ratingHistory,
            borderColor:"#81b64c",
            backgroundColor:"rgba(129,182,76,.15)",
            fill:true,
            tension:.25
          }]
        },
        options:{
          responsive:true,
          plugins:{
            legend:{labels:{color:"#eee"}}
          },
          scales:{
            x:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            },
            y:{
              ticks:{color:"#aaa"},
              grid:{color:"#403d39"}
            }
          }
        }
      });
    }

    if ($("chartEmptyMessage")) {
      $("chartEmptyMessage").classList.toggle("hidden",profile.games>0);
    }
  }

  /* ==========================================================
     TIME CONTROL SETTINGS
  ========================================================== */

  function parseTimeSelection(selectId,minutesId,incrementId) {
    const select = $(selectId);

    if (!select) {
      return {seconds:600,increment:0};
    }

    if (select.value==="custom") {
      const minutes = Number($(minutesId)?.value);
      const increment = Number($(incrementId)?.value);

      if (!Number.isInteger(minutes) || minutes<1 || minutes>180) {
        throw new Error("Choose between 1 and 180 minutes.");
      }

      if (!Number.isInteger(increment) || increment<0 || increment>60) {
        throw new Error("Increment must be between 0 and 60 seconds.");
      }

      return {
        seconds:minutes*60,
        increment
      };
    }

    const [seconds,increment] = select.value.split("|").map(Number);

    if (!Number.isFinite(seconds) || !Number.isFinite(increment)) {
      throw new Error("Invalid time control.");
    }

    return {seconds,increment};
  }

  $("timeControl")?.addEventListener("change",() => {
    $("customTimeGroup")?.classList.toggle(
      "hidden",
      $("timeControl").value!=="custom"
    );
  });

  $("onlineTimeControl")?.addEventListener("change",() => {
    $("onlineCustomTimeGroup")?.classList.toggle(
      "hidden",
      $("onlineTimeControl").value!=="custom"
    );
  });

  /* ==========================================================
     OFFLINE CHESS BOARD
  ========================================================== */

  function renderBoard() {
    const board = $("chessboard");
    if (!board) return;

    const matrix = game.board();

    board.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (boardFlipped) {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(row => {
      cols.forEach(col => {
        const squareName = "abcdefgh"[col]+(8-row);
        const piece = matrix[row][col];

        const button = document.createElement("button");

        button.type = "button";
        button.className = "square "+((row+col)%2===0?"light":"dark");
        button.dataset.square = squareName;
        button.setAttribute("aria-label",squareName);

        if (selectedSquare===squareName) {
          button.classList.add("selected");
        }

        if (lastMove && (
          lastMove.from===squareName ||
          lastMove.to===squareName
        )) {
          button.classList.add("last-move");
        }

        if (legalTargets.includes(squareName)) {
          button.classList.add("legal");

          if (piece) button.classList.add("capture");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w" ? "piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          handleSquareClick(squareName);
        });

        board.appendChild(button);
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

    for (let i=0;i<history.length;i+=2) {
      html += `
        <div class="move-row">
          <span>${Math.floor(i/2)+1}.</span>
          <span>${escapeHtml(history[i]||"")}</span>
          <span>${escapeHtml(history[i+1]||"")}</span>
        </div>
      `;
    }

    target.innerHTML = html;
  }

  function renderCapturedPieces() {
    const history = game.history({verbose:true});

    const white = [];
    const black = [];

    history.forEach(move => {
      if (!move.captured) return;

      const capturedColor = move.color==="w" ? "b":"w";
      const symbol = PIECES[capturedColor+move.captured];

      if (move.color==="w") white.push(symbol);
      else black.push(symbol);
    });

    setText("whiteCaptured",white.join(" ")||"—");
    setText("blackCaptured",black.join(" ")||"—");
  }

  function selectSquare(square) {
    selectedSquare = square;

    legalTargets = game.moves({
      square,
      verbose:true
    }).map(move => move.to);

    renderBoard();
  }

  function handleSquareClick(square) {
    if (gameFinished || paused || aiThinking) return;

    if (gameMode==="ai" && game.turn()!==playerColor) return;

    const piece = game.get(square);

    if (!selectedSquare) {
      if (piece && piece.color===game.turn()) {
        selectSquare(square);
      }
      return;
    }

    if (piece && piece.color===game.turn()) {
      selectSquare(square);
      return;
    }

    const choices = game.moves({
      square:selectedSquare,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      selectedSquare = null;
      legalTargets = [];
      renderBoard();
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt(
        "Promote your pawn to queen, rook, bishop or knight? Enter q, r, b or n.",
        "q"
      );

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion choice.");
        return;
      }
    }

    makeLocalMove({
      from:selectedSquare,
      to:square,
      promotion
    });
  }

  /* ==========================================================
     OFFLINE GAME CLOCK
  ========================================================== */

  function updateClocks() {
    setText("whiteClock",formatTime(whiteTime));
    setText("blackClock",formatTime(blackTime));
  }

  function stopClock() {
    clearInterval(clockInterval);
    clockInterval = null;
    clockRunning = false;
  }

  function startClock() {
    if (
      initialSeconds===0 ||
      gameFinished ||
      paused ||
      clockRunning
    ) return;

    clockRunning = true;

    let previous = Date.now();

    clockInterval = setInterval(() => {
      if (paused || gameFinished) return;

      const now = Date.now();
      const elapsed = (now-previous)/1000;

      previous = now;

      if (game.turn()==="w") {
        whiteTime -= elapsed;
      } else {
        blackTime -= elapsed;
      }

      updateClocks();

      if (whiteTime<=0) {
        whiteTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("w");
      } else if (blackTime<=0) {
        blackTime = 0;
        updateClocks();
        stopClock();
        finishByTimeout("b");
      }
    },200);
  }

  function resetClocks() {
    stopClock();

    whiteTime = initialSeconds;
    blackTime = initialSeconds;

    paused = false;

    updateClocks();
    setText("pauseGameBtn","Pause");
  }

  function finishByTimeout(flaggedColor) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    const winner = flaggedColor==="w" ? "b":"w";

    let result;

    if (gameMode==="ai") {
      result = winner===playerColor ? "win":"loss";
    } else {
      result = winner==="w" ? "win":"loss";
    }

    setText(
      "gameStatus",
      (flaggedColor==="w"?"White":"Black")+" ran out of time."
    );

    recordGame(result,gameMode);
    renderBoard();
  }

  /* ==========================================================
     OFFLINE GAME MANAGEMENT
  ========================================================== */

  function saveSnapshot() {
    localSnapshots.push({
      fen:game.fen(),
      whiteTime,
      blackTime,
      lastMove:lastMove ? {...lastMove}:null
    });

    if (localSnapshots.length>200) {
      localSnapshots.shift();
    }
  }

  function makeLocalMove(move) {
    if (gameFinished || paused) return;

    saveSnapshot();

    let played;

    try {
      played = game.move(move);
    } catch {
      played = null;
    }

    if (!played) {
      localSnapshots.pop();
      toast("Illegal move.");
      return;
    }

    lastMove = {
      from:played.from,
      to:played.to
    };

    selectedSquare = null;
    legalTargets = [];

    if (initialSeconds>0) {
      if (played.color==="w") {
        whiteTime += incrementSeconds;
      } else {
        blackTime += incrementSeconds;
      }
    }

    if (!clockRunning) startClock();

    renderBoard();
    updateGameStatus();

    if (game.game_over()) {
      finishFromPosition();
      return;
    }

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  }

  function updateGameStatus() {
    if (game.in_checkmate()) {
      setText(
        "gameStatus",
        "Checkmate! "+(game.turn()==="w"?"Black":"White")+" wins."
      );
      return;
    }

    if (game.in_stalemate()) {
      setText("gameStatus","Draw by stalemate.");
      return;
    }

    if (game.in_draw()) {
      setText("gameStatus","The game is a draw.");
      return;
    }

    const side = game.turn()==="w" ? "White":"Black";

    setText(
      "gameStatus",
      side+" to move"+(game.in_check()?" — Check!":"")
    );
  }

  function finishFromPosition() {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    let result = "draw";

    if (game.in_checkmate()) {
      const winner = game.turn()==="w" ? "b":"w";

      if (gameMode==="ai") {
        result = winner===playerColor ? "win":"loss";
      } else {
        result = winner==="w" ? "win":"loss";
      }
    }

    recordGame(result,gameMode);
    updateGameStatus();
    toast("Game finished.");
  }

  function finishLocalGame(result,message) {
    if (gameFinished) return;

    gameFinished = true;
    stopClock();

    searchId++;
    stockfish?.postMessage("stop");
    aiThinking = false;

    setText("gameStatus",message);

    recordGame(result,gameMode);
    renderBoard();
  }

  function applyGameSettings() {
    const newMode = $("gameMode")?.value || "ai";
    const newColor = $("playerColor")?.value || "w";
    const newDifficulty = $("aiDifficulty")?.value || "intermediate";

    let time;

    try {
      time = parseTimeSelection(
        "timeControl",
        "customMinutes",
        "customIncrement"
      );
    } catch(error) {
      toast(error.message);
      return false;
    }

    gameMode = newMode;
    playerColor = newColor;
    aiDifficulty = newDifficulty;

    initialSeconds = time.seconds;
    incrementSeconds = time.increment;

    $("aiDifficulty")?.toggleAttribute("disabled",gameMode==="local");

    setText("opponentName",gameMode==="ai"?"Computer":"Player 2");
    setText(
      "opponentDescription",
      gameMode==="ai"?aiDifficulty+" difficulty":"Local opponent"
    );

    setText("playerName",gameMode==="ai"?"You":"Player 1");
    setText(
      "playerDescription",
      gameMode==="ai"?(playerColor==="w"?"White":"Black"):"Local game"
    );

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

    boardFlipped = gameMode==="ai" && playerColor==="b";

    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && playerColor==="b") {
      requestAIMove();
    }
  }

  $("newGameBtn")?.addEventListener("click",newGame);
  $("applySettingsBtn")?.addEventListener("click",newGame);

  $("pauseGameBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    paused = !paused;

    setText("pauseGameBtn",paused?"Resume":"Pause");

    if (paused) {
      stopClock();

      searchId++;
      activeSearchId = searchId;

      stockfish?.postMessage("stop");
      aiThinking = false;

      setText("gameStatus","Game paused.");
    } else {
      startClock();
      updateGameStatus();

      if (gameMode==="ai" && game.turn()!==playerColor) {
        requestAIMove();
      }
    }
  });

  $("undoBtn")?.addEventListener("click",() => {
    if (!localSnapshots.length) {
      toast("There are no moves to undo.");
      return;
    }

    searchId++;
    activeSearchId = searchId;

    stockfish?.postMessage("stop");
    aiThinking = false;

    stopClock();

    const snapshot = localSnapshots.pop();

    game.load(snapshot.fen);

    whiteTime = snapshot.whiteTime;
    blackTime = snapshot.blackTime;
    lastMove = snapshot.lastMove;

    if (gameMode==="ai" && localSnapshots.length>0) {
      const previous = localSnapshots.pop();

      game.load(previous.fen);

      whiteTime = previous.whiteTime;
      blackTime = previous.blackTime;
      lastMove = previous.lastMove;
    }

    gameFinished = false;
    gameRecorded = false;
    paused = false;

    selectedSquare = null;
    legalTargets = [];

    updateClocks();
    renderBoard();
    updateGameStatus();

    startClock();

    if (gameMode==="ai" && game.turn()!==playerColor) {
      requestAIMove();
    }
  });

  $("flipBoardBtn")?.addEventListener("click",() => {
    boardFlipped = !boardFlipped;
    renderBoard();
  });

  $("resignBtn")?.addEventListener("click",() => {
    if (gameFinished) return;

    if (!confirm("Are you sure you want to resign?")) return;

    let result = "loss";

    if (gameMode==="local") {
      result = game.turn()==="w" ? "loss":"win";
    }

    finishLocalGame(result,"You resigned. Game over.");
  });

  $("downloadPgnBtn")?.addEventListener("click",() => {
    const pgn = game.pgn();

    if (!pgn) {
      toast("There are no moves to download.");
      return;
    }

    downloadText("chess-arena-game.pgn",pgn);
  });

  /* ==========================================================
     STOCKFISH ENGINE
  ========================================================== */

  function setupStockfish() {
    try {
      stockfish = new Worker("./stockfish-19-lite-single.js");

      stockfish.onmessage = event => {
        const message = typeof event.data==="string" ? event.data:"";

        if (message==="uciok") {
          stockfish.postMessage("isready");
          return;
        }

        if (message==="readyok") {
          stockfishReady = true;
          console.log("Stockfish engine ready.");
          return;
        }

        if (message.startsWith("bestmove")) {
          const responseSearchId = activeSearchId;

          if (responseSearchId!==searchId) return;
          if (!aiThinking || gameFinished || paused) return;

          const best = message.split(/\s+/)[1];

          aiThinking = false;

          if (!best || best==="(none)") return;
          if (game.turn()===playerColor) return;

          const move = {
            from:best.slice(0,2),
            to:best.slice(2,4),
            promotion:best[4]||"q"
          };

          makeLocalMove(move);
        }
      };

      stockfish.onerror = error => {
        console.error("Stockfish error:",error);
        stockfishReady = false;
        aiThinking = false;
        toast("Computer engine failed to load.");
      };

      stockfish.postMessage("uci");

    } catch(error) {
      console.error("Could not start Stockfish:",error);
      toast("Stockfish file could not be loaded.");
    }
  }

  function requestAIMove() {
    if (
      gameFinished ||
      paused ||
      game.turn()===playerColor ||
      aiThinking
    ) return;

    if (!stockfish || !stockfishReady) {
      toast("Computer engine is still loading.");
      return;
    }

    aiThinking = true;

    searchId++;
    activeSearchId = searchId;

    const level = AI_LEVELS[aiDifficulty] || AI_LEVELS.intermediate;

    stockfish.postMessage("stop");
    stockfish.postMessage("ucinewgame");

    stockfish.postMessage(
      "setoption name Skill Level value "+level.skill
    );

    stockfish.postMessage("position fen "+game.fen());
    stockfish.postMessage("go depth "+level.depth);

    setText("gameStatus","Computer is thinking...");
  }

  /* ==========================================================
     CHESS LESSONS
  ========================================================== */

  const lessons = [
    {
      title:"The Chessboard",
      description:"Understand the 64 squares, files and ranks.",
      content:"A chessboard has 64 squares arranged in eight files and eight ranks. Each player starts with sixteen pieces. Always place the board so that each player has a light square in the right-hand corner."
    },
    {
      title:"How the Pieces Move",
      description:"Learn how every chess piece moves.",
      content:"Pawns move forward and capture diagonally. Rooks move horizontally and vertically. Bishops move diagonally. Knights jump in an L shape. Queens combine rook and bishop movement. Kings move one square in any direction."
    },
    {
      title:"The Opening",
      description:"Develop your pieces and control the centre.",
      content:"Try to control the central squares, develop your knights and bishops, and castle early. Avoid moving the same piece repeatedly without a good reason."
    },
    {
      title:"King Safety",
      description:"Understand check, checkmate and castling.",
      content:"Check means your king is under attack. You must escape check, capture the attacking piece or block the attack. Castling helps protect your king and connect your rooks."
    },
    {
      title:"Basic Tactics",
      description:"Discover forks, pins and skewers.",
      content:"A fork attacks two or more enemy pieces. A pin restricts a piece because moving it would expose a more valuable piece. A skewer attacks a valuable piece and exposes another piece behind it."
    },
    {
      title:"Checkmate Patterns",
      description:"Learn common ways to finish a game.",
      content:"Checkmate occurs when the king is in check and has no legal escape. Coordinate your pieces, restrict the opposing king and look for forcing moves."
    },
    {
      title:"Endgame Basics",
      description:"Improve your play when fewer pieces remain.",
      content:"In endgames, activate your king, support passed pawns and learn basic king-and-pawn endings. Every tempo can matter."
    },
    {
      title:"Think Like a Player",
      description:"Build a strong thinking routine.",
      content:"Before every move, ask: What is my opponent threatening? Are my pieces safe? Can I improve my worst-placed piece? Is there a forcing check, capture or threat?"
    }
  ];

  let currentLesson = 0;

  function renderLessons() {
    const grid = $("lessonGrid");
    if (!grid) return;

    grid.innerHTML = lessons.map((lesson,index) => {
      const completed = profile.lessons.includes(index);

      return `
        <article class="lesson-card ${completed?"completed":""}">
          <span class="eyebrow">LESSON ${index+1}</span>
          <h3>${escapeHtml(lesson.title)}</h3>
          <p>${escapeHtml(lesson.description)}</p>
          <button class="btn ${completed?"btn-secondary":""}" data-lesson="${index}">
            ${completed?"Review lesson":"Start lesson"}
          </button>
        </article>
      `;
    }).join("");

    grid.querySelectorAll("[data-lesson]").forEach(button => {
      button.addEventListener("click",() => {
        openLesson(Number(button.dataset.lesson));
      });
    });

    const count = profile.lessons.length;

    setText("lessonProgressText",count+" of "+lessons.length+" lessons completed");

    if ($("lessonProgressBar")) {
      $("lessonProgressBar").style.width =
        (count/lessons.length*100)+"%";
    }
  }

  function openLesson(index) {
    const lesson = lessons[index];
    if (!lesson) return;

    currentLesson = index;

    setText("lessonTitle",lesson.title);

    if ($("lessonContent")) {
      $("lessonContent").innerHTML =
        "<p>"+escapeHtml(lesson.description)+"</p>"+
        "<p>"+escapeHtml(lesson.content)+"</p>";
    }

    $("lessonViewer")?.classList.remove("hidden");
    $("lessonGrid")?.classList.add("hidden");

    $("completeLessonBtn")?.classList.toggle(
      "hidden",
      profile.lessons.includes(index)
    );
  }

  $("closeLessonBtn")?.addEventListener("click",() => {
    $("lessonViewer")?.classList.add("hidden");
    $("lessonGrid")?.classList.remove("hidden");
  });

  $("completeLessonBtn")?.addEventListener("click",() => {
    if (!profile.lessons.includes(currentLesson)) {
      profile.lessons.push(currentLesson);

      saveProfile();
      renderLessons();
      renderProfile();

      toast("Lesson completed!");
    }

    $("completeLessonBtn")?.classList.add("hidden");
  });

  /* ==========================================================
     CHESS PUZZLES
  ========================================================== */

  const puzzles = [
    {
      title:"Control the centre",
      difficulty:"BEGINNER",
      description:"White to move. Play a strong central pawn move.",
      fen:START_FEN,
      solution:["e2e4"],
      hint:"Move the king's pawn two squares forward."
    },
    {
      title:"Build your centre",
      difficulty:"BEGINNER",
      description:"White to move. Advance the queen's pawn.",
      fen:START_FEN,
      solution:["d2d4"],
      hint:"Move the pawn in front of your queen two squares."
    },
    {
      title:"Develop a knight",
      difficulty:"BEGINNER",
      description:"White to move. Develop a knight toward the centre.",
      fen:START_FEN,
      solution:["g1f3"],
      hint:"Move the knight toward the e5 and d4 squares."
    }
  ];

  let puzzleIndex = 0;
  let puzzleGame = null;
  let puzzleSelected = null;
  let puzzleSolved = false;

  function loadPuzzle() {
    const puzzle = puzzles[puzzleIndex];

    puzzleGame = new Chess(puzzle.fen);
    puzzleSelected = null;
    puzzleSolved = false;

    setText("puzzleTitle",puzzle.title);
    setText("puzzleDifficulty",puzzle.difficulty);
    setText("puzzleDescription",puzzle.description);
    setText("puzzleNumber",puzzleIndex+1);
    setText("puzzleFeedback","Choose a piece and make your move.");

    renderPuzzleBoard();
  }

  function renderPuzzleBoard() {
    const target = $("puzzleBoard");
    if (!target || !puzzleGame) return;

    target.innerHTML = "";

    const matrix = puzzleGame.board();

    matrix.forEach((row,r) => {
      row.forEach((piece,c) => {
        const square = "abcdefgh"[c]+(8-r);

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        if (puzzleSelected===square) {
          button.classList.add("selected");
        }

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => puzzleClick(square));

        target.appendChild(button);
      });
    });
  }

  function puzzleClick(square) {
    if (puzzleSolved) return;

    const piece = puzzleGame.get(square);

    if (!puzzleSelected) {
      if (piece && piece.color===puzzleGame.turn()) {
        puzzleSelected = square;
        renderPuzzleBoard();
      }
      return;
    }

    if (piece && piece.color===puzzleGame.turn()) {
      puzzleSelected = square;
      renderPuzzleBoard();
      return;
    }

    const possible = puzzleGame.moves({
      square:puzzleSelected,
      verbose:true
    }).find(move => move.to===square);

    if (!possible) {
      puzzleSelected = null;
      renderPuzzleBoard();
      return;
    }

    const uci = possible.from+possible.to+(possible.promotion||"");

    profile.puzzleAttempts++;

    if (puzzles[puzzleIndex].solution.includes(uci)) {
      puzzleGame.move({
        from:possible.from,
        to:possible.to,
        promotion:possible.promotion||"q"
      });

      puzzleSolved = true;

      profile.puzzlesSolved++;
      profile.puzzlePoints += 10;

      setText("puzzleFeedback","Correct! Excellent work. +10 points.");

      saveProfile();
      renderPuzzleStats();
      renderProfile();
    } else {
      setText("puzzleFeedback","Not quite. Try again or use the hint.");
    }

    puzzleSelected = null;
    renderPuzzleBoard();
  }

  function renderPuzzleStats() {
    setText("puzzlesSolvedCount",profile.puzzlesSolved);
    setText("puzzlesAttemptCount",profile.puzzleAttempts);
    setText("puzzlesPoints",profile.puzzlePoints);
  }

  $("puzzleHintBtn")?.addEventListener("click",() => {
    if (!puzzles[puzzleIndex]) return;

    setText(
      "puzzleFeedback",
      "Hint: "+puzzles[puzzleIndex].hint
    );
  });

  $("nextPuzzleBtn")?.addEventListener("click",() => {
    puzzleIndex = (puzzleIndex+1)%puzzles.length;
    loadPuzzle();
  });

  /* ==========================================================
     SUPABASE ONLINE MULTIPLAYER
  ========================================================== */

  function onlineMessage(message) {
    setText("onlineStatus",message);
  }

  async function getLoggedInUser() {
    if (!db) {
      throw new Error("Supabase is not connected. Check supabase.js.");
    }

    const {data,error} = await db.auth.getUser();

    if (error) throw error;

    if (!data.user) {
      throw new Error("Please log in before playing online.");
    }

    return data.user;
  }

  function makeRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let code = "";

    for (let i=0;i<6;i++) {
      code += chars[Math.floor(Math.random()*chars.length)];
    }

    return code;
  }

  function getOnlineTime() {
    return parseTimeSelection(
      "onlineTimeControl",
      "onlineCustomMinutes",
      "onlineCustomIncrement"
    );
  }

  async function createOnlineRoom() {
    try {
      const user = await getLoggedInUser();
      const time = getOnlineTime();

      onlineMessage("Creating your room...");

      let created = null;
      let lastError = null;

      for (let attempt=0;attempt<5;attempt++) {
        const roomCode = makeRoomCode();

        const {data,error} = await db
          .from("live_games")
          .insert({
            room_code:roomCode,
            white_player:user.id,
            black_player:null,
            fen:START_FEN,
            pgn:"",
            status:"waiting",
            turn:"w",
            time_control:time.seconds,
            white_time:time.seconds,
            black_time:time.seconds,
            increment_seconds:time.increment,
            last_move_at:null
          })
          .select()
          .single();

        if (!error) {
          created = data;
          break;
        }

        lastError = error;

        if (error.code!=="23505") break;
      }

      if (!created) {
        throw lastError || new Error("Could not create room.");
      }

      onlineColor = "w";

      setText("onlineRoomCode",created.room_code);
      $("createdRoomArea")?.classList.remove("hidden");

      await enterOnlineGame(created);

      onlineMessage("Room created. Share the code with your opponent.");
      toast("Online room created.");

    } catch(error) {
      console.error("Create room error:",error);
      onlineMessage(error.message || "Could not create room.");
    }
  }

  async function joinOnlineRoom() {
    try {
      await getLoggedInUser();

      const code = $("roomCodeInput")?.value.trim().toUpperCase();

      if (!code || code.length<4) {
        throw new Error("Enter a valid room code.");
      }

      onlineMessage("Joining room...");

      const {data,error} = await db.rpc("join_chess_room",{
        p_room_code:code
      });

      if (error) throw error;

      const joined = Array.isArray(data) ? data[0]:data;

      if (!joined) {
        throw new Error("The room could not be found.");
      }

      onlineColor = "b";

      await enterOnlineGame(joined);

      onlineMessage("You joined the online game.");
      toast("Room joined successfully.");

    } catch(error) {
      console.error("Join room error:",error);
      onlineMessage(error.message || "Could not join room.");
    }
  }

  async function enterOnlineGame(row) {
    onlineGame = row;

    $("onlineLobby")?.classList.add("hidden");
    $("onlineGameArea")?.classList.remove("hidden");

    setText("onlineGameCode",row.room_code);
    setText("onlinePlayerColor",onlineColor==="w"?"White":"Black");

    setText("onlineWhitePlayer","White player");
    setText(
      "onlineBlackPlayer",
      row.black_player ? "Black player":"Waiting for Black..."
    );

    renderOnlineBoard();
    updateOnlineClocks();

    subscribeToOnlineGame(row.id);
    startOnlineClock();
  }

  function renderOnlineBoard() {
    if (!onlineGame) return;

    const target = $("onlineBoard");
    if (!target) return;

    let chess;

    try {
      chess = new Chess(onlineGame.fen || START_FEN);
    } catch(error) {
      console.error("Invalid online FEN:",error);
      return;
    }

    const matrix = chess.board();

    target.innerHTML = "";

    const rows = [0,1,2,3,4,5,6,7];
    const cols = [0,1,2,3,4,5,6,7];

    if (onlineColor==="b") {
      rows.reverse();
      cols.reverse();
    }

    rows.forEach(r => {
      cols.forEach(c => {
        const square = "abcdefgh"[c]+(8-r);
        const piece = matrix[r][c];

        const button = document.createElement("button");

        button.type = "button";
        button.className =
          "square "+((r+c)%2===0?"light":"dark");

        button.dataset.square = square;

        if (piece) {
          button.textContent = PIECES[piece.color+piece.type];

          button.classList.add(
            piece.color==="w"?"piece-white":"piece-black"
          );
        }

        button.addEventListener("click",() => {
          onlineSquareClick(square);
        });

        target.appendChild(button);
      });
    });

    const moves = chess.history();

    setText(
      "onlineMoveHistory",
      moves.length ? moves.join(" · "):"No moves yet."
    );

    setText(
      "onlineTurn",
      chess.turn()==="w"?"White to move":"Black to move"
    );

    if (onlineGame.status==="waiting") {
      setText("onlineGameStatus","Waiting for opponent.");
    } else if (onlineGame.status==="finished") {
      setText("onlineGameStatus","Game finished. Result: "+(onlineGame.result||"Draw"));
    } else if (chess.in_checkmate()) {
      setText("onlineGameStatus","Checkmate!");
    } else if (chess.in_draw()) {
      setText("onlineGameStatus","Game drawn.");
    } else {
      setText(
        "onlineGameStatus",
        chess.turn()==="w"?"White to move":"Black to move"
      );
    }

    setText(
      "onlineBlackPlayer",
      onlineGame.black_player ? "Black player":"Waiting for Black..."
    );
  }

  function onlineSquareClick(square) {
    if (!onlineGame || onlineGame.status!=="active" || onlineBusy) return;

    if (onlineGame.turn!==onlineColor) {
      toast("It is your opponent's turn.");
      return;
    }

    const chess = new Chess(onlineGame.fen);
    const piece = chess.get(square);

    if (!onlineSelected) {
      if (piece && piece.color===onlineColor) {
        onlineSelected = square;
      }
      return;
    }

    if (piece && piece.color===onlineColor) {
      onlineSelected = square;
      return;
    }

    const choices = chess.moves({
      square:onlineSelected,
      verbose:true
    }).filter(move => move.to===square);

    if (!choices.length) {
      onlineSelected = null;
      return;
    }

    let promotion = "q";

    if (choices.some(move => move.promotion)) {
      const choice = prompt("Promote to q, r, b or n?","q");

      if (choice===null) return;

      promotion = choice.toLowerCase();

      if (!["q","r","b","n"].includes(promotion)) {
        toast("Invalid promotion.");
        return;
      }
    }

    submitOnlineMove(chess,{
      from:onlineSelected,
      to:square,
      promotion
    });
  }

  async function submitOnlineMove(chess,move) {
    if (onlineBusy) return;

    onlineBusy = true;

    const previous = {...onlineGame};

    try {
      const played = chess.move(move);

      if (!played) {
        throw new Error("Illegal move.");
      }

      const elapsed = onlineGame.last_move_at
        ? Math.max(
            0,
            (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
          )
        : 0;

      let whiteRemaining = Number(onlineGame.white_time);
      let blackRemaining = Number(onlineGame.black_time);

      if (onlineColor==="w") {
        whiteRemaining = Math.max(0,whiteRemaining-elapsed)+Number(onlineGame.increment_seconds);
      } else {
        blackRemaining = Math.max(0,blackRemaining-elapsed)+Number(onlineGame.increment_seconds);
      }

      if (
        (onlineColor==="w" && whiteRemaining<=0) ||
        (onlineColor==="b" && blackRemaining<=0)
      ) {
        throw new Error("Your clock has expired.");
      }

      let status = "active";
      let result = null;

      if (chess.game_over()) {
        status = "finished";

        if (chess.in_checkmate()) {
          result = onlineColor==="w" ? "1-0":"0-1";
        } else {
          result = "1/2-1/2";
        }
      }

      const update = {
        fen:chess.fen(),
        pgn:chess.pgn(),
        turn:chess.turn(),
        white_time:Math.floor(whiteRemaining),
        black_time:Math.floor(blackRemaining),
        last_move_at:new Date().toISOString(),
        status,
        result,
        updated_at:new Date().toISOString()
      };

      const {data,error} = await db
        .from("live_games")
        .update(update)
        .eq("id",onlineGame.id)
        .eq("turn",previous.turn)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      if (!data) {
        throw new Error("Move was not accepted. Refresh the game.");
      }

      onlineGame = data;
      onlineSelected = null;

      renderOnlineBoard();
      updateOnlineClocks();

    } catch(error) {
      console.error("Online move error:",error);

      onlineGame = previous;
      onlineSelected = null;

      renderOnlineBoard();

      toast(error.message || "Could not send your move.");

    } finally {
      onlineBusy = false;
    }
  }

  function subscribeToOnlineGame(gameId) {
    if (!db) return;

    if (onlineChannel) {
      db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineChannel = db.channel("chess-room-"+gameId)
      .on(
        "postgres_changes",
        {
          event:"UPDATE",
          schema:"public",
          table:"live_games",
          filter:"id=eq."+gameId
        },
        payload => {
          if (!payload.new) return;

          onlineGame = payload.new;
          onlineSelected = null;

          renderOnlineBoard();
          updateOnlineClocks();
        }
      )
      .subscribe(status => {
        if (status==="SUBSCRIBED") {
          console.log("Online chess realtime connected.");
        }
      });
  }

  function updateOnlineClocks() {
    if (!onlineGame) return;

    let white = Number(onlineGame.white_time);
    let black = Number(onlineGame.black_time);

    if (onlineGame.status==="active" && onlineGame.last_move_at) {
      const elapsed = Math.max(
        0,
        (Date.now()-new Date(onlineGame.last_move_at).getTime())/1000
      );

      if (onlineGame.turn==="w") {
        white = Math.max(0,white-elapsed);
      } else {
        black = Math.max(0,black-elapsed);
      }
    }

    setText("onlineWhiteClock",formatTime(white));
    setText("onlineBlackClock",formatTime(black));
  }

  function startOnlineClock() {
    clearInterval(onlineClockInterval);

    onlineClockInterval = setInterval(() => {
      updateOnlineClocks();
    },500);
  }

  async function resignOnlineGame() {
    if (!onlineGame || onlineGame.status!=="active") return;

    if (!confirm("Are you sure you want to resign?")) return;

    const result = onlineColor==="w" ? "0-1":"1-0";

    try {
      const {data,error} = await db
        .from("live_games")
        .update({
          status:"finished",
          result,
          updated_at:new Date().toISOString()
        })
        .eq("id",onlineGame.id)
        .eq("status","active")
        .select()
        .single();

      if (error) throw error;

      onlineGame = data;

      renderOnlineBoard();

      setText("onlineGameStatus","You resigned.");

    } catch(error) {
      toast(error.message || "Could not resign.");
    }
  }

  async function leaveOnlineRoom() {
    clearInterval(onlineClockInterval);
    onlineClockInterval = null;

    if (onlineChannel && db) {
      await db.removeChannel(onlineChannel);
      onlineChannel = null;
    }

    onlineGame = null;
    onlineColor = null;
    onlineSelected = null;
    onlineBusy = false;

    $("onlineGameArea")?.classList.add("hidden");
    $("onlineLobby")?.classList.remove("hidden");
    $("createdRoomArea")?.classList.add("hidden");

    onlineMessage("You left the online game.");
  }

  $("createRoomBtn")?.addEventListener("click",createOnlineRoom);
  $("joinRoomBtn")?.addEventListener("click",joinOnlineRoom);
  $("onlineResignBtn")?.addEventListener("click",resignOnlineGame);
  $("leaveRoomBtn")?.addEventListener("click",leaveOnlineRoom);

  $("copyRoomBtn")?.addEventListener("click",async() => {
    const code = $("onlineRoomCode")?.textContent || "";

    try {
      await navigator.clipboard.writeText(code);
      toast("Room code copied.");
    } catch {
      toast("Copy failed. Select the code and copy it manually.");
    }
  });

  /* ==========================================================
     AUTHENTICATION STATUS
     auth.js handles actual registration and login.
  ========================================================== */

  $("closeAuthBtn")?.addEventListener("click",() => {
    $("authSection")?.classList.add("hidden");
  });

  $("authSection")?.addEventListener("click",event => {
    if (event.target===$("authSection")) {
      $("authSection").classList.add("hidden");
    }
  });

  async function refreshAccountStatus() {
    if (!db) return;

    try {
      const {data,error} = await db.auth.getUser();

      if (error) throw error;

      if (data.user) {
        setText("accountStatus",data.user.email || "Logged in");

        $("loginBtn")?.setAttribute("hidden","");
        $("logoutBtn")?.removeAttribute("hidden");
      } else {
        setText("accountStatus","Guest player");

        $("loginBtn")?.removeAttribute("hidden");
        $("logoutBtn")?.setAttribute("hidden","");
      }
    } catch(error) {
      console.warn("Account status error:",error);
    }
  }

  if (db) {
    db.auth.onAuthStateChange(() => {
      refreshAccountStatus();
    });
  }

  /* ==========================================================
     INITIALIZATION
  ========================================================== */

  function initialize() {
    renderProfile();
    renderLessons();
    renderPuzzleStats();

    loadPuzzle();

    newGame();

    setupStockfish();

    refreshAccountStatus();

    console.log("================================");
    console.log("CHESS ARENA INITIALIZED");
    console.log("Offline chess: Ready");
    console.log("Chess lessons: Ready");
    console.log("Chess puzzles: Ready");
    console.log("Player progress: Ready");
    console.log("Online chess: Supabase dependent");
    console.log("================================");
  }

  initialize();

})();
