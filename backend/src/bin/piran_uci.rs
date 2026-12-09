use std::io::{self, BufRead, Write};

use piran_backend::piran_engine::{SearchEngine, SearchLimits};
use shakmaty::{fen::Fen, uci::UciMove, CastlingMode, Chess, Color, Position};

fn parse_position(tokens: &[&str]) -> Option<Chess> {
    if tokens.is_empty() {
        return None;
    }

    let mut idx = 0usize;
    let mut pos = if tokens[idx] == "startpos" {
        idx += 1;
        Chess::default()
    } else if tokens[idx] == "fen" {
        idx += 1;
        let moves_pos = tokens[idx..]
            .iter()
            .position(|&t| t == "moves")
            .map(|rel| idx + rel)
            .unwrap_or(tokens.len());
        let fen_str = tokens[idx..moves_pos].join(" ");
        let parsed: Fen = fen_str.parse().ok()?;
        let chess: Chess = parsed.into_position(CastlingMode::Standard).ok()?;
        idx = moves_pos;
        chess
    } else {
        return None;
    };

    if idx < tokens.len() && tokens[idx] == "moves" {
        for mv_str in &tokens[idx + 1..] {
            let Ok(uci) = mv_str.parse::<UciMove>() else {
                break;
            };
            let Ok(mv) = uci.to_move(&pos) else {
                break;
            };
            pos.play_unchecked(&mv);
        }
    }
    Some(pos)
}

fn parse_go_limits(tokens: &[&str], turn: Color) -> SearchLimits {
    let mut max_depth = 8u8;
    let mut movetime: Option<u64> = None;
    let mut wtime: Option<u64> = None;
    let mut btime: Option<u64> = None;
    let mut winc = 0u64;
    let mut binc = 0u64;

    let mut i = 0usize;
    while i < tokens.len() {
        match tokens[i] {
            "depth" if i + 1 < tokens.len() => {
                if let Ok(d) = tokens[i + 1].parse::<u8>() {
                    max_depth = d.clamp(1, 20);
                }
                i += 2;
            }
            "movetime" if i + 1 < tokens.len() => {
                movetime = tokens[i + 1].parse::<u64>().ok();
                i += 2;
            }
            "wtime" if i + 1 < tokens.len() => {
                wtime = tokens[i + 1].parse::<u64>().ok();
                i += 2;
            }
            "btime" if i + 1 < tokens.len() => {
                btime = tokens[i + 1].parse::<u64>().ok();
                i += 2;
            }
            "winc" if i + 1 < tokens.len() => {
                winc = tokens[i + 1].parse::<u64>().unwrap_or(0);
                i += 2;
            }
            "binc" if i + 1 < tokens.len() => {
                binc = tokens[i + 1].parse::<u64>().unwrap_or(0);
                i += 2;
            }
            _ => i += 1,
        }
    }

    let time_limit_ms = if let Some(mt) = movetime {
        Some(mt.max(10))
    } else {
        let (remaining, inc) = match turn {
            Color::White => (wtime, winc),
            Color::Black => (btime, binc),
        };
        remaining.map(|rem| ((rem / 28) + (inc / 2)).clamp(25, 10_000))
    };

    SearchLimits {
        max_depth,
        time_limit_ms,
    }
}

fn main() {
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    let mut pos = Chess::default();
    let mut engine = SearchEngine::new();

    for line in stdin.lock().lines() {
        let Ok(raw) = line else { break };
        let tokens: Vec<&str> = raw.split_whitespace().collect();
        if tokens.is_empty() {
            continue;
        }

        match tokens[0] {
            "uci" => {
                let _ = writeln!(stdout, "id name Piran Engine 1.0");
                let _ = writeln!(stdout, "id author Piran");
                let _ = writeln!(stdout, "uciok");
                let _ = stdout.flush();
            }
            "isready" => {
                let _ = writeln!(stdout, "readyok");
                let _ = stdout.flush();
            }
            "ucinewgame" => {
                engine.clear();
                pos = Chess::default();
            }
            "position" => {
                if let Some(next_pos) = parse_position(&tokens[1..]) {
                    pos = next_pos;
                }
            }
            "go" => {
                let limits = parse_go_limits(&tokens[1..], pos.turn());
                if let Some(outcome) = engine.search(&pos, limits) {
                    let pv_str = outcome.pv.join(" ");
                    let _ = writeln!(
                        stdout,
                        "info depth {} score cp {} nodes {} pv {}",
                        outcome.depth, outcome.score_cp, outcome.nodes, pv_str
                    );
                    let _ = writeln!(stdout, "bestmove {}", outcome.best_move_uci);
                } else {
                    let _ = writeln!(stdout, "bestmove 0000");
                }
                let _ = stdout.flush();
            }
            "quit" => break,
            _ => {}
        }
    }
}
