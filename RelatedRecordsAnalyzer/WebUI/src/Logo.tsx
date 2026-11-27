// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Product logo (same drawing as Logo.cs): two records flow together into one merged record, on a violet-blue tile.

import * as React from "react";

export function Logo({ size = 32 }: { size?: number }) {
  const id = React.useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Molyom Merge">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7C3AED" />
          <stop offset="1" stopColor="#2563EB" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="100" height="100" rx="22" fill={`url(#g${id})`} />
      <g fill="none" stroke="rgba(255,255,255,0.92)" strokeWidth="7" strokeLinecap="round">
        <path d="M27 29 C52 29 50 50 73 50" />
        <path d="M27 71 C52 71 50 50 73 50" />
      </g>
      <circle cx="27" cy="29" r="10" fill="#fff" />
      <circle cx="27" cy="71" r="10" fill="#fff" />
      <circle cx="73" cy="50" r="15" fill="#fff" />
      <circle cx="73" cy="50" r="6" fill="#504EEC" />
    </svg>
  );
}
