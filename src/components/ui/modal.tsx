"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

import { useOverlayHistory } from "@/hooks/use-overlay-history";
import { cn } from "@/lib/cn";

import { ICONS } from "@/config/figma-assets";

import { ActionPair, Button, type ButtonVariant } from "./button";
import { Icon } from "./icon";
import { ScrollArea } from "./scroll-cue";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  /** History key (`#key`): Back closes the modal. Nest with "parent/child". */
  historyKey: string;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Action row; use ActionPair for two buttons. */
  actions?: ReactNode;
  testId?: string | undefined;
  /** "lg": a wider card from `sm` (embedded forms); the phone sheet is unchanged. */
  size?: "sm" | "lg";
  /** Shows a close button in the header with this accessible name ("Close feedback"). */
  closeLabel?: string | undefined;
  /** Body height cap; embedded content that sizes itself may need more of the screen. */
  bodyClassName?: string | undefined;
};

/**
 * In-app dialog on the browser's <dialog> top layer (above every app layer; the page behind is
 * inert and scroll-locked). Phones: a bottom sheet within thumb reach. From `sm`: a centred card.
 * Escape, the scrim, Back and the actions all close it; focus returns to the opener.
 */
export function Modal({
  open,
  onClose,
  historyKey,
  title,
  description,
  children,
  actions,
  testId,
  size = "sm",
  closeLabel,
  bodyClassName,
}: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  const bodyId = useId();
  useOverlayHistory(open, onClose, historyKey);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      opener.current = document.activeElement;
      if (typeof el.showModal === "function") el.showModal();
      else el.setAttribute("open", "");
    } else if (!open && el.open) {
      if (typeof el.close === "function") el.close();
      else el.removeAttribute("open");
      if (opener.current instanceof HTMLElement) opener.current.focus();
      opener.current = null;
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={description ? bodyId : undefined}
      data-testid={testId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className={cn(
        "m-0 w-full max-w-none overflow-visible bg-transparent p-0 backdrop:bg-black/35 backdrop:backdrop-blur-[2px]",
        "max-sm:mt-auto max-sm:mb-0 max-sm:max-h-[85dvh]",
        size === "lg" ? "sm:m-auto sm:max-w-xl" : "sm:m-auto sm:max-w-sm",
      )}
    >
      {open && (
        <div className="flex max-h-[85dvh] flex-col gap-4 rounded-t-3xl bg-white px-5 pt-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-lg sm:max-h-[80dvh] sm:rounded-3xl sm:p-6">
          <span
            aria-hidden
            className="mx-auto -mt-1 h-1 w-10 rounded-full bg-neutral-200 sm:hidden"
          />
          <div className="-mb-2.5 flex items-center justify-between gap-3">
            <h2 id={titleId} className="text-xl leading-tight font-bold text-text">
              {title}
            </h2>
            {closeLabel ? (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="-my-2 -mr-2 flex size-(--control) shrink-0 items-center justify-center rounded-full"
              >
                <Icon asset={ICONS.closeCircle} size={32} />
              </button>
            ) : null}
          </div>
          {/* Long bodies scroll inside the sheet (with the scroll cue); title and actions stay. */}
          <ScrollArea
            className="flex-[0_1_auto]"
            viewportClassName={bodyClassName ?? "max-h-[60dvh]"}
          >
            {description && (
              <div id={bodyId} className="text-base leading-normal text-text-muted">
                {description}
              </div>
            )}
            {children}
          </ScrollArea>
          {actions}
        </div>
      )}
    </dialog>
  );
}

/** Confirmation dialog: Cancel | <action>. Destructive actions use the destructive style. */
export function ConfirmDialog({
  open,
  onCancel,
  onConfirm,
  historyKey,
  title,
  description,
  confirmLabel,
  tone = "destructive",
  testId,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  historyKey: string;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  tone?: Extract<ButtonVariant, "primary" | "destructive">;
  testId?: string | undefined;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      historyKey={historyKey}
      title={title}
      description={description}
      testId={testId}
      actions={
        <ActionPair>
          <Button variant="secondary" size="md" onClick={onCancel} autoFocus>
            Cancel
          </Button>
          <Button
            // `cn` doesn't merge Tailwind classes, so never restyle a variant via className
            // (that produced red-on-red here). Use the filled `danger` variant.
            variant={tone === "destructive" ? "danger" : "primary"}
            size="md"
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </ActionPair>
      }
    />
  );
}
