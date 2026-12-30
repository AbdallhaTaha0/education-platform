import type { ReactNode, SVGProps } from 'react';

export interface ExamIconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function ExamSvg({
  size = 20,
  className = '',
  fill = 'none',
  stroke = 'currentColor',
  strokeWidth = 1.75,
  children,
  ...rest
}: ExamIconProps & { children: ReactNode }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`.trim()}
      {...rest}
    >
      {children}
    </svg>
  );
}

export function IconTrophy(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </ExamSvg>
  );
}

export function IconMedal(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M7.21 15 2.66 7.14a2 2 0 0 1 .13-2.2L4.4 2.8A2 2 0 0 1 6 2h12a2 2 0 0 1 1.6.8l1.6 2.14a2 2 0 0 1 .14 2.2L16.79 15" />
      <path d="M11 12 5.12 2.2" />
      <path d="m13 12 5.88-9.8" />
      <path d="M8 7h8" />
      <circle cx="12" cy="17" r="5" />
      <path d="M12 18v-2h-.5" />
    </ExamSvg>
  );
}

export function IconClock(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </ExamSvg>
  );
}

export function IconCalendar(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4" />
      <path d="M8 2v4" />
      <path d="M3 10h18" />
    </ExamSvg>
  );
}

export function IconCode(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </ExamSvg>
  );
}

export function IconFlag(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
      <line x1="4" x2="4" y1="22" y2="15" />
    </ExamSvg>
  );
}

export function IconFlagFilled(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path
        d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"
        fill="currentColor"
      />
      <line x1="4" x2="4" y1="22" y2="15" />
    </ExamSvg>
  );
}

export function IconCheckCircle(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </ExamSvg>
  );
}

export function IconXCircle(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6" />
      <path d="m9 9 6 6" />
    </ExamSvg>
  );
}

export function IconChevronUp(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="m18 15-6-6-6 6" />
    </ExamSvg>
  );
}

export function IconChevronDown(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="m6 9 6 6 6-6" />
    </ExamSvg>
  );
}

export function IconCopy(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </ExamSvg>
  );
}

export function IconDownload(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" x2="12" y1="15" y2="3" />
    </ExamSvg>
  );
}

export function IconLock(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </ExamSvg>
  );
}

export function IconLayers(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
      <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
      <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
    </ExamSvg>
  );
}

export function IconListChecks(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="m3 17 2 2 4-4" />
      <path d="m3 7 2 2 4-4" />
      <path d="M13 6h8" />
      <path d="M13 12h8" />
      <path d="M13 18h8" />
    </ExamSvg>
  );
}

export function IconUpload(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" x2="12" y1="3" y2="15" />
    </ExamSvg>
  );
}

export function IconTrash(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </ExamSvg>
  );
}

export function IconAlertTriangle(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </ExamSvg>
  );
}

export function IconGripVertical(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <circle cx="9" cy="12" r="1" fill="currentColor" />
      <circle cx="9" cy="5" r="1" fill="currentColor" />
      <circle cx="9" cy="19" r="1" fill="currentColor" />
      <circle cx="15" cy="12" r="1" fill="currentColor" />
      <circle cx="15" cy="5" r="1" fill="currentColor" />
      <circle cx="15" cy="19" r="1" fill="currentColor" />
    </ExamSvg>
  );
}

export function IconShieldCheck(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </ExamSvg>
  );
}

export function IconEye(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </ExamSvg>
  );
}

export function IconEyeOff(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </ExamSvg>
  );
}

export function IconPlus(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </ExamSvg>
  );
}

export function IconAward(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <circle cx="12" cy="8" r="6" />
      <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
    </ExamSvg>
  );
}

export function IconFileText(props: ExamIconProps): JSX.Element {
  return (
    <ExamSvg {...props}>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </ExamSvg>
  );
}
