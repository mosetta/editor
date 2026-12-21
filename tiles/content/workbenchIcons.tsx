// Shared compact 15px action icons for Workbench tables, toolbars, and modals.
import type { ReactElement } from 'react';

export function SettingsGearIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M8 10.25A2.25 2.25 0 108 5.75a2.25 2.25 0 000 4.5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35" />
      <path d="M13.2 8a5.2 5.2 0 00-.08-.9l1.38-1.08-1.2-2.08-1.66.52a5.2 5.2 0 00-1.56-.9L9.8 1.8H7.4l-.28 1.76a5.2 5.2 0 00-1.56.9l-1.66-.52-1.2 2.08L4.08 7.1a5.2 5.2 0 000 1.8L2.7 9.98l1.2 2.08 1.66-.52a5.2 5.2 0 001.56.9l.28 1.76h2.4l.28-1.76a5.2 5.2 0 001.56-.9l1.66.52 1.2-2.08-1.38-1.08c.05-.3.08-.6.08-.9z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round" />
    </svg>
  );
}

export function TrashIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M3 4.25h10M6.25 4.25V3a1 1 0 011-1h1.5a1 1 0 011 1v1.25M4.75 4.25l.5 8.5a1 1 0 001 .95h3.5a1 1 0 001-.95l.5-8.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function CopyIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <rect x="5.5"
            y="5.5"
            width="8"
            height="8"
            rx="1.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35" />
      <path d="M10.5 5.5V3.75A1.25 1.25 0 009.25 2.5h-5.5A1.25 1.25 0 002.5 3.75v5.5a1.25 1.25 0 001.25 1.25H5.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35" />
    </svg>
  );
}

export function PlusIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M8 3.25v9.5M3.25 8h9.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round" />
    </svg>
  );
}

export function UserPlusIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <circle cx="6.25"
              cy="5.25"
              r="2.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35" />
      <path d="M2 13.25c.45-2.2 2.15-3.5 4.25-3.5s3.8 1.3 4.25 3.5M12.5 6.25v4M10.5 8.25h4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function RotateIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M13 8a5 5 0 11-1.3-3.35M13 3.25v2.7h-2.7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function CheckCircleIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <circle cx="8"
              cy="8"
              r="5.75"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35" />
      <path d="M5.5 8.2l1.65 1.65L10.75 6.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function RefreshIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M13.25 8a5.25 5.25 0 10-1.15 3.28M13.25 3.5v3h-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function EditPencilIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M11.1 2.65a1.5 1.5 0 012.12 2.12L5.6 12.4l-2.85.75.75-2.85 7.6-7.65z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function LinkChainIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M6.75 9.25l2.5-2.5M9.5 10.5l-1.1 1.1a2.5 2.5 0 01-3.54-3.54l1.1-1.1M6.5 5.5l1.1-1.1a2.5 2.5 0 013.54 3.54l-1.1 1.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function RepoBookIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M3 12V3a1.5 1.5 0 011.5-1.5H13V14H4.5a1.75 1.75 0 010-3.5H13M6 4v4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function ExternalLinkIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M9.5 2.75h3.75V6.5M13.25 2.75L7.5 8.5M11.75 9.25v2.5a1.5 1.5 0 01-1.5 1.5h-6a1.5 1.5 0 01-1.5-1.5v-6a1.5 1.5 0 011.5-1.5h2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function UpgradeArrowIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M8 12.75V3.5M4.25 7.25L8 3.5l3.75 3.75M3.5 13.5h9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function ClearXIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <path d="M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round" />
    </svg>
  );
}

export function SaveCheckIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={15}
         height={15}
         aria-hidden="true">
      <path d="M3.25 8.5l3 3 6.5-6.75"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}
