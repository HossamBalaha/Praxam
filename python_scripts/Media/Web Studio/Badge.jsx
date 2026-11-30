// Badge.jsx — JSX highlights through the jsx grammar (kind "javascript").
// Convention: camelCase variables, PascalCase components.
import React from "react";

// A tiny count badge.
export function Badge({label, count}) {
    // The emphasized styling for non-zero counts.
    const tone = count > 0 ? "badge badge-active" : "badge";
    return <span className={tone}>{label}: {count}</span>;
}
