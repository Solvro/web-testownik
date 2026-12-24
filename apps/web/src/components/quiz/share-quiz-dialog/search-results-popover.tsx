import type { Group, User } from "@testownik/core/user/types";

import { Loader } from "@/components/loader";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PopoverContent } from "@/components/ui/popover";
import { getAccountLevelAvatarClassName } from "@/lib/account-level";
import { cn, getInitials } from "@/lib/utils";

interface SearchResultsPopoverProps {
  searchResults: (User | Group)[];
  searchResultsLoading: boolean;
  handleAddEntity: (entity: User | Group) => void;
  searchQuery: string;
  className?: string;
  ref?: React.Ref<HTMLDivElement>;
}

export function SearchResultsPopover({
  searchResults,
  searchResultsLoading,
  handleAddEntity,
  searchQuery,
  className,
  ref,
}: SearchResultsPopoverProps) {
  return (
    <PopoverContent
      ref={ref}
      align="start"
      side="bottom"
      sideOffset={4}
      className={cn(
        "w-(--anchor-width) max-w-(--available-width) min-w-0 p-0",
        className,
      )}
      initialFocus={false}
    >
      <div
        className="flex max-h-64 flex-col gap-2 overflow-y-auto text-sm"
        data-feedback-hide
      >
        {searchResultsLoading ? (
          <div className="flex justify-center pt-4 pb-8">
            <Loader size={8} />
          </div>
        ) : searchResults.length > 0 ? (
          searchResults.map((result) => (
            <button
              key={result.id}
              type="button"
              className="hover:bg-muted focus:bg-muted flex items-center gap-2 rounded-md px-2 py-1.5 text-left focus:outline-none"
              onClick={() => {
                handleAddEntity(result);
              }}
            >
              <Avatar
                className={cn(
                  "full_name" in result
                    ? getAccountLevelAvatarClassName(result.account_level)
                    : null,
                )}
              >
                <AvatarImage
                  src={result.photo}
                  alt={`Zdjęcie profilowe ${"full_name" in result ? `użytkownika ${result.full_name}` : `grupy ${result.name}`}`}
                />
                <AvatarFallback delay={600}>
                  {getInitials(
                    "full_name" in result ? result.full_name : result.name,
                  )}
                </AvatarFallback>
              </Avatar>
              {"full_name" in result ? result.full_name : result.name}
            </button>
          ))
        ) : searchQuery.length >= 3 ? (
          <span className="text-muted-foreground py-2 text-center">
            Brak wyników
          </span>
        ) : (
          <span className="text-muted-foreground py-2 text-center">
            Wpisz co najmniej 3 znaki
          </span>
        )}
      </div>
    </PopoverContent>
  );
}
