import * as React from "react";
import { type Fragment } from "../Fragment";
import { Effect, FragmentTypeEnum } from "../FragmentType";
import { StaneksGift } from "../StaneksGift";
import { FragmentInspector } from "./FragmentInspector";
import { FragmentSelector, isUIFragment, NoneFragment, type UIFragment } from "./FragmentSelector";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { Modal } from "../../ui/React/Modal";
import { Table } from "../../ui/React/Table";
import { useRerender } from "../../ui/React/hooks";
import { Grid } from "./Grid";
import { normalizeFragmentRotation, zeros } from "../Helper";
import { ActiveFragmentSummary } from "./ActiveFragmentSummary";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

interface IProps {
  gift: StaneksGift;
  onBoardChange?: () => void;
}

function buildGhostGrid(
  width: number,
  height: number,
  worldX: number,
  worldY: number,
  rotation: number,
  fragment: Fragment,
): number[][] {
  const newgrid = zeros(width, height);
  for (let y = 0; y < fragment.height(rotation); y++) {
    for (let x = 0; x < fragment.width(rotation); x++) {
      if (!fragment.fullAt(x, y, rotation)) continue;
      if (worldX + x < 0 || worldX + x > newgrid.length - 1) continue;
      if (worldY + y < 0 || worldY + y > newgrid[worldX + x].length - 1) continue;
      newgrid[worldX + x][worldY + y] = 1;
    }
  }
  return newgrid;
}

export function MainBoard(props: IProps): React.ReactElement {
  const rerender = useRerender();
  const [pos, setPos] = React.useState<[number, number]>([0, 0]);
  const [hasHovered, setHasHovered] = React.useState(false);
  const [rotation, setRotation] = React.useState(0);
  const [selectedFragment, setSelectedFragment] = React.useState<UIFragment | Fragment>(NoneFragment);
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false);

  const width = props.gift.width();
  const height = props.gift.height();
  const isPlacing = !isUIFragment(selectedFragment);
  const isDeleteMode = isUIFragment(selectedFragment) && selectedFragment.type === "Delete";
  const normalizedRotation = normalizeFragmentRotation(rotation);
  const rotationDegrees = normalizedRotation * 90;

  let placementIssue: string | null = null;
  if (isPlacing && hasHovered) {
    if (props.gift.count(selectedFragment) >= selectedFragment.limit) {
      placementIssue = "Placement limit reached (0 remaining)";
    } else if (
      pos[0] < 0 ||
      pos[1] < 0 ||
      pos[0] + selectedFragment.width(normalizedRotation) > width ||
      pos[1] + selectedFragment.height(normalizedRotation) > height
    ) {
      placementIssue = "Out of bounds";
    } else if (!props.gift.canPlace(pos[0], pos[1], normalizedRotation, selectedFragment)) {
      placementIssue = "Overlaps another fragment";
    }
  }

  const canPlaceGhost = isPlacing ? placementIssue === null : true;
  const ghostGrid =
    isPlacing && hasHovered
      ? buildGhostGrid(width, height, pos[0], pos[1], normalizedRotation, selectedFragment)
      : zeros(width, height);

  function notifyBoardChange(): void {
    rerender();
    props.onBoardChange?.();
  }

  function enterCell(worldX: number, worldY: number): void {
    setPos([worldX, worldY]);
    setHasHovered(true);
  }

  function deleteAt(worldX: number, worldY: number): boolean {
    const f = props.gift.fragmentAt(worldX, worldY);
    if (f === undefined) return false;
    return props.gift.delete(f.x, f.y);
  }

  function clickAt(worldX: number, worldY: number): void {
    setPos([worldX, worldY]);
    setHasHovered(true);
    if (isUIFragment(selectedFragment)) {
      if (selectedFragment.type === "Delete" && deleteAt(worldX, worldY)) {
        notifyBoardChange();
      }
      return;
    }
    if (!props.gift.canPlace(worldX, worldY, normalizedRotation, selectedFragment)) {
      return;
    }
    if (props.gift.place(worldX, worldY, normalizedRotation, selectedFragment)) {
      notifyBoardChange();
    }
  }

  function confirmClear(): void {
    props.gift.clear();
    setConfirmClearOpen(false);
    notifyBoardChange();
  }

  function updateSelectedFragment(fragment: UIFragment | Fragment): void {
    setSelectedFragment(fragment);
    setHasHovered(false);
  }

  React.useEffect(() => {
    function doRotate(event: KeyboardEvent): void {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "q") {
        setRotation((prev) => normalizeFragmentRotation(prev - 1));
      } else if (key === "e") {
        setRotation((prev) => normalizeFragmentRotation(prev + 1));
      }
    }
    document.addEventListener("keydown", doRotate);
    return () => document.removeEventListener("keydown", doRotate);
  }, []);

  const isEmpty = props.gift.fragments.length === 0;
  const placingLabel = isPlacing
    ? selectedFragment.type === FragmentTypeEnum.Booster
      ? "Booster Fragment"
      : Effect(selectedFragment.type)
    : "";

  return (
    <>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, mb: 1 }}>
        <Tooltip title={isPlacing ? "Rotate fragment counter-clockwise (Q)" : "Select a fragment to rotate"}>
          <span>
            <Button
              size="small"
              disabled={!isPlacing}
              onClick={() => setRotation((prev) => normalizeFragmentRotation(prev - 1))}
            >
              Rotate Left (Q)
            </Button>
          </span>
        </Tooltip>
        <Tooltip title={isPlacing ? "Rotate fragment clockwise (E)" : "Select a fragment to rotate"}>
          <span>
            <Button
              size="small"
              disabled={!isPlacing}
              onClick={() => setRotation((prev) => normalizeFragmentRotation(prev + 1))}
            >
              Rotate Right (E)
            </Button>
          </span>
        </Tooltip>
        <Typography variant="body2" color="secondary">
          Rotation: {rotationDegrees}°
        </Typography>
        {isDeleteMode ? (
          <Typography variant="body2" sx={{ color: "warning.main", fontWeight: 600 }}>
            Delete mode — click a fragment to remove
          </Typography>
        ) : isPlacing ? (
          <Typography variant="body2" color="primary" sx={{ fontWeight: 600 }}>
            Placing {placingLabel} — click grid to place
          </Typography>
        ) : (
          <Typography variant="body2" color="secondary">
            Inspecting — hover or click any placed fragment
          </Typography>
        )}
      </Box>

      {placementIssue !== null && (
        <Typography variant="body2" sx={{ color: "error.main", mb: 0.75 }}>
          Cannot place at [{pos[0]}, {pos[1]}]: {placementIssue}
        </Typography>
      )}

      <Box display="flex" sx={{ mb: 1, flexWrap: "wrap", gap: 1 }}>
        <Table>
          <Grid
            width={width}
            height={height}
            ghostGrid={ghostGrid}
            canPlaceGhost={canPlaceGhost}
            ghostIsBooster={isPlacing && selectedFragment.type === FragmentTypeEnum.Booster}
            gift={props.gift}
            enter={enterCell}
            click={clickAt}
          />
        </Table>
        <FragmentInspector gift={props.gift} x={pos[0]} y={pos[1]} fragment={props.gift.fragmentAt(pos[0], pos[1])} />
      </Box>
      <Box display="flex" sx={{ mb: 1 }}>
        <FragmentSelector gift={props.gift} selectFragment={updateSelectedFragment} />
      </Box>

      <ActiveFragmentSummary gift={props.gift} />

      <Tooltip
        title={
          isEmpty ? (
            <Typography>Grid is already empty</Typography>
          ) : (
            <Typography>
              WARNING: This will remove all active fragments from the grid. <br />
              All accumulated charge will be lost.
            </Typography>
          )
        }
      >
        <span>
          <Button disabled={isEmpty} color="error" onClick={() => setConfirmClearOpen(true)}>
            Clear grid
          </Button>
        </span>
      </Tooltip>

      <Modal open={confirmClearOpen} onClose={() => setConfirmClearOpen(false)}>
        <Typography variant="h6" color="warning.main" sx={{ mb: 1 }}>
          Clear Stanek&apos;s Gift Grid?
        </Typography>
        <Typography sx={{ mb: 2 }}>
          This will remove all {props.gift.fragments.length} placed fragment
          {props.gift.fragments.length === 1 ? "" : "s"} from the grid and permanently wipe all accumulated charge.
        </Typography>
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button color="error" onClick={confirmClear}>
            Clear Grid
          </Button>
          <Button onClick={() => setConfirmClearOpen(false)}>Cancel</Button>
        </Box>
      </Modal>
    </>
  );
}
