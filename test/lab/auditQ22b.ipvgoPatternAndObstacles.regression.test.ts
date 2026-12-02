import { GoColor, GoOpponent } from "@enums";
import { setPlayer } from "@player";
import { WHRNG } from "../../src/Casino/RNG";
import { boardStateFromSimpleBoard } from "../../src/Go/boardAnalysis/boardAnalysis";
import { findAnyMatchedPatterns } from "../../src/Go/boardAnalysis/patternMatching";
import { getNewBoardState } from "../../src/Go/boardState/boardState";
import { addObstacles } from "../../src/Go/boardState/offlineNodes";
import { PlayerObject } from "../../src/PersonObjects/Player/PlayerObject";

describe("Wave Q22-B: IPvGO Edge Pattern Matching & Rotated Dead-Corner Obstacle Generation", () => {
  beforeEach(() => {
    setPlayer(new PlayerObject());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("Q22-B1: patternMatching matches ' ' on all four out-of-bounds board edges as well as offline '#' nodes", async () => {
    // Side pattern "chase" (["X.?", "O.?", "   "]) placed on each of the 4 board edges,
    // where out-of-bounds neighbors in getNeighborhood() are `undefined`, not `null`.
    const edgeCases: ReadonlyArray<{
      label: string;
      simpleBoard: string[];
      target: readonly [number, number];
    }> = [
      {
        label: "bottom edge (x + 1 out of bounds)",
        simpleBoard: [".....", ".....", ".....", ".X...", ".O..."],
        target: [4, 2],
      },
      {
        label: "top edge (x - 1 out of bounds)",
        simpleBoard: [".O...", ".X...", ".....", ".....", "....."],
        target: [0, 2],
      },
      {
        label: "left edge (y - 1 out of bounds)",
        simpleBoard: [".....", "OX...", ".....", ".....", "....."],
        target: [2, 0],
      },
      {
        label: "right edge (y + 1 out of bounds)",
        simpleBoard: [".....", "...XO", ".....", ".....", "....."],
        target: [2, 4],
      },
      {
        label: "offline '#' wall (null points still match ' ')",
        simpleBoard: [".....", ".....", ".X...", ".O...", "#####"],
        target: [3, 2],
      },
    ];

    for (const { label, simpleBoard, target } of edgeCases) {
      const boardState = boardStateFromSimpleBoard(simpleBoard);
      const [tx, ty] = target;
      const targetPoint = boardState.board[tx]?.[ty];
      if (!targetPoint) {
        throw new Error(`Expected open point at (${tx}, ${ty}) for ${label}`);
      }
      const matched = await findAnyMatchedPatterns(boardState.board, GoColor.black, [targetPoint], true, 0);
      expect(matched).not.toBeNull();
      expect(matched?.x).toBe(tx);
      expect(matched?.y).toBe(ty);
    }

    // Negative checks:
    // 1) An empty board edge with no adjacent stones must NOT match a side pattern.
    const emptyEdgeState = boardStateFromSimpleBoard([".....", ".X...", ".O...", ".....", "....."]);
    const emptyEdgePoint = emptyEdgeState.board[4]?.[2];
    if (!emptyEdgePoint) {
      throw new Error("Expected open edge point at (4, 2)");
    }
    const emptyMatch = await findAnyMatchedPatterns(emptyEdgeState.board, GoColor.black, [emptyEdgePoint], true, 0);
    expect(emptyMatch).toBeNull();

    // 2) An interior point with the chase X/O shape but non-edge stones on the third row must NOT match "   ".
    const interiorState = boardStateFromSimpleBoard([".....", ".X...", ".O...", "..X..", "....."]);
    const interiorPoint = interiorState.board[2]?.[2];
    if (!interiorPoint) {
      throw new Error("Expected open interior point at (2, 2)");
    }
    const interiorMatch = await findAnyMatchedPatterns(interiorState.board, GoColor.black, [interiorPoint], true, 0);
    expect(interiorMatch).toBeNull();
  });

  test("Q22-B2: addObstacles/addDeadCorner removes the 2nd opposite corner after 180-degree rotation using rotated indices", () => {
    // Returning 0 from WHRNG.random deterministically selects:
    //   shouldRemoveCorner = true (scale = 4 on 13x13 board),
    //   1st addDeadCorner removes 4x4 = 16 nodes,
    //   2nd opposite addDeadCorner triggers (!random(0, 3)) and removes 2x2 = 4 nodes after 180-degree rotation,
    //   0 extra rotations and 0 random edge dead nodes.
    jest.spyOn(WHRNG.prototype, "random").mockReturnValue(0);

    const boardState = getNewBoardState(13, GoOpponent.Netburners, false);
    addObstacles(boardState);

    const board = boardState.board;
    // After 180-degree rotation, 1st dead corner (4x4) is at bottom-right (9..12, 9..12)
    for (let x = 9; x < 13; x++) {
      for (let y = 9; y < 13; y++) {
        expect(board[x][y]).toBeNull();
      }
    }

    // 2nd opposite dead corner (scale - 2 = 2, 2x2) MUST be removed at top-left (0..1, 0..1)
    expect(board[0][0]).toBeNull();
    expect(board[0][1]).toBeNull();
    expect(board[1][0]).toBeNull();
    expect(board[1][1]).toBeNull();

    // Exact offline count = 16 (first corner) + 4 (opposite corner) = 20
    let offlineCount = 0;
    for (let x = 0; x < 13; x++) {
      for (let y = 0; y < 13; y++) {
        const pt = board[x][y];
        if (pt === null) {
          offlineCount++;
        } else {
          // Verify resetCoordinates synchronized all surviving points
          expect(pt.x).toBe(x);
          expect(pt.y).toBe(y);
        }
      }
    }
    expect(offlineCount).toBe(20);
  });
});
