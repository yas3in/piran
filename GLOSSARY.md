# Piran Chess Analysis

Piran is an independent chess analysis platform that evaluates played games, classifies each move's quality using engine analysis and machine learning, and produces interactive Game Reviews.

## Language

### Core Chess Concepts

**Game**:
A recorded chess match consisting of metadata headers, an initial position, an ordered sequence of legal plies, and an outcome.
_Avoid_: Match, record, PGN file

**Position**:
The complete state of a chessboard at a specific point in a game, including piece placement, side to move, castling rights, en passant target, and move clocks.
_Avoid_: Board state, snapshot, FEN string

**Ply**:
A single half-move played by either White or Black; two consecutive plies form one full move.
_Avoid_: Turn, step, half-step

**Principal Variation (PV)**:
The sequence of best moves predicted by a chess engine starting from a given position.
_Avoid_: Best line, engine line, continuation

### Engine Evaluation & Metrics

**Evaluation**:
A numeric estimate of which side holds an advantage in a position, expressed in centipawns or forced mate distance from the side-to-move or White's perspective.
_Avoid_: Score, rating, value

**Centipawn Loss (CPL)**:
The non-negative drop in evaluation caused by the played move compared to the engine's best move, measured from the moving player's perspective.
_Avoid_: Eval drop, blunder score, penalty

**Expected Points**:
The estimated game score in `[0, 1]` for a position, defined as `P(Win) + 0.5 * P(Draw)`.
_Avoid_: Win probability, win rate, equity

**Expected Points Loss**:
The drop in Expected Points between the position before a ply and the position after it, from the moving player's perspective.
_Avoid_: Win chance loss, equity drop

**Accuracy**:
A player-level summary score (0–100) aggregating how closely a player's moves matched optimal play across a game.
_Avoid_: Precision, CAPS, game score

### Classification & Machine Learning

**Move Classification**:
The quality label assigned to a ply: `Best`, `Excellent`, `Good`, `Inaccuracy`, `Mistake`, `Blunder`, `Great`, `Brilliant`, or `Miss`.
_Avoid_: Move grade, tag, verdict, annotation

**Classification Reason**:
A structured explanation identifying why a ply received its Move Classification, distinguishing deterministic rule checks from model predictions.
_Avoid_: Rationale, comment, note

**Feature Vector**:
The structured set of position, move, and engine-derived attributes extracted for a single ply to feed classification and model inference.
_Avoid_: Input payload, feature row, embedding

**Classification Model**:
A versioned machine learning artifact that predicts calibrated probabilities across Move Classification classes from a Feature Vector.
_Avoid_: AI model, predictor, classifier engine

**Training Dataset**:
A versioned, validated collection of labeled plies partitioned by Game to prevent data leakage during model training and evaluation.
_Avoid_: Corpus, raw games, labeled data

### Analysis Workflow

**Analysis Level**:
A preset profile (`Quick`, `Normal`, or `Deep`) governing engine search depth and time budget per position.
_Avoid_: Quality mode, strength, depth preset

**Analysis Job**:
An asynchronous unit of work that runs engine evaluation, feature extraction, and move classification for a Game while tracking progress and lifecycle state.
_Avoid_: Task, run, pipeline execution

**Game Report**:
The completed analytical summary of a Game, combining per-ply evaluations, Move Classifications, player Accuracies, classification counts, and evaluation graph data.
_Avoid_: Review summary, analysis output, dashboard payload
