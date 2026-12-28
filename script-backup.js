
// CHESS ARENA - HUMAN VS STOCKFISH AI
// Uses chess.js 0.10.3 and Stockfish 19 Lite Single.

const game = new Chess();

const boardElement = document.getElementById("chessboard");
const statusElement = document.getElementById("gameStatus");
const historyElement = document.getElementById("moveHistory");
const engineStatus = document.getElementById("engineStatus");
const difficultySelect = document.getElementById("difficulty");

const pieces = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
};

let selectedSquare = null;
let legalMoves = [];
let flipped = false;
let aiThinking = false;
let engineReady = false;
let engineBusy = false;
let stockfish = null;

function getSkillLevel() {
  const levels = {
    beginner: 1,
    intermediate: 5,
    advanced: 10,
    expert: 15,
    maximum: 20
  };

  return levels[difficultySelect?.value] ?? 5;
}

function setEngineStatus(message) {
  if (engineStatus) engineStatus.textContent = message;
}

function startEngine() {
  try {
    stockfish = new Worker("./stockfish-19-lite-single.js");

    stockfish.onmessage = function (event) {
      const message = String(event.data).trim();

      if (message === "uciok") {
        stockfish.postMessage(
          "setoption name Skill Level value " + getSkillLevel()
        );
        stockfish.postMessage("isready");
      }

      if (message === "readyok") {
        engineReady = true;
        setEngineStatus("Stockfish AI ready");

        if (game.turn() === "b" && aiThinking && !engineBusy) {
          requestComputerMove();
        }
      }

      if (message.startsWith("bestmove")) {
        engineBusy = false;
        aiThinking = false;

        const match = message.match(
          /bestmove\s+([a-h][1-8])([a-h][1-8])([qrbn])?/
        );

        if (match && game.turn() === "b" && !game.game_over()) {
          const move = game.move({
            from: match[1],
            to: match[2],
            promotion: match[3] || "q"
          });

          if (move) {
            selectedSquare = null;
            legalMoves = [];
            drawBoard();
            updateStatus();
            updateHistory();
          }
        }

        if (game.turn() === "w" || game.game_over()) {
          setEngineStatus("Stockfish AI ready");
        }
      }
    };

    stockfish.onerror = function (error) {
      console.error("Stockfish error:", error);
      engineReady = false;
      aiThinking = false;
      engineBusy = false;
      setEngineStatus("Engine error — check the engine files");
    };

    setEngineStatus("Loading Stockfish...");
    stockfish.postMessage("uci");

  } catch (error) {
    console.error(error);
    setEngineStatus("Could not start Stockfish");
  }
}

function requestComputerMove() {
  if (!stockfish || !engineReady) {
    aiThinking = true;
    setEngineStatus("Waiting for Stockfish...");
    return;
  }

  if (game.turn() !== "b" || game.game_over() || engineBusy) return;

  aiThinking = true;
  engineBusy = true;

  setEngineStatus("Computer is thinking...");
  updateStatus();

  stockfish.postMessage(
    "setoption name Skill Level value " + getSkillLevel()
  );

  stockfish.postMessage("position fen " + game.fen());

  const times = {
    beginner: 300,
    intermediate: 600,
    advanced: 1000,
    expert: 1500,
    maximum: 2500
  };

  const time = times[difficultySelect?.value] ?? 600;

  stockfish.postMessage("go movetime " + time);
}

function drawBoard() {
  if (!boardElement) return;

  boardElement.innerHTML = "";

  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {

      const actualRow = flipped ? 7 - row : row;
      const actualCol = flipped ? 7 - col : col;

      const squareName =
        "abcdefgh"[actualCol] + (8 - actualRow);

      const square = document.createElement("button");
      square.type = "button";
      square.className = "square";

      const isLight = (actualRow + actualCol) % 2 === 0;
      square.classList.add(isLight ? "light" : "dark");

      if (selectedSquare === squareName) {
        square.classList.add("selected");
      }

      const move = legalMoves.find(
        item => item.to === squareName
      );

      if (move) {
        square.classList.add(
          move.flags.includes("c") ? "capture" : "legal"
        );
      }

      const piece = board[actualRow][actualCol];

      if (piece) {
        const pieceElement = document.createElement("span");
        pieceElement.className =
          "piece " + (piece.color === "w" ? "white-piece" : "black-piece");

        pieceElement.textContent = pieces[piece.color][piece.type];
        square.appendChild(pieceElement);
      }

      if (actualCol === 0) {
        const rank = document.createElement("span");
        rank.className = "coordinate rank";
        rank.textContent = 8 - actualRow;
        square.appendChild(rank);
      }

      if (actualRow === 7) {
        const file = document.createElement("span");
        file.className = "coordinate file";
        file.textContent = "abcdefgh"[actualCol];
        square.appendChild(file);
      }

      square.dataset.square = squareName;
      square.addEventListener("click", () => handleSquareClick(squareName));

      boardElement.appendChild(square);
    }
  }
}

function handleSquareClick(square) {
  if (game.game_over() || aiThinking || game.turn() !== "w") return;

  const piece = game.get(square);

  if (selectedSquare) {
    const possibleMove = legalMoves.find(
      move => move.to === square
    );

    if (possibleMove) {
      let promotion;

      if (possibleMove.flags.includes("p")) {
        promotion = (
          prompt("Promote your pawn to q (queen), r (rook), b (bishop), or n (knight):", "q")
          || "q"
        ).toLowerCase();

        if (!["q", "r", "b", "n"].includes(promotion)) {
          promotion = "q";
        }
      }

      const move = game.move({
        from: selectedSquare,
        to: square,
        promotion: promotion || "q"
      });

      selectedSquare = null;
      legalMoves = [];

      if (move) {
        drawBoard();
        updateStatus();
        updateHistory();

        if (!game.game_over()) {
          requestComputerMove();
        }
      }

      return;
    }
  }

  if (piece && piece.color === "w") {
    selectedSquare = square;
    legalMoves = game.moves({
      square: square,
      verbose: true
    });

    drawBoard();
  } else {
    selectedSquare = null;
    legalMoves = [];
    drawBoard();
  }
}

function updateStatus() {
  if (!statusElement) return;

  if (game.in_checkmate()) {
    statusElement.textContent =
      game.turn() === "w"
        ? "Checkmate! Computer wins."
        : "Checkmate! You win!";
  } else if (game.in_stalemate()) {
    statusElement.textContent = "Draw — stalemate!";
  } else if (game.in_draw()) {
    statusElement.textContent = "Game drawn!";
  } else if (aiThinking) {
    statusElement.textContent = "Computer is thinking...";
  } else if (game.turn() === "w") {
    statusElement.textContent =
      "Your turn — play White" +
      (game.in_check() ? " · Check!" : "");
  } else {
    statusElement.textContent = "Computer's turn";
  }
}

function updateHistory() {
  if (!historyElement) return;

  const moves = game.history();
  let output = "";

  for (let i = 0; i < moves.length; i += 2) {
    output +=
      `<div class="history-move">
        <span>${Math.floor(i / 2) + 1}.</span>
        <span>${moves[i]}</span>
        <span>${moves[i + 1] || ""}</span>
      </div>`;
  }

  historyElement.innerHTML = output || "No moves yet";
}

function newGame() {
  if (stockfish && engineBusy) {
    stockfish.postMessage("stop");
  }

  game.reset();
  selectedSquare = null;
  legalMoves = [];
  aiThinking = false;
  engineBusy = false;

  drawBoard();
  updateStatus();
  updateHistory();

  setEngineStatus(
    engineReady ? "Stockfish AI ready" : "Loading Stockfish..."
  );
}

function undoMove() {
  if (stockfish && engineBusy) {
    stockfish.postMessage("stop");
  }

  aiThinking = false;
  engineBusy = false;

  if (game.history().length > 0) {
    game.undo();

    // If the computer already moved, undo its move too.
    if (game.turn() === "b") {
      game.undo();
    }
  }

  selectedSquare = null;
  legalMoves = [];

  drawBoard();
  updateStatus();
  updateHistory();
  setEngineStatus("Stockfish AI ready");
}

function flipBoard() {
  flipped = !flipped;
  drawBoard();
}

// Buttons
document.getElementById("newGameBtn")
  ?.addEventListener("click", newGame);

document.getElementById("undoBtn")
  ?.addEventListener("click", undoMove);

document.getElementById("flipBtn")
  ?.addEventListener("click", flipBoard);

difficultySelect?.addEventListener("change", () => {
  if (stockfish && engineReady && !engineBusy) {
    stockfish.postMessage(
      "setoption name Skill Level value " + getSkillLevel()
    );
  }
});

// Start the website
drawBoard();
updateStatus();
updateHistory();
startEngine();
