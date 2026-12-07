import { Autocomplete, IconButton, InputAdornment, SxProps, TextField } from "@mui/material";
import ClearIcon from "@mui/icons-material/Clear";
import React, { useState, SyntheticEvent } from "react";
import dice from "fast-dice-coefficient";

type AutoCompleteSearchBoxProps = {
  sx?: SxProps;
  placeholder: string;
  maxSuggestions: number;
  suggestionList: () => string[];
  ignoredTextRegex: RegExp;
  onSelection: (
    event: SyntheticEvent<Element, Event>,
    selection: string,
    options: string[],
    searchValue: string,
  ) => void;
  width?: number;
};

type ScoredItem = {
  item: string;
  normalizedItem: string;
  score: number;
};

export function AutoCompleteSearchBox({
  sx,
  placeholder,
  maxSuggestions,
  suggestionList,
  ignoredTextRegex,
  onSelection,
  width = 500,
}: AutoCompleteSearchBoxProps) {
  const [options, setOptions] = useState<string[]>([]);
  const [searchValue, setSearchValue] = useState("");

  const handleClear = (): void => {
    setSearchValue("");
    setOptions([]);
  };

  return (
    <Autocomplete
      freeSolo
      disableClearable
      /**
       * onChange of Autocomplete (not this TextField) is only called when the current value has been changed. This
       * means that onChange will not be called if the player chooses an option again. For example:
       * - Type "ns" -> Choose "bitburner.ns.md": Triggered.
       * - Type "ns" -> Choose "bitburner.ns.md" -> Close popup -> Choose "bitburner.ns.md" again: Not triggered.
       *
       * If we set "value" to a static value here, onChange will always be called.
       */
      value=""
      sx={sx}
      options={options}
      inputValue={searchValue}
      renderInput={(params) => (
        <TextField
          {...params}
          sx={{ minWidth: { xs: "200px", sm: `${width}px` }, width: "100%" }}
          placeholder={placeholder}
          InputProps={{
            ...params.InputProps,
            endAdornment: (
              <>
                {searchValue.length > 0 && (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      tabIndex={-1}
                      aria-label="Clear search"
                      onClick={handleClear}
                      onMouseDown={(event) => event.preventDefault()}
                    >
                      <ClearIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                )}
                {params.InputProps.endAdornment}
              </>
            ),
          }}
          inputProps={{
            ...params.inputProps,
            onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
              if (event.key === "Escape" && (searchValue.length > 0 || options.length > 0)) {
                handleClear();
              }
              params.inputProps.onKeyDown?.(event);
            },
          }}
          onChange={(event) => {
            const value = event.target.value;
            setSearchValue(value);
            const trimmedValue = value.trim();
            /**
             * Only support strings having length in the range of [2, 100].
             * - With only 1 char, the score is always 0.
             * - There is no reason to support unreasonably long queries.
             */
            if (trimmedValue.length <= 1 || trimmedValue.length > 100) {
              setOptions([]);
              return;
            }
            const normalizedQuery = trimmedValue.toLowerCase();
            const scoredSuggestions: ScoredItem[] = suggestionList().map((item) => ({
              item,
              normalizedItem: item.toLowerCase(),
              score: dice(normalizedQuery, item.replace(ignoredTextRegex, "").toLowerCase()),
            }));
            const sortByScore = (a: ScoredItem, b: ScoredItem) => b.score - a.score;
            const matchedSuggestions = scoredSuggestions
              .filter((v) => v.normalizedItem.includes(normalizedQuery))
              .sort(sortByScore);
            const unmatchedSuggestions = scoredSuggestions
              .filter((v) => !v.normalizedItem.includes(normalizedQuery) && v.score > 0)
              .sort(sortByScore);
            const results = [...matchedSuggestions, ...unmatchedSuggestions].map((v) => v.item);
            setOptions(results.slice(0, maxSuggestions));
          }}
        />
      )}
      filterOptions={(options) => options}
      onChange={(event, selection) => onSelection(event, selection, options, searchValue)}
    />
  );
}
