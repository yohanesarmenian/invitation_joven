import type { ReactNode } from "react";

// Radix renders closed menus and select lists only on the client; these stand-ins render them inline for SSR tests.
const pass = ({ children }: { children?: ReactNode }) => <>{children}</>;

export const inlineDropdownMenu = {
  DropdownMenu: pass,
  DropdownMenuTrigger: pass,
  DropdownMenuContent: pass,
  DropdownMenuGroup: pass,
  DropdownMenuLabel: pass,
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuItem: ({
    children,
    asChild,
    ...props
  }: {
    children?: ReactNode;
    asChild?: boolean;
    onSelect?: () => void;
  }) =>
    asChild ? (
      <>{children}</>
    ) : (
      <div role="menuitem" {...props}>
        {children}
      </div>
    ),
};

export const inlineSelect = {
  Select: pass,
  SelectTrigger: pass,
  SelectContent: pass,
  SelectGroup: pass,
  SelectValue: () => null,
  SelectItem: ({ children }: { children?: ReactNode }) => (
    <span role="option" aria-selected={false}>
      {children}
    </span>
  ),
};
