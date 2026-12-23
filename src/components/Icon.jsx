import React from 'react';

const PATHS = {
  arrowLeft: <><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></>,
  arrowRight: <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>,
  play: <path d="M7 4.5v15l12-7.5-12-7.5Z" fill="currentColor" stroke="none" />,
  pause: <><rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" /><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" /></>,
  reset: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  x: <><path d="m6 6 12 12" /><path d="m18 6-12 12" /></>,
  alert: <><path d="M12 3.5 2.5 20h19L12 3.5Z" /><path d="M12 9.5v5" /><circle cx="12" cy="17.2" r=".7" fill="currentColor" stroke="none" /></>,
  brain: <><path d="M9.5 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.8 5.4A3.2 3.2 0 0 0 7.5 19a3 3 0 0 0 4.5-.8V6a2 2 0 0 0-2.5-1.5Z" /><path d="M14.5 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.8 5.4A3.2 3.2 0 0 1 16.5 19a3 3 0 0 1-4.5-.8V6a2 2 0 0 1 2.5-1.5Z" /><path d="M9.5 9.5h-2M14.5 9.5h2M9.5 14.5h-1.5M14.5 14.5h1.5" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5" /><path d="m3 16 9 5 9-5" /></>,
  shield: <><path d="M12 3 4.5 6v5.5c0 4.3 3.1 7.8 7.5 9.5 4.4-1.7 7.5-5.2 7.5-9.5V6L12 3Z" /><path d="m8.8 12 2.2 2.2 4.4-4.7" /></>,
  wrench: <path d="M14.5 6.5a4.5 4.5 0 0 0-6 6l-5 5a1.5 1.5 0 0 0 2 2l5-5a4.5 4.5 0 0 0 6-6l-3 3-2.2-2.2 3.2-2.8Z" />,
  activity: <path d="M2.5 12h4l2.3-6.5 4.4 13 2.4-6.5h5.9" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  orbit: <><circle cx="12" cy="12" r="3" /><ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(-28 12 12)" /><circle cx="19.4" cy="7.2" r="1.2" fill="currentColor" stroke="none" /></>,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  gauge: <><path d="M4.5 17a8.5 8.5 0 1 1 15 0" /><path d="m12 14 4-5" /><circle cx="12" cy="14" r="1.2" fill="currentColor" stroke="none" /></>,
  target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>,
  flame: <path d="M12 3s5 4.2 5 9.5a5 5 0 0 1-10 0c0-2.3 1.2-4 2.3-5.3.2 1.6.9 2.6 1.7 3.2C11.3 8 10.7 5.5 12 3Z" />,
  radio: <><circle cx="12" cy="12" r="2" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4" /><path d="M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></>,
  zap: <path d="M13.5 2.5 4.5 13.5h6l-1 8 9-11h-6l1-8Z" />,
  cpu: <><rect x="7" y="7" width="10" height="10" rx="1.5" /><rect x="10.3" y="10.3" width="3.4" height="3.4" /><path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" /></>,
  satellite: <><rect x="9" y="9" width="6" height="6" rx="1" transform="rotate(45 12 12)" /><path d="m4 6 3.5 3.5M17 20l3-3M14.5 9.5 20 4M4 20l5.5-5.5" /><rect x="2.8" y="2.8" width="3.5" height="3.5" rx=".6" transform="rotate(45 4.5 4.5)" /><rect x="17.7" y="17.7" width="3.5" height="3.5" rx=".6" transform="rotate(45 19.5 19.5)" /></>,
  terminal: <><path d="m5 7 5 5-5 5" /><path d="M12 17h7" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.6 2.4 4 5.3 4 8.5s-1.4 6.1-4 8.5c-2.6-2.4-4-5.3-4-8.5s1.4-6.1 4-8.5Z" /></>,
  spark: <path d="M12 2.5 14 9l6.5 2-6.5 2-2 6.5-2-6.5L3.5 11 10 9l2-6.5Z" />,
  mouse: <><rect x="6.5" y="3" width="11" height="18" rx="5.5" /><path d="M12 7v4" /></>,
};

export function Icon({ name, size = 16, className = '', strokeWidth = 1.7 }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name] || PATHS.spark}
    </svg>
  );
}

export default Icon;
