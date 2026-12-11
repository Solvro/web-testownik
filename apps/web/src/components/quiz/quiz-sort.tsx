import type { QuizMetadata, SharedQuiz } from "@testownik/core/quiz/types";
import {
  ArrowDownAZIcon,
  ArrowDownUpIcon,
  ArrowDownZAIcon,
  CalendarArrowDownIcon,
  CalendarArrowUpIcon,
  HistoryIcon,
  SearchIcon,
  X as XIcon,
} from "lucide-react";
import { ViewTransition, useState } from "react";

import type { QuizComparator } from "@/components/quiz/helpers/quiz-sort";
import { quizSortComparators } from "@/components/quiz/helpers/quiz-sort";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface Option {
  label: string;
  icon: React.ReactNode;
  comparator: QuizComparator;
}

interface QuizSortProps {
  onSortChange: (
    comparator: (
      a: QuizMetadata | SharedQuiz,
      b: QuizMetadata | SharedQuiz,
    ) => number,
  ) => void;
  onNameFilterChange: (value: string) => void;
  onResetFilters: () => void;
}

const sortingOptions: Record<string, Option> = {
  ascending: {
    label: "A → Z",
    icon: <ArrowDownAZIcon />,
    comparator: quizSortComparators.ascending,
  },
  descending: {
    label: "Z → A",
    icon: <ArrowDownZAIcon />,
    comparator: quizSortComparators.descending,
  },
  lastest: {
    label: "Najnowsze",
    icon: <CalendarArrowDownIcon />,
    comparator: quizSortComparators.latest,
  },
  oldest: {
    label: "Najstarsze",
    icon: <CalendarArrowUpIcon />,
    comparator: quizSortComparators.oldest,
  },
  lastUsed: {
    label: "Ostatnio używane",
    icon: <HistoryIcon />,
    comparator: quizSortComparators.lastUsed,
  },
};

export function QuizSort({
  onSortChange,
  onNameFilterChange,
  onResetFilters,
}: QuizSortProps) {
  const [selectedOption, setSelectedOption] = useState<Option | null>(
    sortingOptions.lastUsed,
  );
  const [searchValue, setSearchValue] = useState<string>("");

  const isFiltered =
    selectedOption !== sortingOptions.lastUsed || searchValue !== "";

  const handleClearFilters = () => {
    setSelectedOption(sortingOptions.lastUsed);
    setSearchValue("");
    onNameFilterChange("");
    onSortChange(quizSortComparators.lastUsed);
  };

  return (
    <div className="flex flex-1 flex-row items-center justify-end gap-2">
      <ViewTransition name="quiz-info">
        <div className="flex flex-row items-center gap-2">
          {isFiltered ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => {
                      onResetFilters();
                      handleClearFilters();
                    }}
                    aria-label="Wyczyść filtry"
                  >
                    <XIcon />
                  </Button>
                }
              ></TooltipTrigger>
              <TooltipContent>Wyczyść filtry</TooltipContent>
            </Tooltip>
          ) : null}
          <InputGroup className="w-full sm:w-xs">
            <InputGroupInput
              placeholder="Wyszukaj quiz"
              value={searchValue}
              onChange={(event) => {
                setSearchValue(event.target.value);
                onNameFilterChange(event.target.value);
              }}
            />
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
          </InputGroup>
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="Sortuj quizy"
                      >
                        {selectedOption === null ? (
                          <ArrowDownUpIcon />
                        ) : (
                          selectedOption.icon
                        )}
                      </Button>
                    }
                  ></DropdownMenuTrigger>
                }
              ></TooltipTrigger>
              <TooltipContent>Sortuj</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end">
              {Object.values(sortingOptions).map((option) => (
                <DropdownMenuItem
                  key={option.label}
                  onClick={() => {
                    setSelectedOption(option);
                    onSortChange(option.comparator);
                  }}
                  className="flex w-auto justify-between"
                >
                  {option.label}
                  {option.icon}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </ViewTransition>
    </div>
  );
}
