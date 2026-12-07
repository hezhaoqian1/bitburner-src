import React, { useState } from "react";
import { GangMemberCard } from "./GangMemberCard";
import { RecruitButton } from "./RecruitButton";
import { useGang } from "./Context";

import { Box, Button, Paper, TextField, Typography } from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";

import { GangMember } from "../GangMember";
import { OptionSwitch } from "../../ui/React/OptionSwitch";

/** React Component for the list of gang members on the management subpage. */
export function GangMemberList(): React.ReactElement {
  const gang = useGang();
  const setRerender = useState(false)[1];
  const [filter, setFilter] = useState("");
  const [ascendOnly, setAscendOnly] = useState(false);

  const handleFilterChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setFilter(event.target.value);
  };

  const trimmedFilter = filter.trim();
  const lowerFilter = trimmedFilter.toLowerCase();
  const isFiltered = trimmedFilter.length > 0 || ascendOnly;
  const members = gang.members
    .filter((member) => member && (lowerFilter === "" || member.name.toLowerCase().includes(lowerFilter)))
    .filter((member) => {
      if (ascendOnly) return member.canAscend();
      return true;
    });

  const emptyMessage =
    ascendOnly && trimmedFilter.length === 0
      ? "No gang members are ready to ascend yet."
      : ascendOnly && trimmedFilter.length > 0
      ? `No ascendable gang members match "${trimmedFilter}".`
      : `No gang members match "${trimmedFilter}".`;

  return (
    <>
      <RecruitButton onRecruit={() => setRerender((old) => !old)} />
      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, m: 1 }}>
        <TextField
          value={filter}
          onChange={handleFilterChange}
          onKeyDown={(event) => {
            if (event.key === "Escape" && filter !== "") {
              setFilter("");
            }
          }}
          autoFocus
          InputProps={{
            startAdornment: <SearchIcon />,
            endAdornment:
              filter !== "" ? (
                <Button
                  size="small"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setFilter("")}
                  sx={{ minWidth: "auto", px: 1 }}
                >
                  Clear
                </Button>
              ) : undefined,
            spellCheck: false,
          }}
          placeholder="Filter by member name"
          sx={{ minWidth: { xs: "240px", sm: "280px" }, width: "25%" }}
        />
        <OptionSwitch
          checked={ascendOnly}
          onChange={(newValue) => setAscendOnly(newValue)}
          text="Show only ascendable"
          tooltip={<>Filter the members list by whether or not the member can be ascended.</>}
        />
        {isFiltered && (
          <Typography variant="body2" color="secondary">
            Showing {members.length} of {gang.members.length}
          </Typography>
        )}
      </Box>
      {gang.members.length > 0 && members.length === 0 ? (
        <Paper sx={{ p: 1.5, m: 1 }}>
          <Typography color="secondary" sx={{ mb: 1 }}>
            {emptyMessage}
          </Typography>
          <Button
            size="small"
            onClick={() => {
              setFilter("");
              setAscendOnly(false);
            }}
          >
            Reset filters
          </Button>
        </Paper>
      ) : (
        <Box display="grid" sx={{ gridTemplateColumns: { xs: "1fr", lg: "repeat(2, 1fr)" }, gap: 1 }}>
          {members.map((member: GangMember) => (
            <GangMemberCard key={member.name} member={member} />
          ))}
        </Box>
      )}
    </>
  );
}
