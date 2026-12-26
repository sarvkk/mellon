import type { KeyboardEvent } from "react";

/** Automatic activation for horizontal tab lists with immediately available panels. */
export function navigateTabs(event: KeyboardEvent<HTMLElement>) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="tab"]:enabled'));
  const current = tabs.findIndex(tab => tab === event.target);
  if (current < 0) return;
  let next: number;
  switch (event.key) {
    case "ArrowLeft": next = (current + tabs.length - 1) % tabs.length; break;
    case "ArrowRight": next = (current + 1) % tabs.length; break;
    case "Home": next = 0; break;
    case "End": next = tabs.length - 1; break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  tabs[next].focus();
  tabs[next].click();
}
