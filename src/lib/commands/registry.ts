import { useEffect, useState } from "react";
import { create } from "zustand";
import { debounce } from "./debounce";

export type CommandGroup = "Navigation" | "Wallet" | "Preferences" | "Recent" | "Solvers";

export const GROUP_ORDER: CommandGroup[] = ["Recent", "Navigation", "Wallet", "Preferences", "Solvers"];
export type CommandDefinition = {
  id: string;
  title: string;
  keywords?: string[];
  group: CommandGroup;
  /** Short right-aligned hint (route, shortcut, …). */
  hint?: string;
  /** Hide the command when this returns false (e.g. "Disconnect" while disconnected). */
  when?: () => boolean;
  /** Dangerous commands require a second Enter to confirm. */
  dangerous?: boolean;
  run: () => void | Promise<void>;
};

/**
 * Stable DOM id for a command's option element in the palette listbox.
 * Used by `aria-activedescendant` on the palette input so screen readers
 * announce the highlighted result as the user arrows through the list.
 */
export function commandOptionId(commandId: string): string {
  return `command-option-${commandId}`;
}

type RegistryState = {
  commands: Record<string, CommandDefinition>;
  register: (commands: CommandDefinition[]) => () => void;
};

export const useCommandRegistry = create<RegistryState>()((set) => ({
  commands: {},
  register: (commands) => {
    set((state) => {
      const next = { ...state.commands };
      for (const command of commands) next[command.id] = command;
      return { commands: next };
    });
    return () =>
      set((state) => {
        const next = { ...state.commands };
        // Only drop entries still owned by this registration.
        for (const command of commands) if (next[command.id] === command) delete next[command.id];
        return { commands: next };
      });
  },
}));

/** Registers commands outside React. Returns an unregister function. */
export function registerCommand(command: CommandDefinition): () => void {
  return useCommandRegistry.getState().register([command]);
}

/** Returns true when a command id is currently registered. */
export function isRegisteredCommand(id: string): boolean {
  return STATIC_NAV_COMMANDS.some((c) => c.id === id) || id in useCommandRegistry.getState().commands;
}

/** Whether a command with this id is currently registered. */
  return Object.hasOwn(useCommandRegistry.getState().commands, id);

/** Registers commands for the lifetime of the calling component. */
export function useRegisterCommands(commands: CommandDefinition[]): void {
  useEffect(() => useCommandRegistry.getState().register(commands), [commands]);
}

export type StaticNavCommand = {
  id: string;
  title: string;
  href: string;
  keywords?: string[];
};

export function buildStaticNavCommands(): StaticNavCommand[] {
  return [
    { id: "nav-swap", title: "Swap", href: "/", keywords: ["home", "trade"] },
    { id: "nav-explore", title: "Explore intents", href: "/explore", keywords: ["intents", "history"] },
    { id: "nav-solve", title: "Become a solver", href: "/solve", keywords: ["solver", "liquidity"] },
    { id: "nav-my-intents", title: "My Intents", href: "/my-intents", keywords: ["mine", "history"] },
  ];
}

/** Built once at module load; the static nav palette does not depend on runtime state. */
export const STATIC_NAV_COMMANDS: StaticNavCommand[] = buildStaticNavCommands();

/**
 * Debounces a command palette query before it is passed to the fuzzy matcher.
 * The raw input value stays immediate; only the value used for matching is
 * delayed so the registry is not re-scanned on every keystroke. Any pending
 * debounce is cancelled on unmount so no state update fires after close.
 */
export function useDebouncedCommandQuery(query: string, delay = 100): string {
  const [debounced, setDebounced] = useState(query);

  useEffect(() => {
    const schedule = debounce((value: string) => setDebounced(value), delay);
    schedule(query);
    return () => schedule.cancel();
  }, [query, delay]);

  return debounced;
}

/**
 * Stable DOM id for a command palette result option, used to wire
 * `aria-activedescendant` on the palette input to the highlighted option.
 */
export function getCommandOptionId(commandId: string): string {
  return `command-option-${commandId}`;
}

/**
 * Builds the accessibility props for the command palette results listbox.
 * The container is a `listbox`; each result is an `option` whose
 * `aria-selected` reflects whether it is the currently highlighted match.
 */
export function getCommandListboxProps(): { role: "listbox"; "aria-label": string } {
  return { role: "listbox", "aria-label": "Command results" };
}

export function getCommandOptionProps(
  commandId: string,
  isActive: boolean,
): { id: string; role: "option"; "aria-selected": boolean } {
  return { id: getCommandOptionId(commandId), role: "option", "aria-selected": isActive };
}

/**
 * `aria-activedescendant` value for the palette input: the id of the
 * highlighted option, or `undefined` when nothing is highlighted.
 */
export function getActiveDescendant(activeCommandId: string | null | undefined): string | undefined {
  return activeCommandId ? getCommandOptionId(activeCommandId) : undefined;
}

/** Polite live-region text announcing the number of matches. */
export function getMatchCountAnnouncement(count: number): string {
  if (count === 0) return "No commands found";
  return count === 1 ? "1 command available" : `${count} commands available`;
}
