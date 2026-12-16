import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  wide = false,
  children,
}: {
  open: boolean;
  /** For content that needs room, such as a photo. */
  wide?: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 bg-scrim backdrop-blur-[2px] data-[state=open]:animate-[fade_150ms_ease-out]" />
        <RadixDialog.Content
          className={`fixed left-1/2 top-1/2 w-[calc(100%-2rem)] ${wide ? 'max-w-4xl' : 'max-w-md'} -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-panel p-6 shadow-lift data-[state=open]:animate-[pop_200ms_var(--ease-spring)]`}
        >
          <RadixDialog.Title className="font-display text-xl font-semibold">
            {title}
          </RadixDialog.Title>
          {description ? (
            <RadixDialog.Description className="mt-1 text-sm text-muted">
              {description}
            </RadixDialog.Description>
          ) : (
            <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
          )}
          <div className="mt-5">{children}</div>
          <RadixDialog.Close
            className="absolute right-4 top-4 rounded-lg p-1.5 text-muted hover:bg-sunken hover:text-ink"
            aria-label="Close"
          >
            <X className="size-4" />
          </RadixDialog.Close>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
